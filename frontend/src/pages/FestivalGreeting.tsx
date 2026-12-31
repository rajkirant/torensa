import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import MenuItem from "@mui/material/MenuItem";
import CircularProgress from "@mui/material/CircularProgress";
import Typography from "@mui/material/Typography";
import ToggleButton from "@mui/material/ToggleButton";
import ToggleButtonGroup from "@mui/material/ToggleButtonGroup";
import DownloadIcon from "@mui/icons-material/Download";
import AddPhotoAlternateIcon from "@mui/icons-material/AddPhotoAlternate";
import AutoAwesomeIcon from "@mui/icons-material/AutoAwesome";
import CelebrationIcon from "@mui/icons-material/Celebration";
import EmojiEventsIcon from "@mui/icons-material/EmojiEvents";
import PageContainer from "../components/PageContainer";
import ToolStatusAlerts from "../components/alerts/ToolStatusAlerts";
import { TransparentButton } from "../components/buttons/TransparentButton";
import { WhatsAppShareButton } from "../components/buttons/WhatsAppShareButton";
import FlexWrapRow from "../components/layout/FlexWrapRow";
import { apiFetch } from "../utils/api";
import downloadBlob from "../utils/downloadBlob";

type FestivalOption = {
  id: string;
  label: string;
  templateUrl: string;
  messages: string[];
};

type EffectId =
  | "sparkles"
  | "fireworks"
  | "confetti";

type TextPosition = "top" | "bottom";

const SHARE_URL = "https://torensa.com/festival-greeting";

// Your own photo is shrunk in the browser before upload: faster, and well
// under the server's 5 MB limit. The GIF is 1024px wide.
const MAX_PHOTO_SIDE = 1200;
const PHOTO_TYPES = "image/jpeg,image/png,image/webp";

async function shrinkPhoto(file: File): Promise<Blob> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("unreadable image"));
      el.src = url;
    });
    const scale = Math.min(
      1,
      MAX_PHOTO_SIDE / Math.max(img.naturalWidth, img.naturalHeight),
    );
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("no canvas");
    // White behind transparent PNGs, since the result is a JPEG.
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.9),
    );
    if (!blob) throw new Error("could not encode image");
    return blob;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function base64ToBlob(b64: string, mime: string): Blob {
  const byteChars = atob(b64);
  const byteArray = new Uint8Array(byteChars.length);
  for (let i = 0; i < byteChars.length; i++) {
    byteArray[i] = byteChars.charCodeAt(i);
  }
  return new Blob([byteArray], { type: mime });
}

const K = "tools.festivalGreeting.";

