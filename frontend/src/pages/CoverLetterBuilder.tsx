import { useTranslation } from "react-i18next";
import i18n from "i18next";
import { useEffect, useMemo, useRef, useState } from "react";
import AddIcon from "@mui/icons-material/Add";
import AutoAwesomeIcon from "@mui/icons-material/AutoAwesome";
import BookmarkAddOutlinedIcon from "@mui/icons-material/BookmarkAddOutlined";
import FolderOpenOutlinedIcon from "@mui/icons-material/FolderOpenOutlined";
import UploadFileIcon from "@mui/icons-material/UploadFile";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import ContentCopyIcon from "@mui/icons-material/ContentCopy";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import DownloadIcon from "@mui/icons-material/Download";
import PrintIcon from "@mui/icons-material/Print";
import RestartAltIcon from "@mui/icons-material/RestartAlt";
import SaveOutlinedIcon from "@mui/icons-material/SaveOutlined";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import LinearProgress from "@mui/material/LinearProgress";
import ToggleButton from "@mui/material/ToggleButton";
import ToggleButtonGroup from "@mui/material/ToggleButtonGroup";
import Checkbox from "@mui/material/Checkbox";
import Chip from "@mui/material/Chip";
import FormControlLabel from "@mui/material/FormControlLabel";
import IconButton from "@mui/material/IconButton";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import PageContainer from "../components/PageContainer";
import { ActionButton } from "../components/buttons/ActionButton";
import { TransparentButton } from "../components/buttons/TransparentButton";
import ToolStatusAlerts from "../components/alerts/ToolStatusAlerts";
import useToolStatus from "../hooks/useToolStatus";
import { apiFetch } from "../utils/api";
import { useAuth } from "../utils/auth";
import downloadBlob from "../utils/downloadBlob";

const K = "tools.coverLetterBuilder.";

/* ── data ─────────────────────────────────────────────── */

/** A value typed once and used as {{key}} in templates and option sentences. */
type Field = {
  key: string;
  label: string;
  placeholder?: string;
  multiline?: boolean;
  required?: boolean;
};

/** A checkbox that fills the {{key}} placeholder with a sentence. */
type LetterOption = {
  key: string;
  label: string;
  text: string;
  /** Fields this option's sentence uses, shown while it is ticked. */
  fields?: Field[];
  custom?: boolean;
};

type Template = { id: string; name: string; summary: string; body: string };

/** Details of the job being applied for: empty for every new letter. */
const JOB_FIELDS: Field[] = [
  { key: "company", get label() {
      return i18n.t(K + "company");
    }, required: true },
  {
    key: "role",
    get label() {
      return i18n.t(K + "role");
    },
    get placeholder() {
      return i18n.t(K + "rolePh");
    },
    required: true,
  },
  {
    key: "hiringManager",
    get label() {
      return i18n.t(K + "manager");
    },
    get placeholder() {
      return i18n.t(K + "managerPh");
    },
  },
];

/**
 * Values that belong to one job. They are kept only for this browser tab
 * (so a reload keeps them) and cleared for a new letter, so details from an
 * earlier application never end up in the next one.
 */
const JOB_KEYS = [
  "company",
  "role",
  "hiringManager",
  "targetTech",
  "referrer",
  "location",
];

const REQUIRED_JOB_FIELDS = JOB_FIELDS.filter((field) => field.required);

/** Details about the applicant, remembered between letters. */
const DETAIL_FIELDS: Field[] = [
  { key: "yourName", get label() {
      return i18n.t(K + "yourName");
    } },
  { key: "yourEmail", get label() {
      return i18n.t(K + "yourEmail");
    } },
  { key: "yourPhone", get label() {
      return i18n.t(K + "yourPhone");
    } },
  {
    key: "currentRole",
    get label() {
      return i18n.t(K + "currentRole");
    },
    get placeholder() {
      return i18n.t(K + "currentRolePh");
    },
  },
  {
    key: "yearsExperience",
    get label() {
      return i18n.t(K + "years");
    },
    placeholder: "e.g. 5",
  },
  {
    key: "keySkills",
    get label() {
      return i18n.t(K + "skills");
    },
    get placeholder() {
      return i18n.t(K + "skillsPh");
    },
    multiline: true,
  },
];

