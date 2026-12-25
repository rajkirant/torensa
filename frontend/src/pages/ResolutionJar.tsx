import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Divider from "@mui/material/Divider";
import IconButton from "@mui/material/IconButton";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import CelebrationIcon from "@mui/icons-material/Celebration";
import EventIcon from "@mui/icons-material/Event";
import LockOpenIcon from "@mui/icons-material/LockOpen";
import CloseIcon from "@mui/icons-material/Close";
import ContentCopyIcon from "@mui/icons-material/ContentCopy";
import IosShareIcon from "@mui/icons-material/IosShare";
import RefreshIcon from "@mui/icons-material/Refresh";
import SavingsIcon from "@mui/icons-material/Savings";

import PageContainer from "../components/PageContainer";
import ToolStatusAlerts from "../components/alerts/ToolStatusAlerts";
import { ActionButton } from "../components/buttons/ActionButton";
import { TransparentButton } from "../components/buttons/TransparentButton";
import { WhatsAppShareButton } from "../components/buttons/WhatsAppShareButton";
import { apiFetch } from "../utils/api";

const K = "tools.resolutionJar.";
const MAX_TEXT = 200;

type Jar = {
  code: string;
  title: string;
  revealAt: string;
  revealed: boolean;
  count: number;
  serverNow: string;
  mine?: { id: number; text: string }[];
};

type Local = { ownerToken: string; organiserToken?: string; drawn?: { id: number; text: string } };

/** The coming New Year: next 1 January, or this year's if it is still January. */
function newYear(now = new Date()) {
  return now.getMonth() === 0 ? now.getFullYear() : now.getFullYear() + 1;
}

