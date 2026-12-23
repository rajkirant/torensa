import { useState } from "react";
import * as pdfjsLib from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { PDFDocument } from "pdf-lib";

import Box from "@mui/material/Box";
import Chip from "@mui/material/Chip";
import LinearProgress from "@mui/material/LinearProgress";
import Stack from "@mui/material/Stack";
import ToggleButton from "@mui/material/ToggleButton";
import ToggleButtonGroup from "@mui/material/ToggleButtonGroup";
import Typography from "@mui/material/Typography";
import CompressIcon from "@mui/icons-material/Compress";
import DownloadIcon from "@mui/icons-material/Download";

import PageContainer from "../components/PageContainer";
import FileDropZone from "../components/inputs/FileDropZone";
import ToolStatusAlerts from "../components/alerts/ToolStatusAlerts";
import { ActionButton } from "../components/buttons/ActionButton";
import downloadBlob from "../utils/downloadBlob";

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

type Level = "lossless" | "light" | "medium" | "strong";

const LEVELS: Record<
  Exclude<Level, "lossless">,
  { dpi: number; quality: number }
> = {
  light: { dpi: 150, quality: 0.8 },
  medium: { dpi: 120, quality: 0.65 },
  strong: { dpi: 96, quality: 0.5 },
};

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

function baseName(name: string) {
  return name.replace(/\.pdf$/i, "") || "document";
}

function canvasToJpeg(canvas: HTMLCanvasElement, quality: number) {
  return new Promise<Uint8Array>((resolve, reject) => {
    canvas.toBlob(
      async (blob) => {
        if (!blob) return reject(new Error("Could not encode a page."));
        resolve(new Uint8Array(await blob.arrayBuffer()));
      },
      "image/jpeg",
      quality,
    );
  });
}

async function compressLossless(bytes: ArrayBuffer) {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  return doc.save({ useObjectStreams: true });
}

async function compressAsImages(
  bytes: ArrayBuffer,
  level: Exclude<Level, "lossless">,
  onProgress: (done: number, total: number) => void,
) {
  const { dpi, quality } = LEVELS[level];
  const scale = dpi / 72;
  const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(bytes) })
    .promise;
  const out = await PDFDocument.create();
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas is not available in this browser.");

  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const base = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale });
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvas, canvasContext: ctx, viewport }).promise;
    const jpg = await out.embedJpg(await canvasToJpeg(canvas, quality));
    const p = out.addPage([base.width, base.height]);
    p.drawImage(jpg, { x: 0, y: 0, width: base.width, height: base.height });
    page.cleanup();
    onProgress(i, pdf.numPages);
  }
  await pdf.destroy();
  return out.save({ useObjectStreams: true });
}

export default function PdfCompressor() {
  const [file, setFile] = useState<File | null>(null);
  const [level, setLevel] = useState<Level>("medium");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number }>();
  const [result, setResult] = useState<Blob | null>(null);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const onFiles = (files: FileList | null) => {
    const f = files?.[0];
    setResult(null);
    setError("");
    setSuccess("");
    if (!f) return;
    if (!/\.pdf$/i.test(f.name) && f.type !== "application/pdf") {
      setError("Please choose a PDF file.");
      return;
    }
    setFile(f);
  };

  const compress = async () => {
    if (!file) return;
    setBusy(true);
    setError("");
    setSuccess("");
    setResult(null);
    setProgress(undefined);
    try {
      const bytes = await file.arrayBuffer();
      const out =
        level === "lossless"
          ? await compressLossless(bytes)
          : await compressAsImages(bytes, level, (done, total) =>
              setProgress({ done, total }),
            );
      const blob = new Blob([out as BlobPart], { type: "application/pdf" });
      setResult(blob);
      if (blob.size >= file.size) {
        setSuccess(
          "This PDF is already well compressed. The new file is not smaller, so keep your original or try a stronger level.",
        );
      } else {
        const saved = Math.round((1 - blob.size / file.size) * 100);
        setSuccess(
          `Done. ${formatBytes(file.size)} to ${formatBytes(blob.size)} (${saved}% smaller).`,
        );
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : "";
      setError(
        /password|encrypt/i.test(msg)
          ? "This PDF is password protected. Remove the password first, then try again."
          : `Could not compress this PDF. ${msg}`,
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <PageContainer maxWidth={760}>
      <Stack spacing={2.5}>
        <FileDropZone
          accept="application/pdf,.pdf"
          disabled={busy}
          onFilesSelected={onFiles}
          onClear={() => {
            setFile(null);
            setResult(null);
            setError("");
            setSuccess("");
          }}
          clearDisabled={!file || busy}
          fileType="pdf"
          label="Drop a PDF here or click to choose"
        />

        {file && (
          <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
            <Typography variant="body2" sx={{ fontWeight: 600 }}>
              {file.name}
            </Typography>
            <Chip size="small" label={formatBytes(file.size)} />
          </Stack>
        )}

        <Box>
          <Typography variant="subtitle2" sx={{ mb: 1 }}>
            Compression level
          </Typography>
          <ToggleButtonGroup
            exclusive
            size="small"
            value={level}
            onChange={(_, v) => v && setLevel(v)}
            disabled={busy}
            sx={{ flexWrap: "wrap" }}
          >
            <ToggleButton value="lossless">Lossless</ToggleButton>
            <ToggleButton value="light">Light</ToggleButton>
            <ToggleButton value="medium">Medium</ToggleButton>
            <ToggleButton value="strong">Strong</ToggleButton>
          </ToggleButtonGroup>
          <Typography
            variant="caption"
            color="text.secondary"
            sx={{ display: "block", mt: 1 }}
          >
            {level === "lossless"
              ? "Rewrites the file structure only. Text stays selectable and nothing loses quality, but savings are usually small."
              : `Turns each page into a JPEG image at ${LEVELS[level].dpi} DPI. Best for scans and photo heavy PDFs. Text will no longer be selectable.`}
          </Typography>
        </Box>

        <Stack direction="row" spacing={1.5} flexWrap="wrap">
          <ActionButton
            onClick={compress}
            disabled={!file || busy}
            loading={busy}
            startIcon={<CompressIcon />}
          >
            Compress PDF
          </ActionButton>
          {result && file && (
            <ActionButton
              onClick={() =>
                downloadBlob(result, `${baseName(file.name)}-compressed.pdf`)
              }
              startIcon={<DownloadIcon />}
            >
              Download ({formatBytes(result.size)})
            </ActionButton>
          )}
        </Stack>

        {busy && progress && (
          <Box>
            <LinearProgress
              variant="determinate"
              value={(progress.done / progress.total) * 100}
            />
            <Typography variant="caption" color="text.secondary">
              Page {progress.done} of {progress.total}
            </Typography>
          </Box>
        )}

        <ToolStatusAlerts error={error} success={success} />

        <Typography variant="body2" color="text.secondary">
          Your PDF never leaves your device. Everything runs in your browser.
        </Typography>
      </Stack>
    </PageContainer>
  );
}
