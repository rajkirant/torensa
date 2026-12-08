import type { ReactNode } from "react";
import { Link as RouterLink } from "react-router-dom";
import Box from "@mui/material/Box";
import Link from "@mui/material/Link";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { alpha, useTheme } from "@mui/material/styles";
import ReportProblemOutlinedIcon from "@mui/icons-material/ReportProblemOutlined";

// Where to report a scam, shown on the Scam Trend Tracker and the Scam Message
// Detector. The contacts are fixed here, never generated, so they can't be
// made up. The NZ Scam Checker has the full step-by-step version for New
// Zealand.

function ExternalLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} target="_blank" rel="noopener noreferrer" underline="hover" fontWeight={600}>
      {children}
    </Link>
  );
}

function Row({ place, children }: { place: string; children: ReactNode }) {
  return (
    <Box>
      <Typography variant="body2" fontWeight={700} component="span">
        {place}:{" "}
      </Typography>
      <Typography variant="body2" component="span">
        {children}
      </Typography>
    </Box>
  );
}

const NEW_ZEALAND = (
  <>
    forward scam texts free to <strong>7726</strong>, report scam calls, social media and
    marketplace scams to <ExternalLink href="https://netsafe.org.nz/report/">Netsafe</ExternalLink>,
    and scam emails or fake websites to the{" "}
    <ExternalLink href="https://www.ncsc.govt.nz/report/business-and-individuals/">NCSC</ExternalLink>.
  </>
);

export default function ReportScamBox({ region }: { region: "nz" | "global" }) {
  const theme = useTheme();

  return (
    <Paper
      elevation={0}
      sx={{
        p: 2.5,
        borderRadius: "14px",
        border: `1px solid ${alpha(theme.palette.warning.main, 0.45)}`,
        bgcolor: alpha(theme.palette.warning.main, 0.06),
      }}
    >
      <Stack spacing={1.25}>
        <Stack direction="row" spacing={1} alignItems="center">
          <ReportProblemOutlinedIcon sx={{ color: theme.palette.warning.main }} />
          <Typography variant="subtitle1" fontWeight={800} component="h2">
            Got a scam? Report it
          </Typography>
        </Stack>
        <Typography variant="body2">
          Lost money or gave out bank details? Call your bank first, on the number on
          your card, then report it.
        </Typography>
        {region === "nz" ? (
          <Stack spacing={0.75}>
            <Typography variant="body2">
              In New Zealand, {NEW_ZEALAND} If you lost money, also report it to Police{" "}
              <ExternalLink href="https://www.police.govt.nz/use-105">online</ExternalLink> or on 105.
            </Typography>
            <Typography variant="body2">
              Not sure what you got?{" "}
              <Link component={RouterLink} to="/nz-scam-checker" underline="hover" fontWeight={600}>
                Check it with the NZ Scam Checker
              </Link>
              , which also tells you where to report that kind of scam.
            </Typography>
          </Stack>
        ) : (
          <Stack spacing={0.75}>
            <Row place="New Zealand">
              {NEW_ZEALAND}{" "}
              <Link component={RouterLink} to="/nz-scam-checker" underline="hover" fontWeight={600}>
                Step-by-step help
              </Link>
            </Row>
            <Row place="Australia">
              <ExternalLink href="https://www.scamwatch.gov.au/report-a-scam">Scamwatch</ExternalLink>,
              and{" "}
              <ExternalLink href="https://www.cyber.gov.au/report">ReportCyber</ExternalLink>{" "}
              if you lost money.
            </Row>
            <Row place="United Kingdom">
              forward scam texts to <strong>7726</strong> and report to{" "}
              <ExternalLink href="https://www.reportfraud.police.uk/">Report Fraud</ExternalLink> (Police
              Scotland on 101 in Scotland).
            </Row>
            <Row place="United States">
              <ExternalLink href="https://reportfraud.ftc.gov/">ReportFraud.ftc.gov</ExternalLink>, and the{" "}
              <ExternalLink href="https://www.ic3.gov/">FBI's IC3</ExternalLink> for online crime.
            </Row>
          </Stack>
        )}
      </Stack>
    </Paper>
  );
}