function codeFromHash(hash: string) {
  return new URLSearchParams(hash.replace(/^#/, "")).get("j")?.replace(/[^a-z0-9]/g, "") || null;
}

function randomToken() {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function loadLocal(code: string): Local {
  try {
    const saved = JSON.parse(localStorage.getItem(`torensa:jar:${code}`) || "null") as Local | null;
    if (saved?.ownerToken) return saved;
  } catch {
    // Storage unavailable: a fresh token still lets this visit work.
  }
  return { ownerToken: randomToken() };
}

function saveLocal(code: string, local: Local) {
  try {
    localStorage.setItem(`torensa:jar:${code}`, JSON.stringify(local));
  } catch {
    // Private browsing: nothing to keep.
  }
}

/** A calendar file for the moment the jar opens, with a reminder at that time. */
function downloadCalendar(code: string, start: Date, title: string, description: string, link: string) {
  const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const esc = (v: string) => v.replace(/\\/g, "\\\\").replace(/([,;])/g, "\\$1").replace(/\n/g, "\\n");
  const end = new Date(start.getTime() + 30 * 60000);
  const ics = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Torensa//Resolution Jar//EN",
    "CALSCALE:GREGORIAN",
    "BEGIN:VEVENT",
    `UID:resolution-jar-${code}@torensa.com`,
    `DTSTAMP:${stamp(new Date())}`,
    `DTSTART:${stamp(start)}`,
    `DTEND:${stamp(end)}`,
    `SUMMARY:${esc(title)}`,
    `DESCRIPTION:${esc(description)}`,
    `URL:${link}`,
    "BEGIN:VALARM",
    "TRIGGER:PT0M",
    "ACTION:DISPLAY",
    `DESCRIPTION:${esc(title)}`,
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
  const url = URL.createObjectURL(new Blob([ics], { type: "text/calendar;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = "resolution-jar.ics";
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

async function post<T>(url: string, body: unknown): Promise<{ ok: boolean; status: number; data: T & { error?: string } }> {
  const res = await apiFetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

export default function ResolutionJar() {
  const { t, i18n } = useTranslation();
  const year = newYear();
  const [code, setCode] = useState(() => codeFromHash(window.location.hash));
  const [jar, setJar] = useState<Jar | null>(null);
  const [local, setLocal] = useState<Local | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [justCreated, setJustCreated] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const canShare = typeof navigator !== "undefined" && "share" in navigator;

  // Create form
  const [title, setTitle] = useState(() => t(K + "defaultTitle", { year }));
  const [revealDate, setRevealDate] = useState(`${year}-01-01`);
  // Add form
  const [text, setText] = useState("");

  const errorText = useCallback(
    (key?: string) => {
      const known = ["notFound", "full", "perPerson", "rate", "notYet", "empty", "notOrganiser"];
      return t(K + (key && known.includes(key) ? key : "genericError"));
    },
    [t],
  );

  useEffect(() => {
    const onHash = () => setCode(codeFromHash(window.location.hash));
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!code) {
      setJar(null);
      return;
    }
    const l = loadLocal(code);
    saveLocal(code, l);
    setLocal(l);
    setLoading(true);
    setError(null);
    post<Jar>(`/api/resolution-jar/${code}/`, { ownerToken: l.ownerToken })
      .then(({ ok, data }) => {
        if (ok) setJar(data);
        else setError(errorText(data.error));
      })
      .catch(() => setError(errorText()))
      .finally(() => setLoading(false));
  }, [code, errorText]);

  // Others add resolutions and the organiser may open the jar early, so the
  // status is fetched again on Refresh, when the page comes back into view,
  // and every minute while it's open.
  const [refreshing, setRefreshing] = useState(false);
  const refreshJar = useCallback(
    async (showDone = false) => {
      if (!code || !local) return;
      setRefreshing(true);
      try {
        const { ok, data } = await post<Jar>(`/api/resolution-jar/${code}/`, { ownerToken: local.ownerToken });
        if (ok) {
          setJar(data);
          setNow(Date.now());
          if (showDone) setSuccess(t(K + "refreshed"));
        }
      } catch {
        // Offline for a moment: keep what's on screen.
      } finally {
        setRefreshing(false);
      }
    },
    [code, local, t],
  );

  useEffect(() => {
    if (!code) return;
    const onVisible = () => {
      if (document.visibilityState === "visible") void refreshJar();
    };
    document.addEventListener("visibilitychange", onVisible);
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void refreshJar();
    }, 60000);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.clearInterval(timer);
    };
  }, [code, refreshJar]);

  const link = code ? `${window.location.origin}${window.location.pathname}#j=${code}` : "";
  const dateFmt = useMemo(
    () => new Intl.DateTimeFormat(i18n.language, { weekday: "short", day: "numeric", month: "long", year: "numeric" }),
    [i18n.language],
  );
  const revealLabel = jar ? dateFmt.format(new Date(jar.revealAt)) : "";
  const inviteMessage = jar ? t(K + "inviteMessage", { title: jar.title, date: revealLabel, link }) : "";

  // The server also refuses a draw before the reveal, whatever this device's clock says.
  const msLeft = jar ? new Date(jar.revealAt).getTime() - now : 0;
  const isOpen = Boolean(jar && (jar.revealed || msLeft <= 0));

  const createJar = async () => {
    setError(null);
    setSuccess(null);
    const match = revealDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!title.trim() || !match) {
      setError(errorText());
      return;
    }
    // Midnight at the start of that day, in the organiser's time zone.
    const revealAt = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])).toISOString();
    setLoading(true);
    try {
      const { ok, data } = await post<Jar>("/api/resolution-jar/", { title: title.trim(), revealAt });
      if (!ok) {
        setError(errorText(data.error));
        return;
      }
      const created = data as Jar & { organiserToken?: string };
      saveLocal(created.code, { ownerToken: randomToken(), organiserToken: created.organiserToken });
      setJustCreated(true);
      window.location.hash = `j=${created.code}`;
    } catch {
      setError(errorText());
    } finally {
      setLoading(false);
    }
  };

  const addResolution = async () => {
    if (!code || !local || !text.trim()) return;
    setError(null);
    setSuccess(null);
    const { ok, data } = await post<Jar>(`/api/resolution-jar/${code}/add/`, {
      ownerToken: local.ownerToken,
      text: text.trim(),
    }).catch(() => ({ ok: false, status: 0, data: {} as Jar & { error?: string } }));
    if (!ok) {
      setError(errorText(data.error));
      return;
    }
    setJar(data);
    setText("");
    setSuccess(t(K + "added"));
  };

  const removeResolution = async (id: number) => {
    if (!code || !local) return;
    const { ok, data } = await post<Jar>(`/api/resolution-jar/${code}/remove/`, { ownerToken: local.ownerToken, id });
    if (ok) setJar(data);
  };

  const draw = async () => {
    if (!code || !local) return;
    setError(null);
    const { ok, data } = await post<{ id: number; text: string }>(`/api/resolution-jar/${code}/draw/`, {
      ownerToken: local.ownerToken,
    }).catch(() => ({ ok: false, status: 0, data: {} as { id: number; text: string; error?: string } }));
    if (!ok) {
      setError(errorText(data.error));
      return;
    }
    const next = { ...local, drawn: { id: data.id, text: data.text } };
    setLocal(next);
    saveLocal(code, next);
  };

  const [confirmOpen, setConfirmOpen] = useState(false);
  const openNow = async () => {
    if (!code || !local?.organiserToken) return;
    setError(null);
    const { ok, data } = await post<Jar>(`/api/resolution-jar/${code}/open/`, {
      organiserToken: local.organiserToken,
      ownerToken: local.ownerToken,
    }).catch(() => ({ ok: false, status: 0, data: {} as Jar & { error?: string } }));
    setConfirmOpen(false);
    if (!ok) {
      setError(errorText(data.error));
      return;
    }
    setJar(data);
    setNow(Date.now());
  };

  const addToCalendar = () => {
    if (!jar || !code) return;
    downloadCalendar(
      code,
      new Date(jar.revealAt),
      t(K + "calendarTitle", { title: jar.title }),
      t(K + "calendarDescription", { link }),
      link,
    );
  };

  const copyLink = async () => {
    const copied = await copyText(link);
    setError(copied ? null : t(K + "copyFailed"));
    setSuccess(copied ? t(K + "linkCopied") : null);
  };

  const shareButtons = (
    <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
      <WhatsAppShareButton
        size="small"
        label={t(K + "whatsapp")}
        onClick={() =>
          window.open(`https://api.whatsapp.com/send?text=${encodeURIComponent(inviteMessage)}`, "_blank", "noopener,noreferrer")
        }
      />
      <Button size="small" variant="outlined" startIcon={<ContentCopyIcon />} onClick={copyLink} sx={{ textTransform: "none" }}>
        {t(K + "copyLink")}
      </Button>
      {canShare && (
        <Button
          size="small"
          variant="outlined"
          startIcon={<IosShareIcon />}
          onClick={() => navigator.share({ text: inviteMessage }).catch(() => undefined)}
          sx={{ textTransform: "none" }}
        >
          {t(K + "share")}
        </Button>
      )}
    </Stack>
  );

  const startOwn = () => {
    window.history.replaceState(null, "", window.location.pathname + window.location.search);
    setCode(null);
    setJustCreated(false);
    setError(null);
    setSuccess(null);
  };

  // ── No jar in the link: create one ────────────────────────────────
  if (!code) {
    return (
      <PageContainer maxWidth={720}>
        <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
          <TextField
            label={t(K + "jarName")}
            value={title}
            onChange={(e) => setTitle(e.target.value.slice(0, 80))}
            fullWidth
            size="small"
          />
          <TextField
            label={t(K + "revealDate")}
            type="date"
            value={revealDate}
            onChange={(e) => setRevealDate(e.target.value)}
            fullWidth
            size="small"
            helperText={t(K + "revealHint")}
            slotProps={{ inputLabel: { shrink: true } }}
          />
        </Stack>
        <ActionButton startIcon={<SavingsIcon />} onClick={createJar} disabled={loading} sx={{ py: 1.2 }}>
          {t(K + "create")}
        </ActionButton>
        <ToolStatusAlerts error={error} success={success} />
      </PageContainer>
    );
  }

  // ── A jar ─────────────────────────────────────────────────────────
  const days = Math.max(0, Math.floor(msLeft / 86400000));
  const hours = Math.max(0, Math.floor((msLeft % 86400000) / 3600000));
  const minutes = Math.max(0, Math.floor((msLeft % 3600000) / 60000));

  return (
    <PageContainer maxWidth={720}>
      {loading && !jar && <Typography color="text.secondary">{t(K + "loading")}</Typography>}

      {!jar && error && (
        <Stack spacing={2} alignItems="flex-start">
          <Alert severity="error" sx={{ width: "100%" }}>
            {error}
          </Alert>
          <TransparentButton label={t(K + "startOwn")} onClick={startOwn} />
        </Stack>
      )}

      {jar && (
        <>
          <Stack spacing={1} alignItems="center" sx={{ textAlign: "center" }}>
            <Typography component="p" sx={{ fontSize: 48, lineHeight: 1 }} aria-hidden="true">
              🫙
            </Typography>
            <Typography variant="h5" component="h2" fontWeight={700} data-clarity-mask="true">
              {jar.title}
            </Typography>
            <Typography color="text.secondary">{t(K + "count", { count: jar.count })}</Typography>
            <Typography fontWeight={600}>
              {isOpen
                ? t(K + "openNow")
                : t(K + "opensIn", { days, hours, minutes, date: revealLabel })}
            </Typography>
            <Button
              size="small"
              startIcon={<RefreshIcon />}
              onClick={() => refreshJar(true)}
              disabled={refreshing}
              sx={{ textTransform: "none" }}
            >
              {t(K + "refresh")}
            </Button>
          </Stack>

          {justCreated && (
            <Alert severity="success">
              <Typography fontWeight={700}>{t(K + "createdTitle")}</Typography>
              {t(K + "createdHint")}
            </Alert>
          )}

          <Box>
            <Typography fontWeight={600} gutterBottom>
              {t(K + "inviteTitle")}
            </Typography>
            {shareButtons}
          </Box>

          {!isOpen && (
            <Stack direction={{ xs: "column", sm: "row" }} spacing={1} alignItems={{ sm: "center" }}>
              <Button variant="outlined" startIcon={<EventIcon />} onClick={addToCalendar} sx={{ textTransform: "none" }}>
                {t(K + "calendar")}
              </Button>
              <Typography variant="body2" color="text.secondary">
                {t(K + "calendarHint")}
              </Typography>
            </Stack>
          )}

          <Divider />

          {isOpen && (
            <Stack spacing={1.5} alignItems="center" sx={{ textAlign: "center" }}>
              {local?.drawn ? (
                <Box
                  sx={{ width: "100%", maxWidth: 480, borderRadius: 3, p: 3, border: "2px dashed", borderColor: "primary.main" }}
                >
                  <Typography>{t(K + "drawnIntro")}</Typography>
                  <Typography
                    component="p"
                    fontWeight={800}
                    sx={{ fontSize: { xs: 24, sm: 30 }, my: 1, wordBreak: "break-word" }}
                    data-clarity-mask="true"
                  >
                    “{local.drawn.text}”
                  </Typography>
                  <Typography color="text.secondary">{t(K + "drawnHint")}</Typography>
                </Box>
              ) : (
                <ActionButton startIcon={<CelebrationIcon />} onClick={draw} sx={{ px: 3, py: 1.2 }}>
                  {t(K + "drawButton")}
                </ActionButton>
              )}
            </Stack>
          )}

          <Box data-clarity-mask="true">
            <TextField
              label={t(K + "addLabel", { year })}
              placeholder={t(K + "addPlaceholder")}
              helperText={t(K + "addHint")}
              value={text}
              onChange={(e) => setText(e.target.value.slice(0, MAX_TEXT))}
              multiline
              minRows={2}
              fullWidth
            />
          </Box>
          <ActionButton startIcon={<SavingsIcon />} onClick={addResolution} disabled={!text.trim()} sx={{ py: 1.2 }}>
            {t(K + "addButton")}
          </ActionButton>

          {!isOpen && local?.organiserToken && (
            <Box sx={{ p: 1.5, borderRadius: 2, border: "1px dashed", borderColor: "divider" }}>
              {!confirmOpen ? (
                <Stack direction={{ xs: "column", sm: "row" }} spacing={1} alignItems={{ sm: "center" }}>
                  <Button variant="outlined" startIcon={<LockOpenIcon />} onClick={() => setConfirmOpen(true)} sx={{ textTransform: "none" }}>
                    {t(K + "openEarly")}
                  </Button>
                  <Typography variant="body2" color="text.secondary">
                    {t(K + "openEarlyHint")}
                  </Typography>
                </Stack>
              ) : (
                <Stack spacing={1}>
                  <Typography>{t(K + "openEarlyConfirm")}</Typography>
                  <Stack direction="row" spacing={1}>
                    <ActionButton startIcon={<LockOpenIcon />} onClick={openNow}>
                      {t(K + "openEarlyYes")}
                    </ActionButton>
                    <Button onClick={() => setConfirmOpen(false)} sx={{ textTransform: "none" }}>
                      {t(K + "cancel")}
                    </Button>
                  </Stack>
                </Stack>
              )}
            </Box>
          )}


          <ToolStatusAlerts error={error} success={success} />

          {jar.mine && jar.mine.length > 0 && (
            <Box data-clarity-mask="true">
              <Typography fontWeight={600} gutterBottom>
                {t(K + "mine")}
              </Typography>
              <Stack spacing={1}>
                {jar.mine.map((r) => (
                  <Stack
                    key={r.id}
                    direction="row"
                    alignItems="center"
                    spacing={1}
                    sx={{ p: 1.25, borderRadius: 2, border: "1px solid", borderColor: "divider" }}
                  >
                    <Typography sx={{ flex: 1, wordBreak: "break-word" }}>{r.text}</Typography>
                    <IconButton size="small" aria-label={t(K + "remove")} title={t(K + "remove")} onClick={() => removeResolution(r.id)}>
                      <CloseIcon fontSize="small" />
                    </IconButton>
                  </Stack>
                ))}
              </Stack>
            </Box>
          )}

          <Divider flexItem />
          <Stack alignItems="center" spacing={1}>
            <Typography color="text.secondary">{t(K + "ownPrompt")}</Typography>
            <TransparentButton label={t(K + "startOwn")} onClick={startOwn} />
          </Stack>
        </>
      )}
    </PageContainer>
  );
}
