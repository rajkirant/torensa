import { useTranslation } from "react-i18next";
import i18n from "i18next";
import React, { useState, useEffect, useCallback, useRef } from "react";
import Box from "@mui/material/Box";
import Checkbox from "@mui/material/Checkbox";
import Chip from "@mui/material/Chip";
import CircularProgress from "@mui/material/CircularProgress";
import IconButton from "@mui/material/IconButton";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import AddIcon from "@mui/icons-material/Add";
import RefreshIcon from "@mui/icons-material/Refresh";
import PageContainer from "../components/PageContainer";
import SearchField from "../components/inputs/SearchField";
import { ActionButton } from "../components/buttons/ActionButton";
import ToolStatusAlerts from "../components/alerts/ToolStatusAlerts";
import useToolStatus from "../hooks/useToolStatus";
import { apiFetch } from "../utils/api";
import {
  highlightMatch,
  matchesQuery,
  normalizeQuery,
} from "../utils/highlightMatch";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip as RTooltip,
  ResponsiveContainer,
  Cell,
} from "recharts";

const K = "tools.habitTracker.";

/* ── types ─────────────────────────────────────────────── */

interface Habit {
  id: number;
  name: string;
  points: number;
  /** Deleted habits are kept so their past points still count. */
  deleted?: boolean;
}

/** dateKey → list of completed habit ids */
type DailyLog = Record<string, number[]>;

/* ── helpers ───────────────────────────────────────────── */

const dateKey = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const today = () => dateKey(new Date());

/* ── chart colours ─────────────────────────────────────── */

const BAR_COLORS = [
  "#3b82f6",
  "#6366f1",
  "#8b5cf6",
  "#0ea5e9",
  "#14b8a6",
  "#22c55e",
  "#eab308",
  "#f97316",
];

/* ── component ─────────────────────────────────────────── */

