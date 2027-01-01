import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import CircularProgress from "@mui/material/CircularProgress";
import Typography from "@mui/material/Typography";
import DownloadIcon from "@mui/icons-material/Download";
import PageContainer from "../components/PageContainer";
import ToolStatusAlerts from "../components/alerts/ToolStatusAlerts";
import { TransparentButton } from "../components/buttons/TransparentButton";
import { WhatsAppShareButton } from "../components/buttons/WhatsAppShareButton";
import FlexWrapRow from "../components/layout/FlexWrapRow";
import { apiFetch } from "../utils/api";
import downloadBlob from "../utils/downloadBlob";

const K = "tools.birthdayCake.";



function base64ToBlob(b64: string, mime: string): Blob {
  const byteChars = atob(b64);
  const byteArray = new Uint8Array(byteChars.length);
  for (let i = 0; i < byteChars.length; i++) {
    byteArray[i] = byteChars.charCodeAt(i);
  }
  return new Blob([byteArray], { type: mime });
}

export default function BirthdayCakeGenerator() {
  const { t } = useTranslation();
  const [name, setName] = useState("");
  const [age, setAge] = useState("");
  const [theme, setTheme] = useState("");
  const [loading, setLoading] = useState(false);
  const [imageData, setImageData] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<{
    success?: string;
    error?: string;
  }>({});
  const imageRef = useRef<HTMLDivElement>(null);

  const handleGenerate = async () => {
    setLoading(true);
    setImageData(null);
    setStatusMessage({});

    try {
      const body: Record<string, unknown> = {};
      if (name.trim()) body.name = name.trim();
      if (age.trim()) body.age = parseInt(age.trim(), 10);
      if (theme.trim()) body.theme = theme.trim();

      const response = await apiFetch("/ai/birthday-cake/", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await response.json();

      if (!response.ok) {
        setStatusMessage({ error: t(K + "errorFailed") });
        return;
      }

      const b64 = (data.image || "").trim();
      if (!b64) {
        setStatusMessage({ error: t(K + "errorNoImage") });
        return;
      }

      setImageData(b64);
      setStatusMessage({ success: t(K + "ready") });
      setTimeout(() => {
        imageRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 100);
    } catch {
      setStatusMessage({ error: t(K + "errorNetwork") });
    } finally {
      setLoading(false);
    }
  };

  const handleDownload = () => {
    if (!imageData) return;
    const blob = base64ToBlob(imageData, "image/png");
    const safeName = name.trim() ? name.trim().replace(/\s+/g, "-") : "birthday-cake";
    downloadBlob(blob, `${safeName}-birthday-cake.png`);
  };

  const handleShareWhatsApp = async () => {
    if (!imageData) return;
    const blob = base64ToBlob(imageData, "image/png");
    const safeName = name.trim() ? name.trim().replace(/\s+/g, "-") : "birthday-cake";
    const fileName = `${safeName}-birthday-cake.png`;
    const text = name.trim()
      ? t(K + "shareTextName", { name: name.trim() })
      : t(K + "shareText");

    const file = new File([blob], fileName, { type: "image/png" });
    const canShareFiles =
      typeof navigator !== "undefined" &&
      typeof navigator.canShare === "function" &&
      navigator.canShare({ files: [file] });

    if (canShareFiles) {
      try {
        await navigator.share({ files: [file], text });
        return;
      } catch (err) {
        if ((err as DOMException)?.name === "AbortError") return;
      }
    }

    downloadBlob(blob, fileName);
    setStatusMessage({
      success: t(K + "downloaded"),
    });
    window.open(
      `https://api.whatsapp.com/send?text=${encodeURIComponent(text)}`,
      "_blank",
      "noopener,noreferrer",
    );
  };

  const isValid = !loading;

  return (
    <PageContainer maxWidth={780}>
      <Stack spacing={2.5}>
        <ToolStatusAlerts
          error={statusMessage.error ?? ""}
          success={statusMessage.success ?? ""}
        />

        <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
          <TextField
            label={t(K + "name")}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t(K + "namePlaceholder")}
            fullWidth
            inputProps={{ maxLength: 60 }}
          />
          <TextField
            label={t(K + "age")}
            value={age}
            onChange={(e) => {
              const val = e.target.value.replace(/\D/g, "");
              setAge(val);
            }}
            placeholder={t(K + "agePlaceholder")}
            fullWidth
            inputProps={{ maxLength: 3, inputMode: "numeric" }}
            sx={{ maxWidth: { sm: 160 } }}
          />
        </Stack>

        <TextField
          label={t(K + "theme")}
          value={theme}
          onChange={(e) => setTheme(e.target.value)}
          placeholder={t(K + "themePlaceholder")}
          fullWidth
          inputProps={{ maxLength: 100 }}
          helperText={
            <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.5, mt: 0.5 }}>
              {[
                t(K + "theme1"),
                t(K + "theme2"),
                t(K + "theme3"),
                t(K + "theme4"),
                t(K + "theme5"),
                t(K + "theme6"),
                t(K + "theme7"),
                t(K + "theme8"),
              ].map((option) => (
                <Box
                  key={option}
                  component="span"
                  onClick={() => setTheme(option)}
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
                  }}
                >
                  {option}
                </Box>
              ))}
            </Box>
          }
        />

        <FlexWrapRow>
          <TransparentButton
            label={loading ? t(K + "generating") : t(K + "generate")}
            onClick={handleGenerate}
            disabled={!isValid}
            startIcon={loading ? <CircularProgress size={16} color="inherit" /> : undefined}
          />
        </FlexWrapRow>

        {!loading && !imageData && !statusMessage.error && (
          <Typography variant="caption" color="text.secondary">
            {t(K + "hint")}
          </Typography>
        )}

        {loading && (
          <Box sx={{ display: "flex", flexDirection: "column", alignItems: "center", py: 4, gap: 2 }}>
            <CircularProgress />
            <Typography variant="body2" color="text.secondary">
              {t(K + "baking")}
            </Typography>
          </Box>
        )}

        {imageData && (
          <Box
            ref={imageRef}
            sx={{ display: "flex", flexDirection: "column", alignItems: "center", mt: 1, gap: 1.5 }}
          >
            <Box
              component="img"
              src={`data:image/png;base64,${imageData}`}
              alt={name ? t(K + "altName", { name }) : t(K + "alt")}
              sx={{
                maxWidth: "100%",
                maxHeight: 640,
                borderRadius: 3,
                boxShadow: 4,
              }}
            />
            <Box sx={{ display: "flex", alignItems: "center", gap: 0.5, flexWrap: "wrap", justifyContent: "center" }}>
              <TransparentButton
                label={t(K + "downloadPng")}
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
