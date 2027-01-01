import { useTranslation } from "react-i18next";
import i18n from "i18next";
import { countryName } from "../utils/localizedNames";
import { useMemo, useState } from "react";
import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import TextField from "@mui/material/TextField";
import Autocomplete from "@mui/material/Autocomplete";
import Alert from "@mui/material/Alert";
import Paper from "@mui/material/Paper";
import Link from "@mui/material/Link";
import Chip from "@mui/material/Chip";
import PageContainer from "../components/PageContainer";
import rules from "../data/transitRules.json";

const K = "tools.transitVisaChecker.";

type Source = { label: string; url: string };
type Hub = {
  id: string;
  label: string;
  airports: string;
  kind: "list" | "usa" | "canada" | "australia" | "newzealand" | "open";
  checked: string;
  sources: Source[];
  conditions?: string[];
  airsideVisa?: string[];
  visaName?: string;
  exemptions?: string[];
  landside?: string;
  vwp?: string[];
  visaFree?: string[];
  eta?: string[];
  etaConditional?: string[];
  twov?: string[];
  transitWaiver?: string[];
  visaWaiver?: string[];
  headline?: string;
  exceptions?: { codes: string[]; text: string };
};
type Country = { code: string; name: string };
type Status = "free" | "authorisation" | "conditional" | "visa";
type Result = { status: Status; headline: string; details: string[]; exemptions?: string[] };

const COUNTRIES = rules.countries as unknown as Country[];
const HUBS = rules.hubs as unknown as Hub[];
const nameOf = (code: string) =>
  countryName(code, COUNTRIES.find((c) => c.code === code)?.name ?? code);

/** Hub label with its country name in the page's language. */
const hubLabel = (label: string) => {
  const [country, ...rest] = label.split(" (");
  const code = COUNTRIES.find((c) => c.name === country)?.code;
  return code ? [countryName(code, country), ...rest].join(" (") : label;
};

const SEVERITY: Record<Status, "success" | "info" | "warning" | "error"> = {
  free: "success",
  authorisation: "info",
  conditional: "warning",
  visa: "error",
};

function evaluate(hub: Hub, nat: string): Result {
  switch (hub.kind) {
    case "list": {
      const needs = hub.airsideVisa?.includes(nat);
      return needs
        ? {
            status: "visa",
            headline: i18n.t(K + "needVisa", { nat: nameOf(nat), visa: hub.visaName }),
            details: [...(hub.conditions ?? []), hub.landside ?? ""].filter(Boolean),
            exemptions: hub.exemptions,
          }
        : {
            status: "free",
            headline: i18n.t(K + "airside"),
            details: [...(hub.conditions ?? []), hub.landside ?? ""].filter(Boolean),
          };
    }
    case "usa": {
      if (nat === "US") return { status: "free", headline: i18n.t(K + "usCitizen"), details: [] };
      if (hub.visaFree?.includes(nat))
        return { status: "free", headline: i18n.t(K + "usFree", { nat: nameOf(nat) }), details: hub.conditions ?? [] };
      if (hub.vwp?.includes(nat))
        return {
          status: "authorisation",
          headline: i18n.t(K + "esta"),
          details: [i18n.t(K + "estaHow"), ...(hub.conditions ?? [])],
        };
      return {
        status: "visa",
        headline: i18n.t(K + "usVisa"),
        details: hub.conditions ?? [],
      };
    }
    case "canada": {
      if (nat === "CA") return { status: "free", headline: i18n.t(K + "caCitizen"), details: [] };
      if (nat === "US")
        return { status: "free", headline: i18n.t(K + "caUs"), details: [i18n.t(K + "caUsPr")] };
      if (hub.eta?.includes(nat))
        return { status: "authorisation", headline: i18n.t(K + "caEta"), details: hub.conditions ?? [] };
      const details: string[] = [];
      let status: Status = "visa";
      if (hub.etaConditional?.includes(nat)) {
        status = "conditional";
        details.push(
          i18n.t(K + "caEtaMaybe"),
        );
      }
      if (hub.twov?.includes(nat)) {
        status = "conditional";
        details.push(
          i18n.t(K + "caTwov"),
        );
      }
      return {
        status,
        headline:
          status === "visa"
            ? i18n.t(K + "caVisa")
            : i18n.t(K + "caVisaMaybe"),
        details: [...details, ...(hub.conditions ?? [])],
      };
    }
    case "australia": {
      if (nat === "AU") return { status: "free", headline: i18n.t(K + "auCitizen"), details: [] };
      if (hub.twov?.includes(nat))
        return {
          status: "conditional",
          headline: i18n.t(K + "auFree"),
          details: [...(hub.conditions ?? []), i18n.t(K + "auLonger")],
        };
      return {
        status: "visa",
        headline: i18n.t(K + "auVisa"),
        details: hub.conditions ?? [],
      };
    }
    case "newzealand": {
      if (nat === "NZ") return { status: "free", headline: i18n.t(K + "nzCitizen"), details: [] };
      if (nat === "AU")
        return { status: "free", headline: i18n.t(K + "nzAu"), details: hub.conditions ?? [] };
      if (hub.visaWaiver?.includes(nat) || hub.transitWaiver?.includes(nat))
        return {
          status: "authorisation",
          headline: i18n.t(K + "nzEta"),
          details: hub.conditions ?? [],
        };
      return {
        status: "visa",
        headline: i18n.t(K + "nzVisa"),
        details: hub.conditions ?? [],
      };
    }
    case "open":
    default: {
      if (hub.exceptions?.codes.includes(nat))
        return {
          status: "conditional",
          headline: hub.headline ?? i18n.t(K + "openUsually"),
          details: [hub.exceptions.text, ...(hub.conditions ?? [])],
        };
      return { status: "free", headline: hub.headline ?? i18n.t(K + "openFree"), details: hub.conditions ?? [] };
    }
  }
}

