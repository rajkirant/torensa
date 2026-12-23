import { useEffect, useMemo, useRef, useState } from "react";
import {
  ALL_FORMATS,
  BlobSource,
  BufferTarget,
  Conversion,
  Input,
  Mp4OutputFormat,
  Output,
  QUALITY_HIGH,
  QUALITY_LOW,
  QUALITY_MEDIUM,
  canEncodeVideo,
} from "mediabunny";

import Box from "@mui/material/Box";
import Chip from "@mui/material/Chip";
import LinearProgress from "@mui/material/LinearProgress";
import Stack from "@mui/material/Stack";
import ToggleButton from "@mui/material/ToggleButton";
import ToggleButtonGroup from "@mui/material/ToggleButtonGroup";
import Typography from "@mui/material/Typography";
import CompressIcon from "@mui/icons-material/Compress";
import DownloadIcon from "@mui/icons-material/Download";
import StopIcon from "@mui/icons-material/Stop";

import PageContainer from "../components/PageContainer";
import FileDropZone from "../components/inputs/FileDropZone";
import ToolStatusAlerts from "../components/alerts/ToolStatusAlerts";
import { ActionButton } from "../components/buttons/ActionButton";
import downloadBlob from "../utils/downloadBlob";

type Res = "original" | "1080" | "720" | "480";
type Q = "high" | "medium" | "low";

const QUALITY = { high: QUALITY_HIGH, medium: QUALITY_MEDIUM, low: QUALITY_LOW };

function formatBytes(bytes: number) {
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export default function VideoCompressor() {
  const [file, setFile] = useState<File | null>(null);
  const [res, setRes] = useState<Res>("720");
  const [quality, setQuality] = useState<Q>("medium");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [result, setResult] = useState<Blob | null>(null);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [supported, setSupported] = useState<boolean | null>(null);
  const conversionRef = useRef<Conversion | null>(null);
  const resultUrl = useMemo(() => (result ? URL.createObjectURL(result) : ""), [result]);
  useEffect(() => () => { if (resultUrl) URL.revokeObjectURL(resultUrl); }, [resultUrl]);

  useEffect(() => {
    if (typeof VideoEncoder === "undefined") {
      setSupported(false);
      return;
    }
    canEncodeVideo("avc", { width: 1280, height: 720 })
      .then(setSupported)
      .catch(() => setSupported(false));
  }, []);

  const onFiles = (files: FileList | null) => {
    const f = files?.[0];
    if (!f) return;
    setFile(f);
    setResult(null);
    setError("");
    setSuccess("");
  };

  const run = async () => {
    if (!file) return;
    setBusy(true);
    setProgress(0);
    setResult(null);
    setError("");
    setSuccess("");
    try {
      const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
      const track = await input.getPrimaryVideoTrack();
      if (!track) throw new Error("No video track was found in this file.");
      const target = new BufferTarget();
      const output = new Output({ format: new Mp4OutputFormat({ fastStart: "in-memory" }), target });
      const maxH = res === "original" ? Infinity : Number(res);
      const w = track.displayWidth;
      const h = track.displayHeight;
      const shortSide = Math.min(w, h);
      const scale = shortSide > maxH ? maxH / shortSide : 1;
      const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
      const conversion = await Conversion.init({
        input,
        output,
        video: {
          width: even(w * scale),
          height: even(h * scale),
          fit: "fill",
          codec: "avc",
          bitrate: QUALITY[quality],
          forceTranscode: true,
        },
        audio: { bitrate: 96_000 },
      });
      if (!conversion.isValid) {
        throw new Error("This browser cannot convert this video. Try Chrome or Edge on a computer.");
      }
      const lostAudio = conversion.discardedTracks.some((t) => t.track.type === "audio" && t.reason !== "discarded_by_user");
      conversionRef.current = conversion;
      conversion.onProgress = (p) => setProgress(p);
      await conversion.execute();
      const buf = target.buffer;
      if (!buf) throw new Error("Nothing was produced.");
      const blob = new Blob([buf], { type: "video/mp4" });
      setResult(blob);
      if (blob.size >= file.size) {
        setSuccess("The new file is not smaller. Try a lower resolution or quality.");
      } else {
        setSuccess(`${lostAudio ? "Note: this browser could not encode the audio, so the video has no sound. " : ""}Done. ${formatBytes(file.size)} to ${formatBytes(blob.size)} (${Math.round((1 - blob.size / file.size) * 100)}% smaller).`);
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (!/cancel/i.test(msg)) setError(`Could not compress this video. ${msg}`);
    } finally {
      conversionRef.current = null;
      setBusy(false);
    }
  };

  return (
    <PageContainer maxWidth={760}>
      <Stack spacing={2.5}>
        {supported === false && (
          <ToolStatusAlerts warning="Your browser does not support video encoding (WebCodecs). Please use a recent Chrome, Edge, or Safari 17+." />
        )}
        <FileDropZone accept="video/*" fileType="video" disabled={busy} onFilesSelected={onFiles} onClear={() => { setFile(null); setResult(null); }} clearDisabled={!file || busy} label="Drop a video (MP4, MOV, WEBM, MKV) or click to choose" />
        {file && (
          <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
            <Typography variant="body2" sx={{ fontWeight: 600 }}>{file.name}</Typography>
            <Chip size="small" label={formatBytes(file.size)} />
          </Stack>
        )}
        <Box>
          <Typography variant="subtitle2" sx={{ mb: 1 }}>Resolution</Typography>
          <ToggleButtonGroup exclusive size="small" value={res} onChange={(_, v) => v && setRes(v)} disabled={busy}>
            <ToggleButton value="original">Original</ToggleButton>
            <ToggleButton value="1080">1080p</ToggleButton>
            <ToggleButton value="720">720p</ToggleButton>
            <ToggleButton value="480">480p</ToggleButton>
          </ToggleButtonGroup>
        </Box>
        <Box>
          <Typography variant="subtitle2" sx={{ mb: 1 }}>Quality</Typography>
          <ToggleButtonGroup exclusive size="small" value={quality} onChange={(_, v) => v && setQuality(v)} disabled={busy}>
            <ToggleButton value="high">High</ToggleButton>
            <ToggleButton value="medium">Balanced</ToggleButton>
            <ToggleButton value="low">Smallest</ToggleButton>
          </ToggleButtonGroup>
        </Box>
        <Stack direction="row" spacing={1.5} flexWrap="wrap" useFlexGap>
          {!busy ? (
            <ActionButton onClick={run} disabled={!file || supported === false} startIcon={<CompressIcon />}>Compress video</ActionButton>
          ) : (
            <ActionButton onClick={() => conversionRef.current?.cancel()} startIcon={<StopIcon />}>Cancel</ActionButton>
          )}
          {result && file && (
            <ActionButton onClick={() => downloadBlob(result, `${file.name.replace(/\.[^.]+$/, "")}-compressed.mp4`)} startIcon={<DownloadIcon />}>
              Download MP4 ({formatBytes(result.size)})
            </ActionButton>
          )}
        </Stack>
        {busy && (
          <Box>
            <LinearProgress variant="determinate" value={progress * 100} />
            <Typography variant="caption" color="text.secondary">{Math.round(progress * 100)}%</Typography>
          </Box>
        )}
        {result && <Box component="video" src={resultUrl} controls sx={{ width: "100%", borderRadius: 1 }} />}
        <ToolStatusAlerts error={error} success={success} />
        <Typography variant="body2" color="text.secondary">
          Your video is compressed by your own device using the browser's built in encoder. Nothing is uploaded.
        </Typography>
      </Stack>
    </PageContainer>
  );
}
