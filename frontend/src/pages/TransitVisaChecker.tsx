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
const nameOf = (code: string) => COUNTRIES.find((c) => c.code === code)?.name ?? code;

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
            headline: `With a ${nameOf(nat)} passport you need a ${hub.visaName} to change planes here, even without leaving the airport.`,
            details: [...(hub.conditions ?? []), hub.landside ?? ""].filter(Boolean),
            exemptions: hub.exemptions,
          }
        : {
            status: "free",
            headline: `No transit visa needed if you stay airside (in the international transit area).`,
            details: [...(hub.conditions ?? []), hub.landside ?? ""].filter(Boolean),
          };
    }
    case "usa": {
      if (nat === "US") return { status: "free", headline: "US citizens don't need anything to connect in the US.", details: [] };
      if (hub.visaFree?.includes(nat))
        return { status: "free", headline: `With a ${nameOf(nat)} passport you generally don't need a visa to connect in the US.`, details: hub.conditions ?? [] };
      if (hub.vwp?.includes(nat))
        return {
          status: "authorisation",
          headline: "You need an approved ESTA (Visa Waiver Program), even just to change planes.",
          details: ["Apply on the official ESTA website and answer Yes to the question about transit.", ...(hub.conditions ?? [])],
        };
      return {
        status: "visa",
        headline: "You need a US visa to change planes in the US: a C-1 transit visa, or a valid B-1/B-2 visitor visa.",
        details: hub.conditions ?? [],
      };
    }
    case "canada": {
      if (nat === "CA") return { status: "free", headline: "Canadian citizens don't need anything to connect in Canada.", details: [] };
      if (nat === "US")
        return { status: "free", headline: "US citizens can transit Canada without a visa or eTA.", details: ["US permanent residents need an eTA when flying."] };
      if (hub.eta?.includes(nat))
        return { status: "authorisation", headline: "You need an eTA (electronic travel authorisation) to connect in Canada.", details: hub.conditions ?? [] };
      const details: string[] = [];
      let status: Status = "visa";
      if (hub.etaConditional?.includes(nat)) {
        status = "conditional";
        details.push(
          "You may be able to use an eTA instead of a visa if you've held a Canadian visa in the last 10 years or now hold a valid US non-immigrant visa, and you're flying.",
        );
      }
      if (hub.twov?.includes(nat)) {
        status = "conditional";
        details.push(
          "You may transit without a visa under the Transit Without Visa or China Transit Program if you're flying to or from the US, hold a valid US visa, and connect at an approved airport on an approved airline. Your airline checks this before boarding.",
        );
      }
      return {
        status,
        headline:
          status === "visa"
            ? "You need a Canadian transit visa to change planes in Canada (free, for 48 hours or less)."
            : "You normally need a Canadian transit visa, but you might qualify for an exception.",
        details: [...details, ...(hub.conditions ?? [])],
      };
    }
    case "australia": {
      if (nat === "AU") return { status: "free", headline: "Australian citizens don't need anything to connect in Australia.", details: [] };
      if (hub.twov?.includes(nat))
        return {
          status: "conditional",
          headline: "No visa needed if your onward flight leaves within 8 hours and you stay in the transit lounge.",
          details: [...(hub.conditions ?? []), "For longer layovers, or if you must clear immigration, you need a transit visa (subclass 771) or another visa."],
        };
      return {
        status: "visa",
        headline: "You need an Australian transit visa (subclass 771) or another Australian visa, even to change planes.",
        details: hub.conditions ?? [],
      };
    }
    case "newzealand": {
      if (nat === "NZ") return { status: "free", headline: "New Zealand citizens don't need anything to connect in Auckland.", details: [] };
      if (nat === "AU")
        return { status: "free", headline: "Australian citizens don't need a visa or NZeTA to transit New Zealand.", details: hub.conditions ?? [] };
      if (hub.visaWaiver?.includes(nat) || hub.transitWaiver?.includes(nat))
        return {
          status: "authorisation",
          headline: "No transit visa needed, but you must get an NZeTA before you fly.",
          details: hub.conditions ?? [],
        };
      return {
        status: "visa",
        headline: "You need a New Zealand transit visa to change planes in Auckland.",
        details: hub.conditions ?? [],
      };
    }
    case "open":
    default: {
      if (hub.exceptions?.codes.includes(nat))
        return {
          status: "conditional",
          headline: hub.headline ?? "Usually no visa if you stay in the transit area.",
          details: [hub.exceptions.text, ...(hub.conditions ?? [])],
        };
      return { status: "free", headline: hub.headline ?? "No visa needed if you stay in the transit area.", details: hub.conditions ?? [] };
    }
  }
}

export default function TransitVisaChecker() {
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
            getOptionLabel={(o) => o.name}
            isOptionEqualToValue={(a, b) => a.code === b.code}
            renderInput={(params) => <TextField {...params} label="Your passport (nationality)" />}
          />
          <Autocomplete
            options={HUBS}
            value={hub}
            onChange={(_, v) => setHub(v)}
            getOptionLabel={(o) => o.label}
            isOptionEqualToValue={(a, b) => a.id === b.id}
            renderOption={(props, o) => (
              <li {...props} key={o.id}>
                <Box>
                  <Typography>{o.label}</Typography>
                  <Typography variant="caption" color="text.secondary">
                    {o.airports}
                  </Typography>
                </Box>
              </li>
            )}
            renderInput={(params) => <TextField {...params} label="Where you change planes" />}
          />
        </Box>

        {!result && (
          <Typography variant="body2" color="text.secondary">
            Pick your passport and the country where you connect to see whether you need a transit visa. This covers
            connecting between international flights at the same airport, without leaving it.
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
                  <Typography fontWeight={600}>You don't need it if you hold:</Typography>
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
                  <Typography fontWeight={600}>Good to know</Typography>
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
                <Typography fontWeight={600}>Official sources</Typography>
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
                <Chip size="small" label={`Rules last checked ${hub.checked}`} />
              </Box>
            </Stack>
          </Paper>
        )}

        <Alert severity="info" variant="outlined">
          Rules change often and depend on your full itinerary. Separate tickets, changing airports or terminals, and
          collecting bags usually mean entering the country. Always confirm with your airline or the{" "}
          <Link href="https://www.iata.org/en/publications/timatic/" target="_blank" rel="noopener noreferrer">
            IATA Travel Centre
          </Link>{" "}
          before you fly.
        </Alert>
      </Stack>
    </PageContainer>
  );
}
