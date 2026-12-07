import { useEffect, useRef, useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import FormControl from "@mui/material/FormControl";
import InputLabel from "@mui/material/InputLabel";
import MenuItem from "@mui/material/MenuItem";
import Select from "@mui/material/Select";
import Slider from "@mui/material/Slider";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import DownloadIcon from "@mui/icons-material/Download";
import FolderZipIcon from "@mui/icons-material/FolderZip";

import PageContainer from "../components/PageContainer";
import FileDropZone from "../components/inputs/FileDropZone";
import ToolStatusAlerts from "../components/alerts/ToolStatusAlerts";
import { ActionButton } from "../components/buttons/ActionButton";
import downloadBlob from "../utils/downloadBlob";

type OutputFormat = "jpg" | "png";

type Photo = {
  id: number;
  file: File;
  name: string;
  status: "waiting" | "converting" | "done" | "error";
  blob?: Blob;
  url?: string;
  message?: string;
};

const MIME = { jpg: "image/jpeg", png: "image/png" } as const;

// libheif, compiled to WebAssembly (about 0.8 MB compressed), loads the
// first time someone converts a photo, so the page itself stays light.
type HeicModule = typeof import("heic-to");
let heicModule: Promise<HeicModule> | null = null;
function loadHeic() {
  heicModule ??= import("heic-to").catch((error) => {
    heicModule = null;
    throw error;
  });
  return heicModule;
}

function outputName(file: File, format: OutputFormat) {
  const base = file.name.replace(/\.(heic|heif)$/i, "") || "photo";
  return `${base}.${format}`;
}

function formatSize(bytes: number) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function HeicToJpg() {
  const [format, setFormat] = useState<OutputFormat>("jpg");
  const [quality, setQuality] = useState(90);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [busy, setBusy] = useState(false);
  const [zipping, setZipping] = useState(false);
  const [info, setInfo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const nextId = useRef(1);
  const urls = useRef<string[]>([]);

  useEffect(
    () => () => {
      urls.current.forEach((url) => URL.revokeObjectURL(url));
    },
    [],
  );

  const setPhoto = (id: number, changes: Partial<Photo>) =>
    setPhotos((current) =>
      current.map((photo) => (photo.id === id ? { ...photo, ...changes } : photo)),
    );

  const convert = async (batch: Photo[]) => {
    setBusy(true);
    setError(null);
    setSuccess(null);
    let heic: HeicModule;
    try {
      setInfo("Loading the converter (first time only)…");
      heic = await loadHeic();
    } catch {
      setInfo(null);
      setError("Couldn't load the converter. Check your connection and try again.");
      batch.forEach((photo) =>
        setPhoto(photo.id, { status: "error", message: "Not converted" }),
      );
      setBusy(false);
      return;
    }

    let converted = 0;
    for (const [index, photo] of batch.entries()) {
      setInfo(`Converting ${index + 1} of ${batch.length}…`);
      setPhoto(photo.id, { status: "converting" });
      try {
        if (!(await heic.isHeic(photo.file))) {
          setPhoto(photo.id, {
            status: "error",
            message: "This isn't a HEIC photo.",
          });
          continue;
        }
        const blob = await heic.heicTo({
          blob: photo.file,
          type: MIME[format],
          quality: format === "jpg" ? quality / 100 : undefined,
        });
        const url = URL.createObjectURL(blob);
        urls.current.push(url);
        setPhoto(photo.id, { status: "done", blob, url, name: outputName(photo.file, format) });
        converted += 1;
      } catch {
        setPhoto(photo.id, {
          status: "error",
          message: "Couldn't read this photo. It may be damaged or use an unusual HEIC format.",
        });
      }
    }
    setInfo(null);
    setBusy(false);
    if (converted > 0) {
      setSuccess(
        `${converted} ${converted === 1 ? "photo" : "photos"} converted to ${format.toUpperCase()}.`,
      );
    }
  };

  const handleFiles = (files: FileList | null) => {
    if (!files || files.length === 0 || busy) return;
    const batch: Photo[] = Array.from(files).map((file) => ({
      id: nextId.current++,
      file,
      name: outputName(file, format),
      status: "waiting",
    }));
    setPhotos((current) => [...current, ...batch]);
    void convert(batch);
  };

  const clearAll = () => {
    urls.current.forEach((url) => URL.revokeObjectURL(url));
    urls.current = [];
    setPhotos([]);
    setInfo(null);
    setError(null);
    setSuccess(null);
  };

  const done = photos.filter((photo) => photo.status === "done" && photo.blob);

  const downloadZip = async () => {
    setZipping(true);
    setError(null);
    try {
      const { default: JSZip } = await import("jszip");
      const zip = new JSZip();
      const used = new Map<string, number>();
      for (const photo of done) {
        const count = used.get(photo.name) ?? 0;
        used.set(photo.name, count + 1);
        const name = count
          ? photo.name.replace(/(\.\w+)$/, ` (${count + 1})$1`)
          : photo.name;
        zip.file(name, photo.blob!);
      }
      const archive = await zip.generateAsync({ type: "blob" });
      downloadBlob(archive, `converted-photos-${format}.zip`);
    } catch {
      setError("Couldn't create the ZIP file. Download the photos one by one instead.");
    } finally {
      setZipping(false);
    }
  };

  return (
    <PageContainer maxWidth={760}>
      <Stack direction={{ xs: "column", sm: "row" }} spacing={3} alignItems={{ sm: "center" }}>
        <FormControl size="small" sx={{ minWidth: 200 }} disabled={busy}>
          <InputLabel id="heic-format-label">Convert to</InputLabel>
          <Select
            labelId="heic-format-label"
            label="Convert to"
            value={format}
            onChange={(event) => setFormat(event.target.value as OutputFormat)}
          >
            <MenuItem value="jpg">JPG (smaller files)</MenuItem>
            <MenuItem value="png">PNG (lossless, larger)</MenuItem>
          </Select>
        </FormControl>
        {format === "jpg" && (
          <Box sx={{ flex: 1, px: { xs: 1, sm: 0 } }}>
            <Typography variant="body2" color="text.secondary">
              JPG quality: {quality}%
            </Typography>
            <Slider
              value={quality}
              min={60}
              max={100}
              step={5}
              disabled={busy}
              onChange={(_, value) => setQuality(value as number)}
              aria-label="JPG quality"
            />
          </Box>
        )}
      </Stack>

      <FileDropZone
        accept=".heic,.heif,image/heic,image/heif,image/heic-sequence,image/heif-sequence"
        multiple
        disabled={busy}
        onFilesSelected={handleFiles}
        onClear={clearAll}
        clearDisabled={busy || photos.length === 0}
        fileType="image"
        label="Drag & drop HEIC photos here, or tap to browse"
      />

      <Typography variant="body2" color="text.secondary">
        Your photos are converted on this device and never uploaded. Location
        and camera details (EXIF) are left out of the converted files.
      </Typography>

      <ToolStatusAlerts info={info} error={error} success={success} />

      {photos.length > 0 && (
        <Stack spacing={1.5}>
          {done.length > 1 && (
            <ActionButton
              startIcon={<FolderZipIcon />}
              onClick={downloadZip}
              loading={zipping}
              disabled={busy}
            >
              Download all ({done.length}) as ZIP
            </ActionButton>
          )}
          {photos.map((photo) => (
            <Stack
              key={photo.id}
              direction="row"
              spacing={2}
              alignItems="center"
              sx={{ p: 1.5, borderRadius: 2, border: "1px solid", borderColor: "divider" }}
            >
              <Box
                sx={{
                  width: 72,
                  height: 72,
                  flexShrink: 0,
                  borderRadius: 1.5,
                  overflow: "hidden",
                  bgcolor: "action.hover",
                }}
              >
                {photo.url && (
                  <Box
                    component="img"
                    src={photo.url}
                    alt=""
                    sx={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
                  />
                )}
              </Box>
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography fontWeight={600} noWrap title={photo.file.name}>
                  {photo.status === "done" ? photo.name : photo.file.name}
                </Typography>
                <Typography
                  variant="body2"
                  color={photo.status === "error" ? "error" : "text.secondary"}
                >
                  {photo.status === "waiting" && "Waiting…"}
                  {photo.status === "converting" && "Converting…"}
                  {photo.status === "done" &&
                    `${formatSize(photo.file.size)} HEIC → ${formatSize(photo.blob!.size)} ${photo.name.split(".").pop()!.toUpperCase()}`}
                  {photo.status === "error" && photo.message}
                </Typography>
              </Box>
              {photo.status === "done" && (
                <Button
                  size="small"
                  variant="outlined"
                  startIcon={<DownloadIcon />}
                  onClick={() => downloadBlob(photo.blob!, photo.name)}
                  sx={{ textTransform: "none", flexShrink: 0 }}
                >
                  Download
                </Button>
              )}
            </Stack>
          ))}
        </Stack>
      )}
    </PageContainer>
  );
}
