import { useTranslation } from "react-i18next";
import { languageName } from "../utils/localizedNames";
import { useMemo, useState } from "react";
import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import TextField from "@mui/material/TextField";
import Autocomplete from "@mui/material/Autocomplete";
import IconButton from "@mui/material/IconButton";
import Tooltip from "@mui/material/Tooltip";
import Button from "@mui/material/Button";
import SwapHorizIcon from "@mui/icons-material/SwapHoriz";
import TranslateIcon from "@mui/icons-material/Translate";
import ContentCopyIcon from "@mui/icons-material/ContentCopy";
import PageContainer from "../components/PageContainer";
import ToolStatusAlerts from "../components/alerts/ToolStatusAlerts";
import { ActionButton } from "../components/buttons/ActionButton";
import { apiFetch } from "../utils/api";

const K = "tools.aiTranslator.";

const MAX_CHARS = 5000;

type Language = { code: string; label: string; indicOnly?: boolean };

// Languages the translator handles. Indian languages marked indicOnly can only
// be translated into, from English (they use the IndicTrans2 model).
const LANGUAGES: Language[] = [
  { code: "en", label: "English" },
  { code: "hi", label: "Hindi" },
  { code: "ml", label: "Malayalam" },
  { code: "ta", label: "Tamil" },
  { code: "te", label: "Telugu" },
  { code: "kn", label: "Kannada" },
  { code: "bn", label: "Bengali" },
  { code: "mr", label: "Marathi" },
  { code: "gu", label: "Gujarati" },
  { code: "pa", label: "Punjabi" },
  { code: "ur", label: "Urdu" },
  { code: "or", label: "Odia" },
  { code: "as", label: "Assamese", indicOnly: true },
  { code: "ne", label: "Nepali" },
  { code: "sa", label: "Sanskrit", indicOnly: true },
  { code: "kok", label: "Konkani", indicOnly: true },
  { code: "mai", label: "Maithili", indicOnly: true },
  { code: "bho", label: "Bhojpuri", indicOnly: true },
  { code: "es", label: "Spanish" },
  { code: "fr", label: "French" },
  { code: "de", label: "German" },
  { code: "nl", label: "Dutch" },
  { code: "ru", label: "Russian" },
  { code: "pt", label: "Portuguese" },
  { code: "it", label: "Italian" },
  { code: "ar", label: "Arabic" },
  { code: "zh", label: "Chinese" },
  { code: "ja", label: "Japanese" },
  { code: "ko", label: "Korean" },
  { code: "tr", label: "Turkish" },
  { code: "pl", label: "Polish" },
  { code: "uk", label: "Ukrainian" },
  { code: "vi", label: "Vietnamese" },
  { code: "th", label: "Thai" },
  { code: "id", label: "Indonesian" },
  { code: "ms", label: "Malay" },
  { code: "tl", label: "Filipino (Tagalog)" },
  { code: "fa", label: "Persian" },
  { code: "he", label: "Hebrew" },
  { code: "el", label: "Greek" },
  { code: "sv", label: "Swedish" },
  { code: "no", label: "Norwegian" },
  { code: "da", label: "Danish" },
  { code: "fi", label: "Finnish" },
  { code: "cs", label: "Czech" },
  { code: "ro", label: "Romanian" },
  { code: "hu", label: "Hungarian" },
  { code: "bg", label: "Bulgarian" },
  { code: "hr", label: "Croatian" },
  { code: "sr", label: "Serbian" },
  { code: "sk", label: "Slovak" },
  { code: "sl", label: "Slovenian" },
  { code: "lt", label: "Lithuanian" },
  { code: "lv", label: "Latvian" },
  { code: "et", label: "Estonian" },
  { code: "sw", label: "Swahili" },
  { code: "af", label: "Afrikaans" },
  { code: "am", label: "Amharic" },
  { code: "si", label: "Sinhala" },
  { code: "my", label: "Burmese" },
  { code: "km", label: "Khmer" },
  { code: "lo", label: "Lao" },
  { code: "ka", label: "Georgian" },
  { code: "hy", label: "Armenian" },
  { code: "az", label: "Azerbaijani" },
  { code: "kk", label: "Kazakh" },
  { code: "uz", label: "Uzbek" },
  { code: "mn", label: "Mongolian" },
  { code: "ps", label: "Pashto" },
  { code: "ga", label: "Irish" },
  { code: "cy", label: "Welsh" },
  { code: "is", label: "Icelandic" },
  { code: "sq", label: "Albanian" },
  { code: "mk", label: "Macedonian" },
  { code: "be", label: "Belarusian" },
  { code: "ca", label: "Catalan" },
  { code: "gl", label: "Galician" },
  { code: "ha", label: "Hausa" },
  { code: "yo", label: "Yoruba" },
  { code: "ig", label: "Igbo" },
  { code: "zu", label: "Zulu" },
  { code: "xh", label: "Xhosa" },
  { code: "so", label: "Somali" },
];

