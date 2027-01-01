import { useTranslation } from "react-i18next";
import i18n from "i18next";
import { useEffect, useState } from "react";

import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Chip from "@mui/material/Chip";
import CircularProgress from "@mui/material/CircularProgress";
import Link from "@mui/material/Link";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import CheckCircleOutlineIcon from "@mui/icons-material/CheckCircleOutline";
import ErrorOutlineIcon from "@mui/icons-material/ErrorOutline";
import InfoOutlinedIcon from "@mui/icons-material/InfoOutlined";
import TravelExploreIcon from "@mui/icons-material/TravelExplore";
import WarningAmberIcon from "@mui/icons-material/WarningAmber";

import PageContainer from "../components/PageContainer";
import ToolStatusAlerts from "../components/alerts/ToolStatusAlerts";
import { ActionButton } from "../components/buttons/ActionButton";
import { apiFetch } from "../utils/api";
import { translateFinding } from "../utils/websiteFindings";

const K = "tools.websiteChecker.";

type Level = "high" | "medium" | "info" | "good";
type Signal = { level: Level; text: string; attribution?: "ahrefs"; points?: number };
type Authority = { domain: string; domainRating: number; source: string; sourceUrl: string } | null;
type Result = {
  url: string;
  host: string;
  domain: string;
  verdict: "high" | "caution" | "low";
  score?: number;
  signals: Signal[];
  registration: {
    found: boolean;
    source?: string;
    created?: string | null;
    expires?: string | null;
    ageDays?: number | null;
    registrar?: string | null;
    error?: string;
  };
  authority?: Authority;
  finalAuthority?: Authority;
  finalRegistration?: { domain?: string; found: boolean; ageDays?: number | null; created?: string | null } | null;
  ssl: {
    valid: boolean;
    issuer?: string | null;
    validFrom?: string | null;
    validTo?: string | null;
    names?: string[];
    error?: string;
  };
  dns: { a?: string[]; mx?: string[]; ns?: string[]; spf?: string | null; dmarc?: string | null; error?: string };
  redirects: { hops: { url: string; status: number }[]; finalUrl: string; title?: string | null; error?: string | null };
  checkedAt: string;
};

const VERDICT = {
  high: { severity: "error" as const, get title() {
      return i18n.t(K + "highTitle");
    }, get body() {
      return i18n.t(K + "highBody");
    } },
  caution: { severity: "warning" as const, get title() {
      return i18n.t(K + "cautionTitle");
    }, get body() {
      return i18n.t(K + "cautionBody");
    } },
  low: { severity: "success" as const, get title() {
      return i18n.t(K + "lowTitle");
    }, get body() {
      return i18n.t(K + "lowBody");
    } },
};

const LEVEL_ICON: Record<Level, React.ReactElement> = {
  high: <ErrorOutlineIcon color="error" fontSize="small" />,
  medium: <WarningAmberIcon color="warning" fontSize="small" />,
  info: <InfoOutlinedIcon color="info" fontSize="small" />,
  good: <CheckCircleOutlineIcon color="success" fontSize="small" />,
};

function ageText(days?: number | null) {
  if (days == null) return i18n.t(K + "unknown");
  if (days < 60) return i18n.t(K + "days", { n: days });
  if (days < 730) return i18n.t(K + "months", { n: Math.round(days / 30) });
  return i18n.t(K + "years", { n: (days / 365).toFixed(1) });
}

function AhrefsCredit() {
  const { t } = useTranslation();
  return (
    <>
      {t(K + "drBy")}{" "}
      <Link href="https://ahrefs.com/" target="_blank" rel="noopener">
        Ahrefs
      </Link>
    </>
  );
}

const SCORE_COLOR = { high: "error", caution: "warning", low: "success" } as const;

