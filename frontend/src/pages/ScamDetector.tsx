import { Link as RouterLink } from "react-router-dom";
import Link from "@mui/material/Link";
import ScamDetectorTool from "../components/tools/ScamDetectorTool";
import ReportScamBox from "../components/ReportScamBox";
import { useLanguage, withLanguagePrefix } from "../utils/language";

const EXAMPLES = [
  "This is Officer Davis. Your grandson has been arrested and we need immediate bail payment to release him.",
  "Hi, I'm calling to confirm my appointment for next Monday at 10 AM. Could you check if it's still on the calendar?",
  "Congratulations! You've won a luxury vacation. We just need a small processing fee to release your prize today.",
];

export default function ScamDetector() {
  const { language } = useLanguage();

  return (
    <ScamDetectorTool
      heading="Scam Message Detector"
      intro={
        <>
          Paste text — or click <strong>Record</strong> to speak the message and have it
          transcribed automatically. The tool returns a scam-likelihood score, the
          manipulation tactics it detected (urgency, authority, evasion, etc.), and a
          suggested response.
          {/* The NZ checker only exists in English. */}
          {language === "en" && (
            <>
              {" "}In New Zealand? Try the{" "}
              <Link component={RouterLink} to={withLanguagePrefix("/nz-scam-checker", language)}>
                NZ Scam Checker
              </Link>
              , which knows local scams and where to report them.
            </>
          )}
        </>
      }
      placeholder={
        'e.g. "This is Agent Thompson from the Federal Tax Agency. We\'ve identified a discrepancy that requires immediate payment to avoid legal action."'
      }
      examples={EXAMPLES}
      // The reporting box is written in English, like the NZ checker.
      renderExtra={language === "en" ? () => <ReportScamBox region="global" /> : undefined}
    />
  );
}
