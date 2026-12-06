import type { ReactNode } from "react";
import Box from "@mui/material/Box";
import Chip from "@mui/material/Chip";
import Link from "@mui/material/Link";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { alpha, useTheme } from "@mui/material/styles";
import ScamDetectorTool, {
  type ScamResult,
  type Verdict,
} from "../components/tools/ScamDetectorTool";

// New Zealand version of the Scam Message Detector. The analysis comes from the
// same endpoint with region "nz". Reporting contacts are fixed on this page and
// never come from the model, so they can't be made up.

const EXAMPLES = [
  "NZTA: Your vehicle has an unpaid toll of $4.80. Pay today to avoid a $160 fine: nzta-tollpay.info",
  "Hi Mum, I dropped my phone in the sink so this is my new number. Can you help me pay a bill today? I'll pay you back on Friday.",
  "This is the fraud team at your bank. We've stopped a suspicious payment. Read me the code we just texted you and we'll move your money to a safe account.",
  "Kia ora, a reminder of your dental appointment on Tuesday at 2:15pm. Reply YES to confirm or call the clinic to change it.",
];

function ExternalLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} target="_blank" rel="noopener noreferrer" underline="hover" fontWeight={600}>
      {children}
    </Link>
  );
}

function ContactLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} underline="hover" fontWeight={600}>
      {children}
    </Link>
  );
}

type StepId = "money" | "text" | "email" | "netsafe" | "identity";

const REPORT_STEPS: { id: StepId; title: string; body: ReactNode }[] = [
  {
    id: "money",
    title: "Paid money or shared bank details?",
    body: (
      <>
        Call your bank straight away on the number on your card or its official
        website. Then report it to Police{" "}
        <ExternalLink href="https://www.police.govt.nz/use-105">online</ExternalLink> or
        call <ContactLink href="tel:105">105</ContactLink>.
      </>
    ),
  },
  {
    id: "text",
    title: "Scam text",
    body: (
      <>
        Forward it free to <strong>7726</strong>, the Department of Internal Affairs
        spam service, then delete it.{" "}
        <ExternalLink href="https://www.dia.govt.nz/Digital-Safety-Report-TXT-Spam">
          How 7726 works
        </ExternalLink>
      </>
    ),
  },
  {
    id: "email",
    title: "Scam email or fake website",
    body: (
      <>
        Report it to the National Cyber Security Centre (NCSC) with its{" "}
        <ExternalLink href="https://www.ncsc.govt.nz/report/business-and-individuals/">
          online form
        </ExternalLink>
        .
      </>
    ),
  },
  {
    id: "netsafe",
    title: "Scam call, social media or marketplace scam",
    body: (
      <>
        Report it to Netsafe{" "}
        <ExternalLink href="https://netsafe.org.nz/report/">online</ExternalLink>, text{" "}
        <ContactLink href="sms:4282">4282</ContactLink> or call{" "}
        <ContactLink href="tel:0508638723">0508 638 723</ContactLink> (weekdays 9am to 5pm).
        If it happened on Trade Me or Facebook Marketplace, report the listing or
        profile there too.
      </>
    ),
  },
  {
    id: "identity",
    title: "Shared your ID?",
    body: (
      <>
        If you gave out your passport, driver licence or other ID details, contact
        IDCARE free on <ContactLink href="tel:0800121068">0800 121 068</ContactLink> or{" "}
        <ExternalLink href="https://www.idcare.org/">online</ExternalLink>.
      </>
    ),
  },
];

// Which reporting step fits the channel the model detected.
const CHANNEL_STEP: Record<string, StepId> = {
  text: "text",
  email: "email",
  call: "netsafe",
  social: "netsafe",
  marketplace: "netsafe",
};

const FLAGGED_VERDICTS = new Set<Verdict>(["suspicious", "likely_scam", "scam"]);

type OrgKind = "bank" | "org" | "other_bank" | "other_gov" | "family";

// Keys match NZ_ORGS in backend/api/views/scam_detector_views.py.
const NZ_ORGS: Record<string, { name: string; site?: string; kind: OrgKind }> = {
  ird: { name: "Inland Revenue (IRD)", site: "ird.govt.nz", kind: "org" },
  nzta: { name: "NZ Transport Agency (NZTA)", site: "nzta.govt.nz", kind: "org" },
  nz_post: { name: "NZ Post", site: "nzpost.co.nz", kind: "org" },
  nz_police: { name: "NZ Police", site: "police.govt.nz", kind: "org" },
  customs: { name: "NZ Customs", site: "customs.govt.nz", kind: "org" },
  immigration_nz: { name: "Immigration New Zealand", site: "immigration.govt.nz", kind: "org" },
  work_and_income: { name: "Work and Income", site: "workandincome.govt.nz", kind: "org" },
  anz: { name: "ANZ", site: "anz.co.nz", kind: "bank" },
  asb: { name: "ASB", site: "asb.co.nz", kind: "bank" },
  bnz: { name: "BNZ", site: "bnz.co.nz", kind: "bank" },
  westpac: { name: "Westpac", site: "westpac.co.nz", kind: "bank" },
  kiwibank: { name: "Kiwibank", site: "kiwibank.co.nz", kind: "bank" },
  other_bank: { name: "a bank", kind: "other_bank" },
  spark: { name: "Spark", site: "spark.co.nz", kind: "org" },
  one_nz: { name: "One NZ", site: "one.nz", kind: "org" },
  "2degrees": { name: "2degrees", site: "2degrees.nz", kind: "org" },
  trade_me: { name: "Trade Me", site: "trademe.co.nz", kind: "org" },
  netsafe: { name: "Netsafe", site: "netsafe.org.nz", kind: "org" },
  ncsc: { name: "the National Cyber Security Centre", site: "ncsc.govt.nz", kind: "org" },
  other_nz_government: { name: "a government agency", kind: "other_gov" },
  family_or_friend: { name: "family or a friend", kind: "family" },
};

