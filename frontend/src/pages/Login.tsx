import { useTranslation } from "react-i18next";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../utils/auth";
import { apiFetch } from "../utils/api";
import { setCsrfToken } from "../utils/csrf";
import Button from "@mui/material/Button";
import CircularProgress from "@mui/material/CircularProgress";
import { useSearchParams } from "react-router-dom";

const K = "tools.login.";
export default function Login() {
  const { t } = useTranslation();
  const { setUser } = useAuth();
  const navigate = useNavigate();

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [searchParams] = useSearchParams();
  const redirectTo = searchParams.get("redirect") || "/";
  // If the redirect value itself contains encoded query params, decode it fully
  const resolvedRedirect = (() => {
    try {
      return decodeURIComponent(redirectTo);
    } catch {
      return redirectTo;
    }
  })();
  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);

    try {
      const res = await apiFetch("/api/login/", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ username, password }),
      });

      if (!res.ok) {
        setError(t(K + "errInvalid"));
        return;
      }

      const data = await res.json();

      // Store masked CSRF token for future requests
      if (data.csrfToken) {
        setCsrfToken(data.csrfToken);
      }

      setUser(data.user);
      navigate(resolvedRedirect);
    } catch {
      setError(t(K + "errGeneric"));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div style={{ maxWidth: 400, margin: "80px auto" }}>
      <h1>{t(K + "login")}</h1>
      <p style={{ color: "#6b7280", marginBottom: 24, lineHeight: 1.6 }}>
        {t(K + "intro")}{" "}
        <a href="/signup" style={{ color: "#2563eb" }}>
          {t(K + "create")}
        </a>
        .
      </p>

      <form onSubmit={handleSubmit}>
        <div style={{ marginBottom: 16 }}>
          <label>{t(K + "username")}</label>
          <input
            autoComplete="username"
            type="text"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            required
            style={{ width: "100%", padding: 8 }}
          />
        </div>

        <div style={{ marginBottom: 16 }}>
          <label>{t(K + "password")}</label>
          <input
            autoComplete="current-password"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            style={{ width: "100%", padding: 8 }}
          />
        </div>

        {error && <p style={{ color: "#dc2626", marginBottom: 16 }}>{error}</p>}

        <Button
          type="submit"
          fullWidth
          size="large"
          disabled={loading}
          sx={{
            mt: 1,
            py: 1.5,
            fontSize: "1.05rem",
            fontWeight: 700,
            letterSpacing: "0.03em",
            borderRadius: 3,
            textTransform: "none",
            color: "#ffffff",
            background: "linear-gradient(135deg, #059669, #2563eb)",
            boxShadow: "0 10px 25px rgba(37, 99, 235, 0.35)",
            transition: "all 0.2s ease",
            "&:hover": {
              background: "linear-gradient(135deg, #047857, #1e40af)",
              boxShadow: "0 12px 28px rgba(37, 99, 235, 0.5)",
              transform: "translateY(-1px)",
            },
            "&:active": {
              transform: "translateY(0)",
              boxShadow: "0 8px 18px rgba(37, 99, 235, 0.4)",
            },
            "&.Mui-disabled": {
              color: "#ffffff",
              opacity: 0.8,
            },
          }}
        >
          {loading ? (
            <>
              <CircularProgress size={22} sx={{ color: "#ffffff", mr: 1 }} />
              {t(K + "running")}
            </>
          ) : (
            t(K + "login")
          )}
        </Button>
      </form>
    </div>
  );
}
