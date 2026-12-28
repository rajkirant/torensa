import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link as RouterLink } from "react-router-dom";

import Box from "@mui/material/Box";
import Link from "@mui/material/Link";
import MenuItem from "@mui/material/MenuItem";
import Paper from "@mui/material/Paper";
import Slider from "@mui/material/Slider";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import DownloadIcon from "@mui/icons-material/Download";
import PrintIcon from "@mui/icons-material/Print";

import PageContainer from "../components/PageContainer";
import FileDropZone from "../components/inputs/FileDropZone";
import ToolStatusAlerts from "../components/alerts/ToolStatusAlerts";
import { ActionButton } from "../components/buttons/ActionButton";
import downloadBlob from "../utils/downloadBlob";
import { useLanguage, withLanguagePrefix } from "../utils/language";

const K = "tools.passportPhoto.";

type Preset = {
  id: string;
  label: string;
  widthMm: number;
  heightMm: number;
  headMinMm: number; // chin to crown
  headMaxMm: number;
  /** Minimum digital size in pixels, if the authority sets one. */
  digital?: { w: number; h: number };
  maxKB?: number;
  /** Use the digital size exactly and hide the print sheet. */
  digitalOnly?: boolean;
  note: string;
  source: string;
};

// Checked against official pages on 23 Dec 2026. Where an authority gives no head size in mm,
// the ICAO 9303 guide of about 70 to 80 percent of the photo height is used.
const PRESETS: Preset[] = [
  { id: "nz", label: "New Zealand passport (online, digital)", widthMm: 36, heightMm: 48, headMinMm: 34, headMaxMm: 38, digital: { w: 1200, h: 1600 }, digitalOnly: true, note: "Online applications need a digital photo: 3:4 ratio, JPG, 900 to 4500 px wide, 250 KB to 5 MB, light plain background.", source: "https://www.passports.govt.nz/passport-photos/check-your-photo-meets-the-technical-requirements" },
  { id: "nz-print", label: "New Zealand passport or visa (printed)", widthMm: 35, heightMm: 45, headMinMm: 32, headMaxMm: 36, note: "Printed photos are 35 x 45 mm with a plain light background.", source: "https://www.passports.govt.nz/passport-photos" },
  { id: "au", label: "Australia passport", widthMm: 35, heightMm: 45, headMinMm: 32, headMaxMm: 36, note: "Photos must be 35 to 40 mm wide and 45 to 50 mm high, with a chin to crown height of 32 to 36 mm. Plain white or light grey background.", source: "https://www.passports.gov.au/passport-photos" },
  { id: "uk", label: "United Kingdom passport and visa", widthMm: 35, heightMm: 45, headMinMm: 29, headMaxMm: 34, digital: { w: 600, h: 750 }, note: "Chin to crown must be 29 to 34 mm. Plain cream or light grey background.", source: "https://www.gov.uk/photos-for-passports/photo-requirements" },
  { id: "us", label: "United States passport and visa (2x2 in)", widthMm: 51, heightMm: 51, headMinMm: 25, headMaxMm: 35, digital: { w: 600, h: 600 }, note: "2 x 2 inches. Head 1 to 1 3/8 inches (25 to 35 mm) from chin to top of head. White or off-white background. No glasses.", source: "https://travel.state.gov/content/travel/en/passports/how-apply/photos.html" },
  { id: "schengen", label: "Schengen visa (EU)", widthMm: 35, heightMm: 45, headMinMm: 32, headMaxMm: 36, note: "ICAO format used by Schengen consulates: face covers 70 to 80% of the photo. Light plain background.", source: "https://home-affairs.ec.europa.eu/policies/schengen-borders-and-visa/visa-policy_en" },
  { id: "ca", label: "Canada passport", widthMm: 50, heightMm: 70, headMinMm: 31, headMaxMm: 36, note: "50 x 70 mm, chin to crown 31 to 36 mm. Must be printed by a professional photographer.", source: "https://www.canada.ca/en/immigration-refugees-citizenship/services/canadian-passports/photos.html" },
  { id: "ca-visa", label: "Canada visitor visa", widthMm: 35, heightMm: 45, headMinMm: 31, headMaxMm: 36, note: "At least 35 x 45 mm, chin to crown 31 to 36 mm.", source: "https://www.canada.ca/en/immigration-refugees-citizenship/services/application/application-forms-guides/temporary-resident-visa-application-photograph-specifications.html" },
  { id: "in", label: "India passport (35x45 mm)", widthMm: 35, heightMm: 45, headMinMm: 32, headMaxMm: 36, digital: { w: 630, h: 810 }, maxKB: 250, note: "Passport Seva uses 35 x 45 mm (630 x 810 px digital, under 250 KB) on a plain white background. Check your application page, as some services differ.", source: "https://www.passportindia.gov.in/" },
  { id: "in-2x2", label: "India OCI or embassy (2x2 in)", widthMm: 51, heightMm: 51, headMinMm: 25, headMaxMm: 35, digital: { w: 600, h: 600 }, note: "Many Indian missions abroad and OCI ask for 2 x 2 inches on a white background.", source: "https://ociservices.gov.in/" },
];

