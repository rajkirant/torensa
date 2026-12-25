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

const BREAKDOWNS = [
  { dimension: "URL", label: "Pages" },
  { dimension: "Country/Region", label: "Countries" },
  { dimension: "Source", label: "Sources" },
  { dimension: "Device", label: "Devices" },
];

const num = (value: unknown) => {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : 0;
};

const fmt = (value: unknown) => {
  const n = num(value);
  return Number.isInteger(n) ? n.toLocaleString() : n.toLocaleString(undefined, { maximumFractionDigits: 2 });
};

/** "totalSessionCount" -> "Total session count". */
const humanise = (key: string) => {
  const words = key.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/_/g, " ").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

const metric = (snapshot: Snapshot | undefined, name: string) =>
  snapshot?.payload.find((m) => m.metricName.toLowerCase() === name.toLowerCase());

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

function BreakdownTable({ snapshot, dimension }: { snapshot?: Snapshot; dimension: string }) {
  const rows = useMemo(() => {
    const traffic = metric(snapshot, "Traffic");
    return [...(traffic?.information ?? [])]
      .sort((a, b) => num(b.totalSessionCount) - num(a.totalSessionCount))
      .slice(0, 20);
  }, [snapshot]);

  if (!rows.length) {
    return <Typography color="text.secondary">No data for this breakdown yet.</Typography>;
  }
  const max = Math.max(...rows.map((r) => num(r.totalSessionCount)), 1);
  return (
    <Box component="table" sx={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
      <thead>
        <tr>
          {["", "Sessions", "Bots", "Users", "Pages / session"].map((h) => (
            <Box component="th" key={h} sx={{ textAlign: h ? "right" : "left", p: 0.75, color: "text.secondary", fontWeight: 600 }}>
              {h}
            </Box>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, i) => (
          <tr key={i}>
            <Box component="td" sx={{ p: 0.75, wordBreak: "break-all", position: "relative" }}>
              <Box
                sx={{
                  position: "absolute",
                  inset: "4px auto 4px 0",
                  width: `${(num(row.totalSessionCount) / max) * 100}%`,
                  bgcolor: "primary.main",
                  opacity: 0.12,
                  borderRadius: 1,
                }}
              />
              <Box sx={{ position: "relative" }}>{String(row[dimension] ?? "(none)")}</Box>
            </Box>
            {["totalSessionCount", "totalBotSessionCount", "distantUserCount", "PagesPerSessionPercentage"].map((k) => (
              <Box component="td" key={k} sx={{ p: 0.75, textAlign: "right", whiteSpace: "nowrap" }}>
                {fmt(row[k])}
              </Box>
            ))}
          </tr>
        ))}
      </tbody>
    </Box>
  );
}

/** Every other metric Clarity returns for the totals, shown as it comes. */
function OtherMetrics({ snapshot }: { snapshot?: Snapshot }) {
  const metrics = (snapshot?.payload ?? []).filter((m) => m.metricName !== "Traffic" && m.information?.length);
  if (!metrics.length) return null;
  return (
    <Stack direction="row" flexWrap="wrap" gap={1.5}>
      {metrics.map((m) => (
        <Paper key={m.metricName} variant="outlined" sx={{ p: 2, flex: "1 1 220px" }}>
          <Typography fontWeight={700} gutterBottom>
            {m.metricName}
          </Typography>
          {m.information.slice(0, 8).map((info, i) => (
            <Box key={i} sx={{ mb: 0.5 }}>
              {Object.entries(info).map(([k, v]) => (
                <Typography key={k} variant="body2" sx={{ wordBreak: "break-word" }}>
                  <Box component="span" color="text.secondary">
                    {humanise(k)}:
                  </Box>{" "}
                  {typeof v === "number" || /^-?\d+(\.\d+)?$/.test(String(v)) ? fmt(v) : String(v)}
                </Typography>
              ))}
            </Box>
          ))}
        </Paper>
      ))}
    </Stack>
  );
}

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
  const totals = metric(latest?.[1][""], "Traffic")?.information?.[0];
  const trend = days.map(([day, snaps]) => ({
    day,
    sessions: num(metric(snaps[""], "Traffic")?.information?.[0]?.totalSessionCount),
  }));
  const maxTrend = Math.max(...trend.map((t) => t.sessions), 1);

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
            <Kpi label="Sessions" value={fmt(totals.totalSessionCount)} />
            <Kpi label="Bot sessions excluded" value={fmt(totals.totalBotSessionCount)} />
            <Kpi label="Users" value={fmt(totals.distantUserCount)} />
            <Kpi label="Pages per session" value={fmt(totals.PagesPerSessionPercentage)} />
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
            {BREAKDOWNS.map((b) => (
              <Tab key={b.dimension} label={b.label} sx={{ textTransform: "none" }} />
            ))}
          </Tabs>
          <BreakdownTable snapshot={latest[1][BREAKDOWNS[tab].dimension]} dimension={BREAKDOWNS[tab].dimension} />
        </Paper>
      )}

      {latest && <OtherMetrics snapshot={latest[1][""]} />}
    </PageContainer>
  );
}
