import { useTranslation } from "react-i18next";
import i18n from "i18next";
import { useState } from "react";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import CircularProgress from "@mui/material/CircularProgress";
import MenuItem from "@mui/material/MenuItem";
import ErrorOutlineRoundedIcon from "@mui/icons-material/ErrorOutlineRounded";
import AutoAwesomeRoundedIcon from "@mui/icons-material/AutoAwesomeRounded";
import PageContainer from "../components/PageContainer";
import ToolStatusAlerts from "../components/alerts/ToolStatusAlerts";
import { TransparentButton } from "../components/buttons/TransparentButton";
import FlexWrapRow from "../components/layout/FlexWrapRow";
import { apiFetch } from "../utils/api";

const K = "tools.cronExpressionBuilder.";

type FieldKey =
  | "second"
  | "minute"
  | "hour"
  | "dayOfMonth"
  | "month"
  | "dayOfWeek";

type FieldConfig = {
  key: FieldKey;
  label: string;
  min: number;
  max: number;
  unitSingular: string;
  unitPlural: string;
  displayName?: (value: number) => string;
};

type ParsedField = {
  values: Set<number>;
  isWildcard: boolean;
};

type ParsedCron = {
  second: ParsedField;
  minute: ParsedField;
  hour: ParsedField;
  dayOfMonth: ParsedField;
  month: ParsedField;
  dayOfWeek: ParsedField;
  hasSeconds: boolean;
  raw: Record<FieldKey, string>;
};

type ValidationResult =
  | { ok: true; parsed: ParsedCron; summary: string; nextRuns: Date[] }
  | { ok: false; error: string };

/** Short month name (1 = January) in the page's language. */
const monthName = (month: number) =>
  new Date(2024, month - 1, 1)
    .toLocaleDateString(i18n.language, { month: "short" })
    .replace(/\.$/, "");

/** Short weekday name (0 = Sunday) in the page's language. */
const weekdayName = (day: number) =>
  new Date(2024, 8, 1 + day).toLocaleDateString(i18n.language, {
    weekday: "short",
  });

const SECOND_FIELD_CONFIG: FieldConfig = {
  key: "second",
  get label() {
      return i18n.t(K + "second");
    },
  min: 0,
  max: 59,
  unitSingular: "second",
  get unitPlural() {
      return i18n.t(K + "seconds");
    },
};

const FIELD_CONFIGS: FieldConfig[] = [
  {
    key: "minute",
    get label() {
      return i18n.t(K + "minute");
    },
    min: 0,
    max: 59,
    unitSingular: "minute",
    get unitPlural() {
      return i18n.t(K + "minutes");
    },
  },
  {
    key: "hour",
    get label() {
      return i18n.t(K + "hour");
    },
    min: 0,
    max: 23,
    unitSingular: "hour",
    get unitPlural() {
      return i18n.t(K + "hours");
    },
  },
  {
    key: "dayOfMonth",
    get label() {
      return i18n.t(K + "dayOfMonth");
    },
    min: 1,
    max: 31,
    unitSingular: "day",
    get unitPlural() {
      return i18n.t(K + "days");
    },
  },
  {
    key: "month",
    get label() {
      return i18n.t(K + "month");
    },
    min: 1,
    max: 12,
    unitSingular: "month",
    get unitPlural() {
      return i18n.t(K + "months");
    },
    displayName: (value) => monthName(value),
  },
  {
    key: "dayOfWeek",
    get label() {
      return i18n.t(K + "dayOfWeek");
    },
    min: 0,
    max: 6,
    unitSingular: "weekday",
    get unitPlural() {
      return i18n.t(K + "weekdays");
    },
    displayName: (value) => weekdayName(value),
  },
];

const PREVIEW_OPTIONS: Intl.DateTimeFormatOptions = {
  weekday: "short",
  month: "short",
  day: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
  timeZoneName: "short",
};

const formatPreview = (date: Date, withSeconds: boolean) =>
  new Intl.DateTimeFormat(i18n.language === "en" ? undefined : i18n.language, {
    ...PREVIEW_OPTIONS,
    ...(withSeconds ? { second: "2-digit" } : {}),
  }).format(date);

function normalizeDayOfWeekValue(value: number): number {
  return value === 7 ? 0 : value;
}

function parseExpressionParts(expression: string): string[] {
  return expression.trim().split(/\s+/).filter(Boolean);
}

