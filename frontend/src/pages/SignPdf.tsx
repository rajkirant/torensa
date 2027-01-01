import { useTranslation } from "react-i18next";
import i18n from "i18next";
import { useCallback, useEffect, useRef, useState } from "react";
import * as pdfjsLib from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { PDFDocument } from "pdf-lib";

import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import IconButton from "@mui/material/IconButton";
import MenuItem from "@mui/material/MenuItem";
import Paper from "@mui/material/Paper";
import Slider from "@mui/material/Slider";
import Stack from "@mui/material/Stack";
import Tab from "@mui/material/Tab";
import Tabs from "@mui/material/Tabs";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import AddIcon from "@mui/icons-material/Add";
import ChevronLeftIcon from "@mui/icons-material/ChevronLeft";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import DownloadIcon from "@mui/icons-material/Download";
import EventIcon from "@mui/icons-material/Event";
import TextFieldsIcon from "@mui/icons-material/TextFields";

import PageContainer from "../components/PageContainer";
import FileDropZone from "../components/inputs/FileDropZone";
import ToolStatusAlerts from "../components/alerts/ToolStatusAlerts";
import { ActionButton } from "../components/buttons/ActionButton";
import downloadBlob from "../utils/downloadBlob";

const K = "tools.signPdf.";

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

type Item = {
  id: number;
  page: number;
  fx: number; // left, fraction of page width
  fy: number; // top, fraction of page height
  fw: number; // width, fraction of page width
  aspect: number; // image height / width
  dataUrl: string;
};

const SIGNATURE_FONTS = [
  { get label() {
      return i18n.t(K + "hand1");
    }, css: '"Segoe Script", "Brush Script MT", "Lucida Handwriting", cursive' },
  { get label() {
      return i18n.t(K + "hand2");
    }, css: '"Lucida Handwriting", "Apple Chancery", "Segoe Script", cursive' },
  { get label() {
      return i18n.t(K + "plain");
    }, css: 'Georgia, "Times New Roman", serif' },
];

const INK_COLORS = ["#111111", "#0b3d91", "#1a5e20"];

/** Crop a canvas to its non-transparent pixels and return a PNG data URL. */
function trimCanvas(src: HTMLCanvasElement) {
  const ctx = src.getContext("2d");
  if (!ctx) return null;
  const { width, height } = src;
  const data = ctx.getImageData(0, 0, width, height).data;
  let minX = width, minY = height, maxX = -1, maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] > 8) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) return null;
  const pad = 6;
  minX = Math.max(0, minX - pad);
  minY = Math.max(0, minY - pad);
  maxX = Math.min(width - 1, maxX + pad);
  maxY = Math.min(height - 1, maxY + pad);
  const out = document.createElement("canvas");
  out.width = maxX - minX + 1;
  out.height = maxY - minY + 1;
  out.getContext("2d")?.drawImage(src, -minX, -minY);
  return { dataUrl: out.toDataURL("image/png"), aspect: out.height / out.width };
}

function textToImage(text: string, fontCss: string, color: string, size = 96) {
  const c = document.createElement("canvas");
  const ctx = c.getContext("2d");
  if (!ctx) return null;
  const font = `${size}px ${fontCss}`;
  ctx.font = font;
  const w = Math.ceil(ctx.measureText(text).width) + size;
  c.width = Math.max(w, 10);
  c.height = Math.ceil(size * 1.8);
  ctx.font = font;
  ctx.fillStyle = color;
  ctx.textBaseline = "middle";
  ctx.fillText(text, size / 2, c.height / 2);
  return trimCanvas(c);
}

function dataUrlToBytes(dataUrl: string) {
  const b64 = dataUrl.split(",")[1] ?? "";
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function DrawPad({ color, onChange }: { color: string; onChange: (c: HTMLCanvasElement | null) => void }) {
  const { t } = useTranslation();
  const ref = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const last = useRef<{ x: number; y: number } | null>(null);
  const [hasInk, setHasInk] = useState(false);

  const pos = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return {
      x: ((e.clientX - r.left) / r.width) * e.currentTarget.width,
      y: ((e.clientY - r.top) / r.height) * e.currentTarget.height,
    };
  };

  return (
    <Stack spacing={1}>
      <Box
        component="canvas"
        ref={ref}
        width={900}
        height={300}
        onPointerDown={(e: React.PointerEvent<HTMLCanvasElement>) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          drawing.current = true;
          last.current = pos(e);
        }}
        onPointerMove={(e: React.PointerEvent<HTMLCanvasElement>) => {
          if (!drawing.current || !last.current) return;
          const ctx = e.currentTarget.getContext("2d");
          if (!ctx) return;
          const p = pos(e);
          ctx.strokeStyle = color;
          ctx.lineWidth = 6;
          ctx.lineCap = "round";
          ctx.lineJoin = "round";
          ctx.beginPath();
          ctx.moveTo(last.current.x, last.current.y);
          ctx.lineTo(p.x, p.y);
          ctx.stroke();
          last.current = p;
          if (!hasInk) setHasInk(true);
        }}
        onPointerUp={() => {
          drawing.current = false;
          last.current = null;
          onChange(ref.current);
        }}
        sx={{
          width: "100%",
          aspectRatio: "3 / 1",
          border: "1px dashed",
          borderColor: "divider",
          borderRadius: 2,
          bgcolor: "#fff",
          touchAction: "none",
          cursor: "crosshair",
        }}
      />
      <Stack direction="row" justifyContent="space-between" alignItems="center">
        <Typography variant="caption" color="text.secondary">
          {t(K + "drawHint")}
        </Typography>
        <Button
          size="small"
          disabled={!hasInk}
          onClick={() => {
            const c = ref.current;
            c?.getContext("2d")?.clearRect(0, 0, c.width, c.height);
            setHasInk(false);
            onChange(null);
          }}
        >
          {t(K + "clear")}
        </Button>
      </Stack>
    </Stack>
  );
}

