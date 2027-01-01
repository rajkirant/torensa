import { useTranslation } from "react-i18next";
import i18n from "i18next";
import type React from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import CircularProgress from "@mui/material/CircularProgress";
import Alert from "@mui/material/Alert";
import FormControl from "@mui/material/FormControl";
import InputLabel from "@mui/material/InputLabel";
import MenuItem from "@mui/material/MenuItem";
import Select from "@mui/material/Select";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import Dialog from "@mui/material/Dialog";
import DialogTitle from "@mui/material/DialogTitle";
import DialogContent from "@mui/material/DialogContent";
import DialogActions from "@mui/material/DialogActions";
import Stack from "@mui/material/Stack";
import IconButton from "@mui/material/IconButton";
import Chip from "@mui/material/Chip";
import List from "@mui/material/List";
import ListItemButton from "@mui/material/ListItemButton";
import ListItemText from "@mui/material/ListItemText";
import Divider from "@mui/material/Divider";
import TableChartIcon from "@mui/icons-material/TableChart";
import ChevronLeftIcon from "@mui/icons-material/ChevronLeft";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import CloseIcon from "@mui/icons-material/Close";
import readXlsxFile, { type CellValue, type Schema } from "read-excel-file";
import { apiFetch } from "../../utils/api";
import { formatApiError } from "../../utils/apiError";
import FilePickerButton from "../../components/inputs/FilePickerButton";
import { TransparentButton } from "../../components/buttons/TransparentButton";

const K = "tools.importFromExcelAccordion.";

type SMTPConfig = {
  id: number;
  smtp_email: string;
  provider: string;
};

type Props = {
  smtpConfigs: SMTPConfig[];
  selectedConfigId: number | "";
  setSelectedConfigId: (id: number | "") => void;
};

type ExcelRecord = Record<string, string>;
type SpreadsheetRows = string[][];

type SavedCsvMeta = {
  id: number;
  name: string;
  updated_at: string;
};

// "First Name" -> "First_Name"
function headerToKey(header: string) {
  return header.trim().replace(/\s+/g, "_");
}

function ensureSupportedSpreadsheet(file: File) {
  if (!/\.(xlsx|csv)$/i.test(file.name)) {
    throw new Error(i18n.t(K + "errType"));
  }
}

function parseCsvFile(file: File): Promise<SpreadsheetRows> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const text = e.target?.result as string;
        const lines = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
        const rows: SpreadsheetRows = [];
        for (const line of lines) {
          if (!line.trim()) continue;
          // Handle quoted fields
          const cells: string[] = [];
          let current = "";
          let inQuotes = false;
          for (let i = 0; i < line.length; i++) {
            const ch = line[i];
            if (ch === '"') {
              if (inQuotes && line[i + 1] === '"') { current += '"'; i++; }
              else { inQuotes = !inQuotes; }
            } else if (ch === "," && !inQuotes) {
              cells.push(current.trim());
              current = "";
            } else {
              current += ch;
            }
          }
          cells.push(current.trim());
          rows.push(cells);
        }
        resolve(rows);
      } catch (err) {
        reject(err);
      }
    };
    reader.onerror = () => reject(new Error(i18n.t(K + "errCsvRead")));
    reader.readAsText(file);
  });
}

function parseSpreadsheetCell(value: CellValue): string {
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

function buildSchema(headers: string[]): Schema<ExcelRecord> {
  const schema: Schema<ExcelRecord> = {};
  for (const header of headers) {
    schema[header] = {
      column: header,
      type: parseSpreadsheetCell,
    };
  }
  return schema;
}

function validateHeaders(headers: string[]) {
  if (!headers.length || headers.every((h) => !h)) {
    throw new Error(i18n.t(K + "errHeader"));
  }
  if (headers.some((h) => !h)) {
    throw new Error(i18n.t(K + "errHeaderEmpty"));
  }

  const seen = new Set<string>();
  for (const header of headers) {
    const normalized = header.toLowerCase();
    if (seen.has(normalized)) {
      throw new Error(i18n.t(K + "errDup", { header }));
    }
    seen.add(normalized);
  }
}

function applyDollarTemplate(template: string, vars: Record<string, string>) {
  const ESC = "__DOLLAR_ESC__";
  const withEscaped = template.replace(/\$\$/g, ESC);

  const replaced = withEscaped.replace(/\$([A-Za-z0-9_]+)/g, (full, key) => {
    if (Object.prototype.hasOwnProperty.call(vars, key)) {
      const v = vars[key];
      return v == null ? "" : String(v);
    }
    return full; // keep unknown placeholders visible
  });

  return replaced.replaceAll(ESC, "$");
}

function extractPlaceholderKeys(subject: string, body: string) {
  const text = `${subject}\n${body}`.replace(/\$\$/g, ""); // ignore escaped $$
  const re = /\$([A-Za-z0-9_]+)/g;
  const keys = new Set<string>();
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) keys.add(m[1]);
  return Array.from(keys);
}

