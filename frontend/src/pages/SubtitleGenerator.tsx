import { useRef, useState } from "react";
import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import TextField from "@mui/material/TextField";
import MenuItem from "@mui/material/MenuItem";
import FormControlLabel from "@mui/material/FormControlLabel";
import Checkbox from "@mui/material/Checkbox";
import LinearProgress from "@mui/material/LinearProgress";
import Button from "@mui/material/Button";
import DownloadIcon from "@mui/icons-material/Download";
import ContentCopyIcon from "@mui/icons-material/ContentCopy";
import SubtitlesIcon from "@mui/icons-material/Subtitles";
import PageContainer from "../components/PageContainer";
import ToolStatusAlerts from "../components/alerts/ToolStatusAlerts";
import { ActionButton } from "../components/buttons/ActionButton";
import FileDropZone from "../components/inputs/FileDropZone";
import FlexWrapRow from "../components/layout/FlexWrapRow";
import { apiFetch } from "../utils/api";
import downloadBlob from "../utils/downloadBlob";

const ACCEPT_TYPES =
  "audio/*,video/*,.mp3,.wav,.m4a,.mp4,.mov,.mkv,.webm,.ogg,.flac,.aac";
const SAMPLE_RATE = 16000;
const CHUNK_SECONDS = 30;
const MAX_MINUTES = 30;
const MAX_FILE_MB = 300;
const MAX_CUE_CHARS = 84;
const MAX_CUE_SECONDS = 6;

const LANGUAGES = [
  { code: "", label: "Detect automatically" },
  { code: "en", label: "English" },
  { code: "hi", label: "Hindi" },
  { code: "ml", label: "Malayalam" },
  { code: "ta", label: "Tamil" },
  { code: "te", label: "Telugu" },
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
];

type Word = { word: string; start: number; end: number };
type Segment = { start: number; end: number; text: string; words?: Word[] };
type Cue = { start: number; end: number; text: string };

