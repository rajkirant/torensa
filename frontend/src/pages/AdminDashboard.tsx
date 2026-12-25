import { useCallback, useEffect, useMemo, useState } from "react";
import { Helmet } from "react-helmet-async";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import Tab from "@mui/material/Tab";
import Tabs from "@mui/material/Tabs";
import Typography from "@mui/material/Typography";
import RefreshIcon from "@mui/icons-material/Refresh";

import PageContainer from "../components/PageContainer";
import { apiFetch } from "../utils/api";
import { useAuth } from "../utils/auth";

// Admin only, English only. Shows Microsoft Clarity data that the backend
// stores once a day (Clarity's API only keeps the last 1 to 3 days).

type Metric = { metricName: string; information: Record<string, unknown>[] };
type Snapshot = { day: string; dimension: string; payload: Metric[] };
type DashboardData = {
  configured: boolean;
  lastFetchedAt: string | null;
  manualRefreshAllowedAt: string | null;
  snapshots: Snapshot[];
};

type Row = { label: string; sessions: number; users?: number; bots?: number; pages?: number; day?: string };
type SortKey = "day" | "label" | "sessions" | "users" | "bots" | "pages";

const num = (value: unknown) => {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : 0;
};

const fmt = (value: unknown, digits = 2) => {
  const n = num(value);
  return Number.isInteger(n) ? n.toLocaleString() : n.toLocaleString(undefined, { maximumFractionDigits: digits });
};

/** The first of these fields that is present (Clarity's names differ from its docs). */
const field = (row: Record<string, unknown> | undefined, ...names: string[]) => {
  for (const n of names) if (row && row[n] !== undefined && row[n] !== null) return row[n];
  return undefined;
};

const metric = (snapshot: Snapshot | undefined, ...names: string[]) =>
  snapshot?.payload.find((m) => names.some((n) => m.metricName.toLowerCase() === n.toLowerCase()));

const info = (snapshot: Snapshot | undefined, ...names: string[]) => metric(snapshot, ...names)?.information ?? [];

/** Traffic rows of a breakdown request, keyed by the dimension Clarity echoes back. */
function trafficRows(snapshot: Snapshot | undefined, ...keys: string[]): Row[] {
  return info(snapshot, "Traffic")
    .map((r) => ({
      label: String(field(r, ...keys) ?? ""),
      sessions: num(field(r, "totalSessionCount")),
      users: num(field(r, "distinctUserCount", "distantUserCount")),
      bots: num(field(r, "totalBotSessionCount")),
      pages: num(field(r, "pagesPerSessionPercentage", "PagesPerSessionPercentage")),
    }))
    .filter((r) => r.label);
}

/** Simple lists in the totals response: {name, sessionsCount} or {url, visitsCount}. */
function listRows(snapshot: Snapshot | undefined, ...names: string[]): Row[] {
  return info(snapshot, ...names)
    .map((r) => ({
      label: String(field(r, "name", "url", "Url") ?? ""),
      sessions: num(field(r, "sessionsCount", "visitsCount", "totalSessionCount")),
    }))
    .filter((r) => r.label);
}

function Kpi({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <Paper variant="outlined" sx={{ p: 2, flex: "1 1 160px", minWidth: 150 }}>
      <Typography variant="body2" color="text.secondary">
        {label}
      </Typography>
      <Typography variant="h5" fontWeight={700}>
        {value}
      </Typography>
      {hint && (
        <Typography variant="caption" color="text.secondary">
          {hint}
        </Typography>
      )}
    </Paper>
  );
}

