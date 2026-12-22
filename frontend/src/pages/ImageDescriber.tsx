import { useState } from "react";
import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import TextField from "@mui/material/TextField";
import ToggleButton from "@mui/material/ToggleButton";
import ToggleButtonGroup from "@mui/material/ToggleButtonGroup";
import Button from "@mui/material/Button";
import Paper from "@mui/material/Paper";
import ImageSearchIcon from "@mui/icons-material/ImageSearch";
import ContentCopyIcon from "@mui/icons-material/ContentCopy";
import PageContainer from "../components/PageContainer";
import ToolStatusAlerts from "../components/alerts/ToolStatusAlerts";
import { ActionButton } from "../components/buttons/ActionButton";
import FileDropZone from "../components/inputs/FileDropZone";
import { apiFetch } from "../utils/api";

const MAX_SIDE = 1024;

type Mode = "short" | "normal" | "long" | "question";

const QUICK_QUESTIONS = [
  "What text is written in this image?",
  "Write alt text for this image in one sentence.",
  "How many people are in this picture?",
  "What objects can you see?",
];

// Shrink the photo in the browser so uploads stay small and fast.
async function toDataUri(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.toDataURL("image/jpeg", 0.85);
}

export default function ImageDescriber() {
  const [image, setImage] = useState<string | null>(null);
  const [fileName, setFileName] = useState("");
  const [mode, setMode] = useState<Mode>("normal");
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);

  const onFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    setError("");
    setAnswer("");
    try {
      setImage(await toDataUri(files[0]));
      setFileName(files[0].name);
    } catch {
      setError("This image couldn't be opened. Try a JPG, PNG or WebP file.");
    }
  };

  const describe = async (askQuestion?: string) => {
    if (!image) return;
    const q = (askQuestion ?? question).trim();
    const asking = mode === "question" || Boolean(askQuestion);
    if (asking && !q) {
      setError("Type a question about the image first.");
      return;
    }
    setLoading(true);
    setError("");
    setCopied(false);
    try {
      const response = await apiFetch("/ai/describe-image/", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          asking ? { image, mode: "question", question: q } : { image, mode: "caption", length: mode },
        ),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(data.error || "The image couldn't be described. Please try again.");
        return;
      }
      setAnswer(data.text || "");
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <PageContainer maxWidth={900}>
      <Stack spacing={2.5}>
        <ToolStatusAlerts error={error} />

        <FileDropZone
          accept="image/*"
          disabled={loading}
          onFilesSelected={onFiles}
          onClear={() => {
            setImage(null);
            setFileName("");
            setAnswer("");
          }}
          clearDisabled={loading || !image}
          fileType="image"
          label={fileName || "Drag & drop an image, or tap to browse"}
        />

        {image && (
          <Box
            component="img"
            src={image}
            alt={answer || "Uploaded image"}
            sx={{ maxWidth: "100%", maxHeight: 360, objectFit: "contain", borderRadius: 2, alignSelf: "center" }}
          />
        )}

        <ToggleButtonGroup
          exclusive
          size="small"
          value={mode}
          onChange={(_, value) => value && setMode(value)}
          sx={{ flexWrap: "wrap" }}
        >
          <ToggleButton value="short">Short (alt text)</ToggleButton>
          <ToggleButton value="normal">Description</ToggleButton>
          <ToggleButton value="long">Detailed</ToggleButton>
          <ToggleButton value="question">Ask a question</ToggleButton>
        </ToggleButtonGroup>

        {mode === "question" && (
          <Stack spacing={1}>
            <TextField
              label="Your question about the image"
              value={question}
              onChange={(e) => setQuestion(e.target.value.slice(0, 500))}
              fullWidth
              onKeyDown={(e) => {
                if (e.key === "Enter") describe();
              }}
            />
            <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap" }}>
              {QUICK_QUESTIONS.map((q) => (
                <Button
                  key={q}
                  size="small"
                  variant="outlined"
                  disabled={!image || loading}
                  sx={{ textTransform: "none" }}
                  onClick={() => {
                    setQuestion(q);
                    describe(q);
                  }}
                >
                  {q}
                </Button>
              ))}
            </Box>
          </Stack>
        )}

        <Box>
          <ActionButton onClick={() => describe()} loading={loading} disabled={!image} startIcon={<ImageSearchIcon />}>
            {mode === "question" ? "Ask" : "Describe Image"}
          </ActionButton>
        </Box>

        {answer && (
          <Paper variant="outlined" sx={{ p: 2 }}>
            <Typography sx={{ whiteSpace: "pre-wrap" }}>{answer}</Typography>
            <Button
              size="small"
              startIcon={<ContentCopyIcon />}
              sx={{ mt: 1, textTransform: "none" }}
              onClick={() => {
                navigator.clipboard?.writeText(answer);
                setCopied(true);
              }}
            >
              {copied ? "Copied" : "Copy"}
            </Button>
          </Paper>
        )}

        {!image && (
          <Typography variant="caption" color="text.secondary">
            Upload a photo, screenshot or chart. The AI describes it, writes alt text, reads the text in it
            or answers your questions. Images are shrunk in your browser before upload and aren't stored.
          </Typography>
        )}
      </Stack>
    </PageContainer>
  );
}