export default function SignPdf() {
  const { t } = useTranslation();
  const [file, setFile] = useState<File | null>(null);
  const [pdf, setPdf] = useState<pdfjsLib.PDFDocumentProxy | null>(null);
  const [pageNum, setPageNum] = useState(1);
  const [items, setItems] = useState<Item[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [mode, setMode] = useState<"draw" | "type" | "upload">("draw");
  const [typed, setTyped] = useState("");
  const [font, setFont] = useState(0);
  const [color, setColor] = useState(INK_COLORS[0]);
  const [drawCanvas, setDrawCanvas] = useState<HTMLCanvasElement | null>(null);
  const [uploaded, setUploaded] = useState<{ dataUrl: string; aspect: number } | null>(null);
  const [extraText, setExtraText] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [busy, setBusy] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const nextId = useRef(1);
  const drag = useRef<{ id: number; dx: number; dy: number } | null>(null);

  const reset = () => {
    pdf?.destroy();
    setFile(null);
    setPdf(null);
    setItems([]);
    setSelected(null);
    setPageNum(1);
    setError("");
    setSuccess("");
  };

  const onFiles = async (files: FileList | null) => {
    const f = files?.[0];
    if (!f) return;
    setError("");
    setSuccess("");
    if (!/\.pdf$/i.test(f.name) && f.type !== "application/pdf") {
      setError(t(K + "errNotPdf"));
      return;
    }
    try {
      const doc = await pdfjsLib.getDocument({ data: new Uint8Array(await f.arrayBuffer()) }).promise;
      pdf?.destroy();
      setFile(f);
      setPdf(doc);
      setPageNum(1);
      setItems([]);
      setSelected(null);
    } catch {
      setError(t(K + "errOpen"));
    }
  };

  // Render current page. Rotation is fixed at 0 so preview coordinates match the PDF's own coordinates.
  useEffect(() => {
    let cancelled = false;
    let task: pdfjsLib.RenderTask | null = null;
    (async () => {
      if (!pdf || !canvasRef.current) return;
      const page = await pdf.getPage(pageNum);
      if (cancelled) return;
      const base = page.getViewport({ scale: 1, rotation: 0 });
      const scale = 1400 / base.width;
      const viewport = page.getViewport({ scale, rotation: 0 });
      const canvas = canvasRef.current;
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      task = page.render({ canvas, canvasContext: ctx, viewport });
      try {
        await task.promise;
      } catch {
        /* render cancelled */
      }
    })();
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [pdf, pageNum]);

  const addItem = (img: { dataUrl: string; aspect: number } | null, fw: number) => {
    if (!img || !canvasRef.current) return;
    const c = canvasRef.current;
    const pageAspect = c.height / c.width;
    const hFrac = (fw * img.aspect) / pageAspect;
    const item: Item = {
      id: nextId.current++,
      page: pageNum,
      fx: (1 - fw) / 2,
      fy: Math.max(0, 0.75 - hFrac / 2),
      fw,
      aspect: img.aspect,
      dataUrl: img.dataUrl,
    };
    setItems((prev) => [...prev, item]);
    setSelected(item.id);
  };

  const currentSignature = useCallback(() => {
    if (mode === "draw") return drawCanvas ? trimCanvas(drawCanvas) : null;
    if (mode === "type") return typed.trim() ? textToImage(typed.trim(), SIGNATURE_FONTS[font].css, color) : null;
    return uploaded;
  }, [mode, drawCanvas, typed, font, color, uploaded]);

  const onUploadSignature = (files: FileList | null) => {
    const f = files?.[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => setUploaded({ dataUrl: String(reader.result), aspect: img.height / img.width });
      img.src = String(reader.result);
    };
    reader.readAsDataURL(f);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (!drag.current || !stageRef.current) return;
    const r = stageRef.current.getBoundingClientRect();
    const { id, dx, dy } = drag.current;
    setItems((prev) =>
      prev.map((it) => {
        if (it.id !== id) return it;
        const hFrac = (it.fw * it.aspect * r.width) / r.height;
        return {
          ...it,
          fx: Math.min(1 - it.fw, Math.max(0, (e.clientX - r.left) / r.width - dx)),
          fy: Math.min(1 - hFrac, Math.max(0, (e.clientY - r.top) / r.height - dy)),
        };
      }),
    );
  };

  const save = async () => {
    if (!file || items.length === 0) return;
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      const doc = await PDFDocument.load(await file.arrayBuffer(), { ignoreEncryption: true });
      for (const it of items) {
        const page = doc.getPage(it.page - 1);
        const box = page.getCropBox();
        const img = await doc.embedPng(dataUrlToBytes(it.dataUrl));
        const w = it.fw * box.width;
        const h = w * it.aspect;
        page.drawImage(img, {
          x: box.x + it.fx * box.width,
          y: box.y + box.height - it.fy * box.height - h,
          width: w,
          height: h,
        });
      }
      const out = await doc.save();
      downloadBlob(new Blob([out as BlobPart], { type: "application/pdf" }), `${file.name.replace(/\.pdf$/i, "")}-signed.pdf`);
      setSuccess(t(K + "done"));
    } catch (e) {
      setError(t(K + "errSave", { message: e instanceof Error ? e.message : "" }));
    } finally {
      setBusy(false);
    }
  };

  const sel = items.find((i) => i.id === selected) ?? null;
  const pageItems = items.filter((i) => i.page === pageNum);

  return (
    <PageContainer maxWidth={1000}>
      <Stack spacing={2.5}>
        {!pdf ? (
          <FileDropZone
            accept="application/pdf,.pdf"
            fileType="pdf"
            onFilesSelected={onFiles}
            label={t(K + "drop")}
          />
        ) : (
          <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
            <Typography variant="body2" sx={{ fontWeight: 600 }}>{file?.name}</Typography>
            <Button size="small" onClick={reset}>{t(K + "another")}</Button>
          </Stack>
        )}

        {pdf && (
          <Box sx={{ display: "grid", gap: 2.5, gridTemplateColumns: { xs: "1fr", md: "320px 1fr" }, alignItems: "start" }}>
            <Stack spacing={2}>
              <Paper variant="outlined" sx={{ p: 2, borderRadius: 2 }}>
                <Typography variant="subtitle2" sx={{ mb: 1 }}>{t(K + "step1")}</Typography>
                <Tabs value={mode} onChange={(_, v) => setMode(v)} variant="fullWidth" sx={{ mb: 1.5, minHeight: 36, "& .MuiTab-root": { minHeight: 36 } }}>
                  <Tab value="draw" label={t(K + "draw")} />
                  <Tab value="type" label={t(K + "type")} />
                  <Tab value="upload" label={t(K + "upload")} />
                </Tabs>
                {mode === "draw" && <DrawPad color={color} onChange={setDrawCanvas} />}
                {mode === "type" && (
                  <Stack spacing={1.5}>
                    <TextField size="small" label={t(K + "yourName")} value={typed} onChange={(e) => setTyped(e.target.value)} />
                    <TextField select size="small" label={t(K + "style")} value={font} onChange={(e) => setFont(Number(e.target.value))}>
                      {SIGNATURE_FONTS.map((f, i) => (
                        <MenuItem key={f.label} value={i} sx={{ fontFamily: f.css, fontSize: 20 }}>
                          {typed.trim() || f.label}
                        </MenuItem>
                      ))}
                    </TextField>
                  </Stack>
                )}
                {mode === "upload" && (
                  <Stack spacing={1}>
                    <FileDropZone accept="image/png,image/jpeg,image/webp" fileType="image" onFilesSelected={onUploadSignature} label={t(K + "image")} />
                    {uploaded && <Box component="img" src={uploaded.dataUrl} alt={t(K + "uploaded")} sx={{ maxHeight: 80, objectFit: "contain" }} />}
                  </Stack>
                )}
                {mode !== "upload" && (
                  <Stack direction="row" spacing={1} sx={{ mt: 1.5 }} alignItems="center">
                    <Typography variant="caption" color="text.secondary">{t(K + "ink")}</Typography>
                    {INK_COLORS.map((c) => (
                      <Box key={c} role="button" aria-label={t(K + "inkColour", { c })} onClick={() => setColor(c)} sx={{ width: 22, height: 22, borderRadius: "50%", bgcolor: c, cursor: "pointer", outline: color === c ? "2px solid" : "none", outlineColor: "primary.main", outlineOffset: 2 }} />
                    ))}
                  </Stack>
                )}
                <Button fullWidth variant="contained" startIcon={<AddIcon />} sx={{ mt: 2 }} onClick={() => {
                  const sig = currentSignature();
                  if (!sig) { setError(t(K + "errCreate")); return; }
                  setError("");
                  addItem(sig, 0.3);
                }}>
                  {t(K + "place", { page: pageNum })}
                </Button>
              </Paper>

              <Paper variant="outlined" sx={{ p: 2, borderRadius: 2 }}>
                <Typography variant="subtitle2" sx={{ mb: 1 }}>{t(K + "step2")}</Typography>
                <Stack direction="row" spacing={1}>
                  <TextField size="small" fullWidth label={t(K + "textPh")} value={extraText} onChange={(e) => setExtraText(e.target.value)} />
                  <IconButton aria-label={t(K + "addText")} disabled={!extraText.trim()} onClick={() => { addItem(textToImage(extraText.trim(), "Arial, Helvetica, sans-serif", "#111111", 64), 0.25); setExtraText(""); }}>
                    <TextFieldsIcon />
                  </IconButton>
                </Stack>
                <Button size="small" startIcon={<EventIcon />} sx={{ mt: 1 }} onClick={() => addItem(textToImage(new Date().toLocaleDateString(), "Arial, Helvetica, sans-serif", "#111111", 64), 0.16)}>
                  {t(K + "addDate")}
                </Button>
              </Paper>

              {sel && (
                <Paper variant="outlined" sx={{ p: 2, borderRadius: 2 }}>
                  <Typography variant="subtitle2">{t(K + "size")}</Typography>
                  <Slider size="small" min={0.05} max={0.8} step={0.01} value={sel.fw} onChange={(_, v) => setItems((prev) => prev.map((it) => (it.id === sel.id ? { ...it, fw: v as number, fx: Math.min(it.fx, 1 - (v as number)) } : it)))} />
                  <Button size="small" color="error" startIcon={<DeleteOutlineIcon />} onClick={() => { setItems((prev) => prev.filter((it) => it.id !== sel.id)); setSelected(null); }}>
                    {t(K + "remove")}
                  </Button>
                </Paper>
              )}

              <ActionButton onClick={save} disabled={items.length === 0 || busy} loading={busy} startIcon={<DownloadIcon />}>
                {t(K + "download")}
              </ActionButton>
              <ToolStatusAlerts error={error} success={success} />
            </Stack>

            <Stack spacing={1}>
              <Stack direction="row" alignItems="center" justifyContent="center" spacing={1}>
                <IconButton aria-label={t(K + "prev")} disabled={pageNum <= 1} onClick={() => setPageNum((p) => p - 1)}><ChevronLeftIcon /></IconButton>
                <Typography variant="body2">{t(K + "pageOf", { page: pageNum, total: pdf.numPages })}</Typography>
                <IconButton aria-label={t(K + "next")} disabled={pageNum >= pdf.numPages} onClick={() => setPageNum((p) => p + 1)}><ChevronRightIcon /></IconButton>
              </Stack>
              <Box
                ref={stageRef}
                onPointerMove={onPointerMove}
                onPointerUp={() => (drag.current = null)}
                onPointerLeave={() => (drag.current = null)}
                onPointerDown={(e) => { if (e.target === canvasRef.current) setSelected(null); }}
                sx={{ position: "relative", boxShadow: 3, bgcolor: "#fff", touchAction: "none", userSelect: "none" }}
              >
                <Box component="canvas" ref={canvasRef} sx={{ display: "block", width: "100%", height: "auto" }} />
                {pageItems.map((it) => (
                  <Box
                    key={it.id}
                    component="img"
                    src={it.dataUrl}
                    alt={t(K + "placed")}
                    draggable={false}
                    onPointerDown={(e: React.PointerEvent<HTMLImageElement>) => {
                      e.stopPropagation();
                      const r = stageRef.current!.getBoundingClientRect();
                      drag.current = { id: it.id, dx: (e.clientX - r.left) / r.width - it.fx, dy: (e.clientY - r.top) / r.height - it.fy };
                      setSelected(it.id);
                    }}
                    sx={{
                      position: "absolute",
                      left: `${it.fx * 100}%`,
                      top: `${it.fy * 100}%`,
                      width: `${it.fw * 100}%`,
                      cursor: "move",
                      outline: it.id === selected ? "2px dashed" : "1px dashed transparent",
                      outlineColor: "primary.main",
                      "&:hover": { outlineColor: "primary.light", outlineStyle: "dashed", outlineWidth: 1 },
                    }}
                  />
                ))}
              </Box>
              <Typography variant="caption" color="text.secondary" textAlign="center">
                {t(K + "dragHint")}
              </Typography>
            </Stack>
          </Box>
        )}
      </Stack>
    </PageContainer>
  );
}
