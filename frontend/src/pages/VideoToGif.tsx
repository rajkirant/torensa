import { useEffect, useMemo, useRef, useState } from "react";
import { GIFEncoder, applyPalette, quantize } from "gifenc";

import Box from "@mui/material/Box";
import LinearProgress from "@mui/material/LinearProgress";
import Paper from "@mui/material/Paper";
import Slider from "@mui/material/Slider";
import Stack from "@mui/material/Stack";
import ToggleButton from "@mui/material/ToggleButton";
import ToggleButtonGroup from "@mui/material/ToggleButtonGroup";
import Typography from "@mui/material/Typography";
import DownloadIcon from "@mui/icons-material/Download";
import GifBoxIcon from "@mui/icons-material/GifBox";

import PageContainer from "../components/PageContainer";
import FileDropZone from "../components/inputs/FileDropZone";
import ToolStatusAlerts from "../components/alerts/ToolStatusAlerts";
import { ActionButton } from "../components/buttons/ActionButton";
import downloadBlob from "../utils/downloadBlob";

const MAX_SECONDS = 15;

function seek(video: HTMLVideoElement, t: number) {
  return new Promise<void>((resolve) => {
    const done = () => {
      video.removeEventListener("seeked", done);
      resolve();
    };
    video.addEventListener("seeked", done);
    video.currentTime = t;
  });
}

function fmt(t: number) {
  const m = Math.floor(t / 60);
  const s = (t % 60).toFixed(1).padStart(4, "0");
  return `${m}:${s}`;
}

export default function VideoToGif() {
  const [url, setUrl] = useState("");
  const [name, setName] = useState("clip");
  const [duration, setDuration] = useState(0);
  const [range, setRange] = useState<[number, number]>([0, 3]);
  const [fps, setFps] = useState(10);
  const [width, setWidth] = useState(480);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [gif, setGif] = useState<Blob | null>(null);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const videoRef = useRef<HTMLVideoElement>(null);
  const gifUrl = useMemo(() => (gif ? URL.createObjectURL(gif) : ""), [gif]);

  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  useEffect(() => () => { if (gifUrl) URL.revokeObjectURL(gifUrl); }, [gifUrl]);

  const onFiles = (files: FileList | null) => {
    const f = files?.[0];
    if (!f) return;
    setGif(null);
    setError("");
    setSuccess("");
    setName(f.name.replace(/\.[^.]+$/, "") || "clip");
    setUrl(URL.createObjectURL(f));
  };

  const onLoaded = () => {
    const v = videoRef.current;
    if (!v) return;
    const d = Number.isFinite(v.duration) ? v.duration : 0;
    setDuration(d);
    setRange([0, Math.min(d, 3)]);
  };

  const make = async () => {
    const v = videoRef.current;
    if (!v) return;
    const [start, end] = range;
    const len = end - start;
    if (len <= 0) {
      setError("Choose a start and end time.");
      return;
    }
    setBusy(true);
    setError("");
    setSuccess("");
    setGif(null);
    setProgress(0);
    try {
      v.pause();
      const w = Math.min(width, v.videoWidth);
      const h = Math.max(2, Math.round((v.videoHeight * w) / v.videoWidth));
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) throw new Error("Canvas is not available.");
      const enc = GIFEncoder();
      const frames = Math.max(1, Math.round(len * fps));
      const delay = Math.round(1000 / fps);
      for (let i = 0; i < frames; i++) {
        await seek(v, Math.min(start + i / fps, Math.max(0, (v.duration || end) - 0.01)));
        ctx.drawImage(v, 0, 0, w, h);
        const { data } = ctx.getImageData(0, 0, w, h);
        const palette = quantize(data, 256);
        enc.writeFrame(applyPalette(data, palette), w, h, { palette, delay, repeat: 0 });
        setProgress((i + 1) / frames);
        if (i % 4 === 0) await new Promise((r) => setTimeout(r, 0));
      }
      enc.finish();
      const blob = new Blob([enc.bytes() as BlobPart], { type: "image/gif" });
      setGif(blob);
      setSuccess(`GIF ready: ${w} x ${h}, ${frames} frames, ${(blob.size / 1024 / 1024).toFixed(1)} MB.`);
    } catch (e) {
      setError(`Could not make the GIF. ${e instanceof Error ? e.message : ""}`);
    } finally {
      setBusy(false);
    }
  };

  const setRangeSafe = (_: Event, v: number | number[]) => {
    const [a, b] = v as number[];
    if (b - a > MAX_SECONDS) {
      setRange(a !== range[0] ? [a, a + MAX_SECONDS] : [b - MAX_SECONDS, b]);
    } else setRange([a, b]);
  };

  return (
    <PageContainer maxWidth={820}>
      <Stack spacing={2.5}>
        <FileDropZone accept="video/*" fileType="video" disabled={busy} onFilesSelected={onFiles} onClear={() => { setUrl(""); setGif(null); }} clearDisabled={!url || busy} label="Drop a video (MP4, MOV, WEBM) or click to choose" />
        {url && (
          <>
            <Box component="video" ref={videoRef} src={url} controls muted playsInline onLoadedMetadata={onLoaded} sx={{ width: "100%", maxHeight: 420, borderRadius: 1, bgcolor: "#000" }} />
            <Paper variant="outlined" sx={{ p: 2, borderRadius: 2 }}>
              <Typography variant="subtitle2">Clip: {fmt(range[0])} to {fmt(range[1])} ({(range[1] - range[0]).toFixed(1)} s, max {MAX_SECONDS} s)</Typography>
              <Slider value={range} min={0} max={duration || 1} step={0.1} onChange={setRangeSafe} disabled={busy || !duration} valueLabelDisplay="auto" valueLabelFormat={fmt} />
              <Stack direction={{ xs: "column", sm: "row" }} spacing={3}>
                <Box>
                  <Typography variant="subtitle2" sx={{ mb: 1 }}>Frames per second</Typography>
                  <ToggleButtonGroup exclusive size="small" value={fps} onChange={(_, v) => v && setFps(v)} disabled={busy}>
                    {[5, 10, 15].map((n) => <ToggleButton key={n} value={n}>{n}</ToggleButton>)}
                  </ToggleButtonGroup>
                </Box>
                <Box>
                  <Typography variant="subtitle2" sx={{ mb: 1 }}>Width</Typography>
                  <ToggleButtonGroup exclusive size="small" value={width} onChange={(_, v) => v && setWidth(v)} disabled={busy}>
                    {[320, 480, 640].map((n) => <ToggleButton key={n} value={n}>{n}px</ToggleButton>)}
                  </ToggleButtonGroup>
                </Box>
              </Stack>
            </Paper>
            <Stack direction="row" spacing={1.5} flexWrap="wrap" useFlexGap>
              <ActionButton onClick={make} disabled={busy || !duration} loading={busy} startIcon={<GifBoxIcon />}>Make GIF</ActionButton>
              {gif && <ActionButton onClick={() => downloadBlob(gif, `${name}.gif`)} startIcon={<DownloadIcon />}>Download GIF</ActionButton>}
            </Stack>
            {busy && <LinearProgress variant="determinate" value={progress * 100} />}
            {gifUrl && <Box component="img" src={gifUrl} alt="GIF preview" sx={{ maxWidth: "100%", borderRadius: 1, alignSelf: "flex-start" }} />}
          </>
        )}
        <ToolStatusAlerts error={error} success={success} />
        <Typography variant="body2" color="text.secondary">
          The GIF is made in your browser. Your video is never uploaded. Shorter clips and smaller widths give smaller files.
        </Typography>
      </Stack>
    </PageContainer>
  );
}
