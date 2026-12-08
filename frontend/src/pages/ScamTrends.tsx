import { useEffect, useState } from "react";
import { Link as RouterLink, useLocation } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import CircularProgress from "@mui/material/CircularProgress";
import Divider from "@mui/material/Divider";
import Link from "@mui/material/Link";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import ButtonGroup from "@mui/material/ButtonGroup";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import Accordion from "@mui/material/Accordion";
import AccordionSummary from "@mui/material/AccordionSummary";
import AccordionDetails from "@mui/material/AccordionDetails";
import { useTheme, alpha } from "@mui/material/styles";
import RefreshIcon from "@mui/icons-material/Refresh";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import OpenInNewIcon from "@mui/icons-material/OpenInNew";
import VerifiedIcon from "@mui/icons-material/Verified";
import ChevronLeftIcon from "@mui/icons-material/ChevronLeft";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import PageContainer from "../components/PageContainer";
import ReportScamBox from "../components/ReportScamBox";
import ToolStatusAlerts from "../components/alerts/ToolStatusAlerts";
import { apiFetch } from "../utils/api";
import { stripLanguagePrefix } from "../utils/language";
import seo from "../metadata/seo.json";
import scamTrendsText from "../metadata/scamTrends.json";

type SourceType = "government" | "news" | "blog" | "forum" | "other";
type Edition = "global" | "nz";

interface TrendSource {
  title: string;
  url: string;
  published: string;
  source_type: SourceType;
}

interface Trend {
  rank: number;
  score?: number;
  pattern_name: string;
  channel: string;
  lure: string;
  payload: string;
  victim_profile: string;
  severity: number;
  sources: TrendSource[];
  scoring_breakdown?: { distinct_source_types?: SourceType[] };
}

interface TrendsResponse {
  trends: Trend[];
  sources_considered: number;
  records_extracted?: number;
  clusters_found?: number;
  last_updated: string;
  cached: boolean;
  elapsed_seconds?: number;
  method?: Record<string, string>;
}

interface WeekResponse {
  edition: Edition;
  week: string;
  week_end: string;
  last_updated: string;
  sources_considered: number;
  trends: Trend[];
  previous: string | null;
  next: string | null;
}

interface WeekSummary {
  week: string;
  week_end: string;
  top: { rank: number; pattern_name: string; channel: string }[];
}

const TEXT = scamTrendsText.editions;
const SITE_URL = seo.siteUrl;
const OG_IMAGE = `${SITE_URL}${seo.ogImage}`;

const CHANNEL_COLOR: Record<string, string> = {
  sms: "#0ea5e9",
  email: "#8b5cf6",
  phone: "#f59e0b",
  social: "#ec4899",
  web: "#10b981",
  in_person: "#ef4444",
  unknown: "#64748b",
};

const SOURCE_TYPE_LABEL: Record<SourceType, string> = {
  government: "Govt",
  news: "News",
  blog: "Blog",
  forum: "Forum",
  other: "Other",
};

const SOURCE_TYPE_COLOR: Record<SourceType, string> = {
  government: "#16a34a",
  news: "#2563eb",
  blog: "#7c3aed",
  forum: "#f59e0b",
  other: "#64748b",
};

/** Which page this URL is: the live tracker or a finished week, per edition. */
function parseView(pathname: string): { edition: Edition; week: string | null } | null {
  const path = stripLanguagePrefix(pathname).replace(/\/+$/, "");
  const match = path.match(/^\/scam-trends(\/nz)?(?:\/week\/([^/]+))?$/);
  if (!match) return null;
  return { edition: match[1] ? "nz" : "global", week: match[2] ?? null };
}

const isWeekId = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value);

function weekPath(edition: Edition, week: string) {
  return `${TEXT[edition].path}/week/${week}`;
}

/** The ISO day `days` after another, such as a week's Sunday from its Monday. */
function addDays(isoDay: string, days: number) {
  const [year, month, day] = isoDay.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

/** "7 December 2026" from "2026-12-07" (the same in every time zone). */
function formatDay(isoDay: string, withYear = true) {
  const [year, month, day] = isoDay.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day)).toLocaleDateString("en-NZ", {
    day: "numeric",
    month: "long",
    ...(withYear ? { year: "numeric" } : {}),
    timeZone: "UTC",
  });
}

