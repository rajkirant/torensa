import { useTranslation } from "react-i18next";
import i18n from "i18next";
import React, { useEffect, useMemo, useRef, useState } from "react";
import Box from "@mui/material/Box";
import Chip from "@mui/material/Chip";
import CircularProgress from "@mui/material/CircularProgress";
import FormControlLabel from "@mui/material/FormControlLabel";
import Stack from "@mui/material/Stack";
import Switch from "@mui/material/Switch";
import Tab from "@mui/material/Tab";
import Tabs from "@mui/material/Tabs";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { Helmet } from "react-helmet-async";
import PageContainer from "../components/PageContainer";
import { ActionButton } from "../components/buttons/ActionButton";
import ToolStatusAlerts from "../components/alerts/ToolStatusAlerts";
import { TransparentButton } from "../components/buttons/TransparentButton";
import useToolStatus from "../hooks/useToolStatus";

const K = "tools.timerStopwatch.";

const TICK_MS = 40;
const MONOSPACE =
  'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace';

const pad = (value: number, size = 2) => String(value).padStart(size, "0");

/** Formats milliseconds as HH:MM:SS.cs — hours are dropped below one hour. */
function formatDuration(ms: number, withCentiseconds: boolean) {
  const safe = Math.max(0, Math.round(ms));
  const hours = Math.floor(safe / 3_600_000);
  const minutes = Math.floor((safe % 3_600_000) / 60_000);
  const seconds = Math.floor((safe % 60_000) / 1000);
  const centiseconds = Math.floor((safe % 1000) / 10);

  const base =
    hours > 0
      ? `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`
      : `${pad(minutes)}:${pad(seconds)}`;

  return withCentiseconds ? `${base}.${pad(centiseconds)}` : base;
}

// The alarm rings for up to a minute unless the user stops it.
const RING_PERIOD_S = 1.5;
const RING_REPEATS = 40;

function scheduleBeep(ctx: AudioContext, at: number) {
  const oscillator = ctx.createOscillator();
  const gain = ctx.createGain();
  oscillator.type = "sine";
  oscillator.frequency.setValueAtTime(880, at);
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(0.3, at + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.18);
  oscillator.connect(gain).connect(ctx.destination);
  oscillator.start(at);
  oscillator.stop(at + 0.2);
}

/**
 * Countdown alarm scheduled on the Web Audio clock. Browsers throttle page
 * timers in background tabs (down to once a minute), but audio scheduled
 * ahead of time still plays on time, so the alarm rings exactly at zero.
 */
class CountdownAlarm {
  private ctx: AudioContext | null = null;

  /** Rings starting `delayMs` from now. Replaces any scheduled alarm. */
  schedule(delayMs: number) {
    this.cancel();
    type WindowWithAudio = Window & { webkitAudioContext?: typeof AudioContext };
    const AudioCtx =
      window.AudioContext ?? (window as WindowWithAudio).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    this.ctx = ctx;
    const startAt = ctx.currentTime + Math.max(0, delayMs) / 1000;
    for (let ring = 0; ring < RING_REPEATS; ring++) {
      const base = startAt + ring * RING_PERIOD_S;
      for (const offset of [0, 0.25, 0.5, 0.75]) scheduleBeep(ctx, base + offset);
    }
  }

  cancel() {
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }

  /** False if the browser blocked audio (no user interaction yet). */
  get audible() {
    return this.ctx?.state === "running";
  }
}

type Lap = {
  index: number;
  split: number;
  total: number;
};

/**
 * Saved in localStorage so a running stopwatch or countdown keeps going when
 * the user leaves the page, reloads, or restarts the browser. Only start/end
 * timestamps are stored; the display is recomputed from the clock.
 */
type SavedState = {
  tab: "stopwatch" | "timer";
  sw: { base: number; startedAt: number; running: boolean; laps: Lap[] };
  timer: {
    hours: string;
    minutes: string;
    seconds: string;
    endsAt: number;
    remaining: number;
    duration: number;
    running: boolean;
    sound: boolean;
  };
};

const STORAGE_KEY = "torensa_timer_stopwatch_v1";

const DEFAULT_STATE: SavedState = {
  tab: "stopwatch",
  sw: { base: 0, startedAt: 0, running: false, laps: [] },
  timer: {
    hours: "0",
    minutes: "5",
    seconds: "0",
    endsAt: 0,
    remaining: 0,
    duration: 0,
    running: false,
    sound: true,
  },
};