function buildRowVars(headers: string[], row: string[]) {
  const vars: Record<string, string> = {};
  headers.forEach((h, i) => {
    if (!h) return;
    const raw = row?.[i];
    const val = raw == null ? "" : String(raw);

    // recommended key
    vars[headerToKey(h)] = val;

    // also keep original header (won't match if it has spaces, but harmless)
    vars[h] = val;
  });
  return vars;
}

function insertAtCursor(
  el: HTMLInputElement | HTMLTextAreaElement | null,
  text: string,
  setValue: (v: string) => void,
  currentValue: string,
) {
  if (!el) {
    setValue(currentValue + text);
    return;
  }
  const start = el.selectionStart ?? currentValue.length;
  const end = el.selectionEnd ?? currentValue.length;

  const next = currentValue.slice(0, start) + text + currentValue.slice(end);
  setValue(next);

  requestAnimationFrame(() => {
    el.focus();
    const pos = start + text.length;
    el.setSelectionRange(pos, pos);
  });
}

export default function SendEmailAccordion({
  smtpConfigs,
  selectedConfigId,
  setSelectedConfigId,
}: Props) {
  const { t } = useTranslation();
  // Excel state
  const [fileName, setFileName] = useState<string | null>(null);
  const [headers, setHeaders] = useState<string[]>([]);
  const [rows, setRows] = useState<SpreadsheetRows>([]);
  const [emailColumn, setEmailColumn] = useState<string>("");

  // Email compose state
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [files, setFiles] = useState<FileList | null>(null);

  // UX state
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  // Cursor tracking for placeholder insert
  const [activeField, setActiveField] = useState<"subject" | "body">("body");
  const subjectRef = useRef<HTMLInputElement | null>(null);
  const bodyRef = useRef<HTMLInputElement | null>(null);

  // Preview state
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewIndex, setPreviewIndex] = useState(0);

  // CSV Builder picker state
  const [csvPickerOpen, setCsvPickerOpen] = useState(false);
  const [savedCsvs, setSavedCsvs] = useState<SavedCsvMeta[]>([]);
  const [csvPickerLoading, setCsvPickerLoading] = useState(false);
  const [csvPickerError, setCsvPickerError] = useState("");

  const hasExcel = !!fileName && headers.length > 0 && rows.length > 0;

  async function handleExcelChange(files: FileList | null) {
    const file = files?.[0];
    if (!file) return;

    setError("");
    setSuccess("");

    try {
      ensureSupportedSpreadsheet(file);

      let sheetRows: SpreadsheetRows;

      if (/\.csv$/i.test(file.name)) {
        sheetRows = await parseCsvFile(file);
        if (sheetRows.length === 0) throw new Error(t(K + "errCsvEmpty"));
        const cleanHeaders = sheetRows[0].map((h) => String(h ?? "").trim());
        validateHeaders(cleanHeaders);
        sheetRows = [cleanHeaders, ...sheetRows.slice(1)];
      } else {
        const parsedRows = await readXlsxFile(file, { trim: false });
        const headerRow = parsedRows[0] || [];
        const cleanHeaders = headerRow.map((h) => (h == null ? "" : String(h).trim()));

        validateHeaders(cleanHeaders);

        const { rows: schemaRows, errors } = await readXlsxFile<ExcelRecord>(file, {
          schema: buildSchema(cleanHeaders),
          trim: false,
          schemaPropertyValueForMissingValue: "",
        });

        if (errors.length > 0) {
          const firstError = errors[0];
          throw new Error(
            t(K + "errValue", { row: firstError.row, column: firstError.column }),
          );
        }

        sheetRows = [
          cleanHeaders,
          ...schemaRows.map((record) =>
            cleanHeaders.map((header) => record[header] ?? ""),
          ),
        ];
      }

      if (sheetRows.length <= 1) {
        throw new Error(t(K + "errNoRows"));
      }

      const cleanHeaders = sheetRows[0];
      setFileName(file.name);
      setHeaders(cleanHeaders);
      setRows(sheetRows);

      const autoEmailHeader =
        cleanHeaders.find((h) => h.toLowerCase().includes("email")) ||
        cleanHeaders[0] ||
        "";

      setEmailColumn(autoEmailHeader);
    } catch (err) {
      console.error("File parse error:", err);
      setFileName(null);
      setHeaders([]);
      setRows([]);
      setEmailColumn("");
      setError(
        err instanceof Error ? err.message : t(K + "errRead"),
      );
    }
  }

  const openCsvPicker = useCallback(async () => {
    setCsvPickerError("");
    setSavedCsvs([]);
    setCsvPickerOpen(true);
    setCsvPickerLoading(true);
    try {
      const res = await apiFetch("/api/csv/", { credentials: "include" });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.detail ?? i18n.t(K + "errSaved"));
      setSavedCsvs(data);
    } catch (err) {
      setCsvPickerError(err instanceof Error ? err.message : i18n.t(K + "errSaved"));
    } finally {
      setCsvPickerLoading(false);
    }
  }, []);

  const handleSelectSavedCsv = useCallback(async (id: number, name: string) => {
    setCsvPickerError("");
    setCsvPickerLoading(true);
    try {
      const res = await apiFetch(`/api/csv/${id}/`, { credentials: "include" });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.detail ?? i18n.t(K + "errLoad"));

      const content: string = data.content;
      const lines = content.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
      const parseRow = (line: string): string[] => {
        const cells: string[] = [];
        let current = "";
        let inQuotes = false;
        for (let i = 0; i < line.length; i++) {
          const ch = line[i];
          if (ch === '"') {
            if (inQuotes && line[i + 1] === '"') { current += '"'; i++; }
            else { inQuotes = !inQuotes; }
          } else if (ch === "," && !inQuotes) {
            cells.push(current.trim());
            current = "";
          } else {
            current += ch;
          }
        }
        cells.push(current.trim());
        return cells;
      };

      const nonEmpty = lines.filter((l) => l.trim());
      if (nonEmpty.length === 0) throw new Error(i18n.t(K + "csvEmpty"));
      const sheetRows = nonEmpty.map(parseRow);
      const cleanHeaders = sheetRows[0].map((h) => String(h ?? "").trim());
      validateHeaders(cleanHeaders);
      if (sheetRows.length <= 1) throw new Error(i18n.t(K + "errNoRows"));

      setFileName(name);
      setHeaders(cleanHeaders);
      setRows(sheetRows);
      const autoEmailHeader =
        cleanHeaders.find((h) => h.toLowerCase().includes("email")) || cleanHeaders[0] || "";
      setEmailColumn(autoEmailHeader);
      setError("");
      setSuccess("");
      setCsvPickerOpen(false);
    } catch (err) {
      setCsvPickerError(err instanceof Error ? err.message : i18n.t(K + "errLoad"));
    } finally {
      setCsvPickerLoading(false);
    }
  }, []);

  function handleInsertHeader(header: string) {
    const token = `$${headerToKey(header)}`;
    if (activeField === "subject") {
      insertAtCursor(subjectRef.current, token, setSubject, subject);
    } else {
      insertAtCursor(bodyRef.current as any, token, setBody, body);
    }
  }

  const placeholderKeys = useMemo(
    () => extractPlaceholderKeys(subject, body),
    [subject, body],
  );

  /**
   * This is the JSON you said you want to send to the server BEFORE/WHILE updating bulk API:
   * recipientsPayload = [{ to, vars: {Key:Value, ...} }]
   * vars includes ONLY keys referenced by placeholders (placeholderKeys)
   */
  const recipientsPayload = useMemo(() => {
    if (!hasExcel || !emailColumn) return [];

    const emailIndex = headers.indexOf(emailColumn);
    if (emailIndex === -1) return [];

    return rows.slice(1).flatMap((row) => {
      const rawTo = row?.[emailIndex];
      const toValue = rawTo == null ? "" : String(rawTo).trim();
      if (!toValue) return [];

      const fullVars = buildRowVars(headers, row);

      const selectedVars: Record<string, string> = {};
      for (const k of placeholderKeys) {
        selectedVars[k] = Object.prototype.hasOwnProperty.call(fullVars, k)
          ? (fullVars[k] ?? "")
          : "";
      }

      const recipients = toValue
        .split(/[,\n;]+/)
        .map((email) => email.trim())
        .filter(Boolean);

      return recipients.map((email) => ({ to: email, vars: { ...selectedVars } }));
    });
  }, [hasExcel, emailColumn, headers, rows, placeholderKeys]);

  const previewItems = useMemo(() => {
    return recipientsPayload.map((r) => ({
      to: r.to,
      subject: applyDollarTemplate(subject, r.vars),
      body: applyDollarTemplate(body, r.vars),
      vars: r.vars,
    }));
  }, [recipientsPayload, subject, body]);

  const current = previewItems[previewIndex];

  function openPreview() {
    setError("");
    setSuccess("");

    if (!selectedConfigId) {
      setError(t(K + "errSmtp"));
      return;
    }
    if (!hasExcel) {
      setError(t(K + "errImport"));
      return;
    }
    if (!recipientsPayload.length) {
      setError(t(K + "errNoEmails"));
      return;
    }
    if (subject.trim().length < 3) {
      setError(t(K + "errSubject"));
      return;
    }
    if (body.trim().length < 10) {
      setError(t(K + "errMessage"));
      return;
    }

    setPreviewIndex(0);
    setPreviewOpen(true);
  }

  function closePreview() {
    setPreviewOpen(false);
  }

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setSuccess("");

    if (!selectedConfigId) {
      setError(t(K + "errSmtp"));
      return;
    }
    if (!hasExcel) {
      setError(t(K + "errImport"));
      return;
    }
    if (!recipientsPayload.length) {
      setError(t(K + "errNoEmails"));
      return;
    }
    if (subject.trim().length < 3) {
      setError(t(K + "errSubject"));
      return;
    }
    if (body.trim().length < 10) {
      setError(t(K + "errMessage"));
      return;
    }

    setSending(true);

    try {
      // We send multipart FormData so attachments work.
      // Your updated backend supports "new mode" when subject_template/body_template/recipients exist.
      const formData = new FormData();
      formData.append("smtp_config_id", String(selectedConfigId));
      formData.append("subject_template", subject);
      formData.append("body_template", body);
      formData.append("recipients", JSON.stringify(recipientsPayload));
      formData.append("placeholder_keys", JSON.stringify(placeholderKeys));
      formData.append("email_column", emailColumn); // optional, for your tracking/debug

      files &&
        Array.from(files).forEach((f) => formData.append("attachments", f));

      const res = await apiFetch("/api/send-email/", {
        method: "POST",
        credentials: "include",
        body: formData,
      });

      const data = await res.json();

      if (!res.ok) {
        setError(formatApiError(data, t(K + "errSend1")));
        return;
      }

      setSuccess(
        t(K + "sent", { n: recipientsPayload.length }),
      );
      setPreviewOpen(false);
    } catch (err) {
      console.error(err);
      setError(t(K + "errSend2"));
    } finally {
      setSending(false);
    }
  }

  return (
    <Box component="form" onSubmit={handleSend}>
      {/* 1) Excel Upload */}
      <Box sx={{ mb: 2 }}>
        <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
          <FilePickerButton
            variant="outlined"
            type="button"
            label={t(K + "import")}
            accept=".xlsx,.csv"
            onFilesSelected={handleExcelChange}
            resetAfterSelect
          />
          <Button
            variant="outlined"
            startIcon={<TableChartIcon />}
            onClick={openCsvPicker}
            type="button"
          >
            {t(K + "fromBuilder")}
          </Button>
        </Stack>
        {fileName && (
          <Typography variant="caption" sx={{ display: "block", mt: 1 }}>
            {t(K + "selectedFile", { fileName })}
          </Typography>
        )}
      </Box>

      {/* CSV Builder picker dialog */}
      <Dialog open={csvPickerOpen} onClose={() => setCsvPickerOpen(false)} maxWidth="sm" fullWidth>
        <DialogTitle>
          {t(K + "selectSaved")}
          <IconButton
            onClick={() => setCsvPickerOpen(false)}
            sx={{ position: "absolute", right: 8, top: 8 }}
            size="small"
          >
            <CloseIcon />
          </IconButton>
        </DialogTitle>
        <DialogContent dividers sx={{ p: 0, minHeight: 120 }}>
          {csvPickerLoading && (
            <Box sx={{ display: "flex", justifyContent: "center", p: 3 }}>
              <CircularProgress size={28} />
            </Box>
          )}
          {csvPickerError && !csvPickerLoading && (
            <Alert severity="error" sx={{ m: 2 }}>{csvPickerError}</Alert>
          )}
          {!csvPickerLoading && !csvPickerError && savedCsvs.length === 0 && (
            <Typography color="text.secondary" sx={{ p: 3, textAlign: "center" }}>
              {t(K + "noSaved")}
            </Typography>
          )}
          {!csvPickerLoading && savedCsvs.length > 0 && (
            <List disablePadding>
              {savedCsvs.map((csv, i) => (
                <Box key={csv.id}>
                  <ListItemButton onClick={() => handleSelectSavedCsv(csv.id, csv.name)}>
                    <ListItemText
                      primary={csv.name}
                      secondary={t(K + "updated", { time: new Date(csv.updated_at).toLocaleString() })}
                    />
                  </ListItemButton>
                  {i < savedCsvs.length - 1 && <Divider />}
                </Box>
              ))}
            </List>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setCsvPickerOpen(false)}>{t(K + "cancel")}</Button>
        </DialogActions>
      </Dialog>

      {/* 2) Column headers + email column selection */}
      {hasExcel && (
        <Box sx={{ mb: 2 }}>
          <Alert severity="info" sx={{ mb: 1 }}>
            {t(K + "chip1")}{" "}
            <b>$First_Name</b>{t(K + "chip3")}{" "} <b>$$</b> {" "}{t(K + "chip4")}
          </Alert>

          <Typography variant="body2" sx={{ mb: 1 }}>
            {t(K + "headers")}
          </Typography>

          <Stack direction="row" spacing={1} flexWrap="wrap" sx={{ mb: 2 }}>
            {headers.map((h, i) => (
              <Chip
                key={i}
                label={h || "(empty)"}
                size="small"
                variant="outlined"
                onClick={() => {
                  if (!h) return;
                  handleInsertHeader(h);
                }}
                sx={{ cursor: h ? "pointer" : "default" }}
              />
            ))}
          </Stack>

          <FormControl fullWidth size="small">
            <InputLabel id="email-column-label">{t(K + "emailCol")}</InputLabel>
            <Select
              labelId="email-column-label"
              label={t(K + "emailCol")}
              value={emailColumn}
              onChange={(e) => setEmailColumn(e.target.value as string)}
            >
              {headers.map((h, i) => (
                <MenuItem key={i} value={h}>
                  {h || "(empty)"}
                </MenuItem>
              ))}
            </Select>
          </FormControl>

          {!!placeholderKeys.length && (
            <Typography
              variant="caption"
              sx={{ display: "block", mt: 1 }}
              color="text.secondary"
            >
              {t(K + "detected", { keys: placeholderKeys.map((k) => `$${k}`).join(", ") })}
            </Typography>
          )}
        </Box>
      )}

      {/* 3) SMTP selector */}
      <FormControl fullWidth sx={{ mb: 2 }} disabled={!hasExcel}>
        <InputLabel id="smtp-select-label">
          {t(K + "smtp")}
        </InputLabel>
        <Select
          labelId="smtp-select-label"
          value={selectedConfigId}
          label={t(K + "smtp")}
          onChange={(e) => setSelectedConfigId(e.target.value as number)}
          required
        >
          <MenuItem value="">
            <em>{t(K + "account")}</em>
          </MenuItem>
          {smtpConfigs.map((cfg) => (
            <MenuItem key={cfg.id} value={cfg.id}>
              {cfg.smtp_email} (OAuth)
            </MenuItem>
          ))}
        </Select>
      </FormControl>

      {/* 4) Subject + Body */}
      {hasExcel && (
        <>
          <TextField
            label={t(K + "subject")}
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            fullWidth
            margin="normal"
            helperText={t(K + "subjectHint")}
            inputRef={subjectRef}
            onFocus={() => setActiveField("subject")}
            onClick={() => setActiveField("subject")}
          />

          <TextField
            label={t(K + "message")}
            multiline
            rows={6}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            fullWidth
            margin="normal"
            helperText={t(K + "messageHint")}
            inputRef={bodyRef}
            onFocus={() => setActiveField("body")}
            onClick={() => setActiveField("body")}
          />
        </>
      )}

      {/* 5) Attachments */}
      {hasExcel && (
        <Box sx={{ mt: 2 }}>
          <Typography variant="body2" sx={{ mb: 1 }}>
            {t(K + "attachments")}
          </Typography>
          <FilePickerButton
            variant="outlined"
            label={t(K + "choose")}
            multiple
            onFilesSelected={setFiles}
          />
          {files && (
            <Typography variant="caption" sx={{ ml: 2 }}>
              {t(K + "selected", { n: files.length })}
            </Typography>
          )}
        </Box>
      )}

      {/* Alerts */}
      {error && (
        <Alert severity="error" sx={{ mt: 3 }}>
          {error}
        </Alert>
      )}
      {success && (
        <Alert severity="success" sx={{ mt: 3 }}>
          {success}
        </Alert>
      )}

      {/* Actions: Preview + Send */}
      {hasExcel && (
        <Stack direction="row" spacing={1} sx={{ mt: 3 }}>
          <TransparentButton
            label={t(K + "preview")}
            type="button"
            fullWidth
            disabled={sending || smtpConfigs.length === 0}
            onClick={openPreview}
            sx={{
              py: 1.2,
              fontWeight: 700,
              borderRadius: 2,
            }}
          />

          <Button
            type="submit"
            variant="contained"
            fullWidth
            disabled={sending || smtpConfigs.length === 0}
            sx={{
              py: 1.2,
              fontWeight: 700,
              textTransform: "none",
              borderRadius: 2,
            }}
          >
            {sending ? (
              <>
                <CircularProgress size={20} sx={{ color: "inherit", mr: 1 }} />
                {t(K + "sending")}
              </>
            ) : (
              t(K + "send")
            )}
          </Button>
        </Stack>
      )}

      {/* Preview Dialog */}
      <Dialog open={previewOpen} onClose={closePreview} fullWidth maxWidth="md">
        <DialogTitle sx={{ pr: 6 }}>
          {t(K + "preview")}
          <IconButton
            onClick={closePreview}
            size="small"
            sx={{ position: "absolute", right: 12, top: 12 }}
            aria-label={t(K + "endPreview")}
          >
            <CloseIcon />
          </IconButton>
        </DialogTitle>

        <DialogContent dividers>
          {previewItems.length === 0 ? (
            <Alert severity="warning">
              {t(K + "nothing")}
            </Alert>
          ) : (
            <>
              <Stack
                direction="row"
                alignItems="center"
                justifyContent="space-between"
                sx={{ mb: 2 }}
              >
                <Typography variant="body2" color="text.secondary">
                  {t(K + "emailOf", { n: previewIndex + 1, total: previewItems.length })}
                </Typography>

                <Stack direction="row" spacing={1} alignItems="center">
                  <IconButton
                    onClick={() => setPreviewIndex((i) => Math.max(0, i - 1))}
                    disabled={previewIndex === 0}
                    aria-label={t(K + "prev")}
                  >
                    <ChevronLeftIcon />
                  </IconButton>
                  <IconButton
                    onClick={() =>
                      setPreviewIndex((i) =>
                        Math.min(previewItems.length - 1, i + 1),
                      )
                    }
                    disabled={previewIndex >= previewItems.length - 1}
                    aria-label={t(K + "next")}
                  >
                    <ChevronRightIcon />
                  </IconButton>
                </Stack>
              </Stack>

              {current && (
                <Box>
                  <Typography variant="body2" sx={{ mb: 0.5 }}>
                    {t(K + "to")}
                  </Typography>
                  <Typography
                    variant="body2"
                    color="text.secondary"
                    sx={{ mb: 2 }}
                  >
                    {current.to}
                  </Typography>

                  <Typography variant="body2" sx={{ mb: 0.5 }}>
                    {t(K + "subjectL")}
                  </Typography>
                  <Typography
                    variant="body2"
                    color="text.secondary"
                    sx={{ mb: 2 }}
                  >
                    {current.subject || t(K + "subjectEmpty")}
                  </Typography>

                  <Typography variant="body2" sx={{ mb: 0.5 }}>
                    {t(K + "messageL")}
                  </Typography>
                  <Typography
                    variant="body2"
                    color="text.secondary"
                    sx={{ whiteSpace: "pre-wrap" }}
                  >
                    {current.body || t(K + "bodyEmpty")}
                  </Typography>

                  {!!Object.keys(current.vars).length && (
                    <Box sx={{ mt: 2 }}>
                      <Typography variant="caption" color="text.secondary">
                        {t(K + "vars")}
                      </Typography>
                      <Typography
                        variant="caption"
                        color="text.secondary"
                        sx={{ display: "block", whiteSpace: "pre-wrap" }}
                      >
                        {JSON.stringify(current.vars, null, 2)}
                      </Typography>
                    </Box>
                  )}
                </Box>
              )}
            </>
          )}
        </DialogContent>

        <DialogActions>
          <Button onClick={closePreview} variant="outlined">
            {t(K + "endPreview2")}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