export default function FestivalGreeting() {
  const { t } = useTranslation();
  const [festivals, setFestivals] = useState<FestivalOption[]>([]);
  const [festivalId, setFestivalId] = useState<string>("");
  const [recipient, setRecipient] = useState("");
  const [message, setMessage] = useState("");
  const [effect, setEffect] = useState<EffectId>("sparkles");
  const [photo, setPhoto] = useState<Blob | null>(null);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [textPosition, setTextPosition] = useState<TextPosition>("bottom");
  const photoInputRef = useRef<HTMLInputElement>(null);
  const [loading, setLoading] = useState(false);
  const [gifData, setGifData] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<{
    success?: string;
    error?: string;
  }>({});
  const resultRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    apiFetch("/ai/festival-greeting/options/")
      .then((res) => res.json())
      .then((data) => {
        if (cancelled) return;
        const options: FestivalOption[] = data.festivals ?? [];
        setFestivals(options);
        if (options.length > 0) {
          setFestivalId(options[0].id);
          if (options[0].messages.length > 0) {
            setMessage(options[0].messages[0]);
          }
        }
      })
      .catch(() => {
        if (!cancelled) {
          setStatusMessage({ error: t(K + "errLoad") });
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Free the preview URL when the photo changes or the page closes.
  useEffect(() => {
    return () => {
      if (photoUrl) URL.revokeObjectURL(photoUrl);
    };
  }, [photoUrl]);

  const selectedFestival = festivals.find((f) => f.id === festivalId);

  const handlePhotoPicked = async (file: File | undefined) => {
    if (!file) return;
    // Some phones leave the type empty, so only refuse a type that isn't an image.
    if (file.type && !file.type.startsWith("image/")) {
      setStatusMessage({ error: t(K + "errType") });
      return;
    }
    try {
      const shrunk = await shrinkPhoto(file);
      setPhoto(shrunk);
      setPhotoUrl(URL.createObjectURL(shrunk));
      setGifData(null);
      setStatusMessage({});
    } catch {
      setStatusMessage({
        error: t(K + "errRead"),
      });
    }
  };

  const handleRemovePhoto = () => {
    setPhoto(null);
    setPhotoUrl(null);
    setGifData(null);
  };

  const handleFestivalChange = (id: string) => {
    setFestivalId(id);
    const option = festivals.find((f) => f.id === id);
    if (option && option.messages.length > 0) {
      setMessage(option.messages[0]);
    }
    setGifData(null);
  };

  const handleGenerate = async () => {
    if (!festivalId || !message.trim()) return;
    setLoading(true);
    setGifData(null);
    setStatusMessage({});

    try {
      let response: Response;
      if (photo) {
        const form = new FormData();
        form.append("festival", festivalId);
        form.append("message", message.trim());
        form.append("recipient", recipient.trim());
        form.append("effect", effect);
        form.append("text_position", textPosition);
        form.append("image", photo, "photo.jpg");
        response = await apiFetch("/ai/festival-greeting/", {
          method: "POST",
          body: form,
        });
      } else {
        response = await apiFetch("/ai/festival-greeting/", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            festival: festivalId,
            message: message.trim(),
            recipient: recipient.trim(),
            effect,
          }),
        });
      }
      let data: { image?: string; error?: string } = {};
      try {
        data = await response.json();
      } catch {
        // A gateway error page isn't JSON; fall through to the message below.
      }

      if (!response.ok) {
        setStatusMessage({
          error:
            data.error ||
            (photo
              ? t(K + "errPhotoGreeting")
              : t(K + "errCreate")),
        });
        return;
      }

      const b64 = (data.image || "").trim();
      if (!b64) {
        setStatusMessage({ error: t(K + "errNoImage") });
        return;
      }

      setGifData(b64);
      setStatusMessage({ success: t(K + "ready") });
      setTimeout(() => {
        resultRef.current?.scrollIntoView({
          behavior: "smooth",
          block: "start",
        });
      }, 100);
    } catch {
      setStatusMessage({ error: t(K + "errNetwork") });
    } finally {
      setLoading(false);
    }
  };

  const fileName = () => {
    const safeFest = festivalId || "festival";
    const safeName = recipient.trim()
      ? `-${recipient.trim().replace(/\s+/g, "-")}`
      : "";
    return `${safeFest}-greeting${safeName}.gif`;
  };

  const handleDownload = () => {
    if (!gifData) return;
    const blob = base64ToBlob(gifData, "image/gif");
    downloadBlob(blob, fileName());
  };

  const handleShareWhatsApp = async () => {
    if (!gifData) return;
    const blob = base64ToBlob(gifData, "image/gif");
    const name = fileName();
    const captionBase = selectedFestival
      ? t(K + "shareCaption", { festival: selectedFestival.label, url: SHARE_URL })
      : t(K + "shareCaptionGeneric", { url: SHARE_URL });

    const file = new File([blob], name, { type: "image/gif" });
    const canShareFiles =
      typeof navigator !== "undefined" &&
      typeof navigator.canShare === "function" &&
      navigator.canShare({ files: [file] });

    if (canShareFiles) {
      try {
        await navigator.share({ files: [file], text: captionBase });
        return;
      } catch (err) {
        if ((err as DOMException)?.name === "AbortError") return;
      }
    }

    downloadBlob(blob, name);
    setStatusMessage({
      success: t(K + "downloadedForWhatsApp"),
    });
    window.open(
      `https://api.whatsapp.com/send?text=${encodeURIComponent(captionBase)}`,
      "_blank",
      "noopener,noreferrer",
    );
  };

  const canGenerate = !loading && !!festivalId && message.trim().length > 0;

  return (
    <PageContainer maxWidth={780}>
      <Stack spacing={2.5}>
        <ToolStatusAlerts
          error={statusMessage.error ?? ""}
          success={statusMessage.success ?? ""}
        />

        <TextField
          select
          label={t(K + "festival")}
          value={festivalId}
          onChange={(e) => handleFestivalChange(e.target.value)}
          fullWidth
          disabled={festivals.length === 0}
          helperText={
            festivals.length === 0
              ? t(K + "loadingFestivals")
              : t(K + "moreSoon")
          }
        >
          {festivals.map((f) => (
            <MenuItem key={f.id} value={f.id}>
              {f.label}
            </MenuItem>
          ))}
        </TextField>

        {(photoUrl || selectedFestival) && (
          <Box
            component="img"
            src={
              photoUrl ??
              `${import.meta.env.VITE_API_URL || ""}${selectedFestival?.templateUrl ?? ""}`
            }
            alt={photoUrl ? t(K + "yourPhoto") : t(K + "previewAlt", { festival: selectedFestival?.label ?? "" })}
            sx={{
              width: "100%",
              maxHeight: 320,
              objectFit: "cover",
              borderRadius: 2,
              boxShadow: 2,
            }}
          />
        )}

        <Box>
          <input
            ref={photoInputRef}
            type="file"
            accept={PHOTO_TYPES}
            hidden
            onChange={(e) => {
              void handlePhotoPicked(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
          <FlexWrapRow>
            <TransparentButton
              label={photo ? t(K + "changePhoto") : t(K + "ownPhoto")}
              onClick={() => photoInputRef.current?.click()}
              startIcon={<AddPhotoAlternateIcon />}
            />
            {photo && (
              <TransparentButton
                label={t(K + "useFestivalPicture")}
                onClick={handleRemovePhoto}
                color="inherit"
              />
            )}
          </FlexWrapRow>
          <Typography
            variant="caption"
            color="text.secondary"
            sx={{ display: "block", mt: 0.75 }}
          >
            {photo
              ? t(K + "photoNoteCropped")
              : t(K + "photoNote")}
          </Typography>
          {photo && (
            <Box sx={{ mt: 1.5 }}>
              <Typography
                variant="caption"
                color="text.secondary"
                sx={{ display: "block", mb: 0.75 }}
              >
                {t(K + "textPosition")}
              </Typography>
              <ToggleButtonGroup
                value={textPosition}
                exclusive
                onChange={(_, val) => {
                  if (val) {
                    setTextPosition(val as TextPosition);
                    setGifData(null);
                  }
                }}
                size="small"
                color="primary"
              >
                <ToggleButton value="top">{t(K + "top")}</ToggleButton>
                <ToggleButton value="bottom">{t(K + "bottom")}</ToggleButton>
              </ToggleButtonGroup>
            </Box>
          )}
        </Box>

        <TextField
          label={t(K + "recipient")}
          value={recipient}
          onChange={(e) => setRecipient(e.target.value)}
          placeholder={t(K + "recipientPlaceholder")}
          fullWidth
          inputProps={{ maxLength: 40 }}
        />

        <TextField
          label={t(K + "message")}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder={t(K + "messagePlaceholder")}
          fullWidth
          multiline
          minRows={2}
          maxRows={4}
          inputProps={{ maxLength: 140 }}
          helperText={
            selectedFestival && selectedFestival.messages.length > 0 ? (
              <Box
                sx={{ display: "flex", flexWrap: "wrap", gap: 0.5, mt: 0.5 }}
              >
                {selectedFestival.messages.map((m) => (
                  <Box
                    key={m}
                    component="span"
                    onClick={() => setMessage(m)}
                    sx={{
                      cursor: "pointer",
                      fontSize: 12,
                      px: 1,
                      py: 0.25,
                      borderRadius: 1,
                      border: "1px solid",
                      borderColor: "divider",
                      "&:hover": { bgcolor: "action.hover" },
                      userSelect: "none",
                      maxWidth: "100%",
                      whiteSpace: "nowrap",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                    }}
                    title={m}
                  >
                    {m.length > 40 ? `${m.slice(0, 40)}…` : m}
                  </Box>
                ))}
              </Box>
            ) : null
          }
        />

        <Box>
          <Typography
            variant="caption"
            color="text.secondary"
            sx={{ display: "block", mb: 0.75 }}
          >
            {t(K + "effect")}
          </Typography>
          <ToggleButtonGroup
            value={effect}
            exclusive
            onChange={(_, val) => {
              if (val) setEffect(val as EffectId);
            }}
            size="small"
            color="primary"
            sx={{ flexWrap: "wrap", gap: 0.5 }}
          >
            <ToggleButton value="sparkles">
              <AutoAwesomeIcon fontSize="small" sx={{ mr: 0.75 }} />
              {t(K + "sparkles")}
            </ToggleButton>
            <ToggleButton value="fireworks">
              <CelebrationIcon fontSize="small" sx={{ mr: 0.75 }} />
              {t(K + "fireworks")}
            </ToggleButton>
            <ToggleButton value="confetti">
              <EmojiEventsIcon fontSize="small" sx={{ mr: 0.75 }} />
              {t(K + "confetti")}
            </ToggleButton>
          </ToggleButtonGroup>
        </Box>

        <FlexWrapRow>
          <TransparentButton
            label={loading ? t(K + "creating") : t(K + "create")}
            onClick={handleGenerate}
            disabled={!canGenerate}
            startIcon={
              loading ? (
                <CircularProgress size={16} color="inherit" />
              ) : undefined
            }
          />
        </FlexWrapRow>

        {!loading && !gifData && !statusMessage.error && (
          <Typography variant="caption" color="text.secondary">
            {t(K + "intro")}
          </Typography>
        )}

        {loading && (
          <Box
            sx={{
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              py: 4,
              gap: 2,
            }}
          >
            <CircularProgress />
            <Typography variant="body2" color="text.secondary">
              {
                {
                  sparkles: t(K + "loadingSparkles"),
                  fireworks: t(K + "loadingFireworks"),
                  confetti: t(K + "loadingConfetti"),
                }[effect]
              }
            </Typography>
          </Box>
        )}

        {gifData && (
          <Box
            ref={resultRef}
            sx={{
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              mt: 1,
              gap: 1.5,
            }}
          >
            <Box
              component="img"
              src={`data:image/gif;base64,${gifData}`}
              alt={
                recipient
                  ? t(K + "resultAltFor", { festival: selectedFestival?.label ?? "", name: recipient })
                  : t(K + "resultAlt", { festival: selectedFestival?.label ?? "" })
              }
              sx={{
                maxWidth: "100%",
                maxHeight: 640,
                borderRadius: 3,
                boxShadow: 4,
              }}
            />
            <Box
              sx={{
                display: "flex",
                alignItems: "center",
                gap: 0.5,
                flexWrap: "wrap",
                justifyContent: "center",
              }}
            >
              <TransparentButton
                label={t(K + "download")}
                onClick={handleDownload}
                startIcon={<DownloadIcon />}
              />
              <WhatsAppShareButton onClick={handleShareWhatsApp} />
            </Box>
          </Box>
        )}
      </Stack>
    </PageContainer>
  );
}
