import { useTranslation } from "react-i18next";
import i18n from "i18next";
import { useState } from "react";
import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import LinearProgress from "@mui/material/LinearProgress";
import TextField from "@mui/material/TextField";
import PageContainer from "../components/PageContainer";
import ToolStatusAlerts from "../components/alerts/ToolStatusAlerts";
import { ActionButton } from "../components/buttons/ActionButton";
import FileDropZone from "../components/inputs/FileDropZone";
import TextSnippetIcon from "@mui/icons-material/TextSnippet";
import ContentCopyIcon from "@mui/icons-material/ContentCopy";
import DownloadIcon from "@mui/icons-material/Download";
import downloadBlob from "../utils/downloadBlob";
import { useLanguage } from "../utils/language";
import {
  extractPdfText,
  PdfPasswordError,
  type ExtractProgress,
} from "../utils/pdfTextExtract";

const K = "tools.pdfTextExtractor.";

const ACCEPT_TYPES = ".pdf,application/pdf";

function progressLabel(p: ExtractProgress | null) {
  if (!p) return i18n.t(K + "opening");
  if (p.stage === "loading-ocr") {
    return i18n.t(K + "loadingOcr", { page: p.page });
  }
  if (p.stage === "ocr") {
    return i18n.t(K + "ocr", { page: p.page, pages: p.pages });
  }
  return i18n.t(K + "reading", { page: p.page, pages: p.pages });
}

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export default function PdfTextExtractor() {
  const { t } = useTranslation();
  const { language } = useLanguage();
  const [file, setFile] = useState<File | null>(null);
  const [progress, setProgress] = useState<ExtractProgress | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [extractedText, setExtractedText] = useState<string>("");
  const [copied, setCopied] = useState(false);

  const onFileSelected = (files: FileList | null) => {
    if (!files?.length) return;
    setFile(files[0]);
    setExtractedText("");
    setError(null);
    setSuccess(null);
  };

  const clearSelection = () => {
    setFile(null);
    setExtractedText("");
    setError(null);
    setSuccess(null);
  };

  const handleExtract = async () => {
    if (!file) return;

    setLoading(true);
    setError(null);
    setSuccess(null);
    setExtractedText("");
    setProgress(null);

    try {
      // Runs in the browser: the PDF is never uploaded.
      const result = await extractPdfText(file, language, setProgress);
      setExtractedText(result.text);
      if (result.text.length === 0) {
        setSuccess(
          t(K + "noText"),
        );
      } else {
        const scanned =
          result.ocrPages > 0
            ? t(K + "ocrCount", { n: result.ocrPages })
            : "";
        setSuccess(
          t(K + "extracted", { chars: result.text.length.toLocaleString(), pages: result.pages, scanned }),
        );
      }
    } catch (err: unknown) {
      if (err instanceof PdfPasswordError) {
        setError(
          t(K + "errPassword"),
        );
      } else {
        setError(
          err instanceof Error && err.message
            ? t(K + "errFailedMsg", { message: err.message })
            : t(K + "errFailed"),
        );
      }
    } finally {
      setLoading(false);
      setProgress(null);
    }
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(extractedText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError(t(K + "errCopy"));
    }
  };

  const handleDownload = () => {
    const blob = new Blob([extractedText], {
      type: "text/plain;charset=utf-8",
    });
    const name = file
      ? file.name.replace(/\.pdf$/i, ".txt")
      : "extracted-text.txt";
    downloadBlob(blob, name);
  };

  return (
    <PageContainer>
      <ToolStatusAlerts error={error} success={success} />

      <Stack spacing={3} sx={{ maxWidth: 640 }}>
        <Box>
          <FileDropZone
            accept={ACCEPT_TYPES}
            disabled={loading}
            onFilesSelected={onFileSelected}
            onClear={clearSelection}
            clearDisabled={loading || !file}
            fileType="pdf"
            label={file ? file.name : t(K + "drop")}
          />
          {file && (
            <Typography
              variant="caption"
              color="text.secondary"
              sx={{ mt: 0.5, display: "block" }}
            >
              {file.name} &bull; {formatBytes(file.size)}
            </Typography>
          )}
        </Box>

        <ActionButton
          onClick={handleExtract}
          disabled={!file || loading}
          startIcon={<TextSnippetIcon />}
        >
          {loading ? t(K + "extracting") : t(K + "extract")}
        </ActionButton>

        {loading && (
          <Box>
            <LinearProgress />
            <Typography
              variant="caption"
              color="text.secondary"
              sx={{ mt: 0.5 }}
            >
              {progressLabel(progress)}
            </Typography>
          </Box>
        )}

        {extractedText && (
          <>
            <TextField
              multiline
              minRows={8}
              maxRows={24}
              fullWidth
              value={extractedText}
              slotProps={{ input: { readOnly: true } }}
              label={t(K + "result")}
            />

            <Stack direction="row" spacing={2}>
              <ActionButton
                onClick={handleCopy}
                startIcon={<ContentCopyIcon />}
                variant="outlined"
              >
                {copied ? t(K + "copied") : t(K + "copy")}
              </ActionButton>
              <ActionButton
                onClick={handleDownload}
                startIcon={<DownloadIcon />}
                variant="outlined"
              >
                {t(K + "download")}
              </ActionButton>
            </Stack>
          </>
        )}
      </Stack>
    </PageContainer>
  );
}