function BreakdownTable({ rows, sessionsLabel = "Sessions" }: { rows: Row[]; sessionsLabel?: string }) {
  const [sortKey, setSortKey] = useState<SortKey>("day");
  const [desc, setDesc] = useState(true);
  const [limit, setLimit] = useState(50);
  const sorted = useMemo(() => {
    const val = (r: Row) => (sortKey === "label" || sortKey === "day" ? String(r[sortKey] ?? "") : num(r[sortKey]));
    return [...rows].sort((a, b) => {
      const x = val(a);
      const y = val(b);
      const c = typeof x === "string" ? x.localeCompare(y as string) : (x as number) - (y as number);
      // Ties: busiest first, so "newest" still lists the top pages of that day first.
      return (desc ? -c : c) || b.sessions - a.sessions;
    });
  }, [rows, sortKey, desc]);
  if (!sorted.length) {
    return <Typography color="text.secondary">No data for this breakdown yet.</Typography>;
  }
  const shown = sorted.slice(0, limit);
  const detailed = sorted.some((r) => r.users !== undefined);
  const max = Math.max(...sorted.map((r) => r.sessions), 1);
  const cols: { key: SortKey; label: string; align: "left" | "right" }[] = [
    { key: "day", label: "Day (UTC)", align: "left" },
    { key: "label", label: "Name", align: "left" },
    { key: "sessions", label: sessionsLabel, align: "right" },
    ...(detailed
      ? ([
          { key: "users", label: "Users", align: "right" },
          { key: "bots", label: "Bots", align: "right" },
          { key: "pages", label: "Pages / session", align: "right" },
        ] as const)
      : []),
  ];
  const sortBy = (key: SortKey) => {
    if (key === sortKey) setDesc(!desc);
    else {
      setSortKey(key);
      setDesc(key !== "label");
    }
  };
  return (
    <>
      <Box component="table" sx={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
        <thead>
          <tr>
            {cols.map((c) => (
              <Box component="th" key={c.key} sx={{ textAlign: c.align, p: 0.75, color: "text.secondary", fontWeight: 600, whiteSpace: "nowrap" }}>
                <Box
                  component="button"
                  type="button"
                  onClick={() => sortBy(c.key)}
                  aria-sort={sortKey === c.key ? (desc ? "descending" : "ascending") : undefined}
                  sx={{ all: "unset", cursor: "pointer", color: sortKey === c.key ? "text.primary" : "inherit", "&:hover": { textDecoration: "underline" } }}
                >
                  {c.label}
                  {sortKey === c.key ? (desc ? " ↓" : " ↑") : ""}
                </Box>
              </Box>
            ))}
          </tr>
        </thead>
        <tbody>
          {shown.map((row, i) => (
            <tr key={i}>
              <Box component="td" sx={{ p: 0.75, whiteSpace: "nowrap", color: "text.secondary" }}>
                {row.day ?? ""}
              </Box>
              <Box component="td" sx={{ p: 0.75, wordBreak: "break-all", position: "relative" }}>
                <Box
                  sx={{
                    position: "absolute",
                    inset: "4px auto 4px 0",
                    width: `${(row.sessions / max) * 100}%`,
                    bgcolor: "primary.main",
                    opacity: 0.12,
                    borderRadius: 1,
                  }}
                />
                <Box sx={{ position: "relative" }}>{row.label.replace(/^https?:\/\/(www\.)?torensa\.com/, "") || "/"}</Box>
              </Box>
              <Box component="td" sx={{ p: 0.75, textAlign: "right" }}>
                {fmt(row.sessions)}
              </Box>
              {detailed && (
                <>
                  <Box component="td" sx={{ p: 0.75, textAlign: "right" }}>
                    {fmt(row.users)}
                  </Box>
                  <Box component="td" sx={{ p: 0.75, textAlign: "right" }}>
                    {fmt(row.bots)}
                  </Box>
                  <Box component="td" sx={{ p: 0.75, textAlign: "right" }}>
                    {fmt(row.pages)}
                  </Box>
                </>
              )}
            </tr>
          ))}
        </tbody>
      </Box>
      {sorted.length > limit && (
        <Button size="small" onClick={() => setLimit(limit + 50)} sx={{ mt: 1, textTransform: "none" }}>
          Show more ({sorted.length - limit} left)
        </Button>
      )}
    </>
  );
}

/** Share of sessions with a frustration signal, from a {sessionsWithMetricPercentage, subTotal} row. */
const signal = (snapshot: Snapshot | undefined, name: string) => {
  const row = info(snapshot, name)[0];
  return row ? `${fmt(field(row, "sessionsWithMetricPercentage"), 1)}%` : "-";
};

const signalCount = (snapshot: Snapshot | undefined, name: string) => {
  const row = info(snapshot, name)[0];
  return row ? `${fmt(field(row, "subTotal"))} in ${fmt(field(row, "sessionsCount"))} sessions` : undefined;
};

export default function AdminDashboard() {
  const { user, loading } = useAuth();
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [tab, setTab] = useState(0);

  const load = useCallback(async () => {
    setError(null);
    const res = await apiFetch("/api/admin-dashboard/clarity/?days=30");
    if (!res.ok) {
      setError(res.status === 403 ? "This page is for Torensa admins only." : `Could not load the dashboard (HTTP ${res.status}).`);
      return;
    }
    setData((await res.json()) as DashboardData);
  }, []);

  useEffect(() => {
    if (user?.is_admin) void load();
  }, [user, load]);

  const refresh = async () => {
    setRefreshing(true);
    setNotice(null);
    setError(null);
    try {
      const res = await apiFetch("/api/admin-dashboard/clarity/refresh/", { method: "POST" });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) setError(body.error || `Refresh failed (HTTP ${res.status}).`);
      else setNotice(body.errors && Object.keys(body.errors).length ? `Saved ${body.saved.join(", ")}. ${Object.values(body.errors).join(" ")}` : "Clarity data refreshed.");
      await load();
    } finally {
      setRefreshing(false);
    }
  };

  const days = useMemo(() => {
    const byDay = new Map<string, Record<string, Snapshot>>();
    for (const s of data?.snapshots ?? []) {
      byDay.set(s.day, { ...(byDay.get(s.day) ?? {}), [s.dimension]: s });
    }
    return [...byDay.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [data]);

  const latest = days.at(-1);
  const totalsSnap = latest?.[1][""];
  const totals = info(totalsSnap, "Traffic")[0];
  const engagement = info(totalsSnap, "EngagementTime")[0];
  const scroll = info(totalsSnap, "ScrollDepth")[0];
  const trend = days.map(([day, snaps]) => ({
    day,
    sessions: num(field(info(snaps[""], "Traffic")[0], "totalSessionCount")),
  }));
  const maxTrend = Math.max(...trend.map((t) => t.sessions), 1);

  // Every stored day, each row tagged with its day, so the table can sort by date.
  const breakdowns = useMemo(() => {
    const defs: { label: string; rows: (snaps: Record<string, Snapshot>) => Row[] }[] = [
      { label: "Pages", rows: (d) => (trafficRows(d["URL"], "Url", "URL").length ? trafficRows(d["URL"], "Url", "URL") : listRows(d[""], "PopularPages")) },
      { label: "Countries", rows: (d) => listRows(d[""], "Country", "Country/Region") },
      { label: "Sources", rows: (d) => (trafficRows(d["Source"], "Source").length ? trafficRows(d["Source"], "Source") : listRows(d[""], "ReferrerUrl")) },
      { label: "Referrers", rows: (d) => listRows(d[""], "ReferrerUrl") },
      { label: "Devices", rows: (d) => (trafficRows(d["Device"], "Device").length ? trafficRows(d["Device"], "Device") : listRows(d[""], "Device")) },
      { label: "Browsers", rows: (d) => listRows(d[""], "Browser") },
      { label: "OS", rows: (d) => listRows(d[""], "OS") },
      { label: "Page titles", rows: (d) => listRows(d[""], "PageTitle") },
    ];
    return defs.map((def) => ({ label: def.label, rows: days.flatMap(([day, snaps]) => def.rows(snaps).map((r) => ({ ...r, day }))) }));
  }, [days]);

  const head = (
    <Helmet>
      <title>Dashboard | Torensa</title>
      <meta name="robots" content="noindex, nofollow" />
    </Helmet>
  );

  if (loading) return <PageContainer maxWidth={1100}>{head}<Typography>Checking your account…</Typography></PageContainer>;
  if (!user?.is_admin) {
    return (
      <PageContainer maxWidth={1100}>
        {head}
        <Alert severity="warning">This page is for Torensa admins only. Log in with an admin account.</Alert>
      </PageContainer>
    );
  }

  const allowedAt = data?.manualRefreshAllowedAt ? new Date(data.manualRefreshAllowedAt) : null;
  const canRefresh = data?.configured && (!allowedAt || allowedAt <= new Date());

  return (
    <PageContainer maxWidth={1100}>
      {head}
      <Stack direction={{ xs: "column", sm: "row" }} justifyContent="space-between" alignItems={{ sm: "center" }} gap={1}>
        <Box>
          <Typography variant="h4" component="h1" fontWeight={700}>
            Dashboard
          </Typography>
          <Typography color="text.secondary">
            Microsoft Clarity, stored daily.{" "}
            {data?.lastFetchedAt && `Last fetched ${new Date(data.lastFetchedAt).toLocaleString()}.`}
          </Typography>
        </Box>
        <Button
          variant="outlined"
          startIcon={<RefreshIcon />}
          onClick={refresh}
          disabled={!canRefresh || refreshing}
          sx={{ textTransform: "none" }}
          title={allowedAt && !canRefresh ? `Available after ${allowedAt.toLocaleString()}` : undefined}
        >
          {refreshing ? "Refreshing…" : "Refresh now"}
        </Button>
      </Stack>

      {error && <Alert severity="error">{error}</Alert>}
      {notice && <Alert severity="success">{notice}</Alert>}
      {data && !data.configured && (
        <Alert severity="info">
          Clarity isn't connected yet. In Clarity, open Settings, Data Export, Generate new API token, then save it in AWS
          Systems Manager Parameter Store as a SecureString named /torensa/clarity-api-token.
        </Alert>
      )}
      {data?.configured && !days.length && (
        <Alert severity="info">No Clarity data stored yet. It is fetched daily at 1:05 am NZ, or use Refresh now.</Alert>
      )}

      {totals && latest && (
        <>
          <Typography variant="h6" component="h2" fontWeight={700}>
            Last 24 hours to {latest[0]} (UTC)
          </Typography>
          <Stack direction="row" flexWrap="wrap" gap={1.5}>
            <Kpi label="Sessions" value={fmt(field(totals, "totalSessionCount"))} />
            <Kpi label="Users" value={fmt(field(totals, "distinctUserCount", "distantUserCount"))} />
            <Kpi label="Bot sessions excluded" value={fmt(field(totals, "totalBotSessionCount"))} />
            <Kpi label="Pages per session" value={fmt(field(totals, "pagesPerSessionPercentage", "PagesPerSessionPercentage"))} />
            {engagement && (
              <Kpi
                label="Active time per session"
                value={`${fmt(field(engagement, "activeTime"), 0)} s`}
                hint={`of ${fmt(field(engagement, "totalTime"), 0)} s total`}
              />
            )}
            {scroll && <Kpi label="Scroll depth" value={`${fmt(field(scroll, "averageScrollDepth"), 1)}%`} />}
          </Stack>
          <Typography fontWeight={700}>Frustration signals (share of sessions)</Typography>
          <Stack direction="row" flexWrap="wrap" gap={1.5}>
            <Kpi label="Dead clicks" value={signal(totalsSnap, "DeadClickCount")} hint={signalCount(totalsSnap, "DeadClickCount")} />
            <Kpi label="Rage clicks" value={signal(totalsSnap, "RageClickCount")} hint={signalCount(totalsSnap, "RageClickCount")} />
            <Kpi label="Quick backs" value={signal(totalsSnap, "QuickbackClick")} hint={signalCount(totalsSnap, "QuickbackClick")} />
            <Kpi label="Excessive scrolling" value={signal(totalsSnap, "ExcessiveScroll")} />
            <Kpi label="Script errors" value={signal(totalsSnap, "ScriptErrorCount")} hint={signalCount(totalsSnap, "ScriptErrorCount")} />
            <Kpi label="Error clicks" value={signal(totalsSnap, "ErrorClickCount")} />
          </Stack>
        </>
      )}

      {trend.length > 1 && (
        <Paper variant="outlined" sx={{ p: 2 }}>
          <Typography fontWeight={700} gutterBottom>
            Sessions per day
          </Typography>
          <Stack direction="row" alignItems="flex-end" gap={0.5} sx={{ height: 140 }}>
            {trend.map((t) => (
              <Box key={t.day} title={`${t.day}: ${t.sessions}`} sx={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", height: "100%", justifyContent: "flex-end" }}>
                <Typography variant="caption">{t.sessions}</Typography>
                <Box sx={{ width: "100%", maxWidth: 36, height: `${(t.sessions / maxTrend) * 100}px`, bgcolor: "primary.main", borderRadius: "4px 4px 0 0" }} />
                <Typography variant="caption" color="text.secondary" sx={{ fontSize: 10 }}>
                  {t.day.slice(5)}
                </Typography>
              </Box>
            ))}
          </Stack>
        </Paper>
      )}

      {latest && (
        <Paper variant="outlined" sx={{ p: 2 }}>
          <Tabs value={tab} onChange={(_, v) => setTab(v)} variant="scrollable" sx={{ mb: 1 }}>
            {breakdowns.map((b) => (
              <Tab key={b.label} label={b.label} sx={{ textTransform: "none" }} />
            ))}
          </Tabs>
          <BreakdownTable key={tab} rows={breakdowns[tab]?.rows ?? []} sessionsLabel={breakdowns[tab]?.label === "Pages" && !latest[1]["URL"] ? "Visits" : "Sessions"} />
          <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 1 }}>
            Clarity reports each day as a total, so rows are per day (UTC), not per visit. Click a column to sort.
          </Typography>
          {trend.length < 2 && (
            <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 1 }}>
              Clarity only keeps the last few days, so history builds up from today: one new day each night.
            </Typography>
          )}
        </Paper>
      )}
    </PageContainer>
  );
}