function parseFieldSegment(
  segment: string,
  config: FieldConfig,
  fieldLabel: string,
): number[] {
  const wildcardStepMatch = segment.match(/^\*\/(\d+)$/);
  if (wildcardStepMatch) {
    const step = Number(wildcardStepMatch[1]);
    if (!Number.isInteger(step) || step <= 0) {
      throw new Error(i18n.t(K + "errStep", { field: fieldLabel }));
    }

    const values: number[] = [];
    for (let value = config.min; value <= config.max; value += step) {
      values.push(value);
    }
    return values;
  }

  const numberMatch = segment.match(/^(\d+)$/);
  if (numberMatch) {
    const rawValue = Number(numberMatch[1]);
    const maxRange =
      config.key === "dayOfWeek" ? "0-7" : `${config.min}-${config.max}`;
    if (
      !Number.isInteger(rawValue) ||
      rawValue < config.min ||
      rawValue > (config.key === "dayOfWeek" ? 7 : config.max)
    ) {
      throw new Error(
        i18n.t(K + "errValue", { field: fieldLabel, segment, maxRange }),
      );
    }

    const value =
      config.key === "dayOfWeek" ? normalizeDayOfWeekValue(rawValue) : rawValue;
    if (!Number.isInteger(value) || value < config.min || value > config.max) {
      const maxRange =
        config.key === "dayOfWeek" ? "0-7" : `${config.min}-${config.max}`;
      throw new Error(
        i18n.t(K + "errValue", { field: fieldLabel, segment, maxRange }),
      );
    }
    return [value];
  }

  const rangeMatch = segment.match(/^(\d+)-(\d+)(?:\/(\d+))?$/);
  if (rangeMatch) {
    const startRaw = Number(rangeMatch[1]);
    const endRaw = Number(rangeMatch[2]);
    const step = rangeMatch[3] ? Number(rangeMatch[3]) : 1;
    const maxBound = config.key === "dayOfWeek" ? 7 : config.max;
    const maxRange =
      config.key === "dayOfWeek" ? "0-7" : `${config.min}-${config.max}`;

    if (!Number.isInteger(step) || step <= 0) {
      throw new Error(i18n.t(K + "errStep", { field: fieldLabel }));
    }
    if (
      !Number.isInteger(startRaw) ||
      !Number.isInteger(endRaw) ||
      startRaw < config.min ||
      startRaw > maxBound ||
      endRaw < config.min ||
      endRaw > maxBound
    ) {
      throw new Error(
        i18n.t(K + "errRange", { field: fieldLabel, segment, maxRange }),
      );
    }
    if (startRaw > endRaw) {
      throw new Error(i18n.t(K + "errOrder", { field: fieldLabel }));
    }

    const values: number[] = [];
    for (let rawValue = startRaw; rawValue <= endRaw; rawValue += step) {
      const value =
        config.key === "dayOfWeek"
          ? normalizeDayOfWeekValue(rawValue)
          : rawValue;
      values.push(value);
    }
    return values;
  }

  throw new Error(
    i18n.t(K + "errToken", { field: fieldLabel, segment }),
  );
}

function parseField(text: string, config: FieldConfig): ParsedField {
  const valueText = text.trim();
  if (!valueText) {
    throw new Error(i18n.t(K + "errEmpty", { label: config.label }));
  }

  if (valueText === "*") {
    const values = new Set<number>();
    for (let value = config.min; value <= config.max; value += 1) {
      values.add(value);
    }
    return { values, isWildcard: true };
  }

  const values = new Set<number>();
  const segments = valueText.split(",").map((segment) => segment.trim());
  for (const segment of segments) {
    if (!segment) {
      throw new Error(i18n.t(K + "errSegment", { label: config.label }));
    }
    const parsedValues = parseFieldSegment(segment, config, config.label);
    parsedValues.forEach((entry) => values.add(entry));
  }

  if (values.size === 0) {
    throw new Error(i18n.t(K + "errNoValues", { label: config.label }));
  }

  return { values, isWildcard: false };
}

function formatValue(config: FieldConfig, value: number): string {
  return config.displayName ? config.displayName(value) : String(value);
}

/** Field name inside a sentence; German nouns keep their capital. */
function inlineLabel(config: FieldConfig): string {
  return i18n.language === "de" ? config.label : config.label.toLowerCase();
}

