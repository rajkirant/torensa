import { useTranslation } from "react-i18next";
import { useState } from "react";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import CircularProgress from "@mui/material/CircularProgress";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { apiFetch } from "../../utils/api";
import { formatApiError } from "../../utils/apiError";
import ToolStatusAlerts from "../../components/alerts/ToolStatusAlerts";

const K = "tools.smtpSettingsAccordion.";

type SMTPConfig = {
  id: number;
  smtp_email: string;
  provider: string;
};

type Props = {
  onConnected?: () => void;
  onDisconnected?: (smtpEmail: string) => void;
  defaultSmtpEmail?: string;
  onSmtpEmailRemember?: (email: string) => void;
  smtpConfigs?: SMTPConfig[];
  showConnect?: boolean;
};

const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function SmtpSettingsAccordion({
  onConnected,
  onDisconnected,
  defaultSmtpEmail = "",
  onSmtpEmailRemember,
  smtpConfigs = [],
  showConnect = true,
}: Props) {
  const { t } = useTranslation();
  const [oauthLoading, setOauthLoading] = useState(false);
  const [disconnectingId, setDisconnectingId] = useState<number | null>(null);
  const [error, setError] = useState("");

  const normalizedDefaultEmail = defaultSmtpEmail.trim().toLowerCase();
  const canStartOauth = emailRegex.test(normalizedDefaultEmail);

  async function handleConnectGmail(e: React.FormEvent) {
    e.preventDefault();
    setError("");

    if (!canStartOauth) {
      setError(t(K + "errResolve"));
      return;
    }

    setOauthLoading(true);

    try {
      onSmtpEmailRemember?.(normalizedDefaultEmail);

      const query = new URLSearchParams({ smtp_email: normalizedDefaultEmail });
      const res = await apiFetch(`/api/auth/google/start/?${query.toString()}`, {
        method: "GET",
        credentials: "include",
      });

      const data = await res.json();
      if (!res.ok || !data?.auth_url) {
        setError(data?.error || t(K + "errStart"));
        return;
      }

      onConnected?.();
      window.location.assign(data.auth_url);
    } catch {
      setError(t(K + "errConnect"));
    } finally {
      setOauthLoading(false);
    }
  }

  async function handleDisconnect(config: SMTPConfig) {
    if (
      !window.confirm(
        t(K + "confirm", { email: config.smtp_email }),
      )
    ) {
      return;
    }

    setError("");
    setDisconnectingId(config.id);

    try {
      const res = await apiFetch("/api/smtp/disconnect/", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ smtp_config_id: config.id }),
      });

      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(formatApiError(data, t(K + "errRemove1")));
        return;
      }

      const disconnectedEmail =
        typeof data?.smtp_email === "string" && data.smtp_email.trim()
          ? data.smtp_email.trim()
          : config.smtp_email;
      onDisconnected?.(disconnectedEmail);
    } catch {
      setError(t(K + "errRemove2"));
    } finally {
      setDisconnectingId(null);
    }
  }

  const content = (
    <>
      {showConnect ? (
        <>
          <Typography variant="body2" sx={{ color: "text.secondary", mb: 2 }}>
            {t(K + "intro")}
          </Typography>

          <ToolStatusAlerts error={error} sx={{ mt: 2 }} />

          <Button
            type="submit"
            variant="contained"
            fullWidth
            disabled={oauthLoading || !canStartOauth}
            sx={{
              mt: 2,
              py: 1.4,
              fontWeight: 700,
              textTransform: "none",
              borderRadius: 2,
            }}
          >
            {oauthLoading ? (
              <>
                <CircularProgress size={20} sx={{ color: "inherit", mr: 1 }} />
                {t(K + "redirecting")}
              </>
            ) : (
              t(K + "connect")
            )}
          </Button>
        </>
      ) : (
        <ToolStatusAlerts error={error} sx={{ mt: 0 }} />
      )}

      {smtpConfigs.length > 0 && (
        <Box sx={{ mt: showConnect ? 3 : 0 }}>
          <Typography variant="subtitle2" sx={{ mb: 1 }}>
            {t(K + "accounts")}
          </Typography>

          <Stack spacing={1.2}>
            {smtpConfigs.map((config) => (
              <Alert
                key={config.id}
                severity="success"
                action={
                  <Button
                    color="inherit"
                    size="small"
                    type="button"
                    disabled={disconnectingId === config.id}
                    onClick={() => handleDisconnect(config)}
                    sx={{ textTransform: "none", fontWeight: 700 }}
                  >
                    {disconnectingId === config.id ? t(K + "removing") : t(K + "remove")}
                  </Button>
                }
                sx={{ alignItems: "center" }}
              >
                {config.smtp_email}
              </Alert>
            ))}
          </Stack>
        </Box>
      )}
    </>
  );

  return (
    showConnect ? (
      <Box component="form" onSubmit={handleConnectGmail}>
        {content}
      </Box>
    ) : (
      <Box>{content}</Box>
    )
  );
}