function loadState(): SavedState {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
    if (!saved || typeof saved !== "object") return DEFAULT_STATE;
    return {
      tab: saved.tab === "timer" ? "timer" : "stopwatch",
      sw: { ...DEFAULT_STATE.sw, ...saved.sw },
      timer: { ...DEFAULT_STATE.timer, ...saved.timer },
    };
  } catch {
    return DEFAULT_STATE;
  }
}

function saveState(state: SavedState) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    /* storage unavailable (private mode, quota) */
  }
}

const TimerStopwatch: React.FC = () => {
  const { t } = useTranslation();
  // Read once on mount; everything below is initialised from it.
  const [initial] = useState(loadState);
  const [tab, setTab] = useState<"stopwatch" | "timer">(initial.tab);
  const { error, success, info, setError, setSuccess, setInfo, clear } =
    useToolStatus();

  /* ===================== STOPWATCH ===================== */
  const [swElapsed, setSwElapsed] = useState(() =>
    initial.sw.running
      ? initial.sw.base + (Date.now() - initial.sw.startedAt)
      : initial.sw.base,
  );
  const [swRunning, setSwRunning] = useState(initial.sw.running);
  const [laps, setLaps] = useState<Lap[]>(initial.sw.laps);
  const swBaseRef = useRef(initial.sw.base);
  const swStartedAtRef = useRef(initial.sw.startedAt);

  // Elapsed time is always derived from wall-clock timestamps, so a throttled
  // tick never accumulates drift.
  useEffect(() => {
    if (!swRunning) return;
    const id = window.setInterval(() => {
      setSwElapsed(swBaseRef.current + (Date.now() - swStartedAtRef.current));
    }, TICK_MS);
    return () => window.clearInterval(id);
  }, [swRunning]);

  const toggleStopwatch = () => {
    clear();
    if (swRunning) {
      swBaseRef.current += Date.now() - swStartedAtRef.current;
      setSwElapsed(swBaseRef.current);
      setSwRunning(false);
      return;
    }
    swStartedAtRef.current = Date.now();
    setSwRunning(true);
  };

  const resetStopwatch = () => {
    swBaseRef.current = 0;
    swStartedAtRef.current = 0;
    setSwRunning(false);
    setSwElapsed(0);
    setLaps([]);
    clear();
    setInfo(t(K + "swReset"));
  };

  const recordLap = () => {
    const total = swRunning
      ? swBaseRef.current + (Date.now() - swStartedAtRef.current)
      : swElapsed;

    setLaps((current) => {
      const previous = current.length > 0 ? current[0].total : 0;
      return [
        { index: current.length + 1, split: total - previous, total },
        ...current,
      ];
    });
    clear();
  };

  const copyLaps = async () => {
    const lines = [...laps]
      .reverse()
      .map(
        (lap) =>
          `Lap ${lap.index}\t${formatDuration(lap.split, true)}\t${formatDuration(
            lap.total,
            true,
          )}`,
      );

    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      clear();
      setSuccess(t(K + "copied"));
    } catch {
      clear();
      setError(t(K + "errCopy"));
    }
  };

  const fastestLap = useMemo(() => {
    if (laps.length < 2) return null;
    return laps.reduce((best, lap) => (lap.split < best.split ? lap : best));
  }, [laps]);

  const slowestLap = useMemo(() => {
    if (laps.length < 2) return null;
    return laps.reduce((worst, lap) => (lap.split > worst.split ? lap : worst));
  }, [laps]);

  /* ===================== COUNTDOWN TIMER ===================== */
  const [hours, setHours] = useState(initial.timer.hours);
  const [minutes, setMinutes] = useState(initial.timer.minutes);
  const [seconds, setSeconds] = useState(initial.timer.seconds);
  const [remaining, setRemaining] = useState(() =>
    initial.timer.running
      ? Math.max(0, initial.timer.endsAt - Date.now())
      : initial.timer.remaining,
  );
  const [duration, setDuration] = useState(initial.timer.duration);
  const [timerRunning, setTimerRunning] = useState(initial.timer.running);
  const [soundEnabled, setSoundEnabled] = useState(initial.timer.sound);
  const endsAtRef = useRef(initial.timer.endsAt);
  const alarmRef = useRef<CountdownAlarm | null>(null);
  if (!alarmRef.current) alarmRef.current = new CountdownAlarm();
  const alarm = alarmRef.current;
  // Ringing now (shows the Stop alarm button); finished stays set until the
  // user starts, resets or dismisses, and drives the page title.
  const [ringing, setRinging] = useState(false);
  const [finished, setFinished] = useState(false);

  const stopAlarm = () => {
    alarm.cancel();
    setRinging(false);
    setFinished(false);
  };

  // Stop sound when leaving the page.
  useEffect(() => () => alarm.cancel(), [alarm]);

  // After a reload the browser only allows sound once the user interacts
  // with the page, so re-arm a running countdown's alarm on the first click
  // or key press.
  useEffect(() => {
    if (!initial.timer.running || initial.timer.endsAt <= Date.now()) return;
    if (initial.timer.sound) alarm.schedule(initial.timer.endsAt - Date.now());
    const rearm = () => {
      if (!alarm.audible && endsAtRef.current > Date.now() && soundEnabledRef.current) {
        alarm.schedule(endsAtRef.current - Date.now());
      }
    };
    window.addEventListener("pointerdown", rearm, { once: true });
    window.addEventListener("keydown", rearm, { once: true });
    return () => {
      window.removeEventListener("pointerdown", rearm);
      window.removeEventListener("keydown", rearm);
    };
    // Run once on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const soundEnabledRef = useRef(soundEnabled);

  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
  }, [soundEnabled]);

  const parsedDuration = useMemo(() => {
    const toNumber = (value: string) => {
      const parsed = Number(value);
      return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 0;
    };
    return (
      toNumber(hours) * 3_600_000 +
      toNumber(minutes) * 60_000 +
      toNumber(seconds) * 1000
    );
  }, [hours, minutes, seconds]);

  const finishTimer = () => {
    setTimerRunning(false);
    setRemaining(0);
    endsAtRef.current = 0;
    clear();
    setSuccess(t(K + "timeUp"));
    setFinished(true);
    if (soundEnabledRef.current) {
      // Normally already ringing from the audio clock; if the alarm was never
      // armed (e.g. audio was blocked after a reload), try to ring now.
      if (!alarm.audible) alarm.schedule(0);
      setRinging(true);
    }
  };

  // Kept in a ref so the countdown interval never has to be torn down and
  // recreated on every tick-driven re-render.
  const finishTimerRef = useRef(finishTimer);
  useEffect(() => {
    finishTimerRef.current = finishTimer;
  });

  useEffect(() => {
    if (!timerRunning) return;
    const id = window.setInterval(() => {
      const left = endsAtRef.current - Date.now();
      if (left <= 0) {
        finishTimerRef.current();
        return;
      }
      setRemaining(left);
    }, TICK_MS);
    return () => window.clearInterval(id);
  }, [timerRunning]);

  const startTimer = () => {
    clear();
    // Resume a paused countdown, otherwise start a fresh one from the inputs.
    const target = remaining > 0 ? remaining : parsedDuration;

    if (target <= 0) {
      setError(t(K + "errZero"));
      return;
    }

    if (remaining <= 0) setDuration(target);
    stopAlarm();
    if (soundEnabled) alarm.schedule(target);
    endsAtRef.current = Date.now() + target;
    setRemaining(target);
    setTimerRunning(true);
  };

  const pauseTimer = () => {
    alarm.cancel();
    setRemaining(Math.max(0, endsAtRef.current - Date.now()));
    setTimerRunning(false);
  };

  const resetTimer = () => {
    stopAlarm();
    setTimerRunning(false);
    setRemaining(0);
    setDuration(0);
    endsAtRef.current = 0;
    clear();
    setInfo(t(K + "timerReset"));
  };

  const applyPreset = (totalSeconds: number) => {
    stopAlarm();
    setTimerRunning(false);
    setRemaining(0);
    setDuration(0);
    endsAtRef.current = 0;
    setHours(String(Math.floor(totalSeconds / 3600)));
    setMinutes(String(Math.floor((totalSeconds % 3600) / 60)));
    setSeconds(String(totalSeconds % 60));
    clear();
  };

  // A countdown that ran out while the page was closed finishes on return.
  useEffect(() => {
    if (initial.timer.running && initial.timer.endsAt <= Date.now()) {
      const finishedAt = new Date(initial.timer.endsAt).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      });
      setTimerRunning(false);
      setRemaining(0);
      endsAtRef.current = 0;
      setTab("timer");
      setSuccess(i18n.t(K + "finishedAt", { time: finishedAt }));
      setFinished(true);
      if (initial.timer.sound) {
        alarm.schedule(0);
        // Browsers usually block sound until the user interacts with the page.
        setRinging(alarm.audible);
      }
    }
    // Run once on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!ringing) return;
    const id = window.setTimeout(
      () => setRinging(false),
      RING_PERIOD_S * RING_REPEATS * 1000,
    );
    return () => window.clearTimeout(id);
  }, [ringing]);

  // Sound switch: arm or disarm the alarm of a running countdown.
  const toggleSound = (enabled: boolean) => {
    setSoundEnabled(enabled);
    if (!enabled) {
      alarm.cancel();
      setRinging(false);
    } else if (timerRunning) {
      alarm.schedule(endsAtRef.current - Date.now());
    }
  };

  // Browser tab title: show the live time while something is running, so it
  // can be followed from other tabs. Only changes once per second.
  const titleParts: string[] = [];
  if (finished) titleParts.push(t(K + "tabTimeUp"));
  else if (timerRunning) titleParts.push(`\u23f3 ${formatDuration(remaining, false)}`);
  if (swRunning) titleParts.push(`\u23f1 ${formatDuration(swElapsed, false)}`);
  // Nothing running: show the paused time of the open tab, if any.
  if (!titleParts.length) {
    const paused = tab === "timer" ? remaining : swElapsed;
    if (paused > 0) titleParts.push(`\u23f8 ${formatDuration(paused, false)}`);
  }
  const pageTitle = titleParts.length
    ? t(K + "pageTitle", { time: titleParts.join(" \u00b7 ") })
    : "";
  const titleElement = useMemo(
    () =>
      pageTitle ? (
        <Helmet>
          <title>{pageTitle}</title>
        </Helmet>
      ) : null,
    [pageTitle],
  );

  // Save whenever the state changes. While running, only timestamps are
  // stored, so the per-tick display updates don't trigger writes.
  const pausedElapsed = swRunning ? 0 : swElapsed;
  const pausedRemaining = timerRunning ? 0 : remaining;
  useEffect(() => {
    saveState({
      tab,
      sw: {
        base: swBaseRef.current,
        startedAt: swStartedAtRef.current,
        running: swRunning,
        laps,
      },
      timer: {
        hours,
        minutes,
        seconds,
        endsAt: endsAtRef.current,
        remaining: pausedRemaining,
        duration,
        running: timerRunning,
        sound: soundEnabled,
      },
    });
  }, [
    tab,
    swRunning,
    pausedElapsed,
    laps,
    hours,
    minutes,
    seconds,
    timerRunning,
    pausedRemaining,
    duration,
    soundEnabled,
  ]);

  const presets = [60, 180, 300, 600, 900, 1500, 3600];
  const progress =
    duration > 0 ? Math.min(100, ((duration - remaining) / duration) * 100) : 0;
  const timerDisplay = remaining > 0 ? remaining : parsedDuration;

  const changeTab = (_: React.SyntheticEvent, value: "stopwatch" | "timer") => {
    setTab(value);
    clear();
  };

  const numberFieldProps = {
    type: "number",
    inputProps: { min: 0, max: 99 },
    sx: { width: { xs: "100%", sm: 110 } },
    disabled: timerRunning,
  } as const;

  return (
    <PageContainer maxWidth={860}>
      {titleElement}
      <Stack spacing={2}>
        <Tabs
          value={tab}
          onChange={changeTab}
          variant="fullWidth"
          sx={{ borderBottom: "1px solid rgba(148,163,184,0.25)" }}
        >
          <Tab
            value="stopwatch"
            label={t(K + "stopwatch")}
            sx={{ textTransform: "none", fontWeight: 600 }}
          />
          <Tab
            value="timer"
            label={t(K + "countdown")}
            sx={{ textTransform: "none", fontWeight: 600 }}
          />
        </Tabs>

        <Box
          sx={{
            p: { xs: 1.5, sm: 2.5 },
            borderRadius: 2,
            border: "1px solid rgba(59,130,246,0.35)",
            background:
              "linear-gradient(140deg, rgba(59,130,246,0.17) 0%, rgba(15,23,42,0.12) 55%, rgba(14,165,233,0.12) 100%)",
          }}
        >
          {tab === "stopwatch" ? (
            <Stack spacing={2} alignItems="center">
              <Typography
                component="p"
                sx={{
                  fontFamily: MONOSPACE,
                  fontWeight: 700,
                  lineHeight: 1.1,
                  fontSize: { xs: "2.6rem", sm: "4rem" },
                  fontVariantNumeric: "tabular-nums",
                  letterSpacing: 1,
                }}
              >
                {formatDuration(swElapsed, true)}
              </Typography>

              <Stack
                direction="row"
                spacing={1}
                flexWrap="wrap"
                useFlexGap
                justifyContent="center"
              >
                <ActionButton onClick={toggleStopwatch}>
                  {swRunning
                    ? t(K + "pause")
                    : swElapsed > 0
                      ? t(K + "resume")
                      : t(K + "start")}
                </ActionButton>
                <TransparentButton
                  label={t(K + "lap")}
                  onClick={recordLap}
                  disabled={swElapsed === 0}
                />
                <TransparentButton
                  label={t(K + "reset")}
                  onClick={resetStopwatch}
                  disabled={swElapsed === 0 && laps.length === 0}
                />
                <TransparentButton
                  label={t(K + "copyLaps")}
                  onClick={() => void copyLaps()}
                  disabled={laps.length === 0}
                />
              </Stack>
            </Stack>
          ) : (
            <Stack spacing={2.5} alignItems="center">
              <Box sx={{ position: "relative", display: "inline-flex" }}>
                <CircularProgress
                  variant="determinate"
                  value={100}
                  size={190}
                  thickness={3}
                  sx={{ color: "rgba(148,163,184,0.25)" }}
                />
                <CircularProgress
                  variant="determinate"
                  value={progress}
                  size={190}
                  thickness={3}
                  sx={{ position: "absolute", left: 0 }}
                />
                <Box
                  sx={{
                    position: "absolute",
                    inset: 0,
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <Typography
                    component="p"
                    sx={{
                      fontFamily: MONOSPACE,
                      fontWeight: 700,
                      fontSize: { xs: "1.8rem", sm: "2.2rem" },
                      fontVariantNumeric: "tabular-nums",
                    }}
                  >
                    {formatDuration(timerDisplay, false)}
                  </Typography>
                  <Typography variant="caption" color="text.secondary">
                    {timerRunning || remaining > 0
                      ? t(K + "remaining")
                      : t(K + "ready")}
                  </Typography>
                </Box>
              </Box>

              <Stack
                direction={{ xs: "column", sm: "row" }}
                spacing={1.5}
                justifyContent="center"
                sx={{ width: "100%" }}
              >
                <TextField
                  label={t(K + "hours")}
                  value={hours}
                  onChange={(e) => setHours(e.target.value)}
                  {...numberFieldProps}
                />
                <TextField
                  label={t(K + "minutes")}
                  value={minutes}
                  onChange={(e) => setMinutes(e.target.value)}
                  {...numberFieldProps}
                />
                <TextField
                  label={t(K + "seconds")}
                  value={seconds}
                  onChange={(e) => setSeconds(e.target.value)}
                  {...numberFieldProps}
                />
              </Stack>

              <Stack spacing={1} sx={{ width: "100%" }} alignItems="center">
                <Typography variant="caption" color="text.secondary">
                  {t(K + "presets")}
                </Typography>
                <Stack
                  direction="row"
                  spacing={1}
                  flexWrap="wrap"
                  useFlexGap
                  justifyContent="center"
                >
                  {presets.map((totalSeconds) => (
                    <Chip
                      key={totalSeconds}
                      size="small"
                      clickable
                      onClick={() => applyPreset(totalSeconds)}
                      label={
                        totalSeconds >= 3600
                          ? `${totalSeconds / 3600} h`
                          : t(K + "min", { n: totalSeconds / 60 })
                      }
                      sx={{
                        bgcolor: "rgba(59,130,246,0.2)",
                        border: "1px solid rgba(59,130,246,0.45)",
                      }}
                    />
                  ))}
                </Stack>
              </Stack>

              <Stack
                direction="row"
                spacing={1}
                flexWrap="wrap"
                useFlexGap
                justifyContent="center"
              >
                <ActionButton onClick={timerRunning ? pauseTimer : startTimer}>
                  {timerRunning
                    ? t(K + "pause")
                    : remaining > 0
                      ? t(K + "resume")
                      : t(K + "start")}
                </ActionButton>
                <TransparentButton
                  label={t(K + "reset")}
                  onClick={resetTimer}
                  disabled={!timerRunning && remaining === 0 && duration === 0}
                />
                {ringing && (
                  <ActionButton color="error" onClick={stopAlarm}>
                    {t(K + "stopAlarm")}
                  </ActionButton>
                )}
              </Stack>

              <FormControlLabel
                control={
                  <Switch
                    checked={soundEnabled}
                    onChange={(e) => toggleSound(e.target.checked)}
                  />
                }
                label={t(K + "sound")}
              />
            </Stack>
          )}
        </Box>

        <ToolStatusAlerts error={error} success={success} info={info} />

        {tab === "stopwatch" && laps.length > 0 && (
          <Box
            sx={{
              borderRadius: 2,
              border: "1px solid rgba(148,163,184,0.25)",
              bgcolor: "rgba(2,6,23,0.28)",
              overflow: "hidden",
            }}
          >
            <Stack
              direction="row"
              spacing={1}
              alignItems="center"
              sx={{
                px: 1.5,
                py: 1.2,
                borderBottom: "1px solid rgba(148,163,184,0.2)",
              }}
            >
              <Typography variant="subtitle2" fontWeight={700}>
                {t(K + "lapTimes")}
              </Typography>
              <Chip
                size="small"
                label={laps.length}
                sx={{
                  bgcolor: "rgba(59,130,246,0.2)",
                  border: "1px solid rgba(59,130,246,0.45)",
                }}
              />
            </Stack>

            <Box
              sx={{
                display: "grid",
                gridTemplateColumns: "70px 1fr 1fr",
                gap: 1,
                px: 2.2,
                py: 0.9,
                borderBottom: "1px solid rgba(148,163,184,0.15)",
              }}
            >
              <Typography variant="caption" color="text.secondary">
                {t(K + "lap")}
              </Typography>
              <Typography variant="caption" color="text.secondary">
                {t(K + "lapTime")}
              </Typography>
              <Typography variant="caption" color="text.secondary">
                {t(K + "totalTime")}
              </Typography>
            </Box>

            <Box sx={{ maxHeight: 320, overflow: "auto", px: 1.2, py: 0.6 }}>
              {laps.map((lap) => {
                const isFastest = fastestLap?.index === lap.index;
                const isSlowest = slowestLap?.index === lap.index;

                return (
                  <Box
                    key={lap.index}
                    sx={{
                      display: "grid",
                      gridTemplateColumns: "70px 1fr 1fr",
                      gap: 1,
                      alignItems: "center",
                      px: 1,
                      py: 0.9,
                      borderRadius: 1,
                      "&:nth-of-type(odd)": {
                        bgcolor: "rgba(148,163,184,0.06)",
                      },
                    }}
                  >
                    <Typography variant="caption" color="text.secondary">
                      #{lap.index}
                    </Typography>
                    <Stack direction="row" spacing={0.8} alignItems="center">
                      <Typography
                        sx={{
                          fontFamily: MONOSPACE,
                          fontSize: 13,
                          fontVariantNumeric: "tabular-nums",
                        }}
                      >
                        {formatDuration(lap.split, true)}
                      </Typography>
                      {isFastest && (
                        <Chip
                          size="small"
                          label={t(K + "fastest")}
                          color="success"
                          variant="outlined"
                          sx={{ height: 20, fontSize: 11 }}
                        />
                      )}
                      {isSlowest && (
                        <Chip
                          size="small"
                          label={t(K + "slowest")}
                          color="warning"
                          variant="outlined"
                          sx={{ height: 20, fontSize: 11 }}
                        />
                      )}
                    </Stack>
                    <Typography
                      sx={{
                        fontFamily: MONOSPACE,
                        fontSize: 13,
                        color: "text.secondary",
                        fontVariantNumeric: "tabular-nums",
                      }}
                    >
                      {formatDuration(lap.total, true)}
                    </Typography>
                  </Box>
                );
              })}
            </Box>
          </Box>
        )}
      </Stack>
    </PageContainer>
  );
};

export default TimerStopwatch;