function ScoreDial({ score, verdict }: { score: number; verdict: Result["verdict"] }) {
  const { t } = useTranslation();
  const color = SCORE_COLOR[verdict];
  return (
    <Box sx={{ position: "relative", display: "inline-flex", flexShrink: 0 }} role="img" aria-label={t(K + "scoreAria", { score })}>
      <CircularProgress variant="determinate" value={100} size={84} thickness={5} sx={{ color: "action.hover", position: "absolute" }} />
      <CircularProgress variant="determinate" value={Math.max(score, 2)} size={84} thickness={5} color={color} />
      <Box sx={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center" }}>
        <Typography sx={{ fontWeight: 800, fontSize: 26, lineHeight: 1 }} color={`${color}.main`}>{score}</Typography>
        <Typography variant="caption" color="text.secondary" sx={{ lineHeight: 1.2 }}>{t(K + "of100")}</Typography>
      </Box>
    </Box>
  );
}

function PointsChip({ points }: { points?: number }) {
  if (!points) return null;
  return (
    <Chip
      size="small"
      variant="outlined"
      color={points > 0 ? "success" : "error"}
      label={points > 0 ? `+${points}` : `\u2212${Math.abs(points)}`}
      sx={{ ml: 1, height: 20, fontSize: 12, verticalAlign: "middle" }}
    />
  );
}

function Row({ label, value }: { label: string; value?: React.ReactNode }) {
  const { t } = useTranslation();
  return (
    <Stack direction="row" spacing={2} sx={{ py: 0.5 }}>
      <Typography variant="body2" color="text.secondary" sx={{ minWidth: 130 }}>{label}</Typography>
      <Typography variant="body2" sx={{ wordBreak: "break-word" }}>{value ?? t(K + "na")}</Typography>
    </Stack>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Paper variant="outlined" sx={{ p: 2, borderRadius: 2 }}>
      <Typography variant="subtitle2" sx={{ mb: 1 }}>{title}</Typography>
      {children}
    </Paper>
  );
}

export default function WebsiteChecker() {
  const { t } = useTranslation();
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<Result | null>(null);

  const check = async (target?: string) => {
    const value = (target ?? url).trim();
    if (!value) {
      setError(t(K + "errEmpty"));
      return;
    }
    setBusy(true);
    setError("");
    setResult(null);
    try {
      const res = await apiFetch("/api/website-check/", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: value }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || t(K + "errFailed"));
        return;
      }
      setResult(data as Result);
    } catch {
      setError(t(K + "errReach"));
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get("url");
    if (q) {
      setUrl(q);
      void check(q);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const v = result ? VERDICT[result.verdict] : null;

  return (
    <PageContainer maxWidth={860}>
      <Stack spacing={2.5}>
        <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5}>
          <TextField
            fullWidth
            label={t(K + "field")}
            placeholder={t(K + "fieldPh")}
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") void check(); }}
            disabled={busy}
            inputProps={{ autoCapitalize: "none", autoCorrect: "off", spellCheck: false }}
          />
          <ActionButton onClick={() => check()} loading={busy} disabled={busy} startIcon={<TravelExploreIcon />} sx={{ minWidth: 170 }}>
            {t(K + "check")}
          </ActionButton>
        </Stack>
        <Typography variant="caption" color="text.secondary">
          {t(K + "hint")}
        </Typography>

        <ToolStatusAlerts error={error} />

        {result && v && (
          <Stack spacing={2}>
            <Alert severity={v.severity} variant="outlined" icon={false} sx={{ borderRadius: 2, "& .MuiAlert-message": { width: "100%" } }}>
              <Stack direction={{ xs: "column", sm: "row" }} spacing={2} alignItems={{ xs: "flex-start", sm: "center" }}>
                {typeof result.score === "number" && <ScoreDial score={result.score} verdict={result.verdict} />}
                <Box>
                  {typeof result.score === "number" && (
                    <Typography variant="overline" color="text.secondary" sx={{ lineHeight: 1.5 }}>{t(K + "trust")}</Typography>
                  )}
                  <Typography sx={{ fontWeight: 700 }}>{v.title}</Typography>
                  <Typography variant="body2">{v.body}</Typography>
                  <Typography variant="caption" color="text.secondary">
                    {t(K + "checked", { domain: result.domain, time: new Date(result.checkedAt).toLocaleString(i18n.language === "en" ? undefined : i18n.language) })}
                  </Typography>
                </Box>
              </Stack>
            </Alert>

            <Section title={t(K + "found")}>
              <Stack spacing={1}>
                {result.signals.map((s, i) => (
                  <Stack key={i} direction="row" spacing={1} alignItems="flex-start">
                    <Box sx={{ pt: "2px" }}>{LEVEL_ICON[s.level]}</Box>
                    <Typography variant="body2">
                      {translateFinding(s.text)}
                      {s.attribution === "ahrefs" && (
                        <Typography component="span" variant="caption" color="text.secondary" sx={{ ml: 0.75 }}>
                          (<AhrefsCredit />)
                        </Typography>
                      )}
                      <PointsChip points={s.points} />
                    </Typography>
                  </Stack>
                ))}
                {typeof result.score === "number" && (
                  <Typography variant="caption" color="text.secondary">
                    {t(K + "scoreHint")}
                  </Typography>
                )}
              </Stack>
            </Section>

            <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", md: "1fr 1fr" } }}>
              <Section title={t(K + "registration")}>
                {result.registration.found ? (
                  <>
                    <Row label={t(K + "age")} value={<>{ageText(result.registration.ageDays)} {result.registration.ageDays != null && result.registration.ageDays < 30 && <Chip size="small" color="error" label={t(K + "new")} sx={{ ml: 1 }} />}</>} />
                    <Row label={t(K + "registered")} value={result.registration.created} />
                    <Row label={t(K + "expires")} value={result.registration.expires} />
                    <Row label={t(K + "registrar")} value={result.registration.registrar} />
                  </>
                ) : (
                  <Typography variant="body2" color="text.secondary">{result.registration.error}</Typography>
                )}
                {result.authority && (
                  <Row
                    label={t(K + "dr")}
                    value={
                      <>
                        {`${result.authority.domainRating}/100`}{" "}
                        <Typography component="span" variant="caption" color="text.secondary">
                          (<AhrefsCredit />)
                        </Typography>
                      </>
                    }
                  />
                )}
                {result.finalRegistration && (
                  <Row
                    label={t(K + "destination")}
                    value={
                      <>
                        {t(K + "destAge", { domain: result.finalRegistration.domain, age: ageText(result.finalRegistration.ageDays) })}
                        {result.finalAuthority && (
                          <>
                            {t(K + "destDr", { dr: result.finalAuthority.domainRating })}
                            <Typography component="span" variant="caption" color="text.secondary">
                              (<AhrefsCredit />)
                            </Typography>
                          </>
                        )}
                      </>
                    }
                  />
                )}
              </Section>

              <Section title={t(K + "cert")}>
                {result.ssl.valid ? (
                  <>
                    <Row label={t(K + "status")} value={<Chip size="small" color="success" label={t(K + "valid")} />} />
                    <Row label={t(K + "issuer")} value={result.ssl.issuer} />
                    <Row label={t(K + "validFrom")} value={result.ssl.validFrom} />
                    <Row label={t(K + "validTo")} value={result.ssl.validTo} />
                  </>
                ) : (
                  <>
                    <Row label={t(K + "status")} value={<Chip size="small" color="error" label={t(K + "invalid")} />} />
                    <Typography variant="body2" color="text.secondary">{result.ssl.error}</Typography>
                  </>
                )}
              </Section>

              <Section title={t(K + "redirects")}>
                {result.redirects.hops.length ? (
                  <Stack spacing={0.5}>
                    {result.redirects.hops.map((h, i) => (
                      <Typography key={i} variant="body2" sx={{ wordBreak: "break-all" }}>
                        <Chip size="small" label={h.status} sx={{ mr: 1 }} color={h.status >= 400 ? "error" : h.status >= 300 ? "default" : "success"} />
                        {h.url}
                      </Typography>
                    ))}
                    {result.redirects.title && <Row label={t(K + "pageTitle")} value={result.redirects.title} />}
                  </Stack>
                ) : (
                  <Typography variant="body2" color="text.secondary">{result.redirects.error || t(K + "noResponse")}</Typography>
                )}
              </Section>

              <Section title={t(K + "dns")}>
                <Row label={t(K + "mx")} value={result.dns.mx?.length ? result.dns.mx.join(", ") : t(K + "none")} />
                <Row label="SPF" value={result.dns.spf ? t(K + "yes") : t(K + "no")} />
                <Row label="DMARC" value={result.dns.dmarc ? t(K + "yes") : t(K + "no")} />
                <Row label={t(K + "ips")} value={result.dns.a?.length ? result.dns.a.join(", ") : undefined} />
              </Section>
            </Box>

            <Typography variant="body2" color="text.secondary">
              {t(K + "nz1")}{" "} <Link href="/nz-scam-checker">{t(K + "nz2")}</Link>{t(K + "nz3")}{" "}
              <Link href="https://netsafe.org.nz/report" target="_blank" rel="noopener noreferrer">Netsafe</Link> {" "}{t(K + "nz5")}
            </Typography>
          </Stack>
        )}
      </Stack>
    </PageContainer>
  );
}