const DPI = 300;
const mmToPx = (mm: number) => Math.round((mm / 25.4) * DPI);

function canvasToBlob(c: HTMLCanvasElement, q = 0.92) {
  return new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("Encode failed"))), "image/jpeg", q));
}

export default function PassportPhotoMaker() {
  const { t } = useTranslation();
  const { language } = useLanguage();
  const [presetId, setPresetId] = useState("nz");
  const preset = PRESETS.find((p) => p.id === presetId)!;
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 }); // image centre offset in output px
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const previewRef = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);

  const out = useMemo(() => {
    if (preset.digitalOnly && preset.digital) return { ...preset.digital };
    let w = mmToPx(preset.widthMm);
    let h = mmToPx(preset.heightMm);
    if (preset.digital && preset.digital.w > w) {
      h = Math.round((h * preset.digital.w) / w);
      w = preset.digital.w;
    }
    return { w, h };
  }, [preset]);

  // Guide positions as fractions of the photo height.
  const guide = useMemo(() => {
    const headMid = (preset.headMinMm + preset.headMaxMm) / 2;
    const top = ((preset.heightMm - headMid) * 0.42) / preset.heightMm; // crown sits a little above centre
    return {
      crown: top,
      chinMin: top + preset.headMinMm / preset.heightMm,
      chinMax: top + preset.headMaxMm / preset.heightMm,
    };
  }, [preset]);

  const baseScale = img ? Math.max(out.w / img.width, out.h / img.height) : 1;

  const drawPhoto = (ctx: CanvasRenderingContext2D, w: number, h: number) => {
    if (!img) return;
    const k = w / out.w;
    const s = baseScale * zoom * k;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, w, h);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, w / 2 + offset.x * k - (img.width * s) / 2, h / 2 + offset.y * k - (img.height * s) / 2, img.width * s, img.height * s);
  };

  useEffect(() => {
    const c = previewRef.current;
    if (!c || !img) return;
    c.width = 480;
    c.height = Math.round((480 * out.h) / out.w);
    const ctx = c.getContext("2d");
    if (!ctx) return;
    drawPhoto(ctx, c.width, c.height);
    const H = c.height, W = c.width;
    ctx.save();
    ctx.fillStyle = "rgba(25,118,210,0.18)";
    ctx.fillRect(0, guide.chinMin * H, W, (guide.chinMax - guide.chinMin) * H);
    ctx.strokeStyle = "rgba(25,118,210,0.95)";
    ctx.setLineDash([8, 6]);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, guide.crown * H);
    ctx.lineTo(W, guide.crown * H);
    ctx.stroke();
    const headH = ((guide.chinMin + guide.chinMax) / 2 - guide.crown) * H;
    ctx.beginPath();
    ctx.ellipse(W / 2, guide.crown * H + headH / 2, headH * 0.36, headH / 2, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = "rgba(25,118,210,0.95)";
    ctx.font = "13px sans-serif";
    ctx.fillText(t(K + "guideTop"), 6, guide.crown * H - 5);
    ctx.fillText(t(K + "guideChin"), 6, guide.chinMax * H + 15);
    ctx.restore();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [img, zoom, offset, out, guide, t]);

  const onFiles = (files: FileList | null) => {
    const f = files?.[0];
    if (!f) return;
    setError("");
    setSuccess("");
    const url = URL.createObjectURL(f);
    const im = new Image();
    im.onload = () => {
      setImg(im);
      setZoom(1);
      setOffset({ x: 0, y: 0 });
    };
    im.onerror = () => setError(t(K + "errorRead"));
    im.src = url;
  };

  const renderOutput = () => {
    const c = document.createElement("canvas");
    c.width = out.w;
    c.height = out.h;
    const ctx = c.getContext("2d");
    if (!ctx) throw new Error("Canvas not available");
    drawPhoto(ctx, out.w, out.h);
    return c;
  };

  const downloadSingle = async () => {
    try {
      const c = renderOutput();
      let q = 0.92;
      let blob = await canvasToBlob(c, q);
      if (preset.maxKB) {
        while (blob.size > preset.maxKB * 1024 && q > 0.4) {
          q -= 0.06;
          blob = await canvasToBlob(c, q);
        }
      }
      downloadBlob(blob, `${preset.id}-photo-${out.w}x${out.h}.jpg`);
      setSuccess(t(K + "savedSingle", { w: out.w, h: out.h, kb: Math.round(blob.size / 1024) }));
    } catch {
      setError(t(K + "errorPhoto"));
    }
  };

  const downloadSheet = async () => {
    try {
      const photo = renderOutput();
      // 6 x 4 inch (152 x 102 mm) print at 300 DPI.
      const sheet = document.createElement("canvas");
      sheet.width = 1800;
      sheet.height = 1200;
      const ctx = sheet.getContext("2d")!;
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, sheet.width, sheet.height);
      const pw = mmToPx(preset.widthMm);
      const ph = mmToPx(preset.heightMm);
      const gap = mmToPx(3);
      const cols = Math.max(1, Math.floor((sheet.width - gap) / (pw + gap)));
      const rows = Math.max(1, Math.floor((sheet.height - gap) / (ph + gap)));
      const x0 = (sheet.width - (cols * pw + (cols - 1) * gap)) / 2;
      const y0 = (sheet.height - (rows * ph + (rows - 1) * gap)) / 2;
      ctx.strokeStyle = "#bbb";
      ctx.lineWidth = 1;
      for (let r = 0; r < rows; r++) {
        for (let col = 0; col < cols; col++) {
          const x = x0 + col * (pw + gap);
          const y = y0 + r * (ph + gap);
          ctx.drawImage(photo, x, y, pw, ph);
          ctx.strokeRect(x - 0.5, y - 0.5, pw + 1, ph + 1);
        }
      }
      downloadBlob(await canvasToBlob(sheet, 0.95), `${preset.id}-photo-sheet-6x4in.jpg`);
      setSuccess(t(K + "savedSheet", { n: rows * cols }));
    } catch {
      setError(t(K + "errorSheet"));
    }
  };

  const pointer = {
    onPointerDown: (e: React.PointerEvent<HTMLCanvasElement>) => {
      e.currentTarget.setPointerCapture(e.pointerId);
      drag.current = { x: e.clientX, y: e.clientY, ox: offset.x, oy: offset.y };
    },
    onPointerMove: (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (!drag.current) return;
      const k = out.w / e.currentTarget.getBoundingClientRect().width;
      setOffset({ x: drag.current.ox + (e.clientX - drag.current.x) * k, y: drag.current.oy + (e.clientY - drag.current.y) * k });
    },
    onPointerUp: () => (drag.current = null),
  };

  return (
    <PageContainer maxWidth={960}>
      <Stack spacing={2.5}>
        <TextField select label={t(K + "country")} value={presetId} onChange={(e) => setPresetId(e.target.value)} sx={{ maxWidth: 420 }}>
          {PRESETS.map((p) => (
            <MenuItem key={p.id} value={p.id}>
              {p.digitalOnly && p.digital ? `${t(K + `preset_${p.id}_label`)} (${p.digital.w} x ${p.digital.h} px)` : `${t(K + `preset_${p.id}_label`)} (${p.widthMm === 51 ? t(K + "size2x2") : `${p.widthMm} x ${p.heightMm} mm`})`}
            </MenuItem>
          ))}
        </TextField>
        <Typography variant="body2" color="text.secondary">
          {t(K + `preset_${preset.id}_note`)}{" "}
          <Link href={preset.source} target="_blank" rel="noopener noreferrer">{t(K + "officialRules")}</Link>
        </Typography>

        <FileDropZone accept="image/*" fileType="image" onFilesSelected={onFiles} onClear={() => setImg(null)} clearDisabled={!img} label={t(K + "drop")} />

        {img && (
          <Box sx={{ display: "grid", gap: 3, gridTemplateColumns: { xs: "1fr", md: "minmax(0, 360px) 1fr" }, alignItems: "start" }}>
            <Box>
              <Box component="canvas" ref={previewRef} {...pointer} sx={{ width: "100%", maxWidth: 360, display: "block", borderRadius: 1, boxShadow: 3, cursor: "grab", touchAction: "none" }} />
              <Typography variant="caption" color="text.secondary">{t(K + "dragHint")}</Typography>
            </Box>
            <Stack spacing={2}>
              <Paper variant="outlined" sx={{ p: 2, borderRadius: 2 }}>
                <Typography variant="subtitle2">{t(K + "zoom")}</Typography>
                <Slider min={0.5} max={4} step={0.01} value={zoom} onChange={(_, v) => setZoom(v as number)} />
                <Typography variant="body2" color="text.secondary">
                  {preset.digitalOnly
                    ? t(K + "headDigital", { w: out.w, h: out.h })
                    : t(K + "headPrint", { min: preset.headMinMm, max: preset.headMaxMm, w: out.w, h: out.h, dpi: DPI })}
                </Typography>
              </Paper>
              <Stack direction="row" spacing={1.5} flexWrap="wrap" useFlexGap>
                <ActionButton onClick={downloadSingle} startIcon={<DownloadIcon />}>{t(K + "downloadPhoto")}</ActionButton>
                {!preset.digitalOnly && (
                  <ActionButton onClick={downloadSheet} startIcon={<PrintIcon />}>{t(K + "downloadSheet")}</ActionButton>
                )}
              </Stack>
              <Typography variant="body2" color="text.secondary">
                {t(K + "tipsBefore")}{" "}
                <Link component={RouterLink} to={withLanguagePrefix("/image-background-editor", language)}>{t(K + "bgEditor")}</Link>
                {t(K + "tipsAfter").startsWith(".") ? "" : " "}{t(K + "tipsAfter")}
              </Typography>
            </Stack>
          </Box>
        )}
        <ToolStatusAlerts error={error} success={success} />
      </Stack>
    </PageContainer>
  );
}