/** Today's date as the browser writes it, e.g. "19 November 2026". */
function todayText() {
  return new Date().toLocaleDateString(i18n.language, {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

/** Translations write {{key}} as <<key>>, as i18next fills double braces. */
const letterText = (text: string) => text.replace(/<<(\w+)>>/g, "{{$1}}");

const defaultOptions = (): LetterOption[] => [
  {
    key: "date",
    label: i18n.t(K + "date"),
    text: letterText("<<letterDate>>"),
    fields: [
      {
        key: "letterDate",
        label: i18n.t(K + "dateHint"),
        placeholder: todayText(),
      },
    ],
  },
  {
    key: "techTransfer",
    label: i18n.t(K + "optTech"),
    text: letterText(i18n.t(K + "optTechText")),
    fields: [
      {
        key: "targetTech",
        label: i18n.t(K + "targetTech"),
        placeholder: i18n.t(K + "targetTechPh"),
      },
      {
        key: "currentStack",
        label: i18n.t(K + "currentStack"),
        placeholder: i18n.t(K + "currentStackPh"),
      },
    ],
  },
  {
    key: "visa",
    label: i18n.t(K + "visa"),
    text: letterText(i18n.t(K + "visaText")),
    fields: [
      {
        key: "visaStatus",
        label: i18n.t(K + "visa"),
        placeholder: i18n.t(K + "visaPh"),
      },
      { key: "workCountry", label: i18n.t(K + "country"), placeholder: i18n.t(K + "countryPh") },
    ],
  },
  {
    key: "availability",
    label: i18n.t(K + "availability"),
    text: letterText(i18n.t(K + "availabilityText")),
    fields: [
      {
        key: "startDate",
        label: i18n.t(K + "startDate"),
        placeholder: i18n.t(K + "startDatePh"),
      },
    ],
  },
  {
    key: "relocation",
    label: i18n.t(K + "relocation"),
    text: letterText(i18n.t(K + "relocationText")),
    fields: [
      { key: "location", label: i18n.t(K + "location"), placeholder: i18n.t(K + "locationPh") },
    ],
  },
  {
    key: "workMode",
    label: i18n.t(K + "workMode"),
    text: letterText(i18n.t(K + "workModeText")),
  },
  {
    key: "referral",
    label: i18n.t(K + "referral"),
    text: letterText(i18n.t(K + "referralText")),
    fields: [
      {
        key: "referrer",
        label: i18n.t(K + "referrer"),
        placeholder: i18n.t(K + "referrerPh"),
      },
    ],
  },
];

const builtInTemplates = (): Template[] => [
  {
    id: "professional",
    name: i18n.t(K + "tplPro"),
    summary: i18n.t(K + "tplProD"),
    body: letterText(i18n.t(K + "tplProBody")),
  },
  {
    id: "career-change",
    name: i18n.t(K + "tplChange"),
    summary: i18n.t(K + "tplChangeD"),
    body: letterText(i18n.t(K + "tplChangeBody")),
  },
  {
    id: "graduate",
    name: i18n.t(K + "tplGrad"),
    summary: i18n.t(K + "tplGradD"),
    body: letterText(i18n.t(K + "tplGradBody")),
  },
  {
    id: "short",
    name: i18n.t(K + "tplShort"),
    summary: i18n.t(K + "tplShortD"),
    body: letterText(i18n.t(K + "tplShortBody")),
  },
  {
    id: "own",
    name: i18n.t(K + "tplOwn"),
    summary:
      i18n.t(K + "tplOwnD"),
    body: "",
  },
];

const MAX_JOB_DESCRIPTION_CHARS = 12000;
const DOCX_ACCEPT =
  ".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document";

/** Reads an error message from a failed API response. */
async function errorFrom(response: Response, fallback: string) {
  const data = await response.json().catch(() => null);
  return (
    (data && typeof data.error === "string" && data.error) ||
    `${fallback} (${response.status})`
  );
}

type SavedSummary = { id: number; title: string; updatedAt: string };

/** A template the user saved: in their account, or in this browser. */
type MyTemplate = {
  id: string;
  name: string;
  body: string;
  source: "account" | "browser";
  serverId?: number;
  /** The user's own options the template uses, so it works on any device. */
  options?: LetterOption[];
};

const LOCAL_TEMPLATES_KEY = "torensa_cover_letter_templates_v1";

function loadBrowserTemplates(): MyTemplate[] {
  try {
    const saved = JSON.parse(localStorage.getItem(LOCAL_TEMPLATES_KEY) ?? "[]");
    return Array.isArray(saved) ? saved : [];
  } catch {
    return [];
  }
}

type ServerTemplate = {
  id: number;
  name: string;
  body: string;
  options?: { key: string; label: string; text: string }[];
};

const fromServer = (entry: ServerTemplate): MyTemplate => ({
  id: `acct-${entry.id}`,
  name: entry.name,
  body: entry.body,
  source: "account",
  serverId: entry.id,
  options: (entry.options ?? []).map((option) => ({ ...option, custom: true })),
});

/** Keys of all {{placeholders}} in a text, in order, without repeats. */
function placeholderKeys(text: string) {
  return [...new Set([...text.matchAll(PLACEHOLDER_KEYS)].map((m) => m[1]))];
}

const PLACEHOLDER_KEYS = /\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g;

/* ── letter rendering ─────────────────────────────────── */

const PLACEHOLDER = /\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g;

/**
 * Fills a template: ticked options become their sentence, unticked ones
 * vanish, and fields become their value, or [Label] while still empty.
 */
function renderLetter(
  body: string,
  options: LetterOption[],
  checked: Record<string, boolean>,
  values: Record<string, string>,
  labels: Record<string, string>,
) {
  const optionByKey = new Map(options.map((option) => [option.key, option]));
  const fillFields = (text: string) =>
    text.replace(PLACEHOLDER, (match, key: string) => {
      if (optionByKey.has(key)) return match;
      const value = values[key]?.trim();
      if (value) return value;
      // A placeholder nothing fills (such as an option from another device)
      // is left out rather than shown as {{text}}.
      return labels[key] ? `[${labels[key]}]` : "";
    });

  const withOptions = body.replace(PLACEHOLDER, (match, key: string) => {
    const option = optionByKey.get(key);
    if (!option) return match;
    return checked[key] ? fillFields(option.text.trim()) : "";
  });

  return (
    fillFields(withOptions)
      .split("\n")
      // Close gaps left by empty options; a space before ".NET" stays.
      .map((line) =>
        line
          .replace(/[ \t]{2,}/g, " ")
          .replace(/ +([.,;:!?])(?=\s|$)/g, "$1")
          .trim(),
      )
      .join("\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim()
  );
}

/* ── saved state ──────────────────────────────────────── */

const STORAGE_KEY = "torensa_cover_letter_v1";
// Per-tab storage for the current job's details (see JOB_KEYS).
const JOB_STORAGE_KEY = "torensa_cover_letter_job_v1";

type JobState = {
  values: Record<string, string>;
  jobDescription: string;
  tailored: string;
  savedId: number | null;
  savedTitle: string;
};

const pickJobValues = (values: Record<string, string>) =>
  Object.fromEntries(
    JOB_KEYS.filter((key) => values[key]).map((key) => [key, values[key]]),
  );

const withoutJobValues = (values: Record<string, string>) =>
  Object.fromEntries(
    Object.entries(values).filter(([key]) => !JOB_KEYS.includes(key)),
  );

type SavedState = {
  templateId: string | null;
  bodies: Record<string, string>;
  values: Record<string, string>;
  checked: Record<string, boolean>;
  optionTexts: Record<string, string>;
  customOptions: LetterOption[];
  jobDescription: string;
  /** The AI-tailored letter, if one was made. */
  tailored: string;
  /** Saved letter on the server that this draft belongs to. */
  savedId: number | null;
  savedTitle: string;
};

const EMPTY_STATE: SavedState = {
  templateId: null,
  bodies: {},
  values: {},
  checked: { date: true },
  optionTexts: {},
  customOptions: [],
  jobDescription: "",
  tailored: "",
  savedId: null,
  savedTitle: "",
};

function readJson(storage: () => Storage, key: string) {
  try {
    const value = JSON.parse(storage().getItem(key) ?? "null");
    return value && typeof value === "object" ? value : null;
  } catch {
    return null;
  }
}

function loadState(): SavedState {
  const saved = readJson(() => localStorage, STORAGE_KEY) ?? {};
  // Job details only come from this tab's storage, never from an earlier visit.
  const job: Partial<JobState> =
    readJson(() => sessionStorage, JOB_STORAGE_KEY) ?? {};
  return {
    ...EMPTY_STATE,
    ...saved,
    values: { ...withoutJobValues(saved.values ?? {}), ...(job.values ?? {}) },
    jobDescription: job.jobDescription ?? "",
    tailored: job.tailored ?? "",
    savedId: job.savedId ?? null,
    savedTitle: job.savedTitle ?? "",
  };
}

/* ── component ────────────────────────────────────────── */

const panelSx = {
  p: { xs: 1.5, sm: 2 },
  borderRadius: 2,
  border: "1px solid rgba(148,163,184,0.25)",
  bgcolor: "rgba(2,6,23,0.2)",
} as const;

export default function CoverLetterBuilder() {
  const { t } = useTranslation();
  const [initial] = useState(loadState);
  const [templateId, setTemplateId] = useState<string | null>(
    initial.templateId,
  );
  const [bodies, setBodies] = useState(initial.bodies);
  const [values, setValues] = useState(initial.values);
  const [checked, setChecked] = useState(initial.checked);
  const [optionTexts, setOptionTexts] = useState(initial.optionTexts);
  const [customOptions, setCustomOptions] = useState(initial.customOptions);
  const [newOptionLabel, setNewOptionLabel] = useState("");
  const [jobDescription, setJobDescription] = useState(initial.jobDescription);
  const [tailored, setTailored] = useState(initial.tailored);
  const [view, setView] = useState<"letter" | "tailored">(
    initial.tailored ? "tailored" : "letter",
  );
  const [savedId, setSavedId] = useState<number | null>(initial.savedId);
  const [savedTitle, setSavedTitle] = useState(initial.savedTitle);
  const [savedLetters, setSavedLetters] = useState<SavedSummary[]>([]);
  const [accountTemplates, setAccountTemplates] = useState<MyTemplate[]>([]);
  const [browserTemplates, setBrowserTemplates] =
    useState<MyTemplate[]>(loadBrowserTemplates);
  const [templateName, setTemplateName] = useState("");
  const [busy, setBusy] = useState<
    "" | "tailor" | "import" | "save" | "docx" | "template"
  >("");
  const importRef = useRef<HTMLInputElement | null>(null);
  const { user } = useAuth();
  const bodyRef = useRef<HTMLTextAreaElement | null>(null);
  // Cursor in the template text, once the user has placed it there.
  const cursorRef = useRef<{ start: number; end: number } | null>(null);
  const { error, success, setError, setSuccess, clear } = useToolStatus();

  useEffect(() => {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          templateId,
          bodies,
          values: withoutJobValues(values),
          checked,
          optionTexts,
          customOptions,
        }),
      );
      const job: JobState = {
        values: pickJobValues(values),
        jobDescription,
        tailored,
        savedId,
        savedTitle,
      };
      sessionStorage.setItem(JOB_STORAGE_KEY, JSON.stringify(job));
    } catch {
      /* storage full or unavailable */
    }
  }, [
    templateId,
    bodies,
    values,
    checked,
    optionTexts,
    customOptions,
    jobDescription,
    tailored,
    savedId,
    savedTitle,
  ]);

  useEffect(() => {
    try {
      localStorage.setItem(
        LOCAL_TEMPLATES_KEY,
        JSON.stringify(browserTemplates),
      );
    } catch {
      /* storage full or unavailable */
    }
  }, [browserTemplates]);

  // Logged-in users' saved letters and templates.
  useEffect(() => {
    if (!user) {
      setSavedLetters([]);
      setAccountTemplates([]);
      return;
    }
    let cancelled = false;
    apiFetch("/api/cover-letters/")
      .then((response) => (response.ok ? response.json() : []))
      .then((letters: SavedSummary[]) => {
        if (!cancelled) setSavedLetters(letters);
      })
      .catch(() => undefined);
    apiFetch("/api/cover-letter-templates/")
      .then((response) => (response.ok ? response.json() : []))
      .then((entries: ServerTemplate[]) => {
        if (!cancelled) setAccountTemplates(entries.map(fromServer));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [user]);

  const myTemplates = useMemo(
    () => [...accountTemplates, ...browserTemplates],
    [accountTemplates, browserTemplates],
  );
  const allTemplates: Template[] = useMemo(
    () => [
      ...builtInTemplates(),
      ...myTemplates.map((entry) => ({
        id: entry.id,
        name: entry.name,
        summary:
          entry.source === "account"
            ? i18n.t(K + "mineAccount")
            : i18n.t(K + "mineBrowser"),
        body: entry.body,
      })),
    ],
    [myTemplates],
  );

  const template =
    allTemplates.find((entry) => entry.id === templateId) ?? null;
  const myTemplate =
    myTemplates.find((entry) => entry.id === templateId) ?? null;
  const body = template ? (bodies[template.id] ?? template.body) : "";

  // When one of the user's templates opens (on any device), add the custom
  // options it uses that this browser does not have yet, ticked. Each
  // template is merged once, so an option removed afterwards stays removed.
  const mergedTemplatesRef = useRef(new Set<string>());
  useEffect(() => {
    if (!myTemplate?.options?.length) return;
    if (mergedTemplatesRef.current.has(myTemplate.id)) return;
    mergedTemplatesRef.current.add(myTemplate.id);
    const known = new Set([
      ...defaultOptions().map((option) => option.key),
      ...customOptions.map((option) => option.key),
    ]);
    const missing = myTemplate.options.filter(
      (option) => !known.has(option.key),
    );
    if (!missing.length) return;
    setCustomOptions((current) => [
      ...current,
      ...missing.map((option) => ({ ...option, custom: true })),
    ]);
    setChecked((current) => ({
      ...current,
      ...Object.fromEntries(missing.map((option) => [option.key, true])),
    }));
  }, [myTemplate, customOptions]);

  const options: LetterOption[] = useMemo(
    () => [
      ...defaultOptions().map((option) => ({
        ...option,
        text: optionTexts[option.key] ?? option.text,
      })),
      ...customOptions,
    ],
    [optionTexts, customOptions],
  );

  const labels = useMemo(() => {
    const result: Record<string, string> = {};
    for (const field of [...JOB_FIELDS, ...DETAIL_FIELDS]) {
      result[field.key] = field.label.replace(/ \([^)]*\)$/, "");
    }
    for (const option of defaultOptions()) {
      for (const field of option.fields ?? []) result[field.key] = field.label;
    }
    return result;
  }, []);

  const letter = useMemo(() => {
    if (!template) return "";
    // An empty date means today.
    const filled = {
      ...values,
      letterDate: values.letterDate?.trim() || todayText(),
      hiringManager: values.hiringManager?.trim() || i18n.t(K + "defaultManager"),
    };
    return renderLetter(body, options, checked, filled, labels);
  }, [template, body, options, checked, values, labels]);

  const setValue = (key: string, value: string) =>
    setValues((current) => ({ ...current, [key]: value }));

  const missingJobFields = REQUIRED_JOB_FIELDS.filter(
    (field) => !values[field.key]?.trim(),
  );
  const jobReady = missingJobFields.length === 0;

  const setBody = (value: string) => {
    if (!template) return;
    setBodies((current) => ({ ...current, [template.id]: value }));
  };

  /**
   * Inserts {{key}} at the cursor in the template text. Before the user has
   * placed the cursor, it goes next to {{availability}}, where the other
   * short facts are, or at the end.
   */
  const insertPlaceholder = (key: string) => {
    const token = `{{${key}}}`;
    let start: number;
    let end: number;
    let text = token;
    if (cursorRef.current) {
      ({ start, end } = cursorRef.current);
    } else {
      const anchor = body.indexOf("{{availability}}");
      start = end =
        anchor === -1 ? body.length : anchor + "{{availability}}".length;
      text = anchor === -1 ? `\n\n${token}` : ` ${token}`;
    }
    setBody(body.slice(0, start) + text + body.slice(end));
    const caret = start + text.length;
    cursorRef.current = { start: caret, end: caret };
    const area = bodyRef.current;
    if (area) {
      requestAnimationFrame(() => {
        area.focus();
        area.setSelectionRange(caret, caret);
      });
    }
  };

  const rememberCursor = () => {
    const area = bodyRef.current;
    if (area)
      cursorRef.current = {
        start: area.selectionStart,
        end: area.selectionEnd,
      };
  };

  const setOptionText = (option: LetterOption, text: string) => {
    if (option.custom) {
      setCustomOptions((current) =>
        current.map((entry) =>
          entry.key === option.key ? { ...entry, text } : entry,
        ),
      );
    } else {
      setOptionTexts((current) => ({ ...current, [option.key]: text }));
    }
  };

  const resetOptionText = (option: LetterOption) =>
    setOptionTexts((current) => {
      const next = { ...current };
      delete next[option.key];
      return next;
    });

  const addCustomOption = () => {
    const label = newOptionLabel.trim();
    if (!label) return;
    const base = label
      .replace(/[^A-Za-z0-9]+/g, " ")
      .trim()
      .split(" ")
      .slice(0, 3);
    const stem =
      "custom" +
      base
        .map(
          (word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase(),
        )
        .join("");
    let key = stem;
    for (let n = 2; options.some((option) => option.key === key); n++)
      key = `${stem}${n}`;
    setCustomOptions((current) => [
      ...current,
      { key, label, text: "", custom: true },
    ]);
    setChecked((current) => ({ ...current, [key]: true }));
    setNewOptionLabel("");
    // Put the new placeholder where the cursor is, or at the end.
    insertPlaceholder(key);
  };

  const removeCustomOption = (key: string) => {
    setCustomOptions((current) =>
      current.filter((option) => option.key !== key),
    );
    setChecked((current) => {
      const next = { ...current };
      delete next[key];
      return next;
    });
  };

  const missingPlaceholders = options.filter(
    (option) => checked[option.key] && !body.includes(`{{${option.key}}}`),
  );

  // Placeholders in the template that no detail or option fills.
  const unknownPlaceholders = placeholderKeys(body).filter(
    (key) => !labels[key] && !options.some((option) => option.key === key),
  );

  // The version the preview shows, which copy, download, print and save use.
  const showingTailored = view === "tailored" && Boolean(tailored);
  const output = showingTailored ? tailored : letter;

  const defaultTitle = () => {
    const parts = [values.company, values.role]
      .map((part) => (part ?? "").trim())
      .filter(Boolean);
    return parts.length ? parts.join(" - ") : t(K + "docTitle");
  };

  const tailorWithAi = async () => {
    clear();
    if (!letter.trim()) {
      setError(t(K + "errWriteFirst"));
      return;
    }
    setBusy("tailor");
    try {
      const response = await apiFetch("/ai/cover-letter-tailor/", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          coverLetter: letter,
          jobDescription: jobDescription.trim(),
        }),
      });
      if (!response.ok)
        throw new Error(
          await errorFrom(response, t(K + "errTailor1")),
        );
      const data = await response.json();
      setTailored(data.coverLetter);
      setView("tailored");
      setSuccess(
        t(K + "tailoredDone"),
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : t(K + "errTailor"),
      );
    } finally {
      setBusy("");
    }
  };

  /** Replaces the template text with the text of a .docx letter. */
  const importDocx = async (file: File | undefined) => {
    if (!file) return;
    clear();
    setBusy("import");
    try {
      const form = new FormData();
      form.append("file", file);
      const response = await apiFetch("/ai/cover-letter-tailor/", {
        method: "POST",
        body: form,
      });
      if (!response.ok)
        throw new Error(await errorFrom(response, t(K + "errFile1")));
      const data = await response.json();
      cursorRef.current = null;
      setBody(data.coverLetter);
      setView("letter");
      setSuccess(
        letterText(t(K + "imported", { file: file.name })),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : t(K + "errFile"));
    } finally {
      setBusy("");
      if (importRef.current) importRef.current.value = "";
    }
  };

  const saveLetter = async () => {
    clear();
    if (!template) return;
    const title = savedTitle.trim() || defaultTitle();
    setBusy("save");
    try {
      const payload = {
        title,
        content: output,
        state: {
          templateId: template.id,
          body,
          values,
          checked,
          optionTexts,
          customOptions,
          jobDescription,
          tailored,
          view,
        },
      };
      const response = await apiFetch(
        savedId ? `/api/cover-letters/${savedId}/` : "/api/cover-letters/",
        {
          method: savedId ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        },
      );
      if (!response.ok)
        throw new Error(await errorFrom(response, t(K + "errSave1")));
      const saved: SavedSummary = await response.json();
      setSavedId(saved.id);
      setSavedTitle(saved.title);
      setSavedLetters((current) => [
        { id: saved.id, title: saved.title, updatedAt: saved.updatedAt },
        ...current.filter((entry) => entry.id !== saved.id),
      ]);
      setSuccess(t(K + "saved", { title: saved.title }));
    } catch (err) {
      setError(
        err instanceof Error ? err.message : t(K + "errSave"),
      );
    } finally {
      setBusy("");
    }
  };

  const openSaved = async (id: number) => {
    clear();
    try {
      const response = await apiFetch(`/api/cover-letters/${id}/`);
      if (!response.ok)
        throw new Error(await errorFrom(response, t(K + "errOpen1")));
      const data = await response.json();
      const state = (data.state ?? {}) as Record<string, unknown>;
      const id_ =
        typeof state.templateId === "string" &&
        allTemplates.some((t) => t.id === state.templateId)
          ? state.templateId
          : "own";
      cursorRef.current = null;
      setTemplateId(id_);
      setBodies((current) => ({
        ...current,
        [id_]: typeof state.body === "string" ? state.body : data.content,
      }));
      setValues((state.values as Record<string, string>) ?? {});
      setChecked((state.checked as Record<string, boolean>) ?? {});
      setOptionTexts((state.optionTexts as Record<string, string>) ?? {});
      setCustomOptions((state.customOptions as LetterOption[]) ?? []);
      setJobDescription(
        typeof state.jobDescription === "string" ? state.jobDescription : "",
      );
      const savedTailored =
        typeof state.tailored === "string" ? state.tailored : "";
      setTailored(savedTailored);
      setView(savedTailored && state.view !== "letter" ? "tailored" : "letter");
      setSavedId(data.id);
      setSavedTitle(data.title);
      setSuccess(t(K + "opened", { title: data.title }));
    } catch (err) {
      setError(
        err instanceof Error ? err.message : t(K + "errOpen"),
      );
    }
  };

  const deleteSaved = async (entry: SavedSummary) => {
    if (!window.confirm(t(K + "confirmDelete", { title: entry.title }))) return;
    clear();
    const response = await apiFetch(`/api/cover-letters/${entry.id}/`, {
      method: "DELETE",
    }).catch(() => null);
    if (!response?.ok) {
      setError(t(K + "errDelete"));
      return;
    }
    setSavedLetters((current) =>
      current.filter((item) => item.id !== entry.id),
    );
    if (savedId === entry.id) setSavedId(null);
  };

  /** Starts a fresh letter that is not linked to a saved one. */
  const startNew = () => {
    cursorRef.current = null;
    setValues((current) => withoutJobValues(current));
    setSavedId(null);
    setSavedTitle("");
    setTailored("");
    setJobDescription("");
    setView("letter");
    setTemplateId(null);
  };

  const downloadDocx = async () => {
    clear();
    setBusy("docx");
    try {
      const response = await apiFetch("/api/cover-letters/docx/", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: output }),
      });
      if (!response.ok)
        throw new Error(
          await errorFrom(response, t(K + "errWord1")),
        );
      downloadBlob(await response.blob(), `${fileStem()}.docx`);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : t(K + "errWord"),
      );
    } finally {
      setBusy("");
    }
  };

  const fileStem = () => {
    const company = (values.company ?? "")
      .trim()
      .replace(/[^A-Za-z0-9]+/g, "-");
    return `cover-letter${company ? `-${company}` : ""}`;
  };

  const copyLetter = async () => {
    clear();
    try {
      await navigator.clipboard.writeText(output);
      setSuccess(t(K + "copied"));
    } catch {
      setError(
        t(K + "errCopy"),
      );
    }
  };

  const downloadLetter = () => {
    downloadBlob(
      new Blob([output + "\n"], { type: "text/plain;charset=utf-8" }),
      `${fileStem()}.txt`,
    );
  };

  const printLetter = () => {
    const frame = document.createElement("iframe");
    frame.style.position = "fixed";
    frame.style.width = "0";
    frame.style.height = "0";
    frame.style.border = "0";
    document.body.appendChild(frame);
    const doc = frame.contentDocument;
    if (!doc) return;
    doc.open();
    doc.write(
      `<!doctype html><html><head><meta charset="utf-8"><title>Cover letter</title><style>
        body{font:12pt/1.55 Georgia,"Times New Roman",serif;margin:2.5cm;color:#000;white-space:pre-wrap}
      </style></head><body></body></html>`,
    );
    doc.close();
    doc.body.textContent = output;
    frame.contentWindow?.focus();
    frame.contentWindow?.print();
    setTimeout(() => frame.remove(), 1000);
  };

  const savedPanel = user ? (
    <Box sx={panelSx}>
      <Typography variant="subtitle2" fontWeight={700} mb={1}>
        {t(K + "savedTitle")}
      </Typography>
      {savedLetters.length === 0 ? (
        <Typography variant="body2" color="text.secondary">
          {t(K + "savedEmpty")}
        </Typography>
      ) : (
        <Stack spacing={0.5}>
          {savedLetters.map((entry) => (
            <Stack
              key={entry.id}
              direction="row"
              alignItems="center"
              spacing={1}
            >
              <FolderOpenOutlinedIcon fontSize="small" color="primary" />
              <Button
                onClick={() => void openSaved(entry.id)}
                sx={{
                  textTransform: "none",
                  flex: 1,
                  justifyContent: "flex-start",
                  minWidth: 0,
                }}
                aria-label={t(K + "openAria", { title: entry.title })}
              >
                <Typography
                  noWrap
                  fontWeight={savedId === entry.id ? 700 : 400}
                >
                  {entry.title}
                </Typography>
              </Button>
              <Typography
                variant="caption"
                color="text.secondary"
                sx={{
                  whiteSpace: "nowrap",
                  display: { xs: "none", sm: "block" },
                }}
              >
                {new Date(entry.updatedAt).toLocaleDateString()}
              </Typography>
              <Tooltip title={t(K + "delete")}>
                <IconButton
                  size="small"
                  onClick={() => void deleteSaved(entry)}
                  aria-label={t(K + "deleteAria", { title: entry.title })}
                >
                  <DeleteOutlineIcon fontSize="small" />
                </IconButton>
              </Tooltip>
            </Stack>
          ))}
        </Stack>
      )}
    </Box>
  ) : (
    <Typography variant="body2" color="text.secondary">
      <a
        href="/login?redirect=/cover-letter-builder"
        style={{ color: "inherit" }}
      >
        {t(K + "login")}
      </a>{" "}
      {t(K + "loginRest")}
    </Typography>
  );

  /**
   * Saves the current template text as a new template, or with `update`
   * over the user's template being edited. Templates go to the account
   * when logged in, otherwise to this browser.
   */
  const saveTemplate = async (update: boolean) => {
    if (!template) return;
    clear();
    if (!body.trim()) {
      setError(t(K + "errTplEmpty"));
      return;
    }
    const target = update ? myTemplate : null;
    const usedOptions = customOptions
      .filter((option) => body.includes(`{{${option.key}}}`))
      .map(({ key, label, text }) => ({ key, label, text }));
    const name =
      templateName.trim() ||
      target?.name ||
      (myTemplate ? t(K + "tplCopy", { name: template.name }) : t(K + "tplMy", { name: template.name }));
    setBusy("template");
    try {
      let saved: MyTemplate;
      if (target?.source === "browser" || (!target && !user)) {
        saved = {
          id: target?.id ?? `local-${Date.now()}`,
          name,
          body,
          source: "browser",
          options: usedOptions.map((option) => ({ ...option, custom: true })),
        };
        setBrowserTemplates((current) =>
          target
            ? current.map((entry) => (entry.id === target.id ? saved : entry))
            : [...current, saved],
        );
      } else {
        const response = await apiFetch(
          target
            ? `/api/cover-letter-templates/${target.serverId}/`
            : "/api/cover-letter-templates/",
          {
            method: target ? "PATCH" : "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name, body, options: usedOptions }),
          },
        );
        if (!response.ok)
          throw new Error(
            await errorFrom(response, t(K + "errTplSave1")),
          );
        saved = fromServer(await response.json());
        setAccountTemplates((current) =>
          target
            ? current.map((entry) => (entry.id === target.id ? saved : entry))
            : [...current, saved],
        );
      }
      // The saved template now holds these edits, so the template that was
      // being edited goes back to its saved text and the new one opens.
      setBodies((current) => {
        const next = { ...current };
        delete next[template.id];
        delete next[saved.id];
        return next;
      });
      cursorRef.current = null;
      setTemplateId(saved.id);
      setTemplateName("");
      setSuccess(
        saved.source === "browser"
          ? t(K + "tplSavedBrowser", { name: saved.name })
          : t(K + "tplSavedAccount", { name: saved.name }),
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : t(K + "errTplSave"),
      );
    } finally {
      setBusy("");
    }
  };

  const deleteTemplate = async (entry: MyTemplate) => {
    if (!window.confirm(t(K + "confirmTplDelete", { name: entry.name }))) return;
    clear();
    if (entry.source === "account") {
      const response = await apiFetch(
        `/api/cover-letter-templates/${entry.serverId}/`,
        { method: "DELETE" },
      ).catch(() => null);
      if (!response?.ok) {
        setError(t(K + "errTplDelete"));
        return;
      }
      setAccountTemplates((current) =>
        current.filter((item) => item.id !== entry.id),
      );
    } else {
      setBrowserTemplates((current) =>
        current.filter((item) => item.id !== entry.id),
      );
    }
    setBodies((current) => {
      const next = { ...current };
      delete next[entry.id];
      return next;
    });
  };

  const templateCard = (entry: Template, mine?: MyTemplate) => (
    <Box
      key={entry.id}
      role="button"
      tabIndex={0}
      aria-label={t(K + "useTpl", { name: entry.name })}
      onClick={() => setTemplateId(entry.id)}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget) return;
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          setTemplateId(entry.id);
        }
      }}
      sx={{
        ...panelSx,
        position: "relative",
        cursor: "pointer",
        transition: "border-color 0.15s, transform 0.15s",
        "&:hover, &:focus-visible": {
          borderColor: "primary.main",
          transform: "translateY(-2px)",
        },
      }}
    >
      {mine && (
        <Tooltip title={t(K + "deleteTpl")}>
          <IconButton
            size="small"
            aria-label={t(K + "deleteTplAria", { name: entry.name })}
            onClick={(event) => {
              event.stopPropagation();
              void deleteTemplate(mine);
            }}
            sx={{ position: "absolute", top: 8, right: 8 }}
          >
            <DeleteOutlineIcon fontSize="small" />
          </IconButton>
        </Tooltip>
      )}
      <Typography fontWeight={700} sx={{ pr: mine ? 4 : 0 }}>
        {entry.name}
      </Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
        {entry.summary}
      </Typography>
      <Typography
        component="pre"
        variant="caption"
        sx={{
          m: 0,
          maxHeight: 150,
          overflow: "hidden",
          whiteSpace: "pre-wrap",
          fontFamily: "inherit",
          opacity: 0.75,
          maskImage: "linear-gradient(#000 60%, transparent)",
        }}
      >
        {entry.body ||
          t(K + "ownHint")}
      </Typography>
    </Box>
  );

  const gridSx = {
    display: "grid",
    gap: 2,
    gridTemplateColumns: {
      xs: "minmax(0, 1fr)",
      sm: "repeat(2, minmax(0, 1fr))",
    },
  } as const;

  /* ── step 1: choose a template ── */

  if (!template) {
    return (
      <PageContainer maxWidth={1000}>
        <Stack spacing={2}>
          {savedPanel}
          {myTemplates.length > 0 && (
            <>
              <Typography variant="subtitle1" fontWeight={700}>
                {t(K + "myTemplates")}
              </Typography>
              <Box sx={gridSx}>
                {myTemplates.map((mine) =>
                  templateCard(
                    allTemplates.find((entry) => entry.id === mine.id)!,
                    mine,
                  ),
                )}
              </Box>
            </>
          )}
          <Typography variant="subtitle1" fontWeight={700}>
            {myTemplates.length > 0
              ? t(K + "builtIn")
              : t(K + "choose")}
          </Typography>
          <Box sx={gridSx}>{builtInTemplates().map((entry) => templateCard(entry))}</Box>
        </Stack>
      </PageContainer>
    );
  }

  /* ── step 2: edit and fill ── */

  return (
    <PageContainer maxWidth={1200}>
      <Stack spacing={2}>
        <Stack
          direction="row"
          spacing={1}
          alignItems="center"
          flexWrap="wrap"
          useFlexGap
        >
          <Button
            startIcon={<ArrowBackIcon />}
            onClick={startNew}
            sx={{ textTransform: "none" }}
          >
            {t(K + "newLetter")}
          </Button>
          <Typography fontWeight={700} sx={{ flex: 1 }}>
            {template.name}
          </Typography>
        </Stack>

        <ToolStatusAlerts error={error} success={success} />

        <Box
          sx={{
            display: "grid",
            gap: 2,
            gridTemplateColumns: {
              xs: "minmax(0, 1fr)",
              md: "minmax(0, 1fr) minmax(0, 1fr)",
            },
            alignItems: "start",
          }}
        >
          {/* ── left: inputs ── */}
          <Stack spacing={2}>
            <Box sx={panelSx}>
              <Typography variant="subtitle2" fontWeight={700} mb={1.5}>
                {t(K + "thisJob")}
              </Typography>
              <Box
                sx={{
                  display: "grid",
                  gap: 1.5,
                  gridTemplateColumns: {
                    xs: "minmax(0, 1fr)",
                    sm: "repeat(2, minmax(0, 1fr))",
                  },
                }}
              >
                {JOB_FIELDS.map((field) => (
                  <TextField
                    key={field.key}
                    size="small"
                    label={field.label}
                    placeholder={field.placeholder}
                    value={values[field.key] ?? ""}
                    onChange={(event) =>
                      setValue(field.key, event.target.value)
                    }
                    required={field.required}
                    error={field.required && !values[field.key]?.trim()}
                    helperText={
                      field.required && !values[field.key]?.trim()
                        ? t(K + "required")
                        : undefined
                    }
                    sx={
                      field.key === "hiringManager"
                        ? { gridColumn: "1 / -1" }
                        : undefined
                    }
                  />
                ))}
                <Typography
                  variant="caption"
                  color="text.secondary"
                  sx={{ gridColumn: "1 / -1", mt: 0.5 }}
                >
                  {t(K + "about")}
                </Typography>
                {DETAIL_FIELDS.map((field) => (
                  <TextField
                    key={field.key}
                    size="small"
                    label={field.label}
                    placeholder={field.placeholder}
                    value={values[field.key] ?? ""}
                    onChange={(event) =>
                      setValue(field.key, event.target.value)
                    }
                    multiline={field.multiline}
                    sx={field.multiline ? { gridColumn: "1 / -1" } : undefined}
                  />
                ))}
              </Box>
            </Box>

            <Box sx={panelSx}>
              <Typography variant="subtitle2" fontWeight={700}>
                {t(K + "include")}
              </Typography>
              <Typography
                variant="caption"
                color="text.secondary"
                component="p"
                mb={1}
              >
                {t(K + "includeHint")}
              </Typography>
              <Stack spacing={1}>
                {options.map((option) => {
                  const isChecked = Boolean(checked[option.key]);
                  const edited =
                    !option.custom && optionTexts[option.key] !== undefined;
                  return (
                    <Box key={option.key}>
                      <Stack direction="row" alignItems="center" spacing={1}>
                        <FormControlLabel
                          sx={{ flex: 1, mr: 0, minWidth: 0 }}
                          control={
                            <Checkbox
                              checked={isChecked}
                              onChange={(event) =>
                                setChecked((current) => ({
                                  ...current,
                                  [option.key]: event.target.checked,
                                }))
                              }
                            />
                          }
                          label={option.label}
                        />
                        <Tooltip title={t(K + "insert")}>
                          <Chip
                            size="small"
                            variant="outlined"
                            label={`{{${option.key}}}`}
                            onClick={() => insertPlaceholder(option.key)}
                            sx={{
                              fontFamily: "monospace",
                              fontSize: 11,
                              maxWidth: { xs: 120, sm: 200 },
                            }}
                          />
                        </Tooltip>
                        {option.custom && (
                          <Tooltip title={t(K + "removeOpt")}>
                            <IconButton
                              size="small"
                              onClick={() => removeCustomOption(option.key)}
                              aria-label={t(K + "removeAria", { label: option.label })}
                            >
                              <DeleteOutlineIcon fontSize="small" />
                            </IconButton>
                          </Tooltip>
                        )}
                      </Stack>
                      {isChecked && (
                        <Stack spacing={1} sx={{ pl: 4, pb: 1 }}>
                          {(option.fields ?? []).map((field) => (
                            <TextField
                              key={field.key}
                              size="small"
                              label={field.label}
                              placeholder={field.placeholder}
                              value={values[field.key] ?? ""}
                              onChange={(event) =>
                                setValue(field.key, event.target.value)
                              }
                            />
                          ))}
                          <TextField
                            size="small"
                            multiline
                            minRows={2}
                            label={t(K + "sentence")}
                            placeholder={t(K + "sentencePh")}
                            value={option.text}
                            onChange={(event) =>
                              setOptionText(option, event.target.value)
                            }
                          />
                          {edited && (
                            <Button
                              size="small"
                              startIcon={<RestartAltIcon />}
                              onClick={() => resetOptionText(option)}
                              sx={{
                                alignSelf: "flex-start",
                                textTransform: "none",
                              }}
                            >
                              {t(K + "restore")}
                            </Button>
                          )}
                        </Stack>
                      )}
                    </Box>
                  );
                })}
              </Stack>
              <Stack direction="row" spacing={1} sx={{ mt: 1.5 }}>
                <TextField
                  size="small"
                  fullWidth
                  label={t(K + "addOwn")}
                  placeholder={t(K + "addOwnPh")}
                  value={newOptionLabel}
                  onChange={(event) => setNewOptionLabel(event.target.value)}
                  onKeyDown={(event) =>
                    event.key === "Enter" && addCustomOption()
                  }
                />
                <IconButton
                  color="primary"
                  onClick={addCustomOption}
                  aria-label={t(K + "addOpt")}
                  disabled={!newOptionLabel.trim()}
                >
                  <AddIcon />
                </IconButton>
              </Stack>
            </Box>

            <Box sx={panelSx}>
              <Stack
                direction="row"
                alignItems="center"
                spacing={1}
                mb={1}
                flexWrap="wrap"
                useFlexGap
              >
                <Typography
                  variant="subtitle2"
                  fontWeight={700}
                  sx={{ flex: 1, minWidth: 120 }}
                >
                  {t(K + "tplText")}
                </Typography>
                <input
                  ref={importRef}
                  type="file"
                  accept={DOCX_ACCEPT}
                  hidden
                  onChange={(event) => void importDocx(event.target.files?.[0])}
                />
                <Button
                  size="small"
                  startIcon={<UploadFileIcon />}
                  disabled={busy !== ""}
                  onClick={() => importRef.current?.click()}
                  sx={{ textTransform: "none" }}
                >
                  {t(K + "import")}
                </Button>
                <Button
                  size="small"
                  startIcon={<RestartAltIcon />}
                  disabled={bodies[template.id] === undefined}
                  onClick={() => {
                    cursorRef.current = null;
                    setBodies((current) => {
                      const next = { ...current };
                      delete next[template.id];
                      return next;
                    });
                  }}
                  sx={{ textTransform: "none" }}
                >
                  {t(K + "resetTpl")}
                </Button>
              </Stack>
              <TextField
                fullWidth
                multiline
                minRows={12}
                value={body}
                onChange={(event) => setBody(event.target.value)}
                onSelect={rememberCursor}
                inputRef={bodyRef}
                inputProps={{ "aria-label": t(K + "tplText"), spellCheck: true }}
                sx={{ "& textarea": { fontSize: 14, lineHeight: 1.5 } }}
              />
              <Typography
                variant="caption"
                color="text.secondary"
                component="p"
                mt={1}
              >
                {letterText(
                  t(K + "editHint"),
                )}
              </Typography>
              {unknownPlaceholders.length > 0 && (
                <Typography
                  variant="caption"
                  color="warning.main"
                  component="p"
                  mt={0.5}
                >
                  {t(K + "unknown", { keys: unknownPlaceholders.map((key) => `{{${key}}}`).join(", ") })}
                </Typography>
              )}
              {missingPlaceholders.length > 0 && (
                <Typography
                  variant="caption"
                  color="warning.main"
                  component="p"
                  mt={0.5}
                >
                  {t(K + "missing", { labels: missingPlaceholders.map((option) => option.label).join(", ") })}
                </Typography>
              )}
              <Stack
                direction={{ xs: "column", sm: "row" }}
                spacing={1}
                mt={1.5}
                alignItems={{ sm: "center" }}
              >
                <TextField
                  size="small"
                  fullWidth
                  label={t(K + "tplName")}
                  placeholder={
                    myTemplate?.name ?? t(K + "tplMy", { name: template.name })
                  }
                  value={templateName}
                  onChange={(event) => setTemplateName(event.target.value)}
                  inputProps={{ maxLength: 100 }}
                />
                {myTemplate && (
                  <ActionButton
                    size="small"
                    startIcon={<SaveOutlinedIcon />}
                    loading={busy === "template"}
                    disabled={busy !== ""}
                    onClick={() => void saveTemplate(true)}
                    sx={{ whiteSpace: "nowrap" }}
                  >
                    {t(K + "updateTpl")}
                  </ActionButton>
                )}
                <TransparentButton
                  size="small"
                  label={myTemplate ? t(K + "saveNew") : t(K + "saveTpl")}
                  startIcon={<BookmarkAddOutlinedIcon />}
                  disabled={busy !== ""}
                  onClick={() => void saveTemplate(false)}
                  sx={{ whiteSpace: "nowrap" }}
                />
              </Stack>
              <Typography
                variant="caption"
                color="text.secondary"
                component="p"
                mt={0.5}
              >
                {user
                  ? t(K + "tplAccountHint")
                  : t(K + "tplBrowserHint")}
              </Typography>
            </Box>

            <Box sx={panelSx}>
              <Stack direction="row" alignItems="center" spacing={1} mb={1}>
                <AutoAwesomeIcon fontSize="small" color="primary" />
                <Typography
                  variant="subtitle2"
                  fontWeight={700}
                  sx={{ flex: 1 }}
                >
                  {t(K + "aiTitle")}
                </Typography>
                <Typography
                  variant="caption"
                  color={
                    jobDescription.length > MAX_JOB_DESCRIPTION_CHARS
                      ? "error.main"
                      : "text.disabled"
                  }
                >
                  {jobDescription.length}/{MAX_JOB_DESCRIPTION_CHARS}
                </Typography>
              </Stack>
              <TextField
                fullWidth
                multiline
                minRows={5}
                maxRows={14}
                placeholder={t(K + "aiHint")}
                value={jobDescription}
                onChange={(event) => setJobDescription(event.target.value)}
                inputProps={{ "aria-label": t(K + "jobDesc") }}
              />
              <ActionButton
                sx={{ mt: 1.5 }}
                startIcon={<AutoAwesomeIcon />}
                loading={busy === "tailor"}
                disabled={
                  busy !== "" ||
                  !jobReady ||
                  !jobDescription.trim() ||
                  jobDescription.length > MAX_JOB_DESCRIPTION_CHARS
                }
                onClick={() => void tailorWithAi()}
              >
                {tailored ? t(K + "tailorAgain") : t(K + "tailor")}
              </ActionButton>
              {busy === "tailor" && (
                <LinearProgress
                  sx={{ mt: 1.5 }}
                  aria-label={t(K + "tailoring")}
                />
              )}
            </Box>
          </Stack>

          {/* ── right: preview ── */}
          <Box sx={{ ...panelSx, position: { md: "sticky" }, top: { md: 16 } }}>
            <Stack
              direction="row"
              alignItems="center"
              spacing={1}
              mb={1.5}
              flexWrap="wrap"
              useFlexGap
            >
              <Typography variant="subtitle2" fontWeight={700} sx={{ flex: 1 }}>
                {t(K + "preview")}
              </Typography>
              {tailored && (
                <ToggleButtonGroup
                  size="small"
                  exclusive
                  value={showingTailored ? "tailored" : "letter"}
                  onChange={(_event, value) => value && setView(value)}
                  aria-label={t(K + "version")}
                >
                  <ToggleButton value="letter" sx={{ textTransform: "none" }}>
                    {t(K + "yourLetter")}
                  </ToggleButton>
                  <ToggleButton value="tailored" sx={{ textTransform: "none" }}>
                    {t(K + "aiVersion")}
                  </ToggleButton>
                </ToggleButtonGroup>
              )}
            </Stack>
            <Stack
              direction="row"
              spacing={1}
              mb={1.5}
              flexWrap="wrap"
              useFlexGap
            >
              <ActionButton
                size="small"
                startIcon={<ContentCopyIcon />}
                disabled={!jobReady}
                onClick={() => void copyLetter()}
              >
                {t(K + "copy")}
              </ActionButton>
              <TransparentButton
                size="small"
                label={t(K + "txt")}
                startIcon={<DownloadIcon />}
                disabled={!jobReady}
                onClick={downloadLetter}
              />
              <TransparentButton
                size="small"
                label={t(K + "docx")}
                startIcon={<DownloadIcon />}
                disabled={busy !== "" || !jobReady}
                onClick={() => void downloadDocx()}
              />
              <TransparentButton
                size="small"
                label={t(K + "print")}
                startIcon={<PrintIcon />}
                disabled={!jobReady}
                onClick={printLetter}
              />
            </Stack>
            {!jobReady && (
              <Typography
                variant="body2"
                color="warning.main"
                mb={1.5}
                role="status"
              >
                {t(K + "fillIn", { fields: missingJobFields
                  .map((field) => field.label)
                  .join(", ") })}
              </Typography>
            )}
            {user ? (
              <Stack direction="row" spacing={1} mb={1.5}>
                <TextField
                  size="small"
                  fullWidth
                  label={savedId ? t(K + "savedAs") : t(K + "saveAs")}
                  placeholder={defaultTitle()}
                  value={savedTitle}
                  onChange={(event) => setSavedTitle(event.target.value)}
                />
                <ActionButton
                  size="small"
                  startIcon={<BookmarkAddOutlinedIcon />}
                  loading={busy === "save"}
                  disabled={busy !== "" || !jobReady || !output.trim()}
                  onClick={() => void saveLetter()}
                  sx={{ whiteSpace: "nowrap" }}
                >
                  {savedId ? t(K + "update") : t(K + "save")}
                </ActionButton>
              </Stack>
            ) : (
              <Box mb={1.5}>{savedPanel}</Box>
            )}
            {showingTailored ? (
              <TextField
                fullWidth
                multiline
                minRows={18}
                value={tailored}
                onChange={(event) => setTailored(event.target.value)}
                inputProps={{ "aria-label": t(K + "aiAria") }}
                sx={{
                  "& .MuiInputBase-root": {
                    bgcolor: "#fff",
                    color: "#111827",
                    fontFamily: 'Georgia, "Times New Roman", serif',
                    fontSize: 15,
                    lineHeight: 1.6,
                  },
                }}
              />
            ) : (
              <Box
                aria-label={t(K + "previewAria")}
                sx={{
                  p: { xs: 2, sm: 3 },
                  borderRadius: 1,
                  bgcolor: "#fff",
                  color: "#111827",
                  fontFamily: 'Georgia, "Times New Roman", serif',
                  fontSize: 15,
                  lineHeight: 1.6,
                  whiteSpace: "pre-wrap",
                  wordBreak: "break-word",
                  minHeight: 300,
                }}
              >
                {letter.split(/(\[[^\]\n]+\])/g).map((part, index) =>
                  /^\[[^\]\n]+\]$/.test(part) ? (
                    <Box
                      component="mark"
                      key={index}
                      sx={{
                        bgcolor: "rgba(250,204,21,0.45)",
                        color: "inherit",
                        px: 0.25,
                        borderRadius: 0.5,
                      }}
                    >
                      {part}
                    </Box>
                  ) : (
                    part
                  ),
                )}
              </Box>
            )}
            <Typography
              variant="caption"
              color="text.secondary"
              component="p"
              mt={1}
            >
              {showingTailored
                ? t(K + "aiEditHint")
                : t(K + "labelsHint")}
            </Typography>
            {user && <Box mt={2}>{savedPanel}</Box>}
          </Box>
        </Box>
      </Stack>
    </PageContainer>
  );
}