function fill(template: string, values: Record<string, string>) {
  return template.replace(/\{(\w+)\}/g, (_, key: string) => values[key] ?? "");
}

function joinNames(names: string[]) {
  if (names.length <= 1) return names.join("");
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

function prettyChannel(c: string) {
  if (!c) return "Unknown";
  return c.charAt(0).toUpperCase() + c.slice(1).replace("_", " ");
}

function formatDate(iso: string) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

function formatRelative(iso: string) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const diffMs = Date.now() - d.getTime();
  const mins = Math.round(diffMs / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs} h ago`;
  const days = Math.round(hrs / 24);
  return `${days} d ago`;
}

/** Title and meta tags for the pages SeoManager leaves to this page. */
function PageHead({ path, title, description }: { path: string; title: string; description: string }) {
  const fullTitle = `${title} | Torensa`;
  const canonical = `${SITE_URL}${path}`;
  return (
    <Helmet>
      <html lang="en" />
      <title>{fullTitle}</title>
      <meta name="description" content={description} />
      <link rel="canonical" href={canonical} />
      <meta property="og:type" content="website" />
      <meta property="og:site_name" content="Torensa" />
      <meta property="og:title" content={fullTitle} />
      <meta property="og:description" content={description} />
      <meta property="og:url" content={canonical} />
      <meta property="og:image" content={OG_IMAGE} />
      <meta property="og:locale" content="en_NZ" />
      <meta name="twitter:card" content="summary_large_image" />
      <meta name="twitter:title" content={fullTitle} />
      <meta name="twitter:description" content={description} />
      <meta name="twitter:image" content={OG_IMAGE} />
    </Helmet>
  );
}

function EditionSwitch({ edition }: { edition: Edition }) {
  return (
    <ButtonGroup size="small" aria-label="Region" sx={{ alignSelf: "flex-start" }}>
      {(["global", "nz"] as Edition[]).map((value) => (
        <Button
          key={value}
          component={RouterLink}
          to={TEXT[value].path}
          variant={value === edition ? "contained" : "outlined"}
          aria-current={value === edition ? "page" : undefined}
          sx={{ px: 2, fontWeight: 700, textTransform: "none" }}
        >
          {TEXT[value].label}
        </Button>
      ))}
    </ButtonGroup>
  );
}

function TrendCard({ trend }: { trend: Trend }) {
  const theme = useTheme();
  const isDark = theme.palette.mode === "dark";
  const channelColor = CHANNEL_COLOR[trend.channel] || CHANNEL_COLOR.unknown;
  const severityColor = trend.severity >= 70 ? "#dc2626" : trend.severity >= 40 ? "#f59e0b" : "#64748b";
  const governmentCited =
    trend.sources.some((src) => src.source_type === "government") ||
    Boolean(trend.scoring_breakdown?.distinct_source_types?.includes("government"));

  return (
    <Paper
      elevation={2}
      sx={{
        p: 2.5,
        borderRadius: "14px",
        border: `1px solid ${alpha(theme.palette.divider, 0.6)}`,
      }}
    >
      <Stack spacing={1.5}>
        <Stack direction="row" alignItems="center" spacing={1.5} flexWrap="wrap">
          <Box
            sx={{
              width: 36,
              height: 36,
              borderRadius: "50%",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              bgcolor: alpha(theme.palette.primary.main, 0.15),
              color: theme.palette.primary.main,
              fontWeight: 800,
              flexShrink: 0,
            }}
          >
            #{trend.rank}
          </Box>
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Typography variant="h6" component="h2" fontWeight={800} sx={{ lineHeight: 1.2 }}>
              {trend.pattern_name}
            </Typography>
            <Stack direction="row" spacing={0.75} mt={0.5} flexWrap="wrap" useFlexGap>
              <Chip
                label={prettyChannel(trend.channel)}
                size="small"
                sx={{
                  fontWeight: 700,
                  bgcolor: alpha(channelColor, 0.15),
                  color: channelColor,
                  border: `1px solid ${alpha(channelColor, 0.4)}`,
                }}
              />
              <Chip
                label={`${trend.sources.length} source${trend.sources.length === 1 ? "" : "s"}`}
                size="small"
                variant="outlined"
                sx={{ fontWeight: 600 }}
              />
              {trend.severity > 0 && (
                <Tooltip title="Average severity reported across sources (0-100)">
                  <Chip
                    label={`Severity ${Math.round(trend.severity)}`}
                    size="small"
                    sx={{
                      fontWeight: 700,
                      bgcolor: alpha(severityColor, 0.15),
                      color: severityColor,
                      border: `1px solid ${alpha(severityColor, 0.4)}`,
                    }}
                  />
                </Tooltip>
              )}
              {governmentCited && (
                <Tooltip title="Corroborated by a government advisory">
                  <Chip
                    icon={<VerifiedIcon />}
                    label="Govt-cited"
                    size="small"
                    sx={{
                      fontWeight: 700,
                      bgcolor: alpha("#16a34a", 0.15),
                      color: "#16a34a",
                      border: `1px solid ${alpha("#16a34a", 0.4)}`,
                    }}
                  />
                </Tooltip>
              )}
            </Stack>
          </Box>
          {typeof trend.score === "number" && (
            <Tooltip title="Trend score (corroboration × source-type diversity × recency)">
              <Box sx={{ textAlign: "right" }}>
                <Typography variant="caption" color="text.secondary" fontWeight={700}>
                  SCORE
                </Typography>
                <Typography variant="h6" fontWeight={800} sx={{ color: theme.palette.primary.main }}>
                  {trend.score.toFixed(2)}
                </Typography>
              </Box>
            </Tooltip>
          )}
        </Stack>

        <Divider />

        {trend.lure && (
          <Box>
            <Typography variant="caption" color="text.secondary" fontWeight={700}>
              HOW THEY HOOK YOU
            </Typography>
            <Typography variant="body2" sx={{ mt: 0.25 }}>
              {trend.lure}
            </Typography>
          </Box>
        )}

        {trend.payload && (
          <Box>
            <Typography variant="caption" color="text.secondary" fontWeight={700}>
              WHAT THEY WANT
            </Typography>
            <Typography variant="body2" sx={{ mt: 0.25 }}>
              {trend.payload}
            </Typography>
          </Box>
        )}

        {trend.victim_profile && (
          <Box>
            <Typography variant="caption" color="text.secondary" fontWeight={700}>
              TYPICAL VICTIM
            </Typography>
            <Typography variant="body2" sx={{ mt: 0.25 }}>
              {trend.victim_profile}
            </Typography>
          </Box>
        )}

        <Accordion
          elevation={0}
          disableGutters
          sx={{
            "&:before": { display: "none" },
            bgcolor: isDark ? alpha(theme.palette.background.paper, 0.6) : alpha(theme.palette.grey[50], 0.95),
            borderRadius: "8px",
            border: `1px solid ${alpha(theme.palette.divider, 0.5)}`,
          }}
        >
          <AccordionSummary expandIcon={<ExpandMoreIcon />}>
            <Typography variant="body2" fontWeight={700}>
              Sources ({trend.sources.length})
            </Typography>
          </AccordionSummary>
          <AccordionDetails>
            <Stack spacing={1}>
              {trend.sources.map((src, i) => {
                const stColor = SOURCE_TYPE_COLOR[src.source_type] || SOURCE_TYPE_COLOR.other;
                return (
                  <Box
                    key={i}
                    sx={{
                      p: 1,
                      borderRadius: "6px",
                      border: `1px solid ${alpha(theme.palette.divider, 0.5)}`,
                    }}
                  >
                    <Stack direction="row" spacing={1} alignItems="flex-start">
                      <Chip
                        label={SOURCE_TYPE_LABEL[src.source_type] || src.source_type}
                        size="small"
                        sx={{
                          fontWeight: 700,
                          fontSize: 10,
                          height: 20,
                          bgcolor: alpha(stColor, 0.15),
                          color: stColor,
                          border: `1px solid ${alpha(stColor, 0.4)}`,
                        }}
                      />
                      <Box sx={{ flex: 1, minWidth: 0 }}>
                        <Link
                          href={src.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          underline="hover"
                          sx={{ fontWeight: 600, fontSize: 13, display: "inline-flex", alignItems: "center", gap: 0.5 }}
                        >
                          {src.title || src.url}
                          <OpenInNewIcon sx={{ fontSize: 12 }} />
                        </Link>
                        {src.published && (
                          <Typography variant="caption" color="text.secondary" sx={{ display: "block" }}>
                            {formatDate(src.published)}
                          </Typography>
                        )}
                      </Box>
                    </Stack>
                  </Box>
                );
              })}
            </Stack>
          </AccordionDetails>
        </Accordion>
      </Stack>
    </Paper>
  );
}

/** Links to every finished week of an edition. */
function PastWeeks({ edition, currentWeek }: { edition: Edition; currentWeek?: string }) {
  const [weeks, setWeeks] = useState<WeekSummary[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    setWeeks(null);
    apiFetch(`/ai/scam-trends/weeks/?edition=${edition}`)
      .then((response) => (response.ok ? response.json() : { weeks: [] }))
      .then((payload) => {
        if (!cancelled) setWeeks(Array.isArray(payload?.weeks) ? payload.weeks : []);
      })
      .catch(() => {
        if (!cancelled) setWeeks([]);
      });
    return () => {
      cancelled = true;
    };
  }, [edition]);

  if (weeks === null) return null;
  const others = weeks.filter((week) => week.week !== currentWeek);

  return (
    <Box component="nav" aria-label="Past weeks">
      <Typography variant="subtitle1" component="h2" fontWeight={800} gutterBottom>
        Past weeks
      </Typography>
      {others.length === 0 ? (
        <Typography variant="body2" color="text.secondary">
          Each finished week gets its own page with that week's top five. The first one
          appears on Monday.
        </Typography>
      ) : (
        <Stack component="ul" spacing={0.75} sx={{ m: 0, pl: 2.5 }}>
          {others.map((week) => (
            <Typography component="li" variant="body2" key={week.week}>
              <Link component={RouterLink} to={weekPath(edition, week.week)} underline="hover" fontWeight={700}>
                Week of {formatDay(week.week)}
              </Link>
              {week.top.length > 0 && (
                <Typography component="span" variant="body2" color="text.secondary">
                  {": "}
                  {joinNames(week.top.map((trend) => trend.pattern_name))}
                </Typography>
              )}
            </Typography>
          ))}
        </Stack>
      )}
    </Box>
  );
}

function LiveView({ edition }: { edition: Edition }) {
  const theme = useTheme();
  const text = TEXT[edition];

  const [data, setData] = useState<TrendsResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{ success?: string; error?: string }>({});

  const load = async (refresh = false) => {
    setLoading(true);
    setStatusMessage({});
    try {
      const response = await apiFetch("/ai/scam-trends/", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refresh, edition }),
      });
      const payload = await response.json();
      if (!response.ok) {
        setStatusMessage({ error: payload.error || "Failed to load scam trends." });
        return;
      }
      setData(payload as TrendsResponse);
      setStatusMessage({
        success: !payload.cached
          ? "Refreshed from the web."
          : refresh
            ? `Already up to date. Trends update automatically ${text.updates}.`
            : `Latest trends loaded. They update automatically ${text.updates}.`,
      });
    } catch {
      setStatusMessage({ error: "Network error. Please try again." });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setData(null);
    void load(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [edition]);

  const trends = data?.trends || [];
  const nz = edition === "nz";

  return (
    <PageContainer
      title={nz ? TEXT.nz.liveHeading : undefined}
      description={nz ? TEXT.nz.liveIntro : undefined}
      showGuide={!nz}
    >
      {nz && <PageHead path={TEXT.nz.path} title={TEXT.nz.liveTitle} description={TEXT.nz.liveDescription} />}
      <Stack spacing={3}>
        <EditionSwitch edition={edition} />

        <ToolStatusAlerts success={statusMessage.success} error={statusMessage.error} />

        <Paper
          elevation={1}
          sx={{
            p: 2,
            borderRadius: "14px",
            border: `1px solid ${alpha(theme.palette.divider, 0.6)}`,
          }}
        >
          <Stack
            direction={{ xs: "column", sm: "row" }}
            spacing={1.5}
            alignItems={{ xs: "stretch", sm: "center" }}
            justifyContent="space-between"
          >
            <Box>
              <Typography variant="caption" color="text.secondary" fontWeight={700}>
                LAST UPDATED
              </Typography>
              <Typography variant="body2" fontWeight={600}>
                {data?.last_updated ? `${formatDate(data.last_updated)} · ${formatRelative(data.last_updated)}` : "—"}
                {data?.cached ? "  ·  cached" : ""}
              </Typography>
              {data && (
                <Typography variant="caption" color="text.secondary">
                  {data.sources_considered} sources considered
                  {data.records_extracted != null ? ` · ${data.records_extracted} patterns extracted` : ""}
                  {data.clusters_found != null ? ` · ${data.clusters_found} clusters` : ""}
                </Typography>
              )}
            </Box>
            <Tooltip title={`Trends update automatically ${text.updates}. Refresh fetches the newest results.`}>
              <span>
                <Button
                  variant="contained"
                  startIcon={loading ? <CircularProgress size={16} sx={{ color: "#fff" }} /> : <RefreshIcon />}
                  onClick={() => load(true)}
                  disabled={loading}
                  sx={{ borderRadius: "10px", fontWeight: 700 }}
                >
                  {loading ? "Refreshing…" : "Refresh"}
                </Button>
              </span>
            </Tooltip>
          </Stack>
        </Paper>

        {loading && !data && (
          <Paper
            elevation={1}
            sx={{
              p: 4,
              borderRadius: "14px",
              border: `1px solid ${alpha(theme.palette.divider, 0.6)}`,
            }}
          >
            <Stack alignItems="center" spacing={1.5}>
              <CircularProgress size={32} />
              <Typography variant="body2" color="text.secondary">
                Searching the web and analyzing patterns…
              </Typography>
            </Stack>
          </Paper>
        )}

        {!loading && data && trends.length === 0 && (
          <Paper
            elevation={1}
            sx={{
              p: 4,
              borderRadius: "14px",
              border: `1px solid ${alpha(theme.palette.divider, 0.6)}`,
            }}
          >
            <Typography variant="body2" color="text.secondary" textAlign="center">
              No trends found in the latest fetch. Try refreshing in a few hours.
            </Typography>
          </Paper>
        )}

        <Stack spacing={2}>
          {trends.map((trend) => (
            <TrendCard key={trend.rank} trend={trend} />
          ))}
        </Stack>

        <ReportScamBox region={nz ? "nz" : "global"} />

        <PastWeeks edition={edition} />

        {data?.method && (
          <Accordion
            elevation={0}
            disableGutters
            sx={{
              "&:before": { display: "none" },
              borderRadius: "10px",
              border: `1px solid ${alpha(theme.palette.divider, 0.5)}`,
            }}
          >
            <AccordionSummary expandIcon={<ExpandMoreIcon />}>
              <Typography variant="body2" fontWeight={700} color="text.secondary">
                How these trends are produced
              </Typography>
            </AccordionSummary>
            <AccordionDetails>
              <Stack spacing={0.75}>
                {Object.entries(data.method).map(([step, desc]) => (
                  <Box key={step}>
                    <Typography variant="caption" color="text.secondary" fontWeight={700}>
                      {step.toUpperCase()}
                    </Typography>
                    <Typography variant="body2">{desc}</Typography>
                  </Box>
                ))}
              </Stack>
            </AccordionDetails>
          </Accordion>
        )}
      </Stack>
    </PageContainer>
  );
}

function WeekView({ edition, week }: { edition: Edition; week: string }) {
  const theme = useTheme();
  const text = TEXT[edition];
  const validWeek = isWeekId(week);
  const [data, setData] = useState<WeekResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!validWeek) return;
    let cancelled = false;
    setData(null);
    setError(null);
    apiFetch(`/ai/scam-trends/weeks/${week}/?edition=${edition}`)
      .then(async (response) => {
        const payload = await response.json().catch(() => null);
        if (cancelled) return;
        if (response.ok && payload) setData(payload as WeekResponse);
        else setError(response.status === 404 ? "missing" : "failed");
      })
      .catch(() => {
        if (!cancelled) setError("failed");
      });
    return () => {
      cancelled = true;
    };
  }, [edition, week, validWeek]);

  const date = validWeek ? formatDay(week) : week;
  const weekEnd = validWeek ? addDays(week, 6) : week;
  const heading = fill(text.weekHeading, { date });
  const intro = validWeek
    ? fill(text.weekIntro, { start: formatDay(week, false), end: formatDay(weekEnd) })
    : "";
  const names = (data?.trends ?? []).slice(0, 3).map((trend) => trend.pattern_name);
  const description = fill(text.weekDescription, {
    date,
    names: names.length ? joinNames(names) : "the week's top scam patterns",
  });
  const missing = !validWeek || error === "missing";

  return (
    <PageContainer title={heading} description={missing ? "" : intro} showGuide={false}>
      <PageHead path={weekPath(edition, week)} title={fill(text.weekTitle, { date })} description={description} />
      {missing && (
        <Helmet>
          <meta name="robots" content="noindex,nofollow" />
        </Helmet>
      )}
      <Stack spacing={3}>
        <Stack direction={{ xs: "column", sm: "row" }} spacing={1} justifyContent="space-between">
          <Button component={RouterLink} to={text.path} variant="outlined" sx={{ borderRadius: "10px", fontWeight: 700 }}>
            See this week's {edition === "nz" ? "New Zealand " : ""}trends
          </Button>
          {data && (
            <Stack direction="row" spacing={1}>
              {data.previous && (
                <Button component={RouterLink} to={weekPath(edition, data.previous)} startIcon={<ChevronLeftIcon />}>
                  Week before
                </Button>
              )}
              {data.next && (
                <Button component={RouterLink} to={weekPath(edition, data.next)} endIcon={<ChevronRightIcon />}>
                  Week after
                </Button>
              )}
            </Stack>
          )}
        </Stack>

        {missing && (
          <Paper elevation={1} sx={{ p: 4, borderRadius: "14px", border: `1px solid ${alpha(theme.palette.divider, 0.6)}` }}>
            <Typography variant="body2" color="text.secondary" textAlign="center">
              There is no report for this week. Weekly reports start on a Monday and appear
              once the week is over.
            </Typography>
          </Paper>
        )}
        {error === "failed" && <ToolStatusAlerts error="Could not load this week's report. Please try again." />}
        {!data && !error && validWeek && (
          <Stack alignItems="center" sx={{ py: 4 }}>
            <CircularProgress size={32} />
          </Stack>
        )}

        {data && (
          <>
            <Typography variant="caption" color="text.secondary">
              {data.sources_considered} sources considered · report from {formatDate(data.last_updated)}
            </Typography>
            <Stack spacing={2}>
              {data.trends.map((trend) => (
                <TrendCard key={trend.rank} trend={trend} />
              ))}
            </Stack>
          </>
        )}

        <ReportScamBox region={edition === "nz" ? "nz" : "global"} />

        <PastWeeks edition={edition} currentWeek={week} />
      </Stack>
    </PageContainer>
  );
}

export default function ScamTrends() {
  const location = useLocation();
  const view = parseView(location.pathname) ?? { edition: "global" as Edition, week: null };
  return view.week ? (
    <WeekView key={`${view.edition}-${view.week}`} edition={view.edition} week={view.week} />
  ) : (
    <LiveView key={view.edition} edition={view.edition} />
  );
}