const byCode = (code: string) => LANGUAGES.find((l) => l.code === code) ?? LANGUAGES[0];

export default function AiTranslator() {
  const { t } = useTranslation();
  const [text, setText] = useState("");
  const [source, setSource] = useState("en");
  const [target, setTarget] = useState("ml");
  const [translation, setTranslation] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);

  const sourceOptions = useMemo(() => LANGUAGES.filter((l) => !l.indicOnly), []);
  const targetOptions = useMemo(
    () => (source === "en" ? LANGUAGES : LANGUAGES.filter((l) => !l.indicOnly)),
    [source],
  );

  const canSwap = !byCode(target).indicOnly;

  const swap = () => {
    if (!canSwap) return;
    setSource(target);
    setTarget(source);
    if (translation) {
      setText(translation);
      setTranslation(text);
    }
  };

  const changeSource = (code: string) => {
    setSource(code);
    if (code !== "en" && byCode(target).indicOnly) setTarget("en");
  };

  const runTranslate = async () => {
    const trimmed = text.trim();
    if (!trimmed) return;
    setLoading(true);
    setError("");
    setCopied(false);
    try {
      const response = await apiFetch("/ai/translate/", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: trimmed, source, target }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(data.error || t(K + "errFailed"));
        return;
      }
      setTranslation(data.translation || "");
    } catch {
      setError(t(K + "errNetwork"));
    } finally {
      setLoading(false);
    }
  };

  const languagePicker = (
    label: string,
    value: string,
    options: Language[],
    onChange: (code: string) => void,
  ) => (
    <Autocomplete
      size="small"
      options={options}
      value={byCode(value)}
      onChange={(_, option) => option && onChange(option.code)}
      getOptionLabel={(o) => languageName(o.code, o.label)}
      isOptionEqualToValue={(a, b) => a.code === b.code}
      disableClearable
      sx={{ flex: 1, minWidth: 180 }}
      renderInput={(params) => <TextField {...params} label={label} />}
    />
  );

  return (
    <PageContainer maxWidth={1000}>
      <Stack spacing={2}>
        <ToolStatusAlerts error={error} />

        <Box sx={{ display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap" }}>
          {languagePicker(t(K + "from"), source, sourceOptions, changeSource)}
          <Tooltip title={canSwap ? t(K + "swap") : t(K + "onlyEnglish")}>
            <span>
              <IconButton onClick={swap} disabled={!canSwap}>
                <SwapHorizIcon />
              </IconButton>
            </span>
          </Tooltip>
          {languagePicker(t(K + "to"), target, targetOptions, setTarget)}
        </Box>

        <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", md: "1fr 1fr" } }}>
          <TextField
            label={t(K + "textIn", { label: languageName(source, byCode(source).label) })}
            value={text}
            onChange={(e) => setText(e.target.value.slice(0, MAX_CHARS))}
            multiline
            minRows={8}
            fullWidth
            helperText={`${text.length} / ${MAX_CHARS}`}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) runTranslate();
            }}
          />
          <TextField
            label={t(K + "translation", { label: languageName(target, byCode(target).label) })}
            value={translation}
            multiline
            minRows={8}
            fullWidth
            slotProps={{ input: { readOnly: true } }}
            helperText=" "
          />
        </Box>

        <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap", alignItems: "center" }}>
          <ActionButton onClick={runTranslate} loading={loading} disabled={!text.trim()} startIcon={<TranslateIcon />}>
            {t(K + "translate")}
          </ActionButton>
          {translation && (
            <Button
              startIcon={<ContentCopyIcon />}
              sx={{ textTransform: "none" }}
              onClick={() => {
                navigator.clipboard?.writeText(translation);
                setCopied(true);
              }}
            >
              {copied ? t(K + "copied") : t(K + "copy")}
            </Button>
          )}
          <Typography variant="caption" color="text.secondary">
            {t(K + "hint")}
          </Typography>
        </Box>
      </Stack>
    </PageContainer>
  );
}