const HabitTracker: React.FC = () => {
  const { t } = useTranslation();
  const [habits, setHabits] = useState<Habit[]>([]);
  const [deletedHabits, setDeletedHabits] = useState<Habit[]>([]);
  const [log, setLog] = useState<DailyLog>({});
  const [loading, setLoading] = useState(true);
  const [newName, setNewName] = useState("");
  const [newPoints, setNewPoints] = useState<number | "">(1);
  const [search, setSearch] = useState("");
  const query = normalizeQuery(search);
  const { error, success, setError, setSuccess, clear } = useToolStatus();

  /* ── fetch habits + logs (on mount, on Refresh, when the tab regains focus) ── */

  const [refreshing, setRefreshing] = useState(false);
  const inFlight = useRef(false);
  const lastLoad = useRef(0);
  const mounted = useRef(true);

  const load = useCallback(
    async (opts: { manual?: boolean } = {}) => {
      if (inFlight.current) return;
      inFlight.current = true;
      if (opts.manual) setRefreshing(true);
      try {
        const [habitsRes, logsRes] = await Promise.all([
          apiFetch("/api/habits/?include_deleted=1"),
          apiFetch(`/api/habits/logs/?days=14&today=${today()}`),
        ]);
        if (!mounted.current) return;
        if (habitsRes.ok && logsRes.ok) {
          const all: Habit[] = await habitsRes.json();
          const logs: DailyLog = await logsRes.json();
          if (!mounted.current) return;
          setHabits(all.filter((h) => !h.deleted));
          setDeletedHabits(all.filter((h) => h.deleted));
          setLog(logs);
          lastLoad.current = Date.now();
          if (opts.manual) setSuccess(i18n.t(K + "refreshed"));
        } else {
          setError(i18n.t(K + "errLoad"));
        }
      } catch {
        if (mounted.current) setError(i18n.t(K + "errNetwork"));
      } finally {
        inFlight.current = false;
        if (mounted.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [], // eslint-disable-line react-hooks/exhaustive-deps
  );

  useEffect(() => {
    mounted.current = true;
    void load();

    // Reload when the user comes back to this tab or window, so ticks made
    // on another device (or yesterday) show up. Skip if we loaded just now.
    const onReturn = () => {
      if (document.visibilityState !== "visible") return;
      if (Date.now() - lastLoad.current < 3000) return;
      void load();
    };
    window.addEventListener("focus", onReturn);
    document.addEventListener("visibilitychange", onReturn);
    return () => {
      mounted.current = false;
      window.removeEventListener("focus", onReturn);
      document.removeEventListener("visibilitychange", onReturn);
    };
  }, [load]);

  /* ── add habit ── */

  const addHabit = async () => {
    clear();
    const name = newName.trim();
    if (!name) {
      setError(t(K + "errName"));
      return;
    }
    const pts = Number(newPoints);
    if (!pts || pts < 1 || pts > 1000) {
      setError(t(K + "errPoints"));
      return;
    }

    try {
      const res = await apiFetch("/api/habits/", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, points: pts }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || t(K + "errAdd"));
        return;
      }
      setHabits((prev) => [...prev, data]);
      setNewName("");
      setNewPoints(1);
      setSuccess(t(K + "added", { name, pts }));
    } catch {
      setError(t(K + "errNetwork"));
    }
  };

  /* ── remove habit ── */

  const removeHabit = async (id: number) => {
    try {
      // Past days keep the points this habit earned; only today's tick goes.
      const key = today();
      const res = await apiFetch(`/api/habits/${id}/?today=${key}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        setError(t(K + "errRemove"));
        return;
      }
      const removed = habits.find((h) => h.id === id);
      setHabits((prev) => prev.filter((h) => h.id !== id));
      if (removed) {
        setDeletedHabits((prev) => [...prev, { ...removed, deleted: true }]);
      }
      setLog((prev) => {
        const done = prev[key] ?? [];
        if (!done.includes(id)) return prev;
        return { ...prev, [key]: done.filter((hid) => hid !== id) };
      });
    } catch {
      setError(t(K + "errNetwork"));
    }
  };

  /* ── toggle completion ── */

  const toggle = useCallback(
    async (habitId: number) => {
      const key = today();

      // optimistic update
      setLog((prev) => {
        const done = prev[key] ?? [];
        const next = done.includes(habitId)
          ? done.filter((id) => id !== habitId)
          : [...done, habitId];
        return { ...prev, [key]: next };
      });

      try {
        const res = await apiFetch(`/api/habits/${habitId}/toggle/`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ date: key }),
        });
        if (!res.ok) {
          // revert on failure
          setLog((prev) => {
            const done = prev[key] ?? [];
            const next = done.includes(habitId)
              ? done.filter((id) => id !== habitId)
              : [...done, habitId];
            return { ...prev, [key]: next };
          });
          setError(i18n.t(K + "errToggle"));
        }
      } catch {
        // revert
        setLog((prev) => {
          const done = prev[key] ?? [];
          const next = done.includes(habitId)
            ? done.filter((id) => id !== habitId)
            : [...done, habitId];
          return { ...prev, [key]: next };
        });
        setError(i18n.t(K + "errNetwork"));
      }
    },
    [], // eslint-disable-line react-hooks/exhaustive-deps
  );

  const isDone = (habitId: number) => (log[today()] ?? []).includes(habitId);

  /* ── points ── */

  const todayPoints = habits.reduce(
    (sum, h) => sum + (isDone(h.id) ? h.points : 0),
    0,
  );

  const maxPossible = habits.reduce((s, h) => s + h.points, 0);

  const visibleHabits = query
    ? habits.filter((h) => matchesQuery(h.name, query))
    : habits;

  /* ── chart data (last 14 days) ── */

  // Points by habit id, including deleted habits that were ticked before.
  const pointsById = new Map(
    [...deletedHabits, ...habits].map((h) => [h.id, h.points]),
  );

  const chartData = Array.from({ length: 14 }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() - (13 - i));
    const key = dateKey(d);
    const completedIds = log[key] ?? [];
    const pts = completedIds.reduce(
      (sum, id) => sum + (pointsById.get(id) ?? 0),
      0,
    );
    return {
      date: d.toLocaleDateString(i18n.language === "en" ? undefined : i18n.language, { month: "short", day: "numeric" }),
      points: pts,
      isToday: key === today(),
    };
  });

  /* ── render ──────────────────────────────────────────── */

  if (loading) {
    return (
      <PageContainer maxWidth={900}>
        <Box sx={{ display: "flex", justifyContent: "center", py: 8 }}>
          <CircularProgress />
        </Box>
      </PageContainer>
    );
  }

  return (
    <PageContainer maxWidth={900}>
      <Stack spacing={3}>
        {/* ── add habit form ── */}
        <Box
          sx={{
            p: { xs: 1.5, sm: 2 },
            borderRadius: 2,
            border: "1px solid rgba(59,130,246,0.35)",
            background:
              "linear-gradient(140deg, rgba(59,130,246,0.17) 0%, rgba(15,23,42,0.12) 55%, rgba(14,165,233,0.12) 100%)",
          }}
        >
          <Stack
            direction="row"
            alignItems="center"
            justifyContent="space-between"
            mb={1.5}
          >
            <Typography variant="subtitle2" fontWeight={700}>
              {t(K + "addTitle")}
            </Typography>
            <Tooltip title={t(K + "refresh")}>
              <span>
                <IconButton
                  size="small"
                  aria-label={t(K + "refreshAria")}
                  onClick={() => {
                    clear();
                    void load({ manual: true });
                  }}
                  disabled={refreshing}
                >
                  {refreshing ? (
                    <CircularProgress size={18} />
                  ) : (
                    <RefreshIcon fontSize="small" />
                  )}
                </IconButton>
              </span>
            </Tooltip>
          </Stack>

          <Stack
            direction={{ xs: "column", sm: "row" }}
            spacing={1.5}
            alignItems={{ sm: "flex-start" }}
          >
            <TextField
              label={t(K + "name")}
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && void addHabit()}
              sx={{ flex: 1 }}
              size="small"
            />
            <TextField
              label={t(K + "points")}
              type="number"
              value={newPoints}
              onChange={(e) =>
                setNewPoints(e.target.value === "" ? "" : Number(e.target.value))
              }
              inputProps={{ min: 1, max: 1000 }}
              sx={{ width: { xs: "100%", sm: 120 } }}
              size="small"
            />
            <ActionButton onClick={() => void addHabit()} startIcon={<AddIcon />}>
              {t(K + "add")}
            </ActionButton>
          </Stack>
        </Box>

        <ToolStatusAlerts error={error} success={success} />

        {/* ── today's checklist ── */}
        {habits.length > 0 && (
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
              justifyContent="space-between"
              alignItems="center"
              sx={{
                px: 2,
                py: 1.2,
                borderBottom: "1px solid rgba(148,163,184,0.2)",
              }}
            >
              <Stack direction="row" spacing={1} alignItems="center">
                <Typography variant="subtitle2" fontWeight={700}>
                  {t(K + "today")}
                </Typography>
                <Chip
                  size="small"
                  label={t(K + "count", { count: habits.length })}
                  sx={{
                    bgcolor: "rgba(59,130,246,0.2)",
                    border: "1px solid rgba(59,130,246,0.45)",
                  }}
                />
              </Stack>

              <Stack direction="row" spacing={1} alignItems="center">
                <Typography variant="body2" fontWeight={600}>
                  {todayPoints}
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  {t(K + "ofMax", { max: maxPossible })}
                </Typography>
              </Stack>
            </Stack>

            <Box sx={{ px: 2, pt: 1.5, pb: 1 }}>
              <SearchField
                value={search}
                onChange={setSearch}
                placeholder={t(K + "search")}
              />
            </Box>

            {query && visibleHabits.length === 0 && (
              <Typography
                color="text.secondary"
                sx={{ textAlign: "center", py: 3 }}
              >
                {t(K + "noMatch", { search: search.trim() })}
              </Typography>
            )}

            <Stack>
              {visibleHabits.map((habit) => {
                const done = isDone(habit.id);
                return (
                  <Stack
                    key={habit.id}
                    direction="row"
                    alignItems="center"
                    spacing={1}
                    sx={{
                      px: 2,
                      py: 1,
                      "&:nth-of-type(odd)": {
                        bgcolor: "rgba(148,163,184,0.06)",
                      },
                      transition: "background 0.15s",
                      "&:hover": { bgcolor: "rgba(59,130,246,0.08)" },
                    }}
                  >
                    <Checkbox
                      checked={done}
                      onChange={() => void toggle(habit.id)}
                      sx={{ p: 0.5 }}
                    />
                    <Typography
                      sx={{
                        flex: 1,
                        textDecoration: done ? "line-through" : "none",
                        opacity: done ? 0.6 : 1,
                        transition: "opacity 0.15s",
                      }}
                    >
                      {highlightMatch(habit.name, query)}
                    </Typography>
                    <Chip
                      size="small"
                      label={`+${habit.points}`}
                      color={done ? "success" : "default"}
                      variant={done ? "filled" : "outlined"}
                      sx={{ minWidth: 48, fontWeight: 700 }}
                    />
                    <Tooltip title={t(K + "remove")}>
                      <IconButton
                        size="small"
                        onClick={() => void removeHabit(habit.id)}
                        sx={{ opacity: 0.5, "&:hover": { opacity: 1 } }}
                      >
                        <DeleteOutlineIcon fontSize="small" />
                      </IconButton>
                    </Tooltip>
                  </Stack>
                );
              })}
            </Stack>
          </Box>
        )}

        {/* ── points chart (last 14 days) ── */}
        {habits.length > 0 && (
          <Box
            sx={{
              borderRadius: 2,
              border: "1px solid rgba(148,163,184,0.25)",
              bgcolor: "rgba(2,6,23,0.28)",
              overflow: "hidden",
            }}
          >
            <Box
              sx={{
                px: 2,
                py: 1.2,
                borderBottom: "1px solid rgba(148,163,184,0.2)",
              }}
            >
              <Typography variant="subtitle2" fontWeight={700}>
                {t(K + "chart")}
              </Typography>
            </Box>

            <Box sx={{ width: "100%", height: 300, p: 2 }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={chartData}
                  margin={{ top: 8, right: 8, left: -16, bottom: 0 }}
                >
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke="rgba(148,163,184,0.15)"
                  />
                  <XAxis
                    dataKey="date"
                    tick={{ fontSize: 11, fill: "rgba(148,163,184,0.7)" }}
                    tickLine={false}
                    axisLine={{ stroke: "rgba(148,163,184,0.2)" }}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fontSize: 11, fill: "rgba(148,163,184,0.7)" }}
                    tickLine={false}
                    axisLine={{ stroke: "rgba(148,163,184,0.2)" }}
                  />
                  <RTooltip
                    contentStyle={{
                      background: "rgba(15,23,42,0.95)",
                      border: "1px solid rgba(59,130,246,0.4)",
                      borderRadius: 8,
                      fontSize: 13,
                    }}
                    labelStyle={{ color: "#94a3b8", fontWeight: 600 }}
                    itemStyle={{ color: "#e2e8f0" }}
                  />
                  <Bar dataKey="points" radius={[4, 4, 0, 0]} maxBarSize={40}>
                    {chartData.map((entry, i) => (
                      <Cell
                        key={i}
                        fill={
                          entry.isToday
                            ? "#22c55e"
                            : BAR_COLORS[i % BAR_COLORS.length]
                        }
                        opacity={entry.isToday ? 1 : 0.75}
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </Box>
          </Box>
        )}

        {habits.length === 0 && (
          <Box sx={{ textAlign: "center", py: 6, opacity: 0.5 }}>
            <Typography variant="h6">{t(K + "emptyTitle")}</Typography>
            <Typography variant="body2" color="text.secondary">
              {t(K + "emptyBody")}
            </Typography>
          </Box>
        )}
      </Stack>
    </PageContainer>
  );
};

export default HabitTracker;
