import { useState } from "react";
import { useTranslation } from "react-i18next";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import PageContainer from "../components/PageContainer";
import ToolStatusAlerts from "../components/alerts/ToolStatusAlerts";
import { TransparentButton } from "../components/buttons/TransparentButton";
import FlexWrapRow from "../components/layout/FlexWrapRow";
import useToolStatus from "../hooks/useToolStatus";

type ParseResult =
  | { ok: true; value: unknown }
  | {
      ok: false;
      message: string;
      line?: number;
      column?: number;
    };

function indexToLineColumn(input: string, index: number) {
  const safeIndex = Math.max(0, Math.min(index, input.length));
  let line = 1;
  let column = 1;

  for (let i = 0; i < safeIndex; i += 1) {
    if (input[i] === "\n") {
      line += 1;
      column = 1;
    } else {
      column += 1;
    }
  }

  return { line, column };
}

function parseJsonText(text: string): ParseResult {
  const source = text.replace(/\r\n/g, "\n");
  if (!source.trim()) {
    return {
      ok: false,
      message: "EMPTY",
      line: 1,
      column: 1,
    };
  }

  try {
    return { ok: true, value: JSON.parse(source) };
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "PARSE_FAILED";
    const positionMatch = message.match(/position\s+(\d+)/i);

    if (!positionMatch) {
      return { ok: false, message };
    }

    const position = Number(positionMatch[1]);
    if (!Number.isFinite(position)) {
      return { ok: false, message };
    }

    const { line, column } = indexToLineColumn(source, position);
    return { ok: false, message, line, column };
  }
}

const SAMPLE_JSON = JSON.stringify(
  {
    project: "torensa",
    tools: ["json-formatter", "json-validator", "json-minifier"],
    settings: {
      version: 1,
      active: true,
    },
  },
  null,
  2,
);

const K = "tools.jsonFormatter.";

export default function JsonFormatterDiff() {
  const { t } = useTranslation();
  const showParseError = (parsed: Extract<ParseResult, { ok: false }>) => {
    const message =
      parsed.message === "EMPTY"
        ? t(K + "empty")
        : parsed.message === "PARSE_FAILED"
          ? t(K + "parseFailed")
          : parsed.message;
    const location =
      parsed.line && parsed.column ? t(K + "location", { line: parsed.line, col: parsed.column }) : "";
    setError(`${message}${location}`);
  };
  const [jsonText, setJsonText] = useState("");
  const { error, success, info, setError, setSuccess, setInfo } =
    useToolStatus();

  const clearAlerts = () => {
    setError();
    setSuccess();
  };

  const handleValidate = () => {
    clearAlerts();
    const parsed = parseJsonText(jsonText);
    if (parsed.ok) {
      setSuccess(t(K + "valid"));
      return;
    }

    showParseError(parsed);
  };

  const handleFormat = () => {
    clearAlerts();
    const parsed = parseJsonText(jsonText);
    if (!parsed.ok) {
      showParseError(parsed);
      return;
    }

    setJsonText(JSON.stringify(parsed.value, null, 2));
    setSuccess(t(K + "formatted"));
  };

  const handleMinify = () => {
    clearAlerts();
    const parsed = parseJsonText(jsonText);
    if (!parsed.ok) {
      showParseError(parsed);
      return;
    }

    setJsonText(JSON.stringify(parsed.value));
    setSuccess(t(K + "minified"));
  };

  const handleCopy = async () => {
    clearAlerts();
    if (!jsonText.trim()) {
      setInfo(t(K + "editorEmpty"));
      return;
    }

    try {
      await navigator.clipboard.writeText(jsonText);
      setSuccess(t(K + "copied"));
    } catch {
      setError(t(K + "copyFailed"));
    }
  };

  const handleClear = () => {
    clearAlerts();
    setJsonText("");
  };

  const handleSample = () => {
    clearAlerts();
    setJsonText(SAMPLE_JSON);
    setSuccess(t(K + "sampleLoaded"));
  };

  return (
    <PageContainer maxWidth={960}>
      <Stack spacing={2}>
        <ToolStatusAlerts error={error} success={success} info={info} />

        <FlexWrapRow>
          <TransparentButton label={t(K + "validate")} onClick={handleValidate} />
          <TransparentButton label={t(K + "format")} onClick={handleFormat} />
          <TransparentButton label={t(K + "minify")} onClick={handleMinify} />
          <TransparentButton label={t(K + "loadSample")} onClick={handleSample} />
          <TransparentButton label={t(K + "copy")} onClick={handleCopy} />
          <TransparentButton label={t("tools.common.clear")} onClick={handleClear} />
        </FlexWrapRow>

        <TextField
          value={jsonText}
          onChange={(event) => setJsonText(event.target.value)}
          placeholder={t(K + "placeholder")}
          multiline
          fullWidth
          minRows={16}
          InputProps={{
            sx: {
              "& textarea": {
                fontFamily:
                  'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace',
                fontSize: 13,
                lineHeight: 1.6,
              },
            },
          }}
        />
      </Stack>
    </PageContainer>
  );
}