function encodeWavBase64(samples: Float32Array): string {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);
  const writeString = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
  };
  writeString(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  writeString(8, "WAVE");
  writeString(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, SAMPLE_RATE, true);
  view.setUint32(28, SAMPLE_RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeString(36, "data");
  view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

async function decodeToMono16k(file: File): Promise<Float32Array> {
  const data = await file.arrayBuffer();
  // An offline context at 16 kHz resamples while decoding, which keeps memory low.
  const ctx = new OfflineAudioContext(1, 1, SAMPLE_RATE);
  const audio = await ctx.decodeAudioData(data);
  const mono = new Float32Array(audio.length);
  for (let ch = 0; ch < audio.numberOfChannels; ch++) {
    const channel = audio.getChannelData(ch);
    for (let i = 0; i < audio.length; i++) mono[i] += channel[i] / audio.numberOfChannels;
  }
  return mono;
}

// Whisper's segments can run long; split them into readable cues on word timings.
function toCues(segments: Segment[]): Cue[] {
  const cues: Cue[] = [];
  for (const seg of segments) {
    const words = (seg.words ?? []).filter((w) => w.word.trim());
    if (!words.length) {
      cues.push({ start: seg.start, end: seg.end, text: seg.text });
      continue;
    }
    let current: Word[] = [];
    const flush = () => {
      if (!current.length) return;
      cues.push({
        start: current[0].start,
        end: current[current.length - 1].end,
        text: current.map((w) => w.word).join("").trim(),
      });
      current = [];
    };
    for (const w of words) {
      const text = current.map((x) => x.word).join("") + w.word;
      const tooLong = text.trim().length > MAX_CUE_CHARS;
      const tooSlow = current.length > 0 && w.end - current[0].start > MAX_CUE_SECONDS;
      if (current.length && (tooLong || tooSlow)) flush();
      current.push(w);
      if (/[.!?。？！]$/.test(w.word.trim()) && current.map((x) => x.word).join("").trim().length > 20) flush();
    }
    flush();
  }
  return cues.filter((c) => c.text);
}

function stamp(seconds: number, separator: "," | "."): string {
  const ms = Math.max(0, Math.round(seconds * 1000));
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  const rest = ms % 1000;
  const pad = (n: number, width = 2) => String(n).padStart(width, "0");
  return `${pad(h)}:${pad(m)}:${pad(s)}${separator}${pad(rest, 3)}`;
}

function wrapLines(text: string): string {
  if (text.length <= 42) return text;
  const middle = Math.floor(text.length / 2);
  let split = text.lastIndexOf(" ", middle);
  if (split < 10) split = text.indexOf(" ", middle);
  return split > 0 ? `${text.slice(0, split)}\n${text.slice(split + 1)}` : text;
}

function toSrt(cues: Cue[]): string {
  return cues
    .map((c, i) => `${i + 1}\n${stamp(c.start, ",")} --> ${stamp(c.end, ",")}\n${wrapLines(c.text)}\n`)
    .join("\n");
}

function toVtt(cues: Cue[]): string {
  return `WEBVTT\n\n${cues
    .map((c) => `${stamp(c.start, ".")} --> ${stamp(c.end, ".")}\n${wrapLines(c.text)}\n`)
    .join("\n")}`;
}

export default function SubtitleGenerator() {
  const [file, setFile] = useState<File | null>(null);
  const [language, setLanguage] = useState("");
  const [translate, setTranslate] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [stage, setStage] = useState("");
  const [cues, setCues] = useState<Cue[]>([]);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const cancelRef = useRef(false);

  const baseName = (file?.name ?? "subtitles").replace(/\.[^.]+$/, "") || "subtitles";
  const srt = cues.length ? toSrt(cues) : "";

  const onFiles = (files: FileList | null) => {
    if (!files?.length) return;
    const picked = files[0];
    setCues([]);
    setSuccess("");
    if (picked.size > MAX_FILE_MB * 1024 * 1024) {
      setError(`Please choose a file under ${MAX_FILE_MB} MB.`);
      return;
    }
    setError("");
    setFile(picked);
  };

  const generate = async () => {
    if (!file) return;
    setBusy(true);
    setError("");
    setSuccess("");
    setCues([]);
    cancelRef.current = false;
    try {
      setStage("Reading the audio…");
      setProgress(0);
      let samples: Float32Array;
      try {
        samples = await decodeToMono16k(file);
      } catch {
        setError("This file's audio couldn't be read. Try an MP3, WAV, M4A or MP4 file.");
        return;
      }
      const seconds = samples.length / SAMPLE_RATE;
      if (seconds > MAX_MINUTES * 60) {
        setError(`Files can be up to ${MAX_MINUTES} minutes long. This one is ${Math.round(seconds / 60)} minutes.`);
        return;
      }
      const chunkSize = CHUNK_SECONDS * SAMPLE_RATE;
      const total = Math.max(1, Math.ceil(samples.length / chunkSize));
      const segments: Segment[] = [];
      for (let i = 0; i < total; i++) {
        if (cancelRef.current) {
          setError("Stopped.");
          return;
        }
        setStage(`Writing subtitles… part ${i + 1} of ${total}`);
        const chunk = samples.subarray(i * chunkSize, Math.min(samples.length, (i + 1) * chunkSize));
        const response = await apiFetch("/ai/subtitles/", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            audio: encodeWavBase64(chunk),
            offset: i * CHUNK_SECONDS,
            language,
            translate,
          }),
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
          setError(data.error || "Subtitles couldn't be generated. Please try again.");
          if (segments.length) setCues(toCues(segments));
          return;
        }
        segments.push(...(data.segments ?? []));
        setProgress(Math.round(((i + 1) / total) * 100));
        setCues(toCues(segments));
      }
      if (!segments.length) {
        setError("No speech was found in this file.");
        return;
      }
      setSuccess("Subtitles are ready. Download them as SRT or VTT below.");
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setBusy(false);
      setStage("");
    }
  };

  const download = (kind: "srt" | "vtt" | "txt") => {
    if (!cues.length) return;
    const text =
      kind === "srt" ? toSrt(cues) : kind === "vtt" ? toVtt(cues) : cues.map((c) => c.text).join("\n");
    const mime = kind === "vtt" ? "text/vtt" : "text/plain";
    downloadBlob(new Blob([text], { type: `${mime};charset=utf-8` }), `${baseName}.${kind}`);
  };

  return (
    <PageContainer maxWidth={900}>
      <Stack spacing={2.5}>
        <ToolStatusAlerts error={error} success={success} />

        <FileDropZone
          accept={ACCEPT_TYPES}
          disabled={busy}
          onFilesSelected={onFiles}
          onClear={() => {
            setFile(null);
            setCues([]);
            setError("");
            setSuccess("");
          }}
          clearDisabled={busy || !file}
          fileType="video"
          label={file ? file.name : "Drag & drop a video or audio file, or tap to browse"}
        />
        <Typography variant="caption" color="text.secondary">
          MP4, MOV, MKV, WebM, MP3, WAV, M4A and more, up to {MAX_MINUTES} minutes. The sound is
          extracted in your browser, so the video itself is never uploaded.
        </Typography>

        <FlexWrapRow>
          <TextField
            select
            size="small"
            label="Spoken language"
            value={language}
            onChange={(e) => setLanguage(e.target.value)}
            disabled={busy}
            sx={{ minWidth: 220 }}
          >
            {LANGUAGES.map((l) => (
              <MenuItem key={l.code} value={l.code}>
                {l.label}
              </MenuItem>
            ))}
          </TextField>
          <FormControlLabel
            control={<Checkbox checked={translate} onChange={(e) => setTranslate(e.target.checked)} disabled={busy} />}
            label="Translate subtitles into English"
          />
        </FlexWrapRow>

        <FlexWrapRow>
          <ActionButton onClick={generate} disabled={!file} loading={busy} startIcon={<SubtitlesIcon />}>
            Generate Subtitles
          </ActionButton>
          {busy && (
            <Button onClick={() => (cancelRef.current = true)} sx={{ textTransform: "none" }}>
              Stop
            </Button>
          )}
        </FlexWrapRow>

        {busy && (
          <Box>
            <LinearProgress variant={progress ? "determinate" : "indeterminate"} value={progress} />
            <Typography variant="caption" color="text.secondary">
              {stage}
            </Typography>
          </Box>
        )}

        {cues.length > 0 && (
          <Stack spacing={1.5}>
            <FlexWrapRow>
              <ActionButton onClick={() => download("srt")} startIcon={<DownloadIcon />} disabled={busy}>
                Download SRT
              </ActionButton>
              <Button variant="outlined" onClick={() => download("vtt")} startIcon={<DownloadIcon />} disabled={busy} sx={{ textTransform: "none" }}>
                Download VTT
              </Button>
              <Button variant="outlined" onClick={() => download("txt")} startIcon={<DownloadIcon />} disabled={busy} sx={{ textTransform: "none" }}>
                Download text
              </Button>
              <Button
                onClick={() => navigator.clipboard?.writeText(srt)}
                startIcon={<ContentCopyIcon />}
                sx={{ textTransform: "none" }}
              >
                Copy SRT
              </Button>
            </FlexWrapRow>
            <TextField
              value={srt}
              multiline
              minRows={8}
              maxRows={20}
              fullWidth
              label={`${cues.length} subtitle lines`}
              slotProps={{ input: { readOnly: true, sx: { fontFamily: "monospace", fontSize: 13 } } }}
            />
          </Stack>
        )}
      </Stack>
    </PageContainer>
  );
}