function toOrdinal(value: number): string {
  if (i18n.language === "de") return `${value}.`;
  if (i18n.language === "nl") return `${value}e`;
  if (i18n.language === "es") return String(value);
  if (i18n.language === "ru") return `${value}-й`;
  const mod100 = value % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${value}th`;
  const mod10 = value % 10;
  if (mod10 === 1) return `${value}st`;
  if (mod10 === 2) return `${value}nd`;
  if (mod10 === 3) return `${value}rd`;
  return `${value}th`;
}

function describeField(config: FieldConfig, parsed: ParsedField): string {
  const values = Array.from(parsed.values).sort((a, b) => a - b);
  const fullCount = config.max - config.min + 1;

  if (values.length === fullCount) {
    return i18n.t(K + "everyUnit", { unit: config.unitPlural });
  }

  if (values.length === 1) {
    return `${inlineLabel(config)} ${formatValue(config, values[0])}`;
  }

  let uniformStep = true;
  const step = values[1] - values[0];
  for (let index = 2; index < values.length; index += 1) {
    if (values[index] - values[index - 1] !== step) {
      uniformStep = false;
      break;
    }
  }

  if (
    uniformStep &&
    step > 0 &&
    values[0] === config.min &&
    values.length > 2
  ) {
    return i18n.t(K + "everyStep", { step, unit: config.unitPlural });
  }

  const listed = values.map((value) => formatValue(config, value)).join(", ");
  return i18n.t(K + "inList", { field: inlineLabel(config), listed });
}

function describeTime(
  second: ParsedField,
  minute: ParsedField,
  hour: ParsedField,
  hasSeconds: boolean,
): string {
  const seconds = Array.from(second.values).sort((a, b) => a - b);
  const minutes = Array.from(minute.values).sort((a, b) => a - b);
  const hours = Array.from(hour.values).sort((a, b) => a - b);
  const allMinutes = minutes.length === 60;
  const allHours = hours.length === 24;

  if (allMinutes && allHours) {
    if (!hasSeconds) return i18n.t(K + "everyMinute");
    if (seconds.length === 60) return i18n.t(K + "everySecond");
    if (seconds.length === 1) return i18n.t(K + "atSecondEveryMinute", { s: seconds[0] });
    return i18n.t(K + "secondOfMinute", { second: describeField(SECOND_FIELD_CONFIG, second) });
  }
  if (allHours && minutes.length === 1) {
    return i18n.t(K + "atMinuteEveryHour", { m: minutes[0] });
  }
  if (allMinutes && hours.length === 1) {
    return i18n.t(K + "everyMinuteDuring", { h: String(hours[0]).padStart(2, "0") });
  }
  if (minutes.length === 1 && hours.length === 1) {
    const baseTime = `${String(hours[0]).padStart(2, "0")}:${String(minutes[0]).padStart(2, "0")}`;
    if (!hasSeconds) return i18n.t(K + "at", { time: baseTime });
    if (seconds.length === 1) {
      return i18n.t(K + "atSec", { time: baseTime, s: String(seconds[0]).padStart(2, "0") });
    }
    return i18n.t(K + "secondAt", { second: describeField(SECOND_FIELD_CONFIG, second), time: baseTime });
  }
  const minuteHourDescription = allHours
    ? describeField(FIELD_CONFIGS[0], minute)
    : allMinutes
      ? describeField(FIELD_CONFIGS[1], hour)
      : i18n.t(K + "minuteAndHour", { minute: describeField(FIELD_CONFIGS[0], minute), hour: describeField(FIELD_CONFIGS[1], hour) });
  if (!hasSeconds) return minuteHourDescription;
  if (seconds.length === 1) {
    return i18n.t(K + "atSecondThen", { s: seconds[0], rest: minuteHourDescription });
  }
  return `${describeField(SECOND_FIELD_CONFIG, second)}, ${minuteHourDescription}`;
}

function describeDayOfMonth(parsed: ParsedField): string {
  const values = Array.from(parsed.values).sort((a, b) => a - b);
  if (values.length === 31) return i18n.t(K + "everyDayOfMonth");
  if (values.length === 1)
    return i18n.t(K + "onDay", { day: toOrdinal(values[0]) });
  if (values.length > 1 && values[0] === 1) {
    const step = values[1] - values[0];
    const isStep =
      values.length > 2 &&
      values.every(
        (value, index) => index === 0 || value - values[index - 1] === step,
      );
    if (isStep && step > 1) return i18n.t(K + "everyNthDay", { step: toOrdinal(step) });
  }
  return i18n.t(K + "onDays", { days: values.join(", ") });
}

function describeMonth(parsed: ParsedField): string {
  const values = Array.from(parsed.values).sort((a, b) => a - b);
  if (values.length === 12) return i18n.t(K + "everyMonth");
  if (values.length === 1) return i18n.t(K + "inMonth", { month: monthName(values[0]) });
  return i18n.t(K + "inMonths", { months: values.map((month) => monthName(month)).join(", ") });
}

function describeDayOfWeek(parsed: ParsedField): string {
  const values = Array.from(parsed.values).sort((a, b) => a - b);
  if (values.length === 7) return i18n.t(K + "everyDayOfWeek");
  if (values.length === 5 && values.join(",") === "1,2,3,4,5")
    return i18n.t(K + "onWeekdays");
  if (values.length === 2 && values.join(",") === "0,6") return i18n.t(K + "onWeekends");
  if (values.length === 1) return i18n.t(K + "onWeekday", { day: weekdayName(values[0]) });
  return i18n.t(K + "onWeekdayList", { days: values.map((day) => weekdayName(day)).join(", ") });
}

function buildSentenceSummary(parsed: ParsedCron): string {
  const timePart = describeTime(
    parsed.second,
    parsed.minute,
    parsed.hour,
    parsed.hasSeconds,
  );
  const dayOfMonthPart = describeDayOfMonth(parsed.dayOfMonth);
  const monthPart = describeMonth(parsed.month);
  const dayOfWeekPart = describeDayOfWeek(parsed.dayOfWeek);

  const domWildcard = parsed.dayOfMonth.isWildcard;
  const dowWildcard = parsed.dayOfWeek.isWildcard;
  const monWildcard = parsed.month.isWildcard;
  const monthSuffix = monWildcard ? "" : `, ${monthPart}`;

  if (domWildcard && dowWildcard) {
    return i18n.t(K + "runs1", { time: timePart, month: monthSuffix });
  }
  if (!domWildcard && dowWildcard) {
    return i18n.t(K + "runs2", { time: timePart, day: dayOfMonthPart, month: monthSuffix });
  }
  if (domWildcard && !dowWildcard) {
    return i18n.t(K + "runs3", { time: timePart, day: dayOfWeekPart, month: monthSuffix });
  }
  return i18n.t(K + "runs4", { time: timePart, day: dayOfMonthPart, weekday: dayOfWeekPart, month: monthSuffix });
}

function matchesCronWithoutSecond(date: Date, cron: ParsedCron): boolean {
  const minute = date.getMinutes();
  const hour = date.getHours();
  const dayOfMonth = date.getDate();
  const month = date.getMonth() + 1;
  const dayOfWeek = date.getDay();

  const minuteMatch = cron.minute.values.has(minute);
  const hourMatch = cron.hour.values.has(hour);
  const monthMatch = cron.month.values.has(month);
  if (!minuteMatch || !hourMatch || !monthMatch) return false;

  const domMatch = cron.dayOfMonth.values.has(dayOfMonth);
  const dowMatch = cron.dayOfWeek.values.has(dayOfWeek);

  const domWildcard = cron.dayOfMonth.isWildcard;
  const dowWildcard = cron.dayOfWeek.isWildcard;

  if (domWildcard && dowWildcard) return true;
  if (domWildcard) return dowMatch;
  if (dowWildcard) return domMatch;
  return domMatch || dowMatch;
}

function computeNextRuns(cron: ParsedCron, count = 5): Date[] {
  const nextRuns: Date[] = [];

  if (!cron.hasSeconds) {
    const cursor = new Date();
    cursor.setSeconds(0, 0);
    cursor.setMinutes(cursor.getMinutes() + 1);

    // 3 years search cap (minute resolution).
    const maxIterations = 1_576_800;
    let checked = 0;
    while (nextRuns.length < count && checked < maxIterations) {
      if (matchesCronWithoutSecond(cursor, cron)) {
        nextRuns.push(new Date(cursor));
      }
      cursor.setMinutes(cursor.getMinutes() + 1);
      checked += 1;
    }

    return nextRuns;
  }

  const secondValues = Array.from(cron.second.values).sort((a, b) => a - b);
  const startTime = new Date();
  startTime.setMilliseconds(0);
  startTime.setSeconds(startTime.getSeconds() + 1);

  const cursor = new Date(startTime);

  // 3 years search cap (minute resolution with second expansion).
  const maxIterations = 1_576_800;
  let checked = 0;
  while (nextRuns.length < count && checked < maxIterations) {
    if (matchesCronWithoutSecond(cursor, cron)) {
      for (const second of secondValues) {
        const candidate = new Date(cursor);
        candidate.setSeconds(second, 0);
        if (candidate < startTime) continue;
        nextRuns.push(candidate);
        if (nextRuns.length >= count) break;
      }
    }

    cursor.setSeconds(0, 0);
    cursor.setMinutes(cursor.getMinutes() + 1);
    checked += 1;
  }

  return nextRuns;
}

function validateCron(expression: string): ValidationResult {
  const parts = parseExpressionParts(expression);
  if (parts.length !== 5 && parts.length !== 6) {
    return {
      ok: false,
      error: i18n.t(K + "errFields", { n: parts.length }),
    };
  }

  const hasSeconds = parts.length === 6;

  try {
    const secondRaw = hasSeconds ? parts[0] : "0";
    const minuteIndex = hasSeconds ? 1 : 0;

    const parsed: ParsedCron = {
      second: parseField(secondRaw, SECOND_FIELD_CONFIG),
      minute: parseField(parts[minuteIndex], FIELD_CONFIGS[0]),
      hour: parseField(parts[minuteIndex + 1], FIELD_CONFIGS[1]),
      dayOfMonth: parseField(parts[minuteIndex + 2], FIELD_CONFIGS[2]),
      month: parseField(parts[minuteIndex + 3], FIELD_CONFIGS[3]),
      dayOfWeek: parseField(parts[minuteIndex + 4], FIELD_CONFIGS[4]),
      hasSeconds,
      raw: {
        second: secondRaw,
        minute: parts[minuteIndex],
        hour: parts[minuteIndex + 1],
        dayOfMonth: parts[minuteIndex + 2],
        month: parts[minuteIndex + 3],
        dayOfWeek: parts[minuteIndex + 4],
      },
    };

    const summary = buildSentenceSummary(parsed);

    const nextRuns = computeNextRuns(parsed);
    return { ok: true, parsed, summary, nextRuns };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error ? error.message : i18n.t(K + "errInvalid"),
    };
  }
}

export default function CronExpressionBuilder() {
  const { t } = useTranslation();
  const [expression, setExpression] = useState("*/5 * * * *");
  const [statusMessage, setStatusMessage] = useState<{
    info?: string;
    success?: string;
    error?: string;
  }>({ info: t(K + "intro") });
  const [explanation, setExplanation] = useState("");
  const [previewRuns, setPreviewRuns] = useState<Date[]>([]);
  const [previewIncludesSeconds, setPreviewIncludesSeconds] = useState(false);

  const [aiPrompt, setAiPrompt] = useState("");
  const [aiFields, setAiFields] = useState<5 | 6>(5);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState("");

  const runValidation = () => validateCron(expression);

  const handleGenerateFromAI = async () => {
    const trimmed = aiPrompt.trim();
    if (!trimmed) return;

    setAiLoading(true);
    setAiError("");

    try {
      const response = await apiFetch("/ai/cron-ai/", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: trimmed, fields: aiFields }),
      });
      const data = await response.json();

      if (!response.ok) {
        setAiError(data.error || t(K + "errGenerate"));
        return;
      }

      const generated = (data.expression || "").trim();
      if (!generated) {
        setAiError(t(K + "errAiEmpty"));
        return;
      }

      setExpression(generated);
      setExplanation("");
      setPreviewRuns([]);
      setPreviewIncludesSeconds(false);
      setStatusMessage({ success: t(K + "generated") });
    } catch {
      setAiError(t(K + "errNetwork"));
    } finally {
      setAiLoading(false);
    }
  };

  const handleValidate = () => {
    const result = runValidation();
    setExplanation("");
    setPreviewRuns([]);
    setPreviewIncludesSeconds(false);
    if (!result.ok) {
      setStatusMessage({ error: result.error });
      return;
    }
    setStatusMessage({ success: t(K + "valid") });
  };

  const handleExplain = () => {
    const result = runValidation();
    setPreviewRuns([]);
    setPreviewIncludesSeconds(false);
    if (!result.ok) {
      setExplanation("");
      setStatusMessage({ error: result.error });
      return;
    }
    setExplanation(result.summary);
    setStatusMessage({ success: t(K + "explained") });
  };

  const handlePreview = () => {
    const result = runValidation();
    setExplanation("");
    if (!result.ok) {
      setPreviewRuns([]);
      setPreviewIncludesSeconds(false);
      setStatusMessage({ error: result.error });
      return;
    }
    setPreviewRuns(result.nextRuns);
    setPreviewIncludesSeconds(result.parsed.hasSeconds);
    setStatusMessage({ success: t(K + "previewed") });
  };

  return (
    <PageContainer maxWidth={980}>
      <Stack spacing={2}>
        <Stack
          spacing={1.5}
          sx={{
            p: 2,
            borderRadius: 2,
            border: "1px solid",
            borderColor: "divider",
          }}
        >
          <Typography
            variant="subtitle2"
            sx={{
              fontWeight: 700,
              display: "flex",
              alignItems: "center",
              gap: 0.5,
            }}
          >
            <AutoAwesomeRoundedIcon fontSize="small" />
            {t(K + "aiTitle")}
          </Typography>
          <Typography variant="body2" color="text.secondary">
            {t(K + "aiIntro")}
          </Typography>
          <TextField
            label={t(K + "aiLabel")}
            value={aiPrompt}
            onChange={(event) => {
              setAiPrompt(event.target.value);
              setAiError("");
            }}
            placeholder={t(K + "aiPlaceholder")}
            fullWidth
            multiline
            minRows={1}
            maxRows={3}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                handleGenerateFromAI();
              }
            }}
          />
          <TextField
            select
            label={t(K + "cronFormat")}
            value={aiFields}
            onChange={(event) =>
              setAiFields(Number(event.target.value) as 5 | 6)
            }
            sx={{ minWidth: 220 }}
          >
            <MenuItem value={5}>{t(K + "fields5")}</MenuItem>
            <MenuItem value={6}>{t(K + "fields6")}</MenuItem>
          </TextField>
          {aiError && (
            <Typography variant="body2" color="error">
              {aiError}
            </Typography>
          )}
          <FlexWrapRow>
            <TransparentButton
              label={aiLoading ? t(K + "generating") : t(K + "generate")}
              onClick={handleGenerateFromAI}
              disabled={aiLoading || !aiPrompt.trim()}
              startIcon={
                aiLoading ? (
                  <CircularProgress size={16} color="inherit" />
                ) : undefined
              }
            />
          </FlexWrapRow>
        </Stack>

        <ToolStatusAlerts
          error={statusMessage.error ?? ""}
          success={statusMessage.success ?? ""}
          info={statusMessage.info ?? ""}
          slotColor={{ info: "success" }}
          slotIcon={{ info: <ErrorOutlineRoundedIcon fontSize="inherit" /> }}
        />

        <TextField
          label={t(K + "expression")}
          value={expression}
          onChange={(event) => setExpression(event.target.value)}
          placeholder={t(K + "exprPlaceholder")}
          fullWidth
          InputProps={{
            sx: {
              fontFamily:
                'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace',
            },
          }}
          helperText={t(K + "formats")}
        />

        <FlexWrapRow>
          <TransparentButton label={t(K + "validate")} onClick={handleValidate} />
          <TransparentButton label={t(K + "explain")} onClick={handleExplain} />
          <TransparentButton label={t(K + "nextRuns")} onClick={handlePreview} />
        </FlexWrapRow>

        {explanation && (
          <Stack spacing={1}>
            <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
              {t(K + "interpretation")}
            </Typography>
            <Typography variant="body2" color="text.secondary">
              {explanation}
            </Typography>
          </Stack>
        )}

        {previewRuns.length > 0 && (
          <Stack spacing={1}>
            <Typography variant="subtitle2" sx={{ fontWeight: 700, mt: 1 }}>
              {t(K + "nextRunsTitle")}
            </Typography>
            <Stack spacing={0.5}>
              {previewRuns.map((runAt, index) => (
                <Typography
                  key={`${runAt.toISOString()}-${index}`}
                  variant="body2"
                >
                  {index + 1}.{" "}
                  {previewIncludesSeconds
                    ? formatPreview(runAt, true)
                    : formatPreview(runAt, false)}
                </Typography>
              ))}
            </Stack>
          </Stack>
        )}
      </Stack>
    </PageContainer>
  );
}