export default function TransitVisaChecker() {
  const { t } = useTranslation();
  const [nationality, setNationality] = useState<Country | null>(null);
  const [hub, setHub] = useState<Hub | null>(null);

  const result = useMemo(() => (nationality && hub ? evaluate(hub, nationality.code) : null), [nationality, hub]);

  return (
    <PageContainer maxWidth={900}>
      <Stack spacing={2.5}>
        <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" } }}>
          <Autocomplete
            options={COUNTRIES}
            value={nationality}
            onChange={(_, v) => setNationality(v)}
            getOptionLabel={(o) => countryName(o.code, o.name)}
            isOptionEqualToValue={(a, b) => a.code === b.code}
            renderInput={(params) => <TextField {...params} label={t(K + "passport")} />}
          />
          <Autocomplete
            options={HUBS}
            value={hub}
            onChange={(_, v) => setHub(v)}
            getOptionLabel={(o) => hubLabel(o.label)}
            isOptionEqualToValue={(a, b) => a.id === b.id}
            renderOption={(props, o) => (
              <li {...props} key={o.id}>
                <Box>
                  <Typography>{hubLabel(o.label)}</Typography>
                  <Typography variant="caption" color="text.secondary">
                    {o.airports}
                  </Typography>
                </Box>
              </li>
            )}
            renderInput={(params) => <TextField {...params} label={t(K + "hub")} />}
          />
        </Box>

        {!result && (
          <Typography variant="body2" color="text.secondary">
            {t(K + "intro")}
          </Typography>
        )}

        {result && hub && (
          <Paper variant="outlined" sx={{ p: 2.5 }}>
            <Stack spacing={1.5}>
              <Alert severity={SEVERITY[result.status]} sx={{ fontSize: 16 }}>
                {result.headline}
              </Alert>

              {result.exemptions && result.exemptions.length > 0 && (
                <Box>
                  <Typography fontWeight={600}>{t(K + "exempt")}</Typography>
                  <Box component="ul" sx={{ mt: 0.5, mb: 0, pl: 3 }}>
                    {result.exemptions.map((e) => (
                      <li key={e}>
                        <Typography variant="body2">{e}</Typography>
                      </li>
                    ))}
                  </Box>
                </Box>
              )}

              {result.details.length > 0 && (
                <Box>
                  <Typography fontWeight={600}>{t(K + "goodToKnow")}</Typography>
                  <Box component="ul" sx={{ mt: 0.5, mb: 0, pl: 3 }}>
                    {result.details.map((d) => (
                      <li key={d}>
                        <Typography variant="body2">{d}</Typography>
                      </li>
                    ))}
                  </Box>
                </Box>
              )}

              <Box>
                <Typography fontWeight={600}>{t(K + "sources")}</Typography>
                <Box component="ul" sx={{ mt: 0.5, mb: 0, pl: 3 }}>
                  {hub.sources.map((s) => (
                    <li key={s.url}>
                      <Link href={s.url} target="_blank" rel="noopener noreferrer" variant="body2">
                        {s.label}
                      </Link>
                    </li>
                  ))}
                </Box>
              </Box>

              <Box sx={{ display: "flex", gap: 1, alignItems: "center", flexWrap: "wrap" }}>
                <Chip size="small" label={t(K + "checked", { date: hub.checked })} />
              </Box>
            </Stack>
          </Paper>
        )}

        <Alert severity="info" variant="outlined">
          {t(K + "disclaimer")}{" "}
          <Link href="https://www.iata.org/en/publications/timatic/" target="_blank" rel="noopener noreferrer">
            {t(K + "iata")}
          </Link>{" "}
          {t(K + "beforeFly")}
        </Alert>
      </Stack>
    </PageContainer>
  );
}