function OrgCheck({ orgKey }: { orgKey: string }) {
  const org = NZ_ORGS[orgKey];
  if (!org) return null;

  const site = org.site ? (
    <ExternalLink href={`https://${org.site}`}>{org.site}</ExternalLink>
  ) : null;
  const noLinks = " Don't use any link or phone number in the message.";

  let advice: ReactNode;
  switch (org.kind) {
    case "bank":
      advice = (
        <>
          To check, call {org.name} on the number on your card or go to {site} yourself.
          {noLinks}
        </>
      );
      break;
    case "other_bank":
      advice = <>To check, call your bank on the number on your card.{noLinks}</>;
      break;
    case "other_gov":
      advice = (
        <>
          To check, go to the agency's website yourself. New Zealand government websites
          end in .govt.nz.{noLinks}
        </>
      );
      break;
    case "family":
      advice = (
        <>
          Before you send any money, call them on the number you already have for them,
          not the number the message came from.
        </>
      );
      break;
    default:
      advice = (
        <>
          To check, go to {site} yourself.{noLinks}
          {orgKey === "ird" && (
            <>
              {" "}You can also forward it to Inland Revenue at{" "}
              <ContactLink href="mailto:phishing@ird.govt.nz">phishing@ird.govt.nz</ContactLink>.
            </>
          )}
        </>
      );
  }

  return (
    <Box>
      <Typography variant="caption" color="text.secondary" fontWeight={700}>
        CHECK WITH THEM DIRECTLY
      </Typography>
      <Typography variant="body2" sx={{ mt: 0.5 }}>
        This message says it's from {org.name}. {advice}
      </Typography>
    </Box>
  );
}

function NzReportPanel({ result }: { result: ScamResult | null }) {
  const theme = useTheme();
  const flagged = Boolean(result && FLAGGED_VERDICTS.has(result.verdict));
  const activeStep = flagged ? CHANNEL_STEP[result?.channel ?? ""] : undefined;
  const orgKey = result?.impersonated_org ?? "none";

  return (
    <Paper
      elevation={2}
      sx={{
        p: 2.5,
        borderRadius: "14px",
        border: `1px solid ${alpha(theme.palette.divider, 0.6)}`,
      }}
    >
      <Stack spacing={2}>
        {orgKey !== "none" && <OrgCheck orgKey={orgKey} />}

        <Box>
          <Typography component="h2" variant="h6" fontWeight={800} sx={{ fontSize: "1.05rem" }}>
            Report it in New Zealand
          </Typography>
          <Typography variant="body2" color="text.secondary">
            Where to report a scam, and what to do if you've lost money.
          </Typography>
        </Box>

        <Box
          sx={{
            display: "grid",
            gap: 1.25,
            gridTemplateColumns: { xs: "1fr", md: "1fr 1fr" },
          }}
        >
          {REPORT_STEPS.map((step) => {
            const active = step.id === activeStep;
            const isMoney = step.id === "money";
            return (
              <Box
                key={step.id}
                sx={{
                  p: 1.5,
                  borderRadius: "10px",
                  gridColumn: isMoney ? { md: "1 / -1" } : undefined,
                  border: `1px solid ${
                    active ? theme.palette.primary.main : alpha(theme.palette.divider, 0.6)
                  }`,
                  borderLeft: isMoney ? `4px solid ${theme.palette.error.main}` : undefined,
                  background: active ? alpha(theme.palette.primary.main, 0.08) : "transparent",
                }}
              >
                <Stack
                  direction="row"
                  alignItems="center"
                  justifyContent="space-between"
                  gap={1}
                >
                  <Typography variant="body2" fontWeight={800}>
                    {step.title}
                  </Typography>
                  {active && (
                    <Chip
                      label="For this message"
                      size="small"
                      color="primary"
                      sx={{ fontWeight: 700 }}
                    />
                  )}
                </Stack>
                <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
                  {step.body}
                </Typography>
              </Box>
            );
          })}
        </Box>
      </Stack>
    </Paper>
  );
}

export default function NzScamChecker() {
  return (
    <ScamDetectorTool
      heading="Check a text, email or call"
      intro={
        <>
          Paste a text, email or social media message, or click <strong>Record</strong> to
          say what a caller told you. You get a scam score, the warning signs it found and
          where to report it in New Zealand.
        </>
      }
      placeholder='e.g. "NZ Post: Your parcel is on hold because the address is incomplete. Update it within 24 hours at nzpost-redelivery.info"'
      examples={EXAMPLES}
      region="nz"
      responseLabel="WHAT TO DO"
      renderExtra={(result) => <NzReportPanel result={result} />}
    />
  );
}
