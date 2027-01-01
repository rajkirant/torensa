import { useTranslation } from "react-i18next";
import { useState } from "react";
import CryptoJS from "crypto-js";
import Box from "@mui/material/Box";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import PageContainer from "../components/PageContainer";
import ToolStatusAlerts from "../components/alerts/ToolStatusAlerts";
import { ActionButton } from "../components/buttons/ActionButton";
import { TransparentButton } from "../components/buttons/TransparentButton";
import { apiFetch } from "../utils/api";

const K = "tools.stringEncryptor.";

type Algorithm =
  | "CRYPTOJS_AES"
  | "PBKDF2_HMAC_SHA512_AES_256"
  | "JASYPT_PBEWITHHMACSHA512ANDAES_256";

export default function StringEncryptor() {
  const { t } = useTranslation();
  const [input, setInput] = useState("");
  const [secretKey, setSecretKey] = useState("");
  const [output, setOutput] = useState("");
  const [algorithm, setAlgorithm] = useState<Algorithm>(
    "JASYPT_PBEWITHHMACSHA512ANDAES_256",
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const clearStatus = () => {
    setError(null);
    setSuccess(null);
  };
  const failDecrypt = (message: string) => {
    setOutput("");
    setError(message);
  };

  const encrypt = async () => {
    clearStatus();
    if (!input.trim()) return setError(t(K + "errText"));
    if (!secretKey.trim()) return setError(t(K + "errKey"));

    if (algorithm === "CRYPTOJS_AES") {
      try {
        const cipher = CryptoJS.AES.encrypt(input, secretKey).toString();
        setOutput(cipher);
        setSuccess(t(K + "encCrypto"));
      } catch (e: any) {
        setError(e?.message ?? t(K + "errEncrypt"));
      }
      return;
    }

    setBusy(true);
    try {
      const response = await apiFetch("/api/string-crypto/", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "encrypt",
          algorithm,
          text: input,
          secretKey,
        }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        setError(data?.error || t(K + "errEncrypt"));
        return;
      }
      setOutput(typeof data?.output === "string" ? data.output : "");
      setSuccess(
        algorithm === "JASYPT_PBEWITHHMACSHA512ANDAES_256"
          ? t(K + "encJasypt")
          : t(K + "encPbkdf2"),
      );
    } catch {
      setError(t(K + "errNetEnc"));
    } finally {
      setBusy(false);
    }
  };

  const decrypt = async () => {
    clearStatus();
    if (!input.trim()) return failDecrypt(t(K + "errCipher"));
    if (!secretKey.trim()) return failDecrypt(t(K + "errKey"));

    if (algorithm === "CRYPTOJS_AES") {
      try {
        const bytes = CryptoJS.AES.decrypt(input, secretKey);
        const plain = bytes.toString(CryptoJS.enc.Utf8);
        if (!plain) {
          failDecrypt(t(K + "errDecryptCheck"));
          return;
        }
        setOutput(plain);
        setSuccess(t(K + "decCrypto"));
      } catch (e: any) {
        failDecrypt(e?.message ?? t(K + "errDecrypt"));
      }
      return;
    }

    setBusy(true);
    try {
      const response = await apiFetch("/api/string-crypto/", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "decrypt",
          algorithm,
          text: input,
          secretKey,
        }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        failDecrypt(data?.error || t(K + "errDecrypt"));
        return;
      }
      setOutput(typeof data?.output === "string" ? data.output : "");
      setSuccess(
        algorithm === "JASYPT_PBEWITHHMACSHA512ANDAES_256"
          ? t(K + "decJasypt")
          : t(K + "decPbkdf2"),
      );
    } catch {
      failDecrypt(t(K + "errNetDec"));
    } finally {
      setBusy(false);
    }
  };

  const copyOutput = async () => {
    clearStatus();
    if (!output.trim()) return setError(t(K + "errNothing"));
    try {
      await navigator.clipboard.writeText(output);
      setSuccess(t(K + "copied"));
    } catch {
      setError(t(K + "errCopy"));
    }
  };

  return (
    <PageContainer maxWidth={860}>
      <Stack spacing={2}>
        <TextField
          select
          label={t(K + "algorithm")}
          value={algorithm}
          onChange={(e) => {
            setAlgorithm(e.target.value as Algorithm);
            clearStatus();
          }}
          fullWidth
        >
          <MenuItem value="CRYPTOJS_AES">{t(K + "optCrypto")}</MenuItem>
          <MenuItem value="PBKDF2_HMAC_SHA512_AES_256">
            {t(K + "optPbkdf2")}
          </MenuItem>
          <MenuItem value="JASYPT_PBEWITHHMACSHA512ANDAES_256">
            {t(K + "optJasypt")}
          </MenuItem>
        </TextField>

        <Typography variant="body2" color="text.secondary">
          {algorithm === "CRYPTOJS_AES"
            ? t(K + "hintCrypto")
            : algorithm === "JASYPT_PBEWITHHMACSHA512ANDAES_256"
              ? t(K + "hintJasypt")
              : t(K + "hintPbkdf2")}
        </Typography>

        <TextField
          label={t(K + "input")}
          placeholder={t(K + "inputPh")}
          value={input}
          onChange={(e) => {
            setInput(e.target.value);
            clearStatus();
          }}
          multiline
          minRows={5}
          fullWidth
        />

        <TextField
          label={t(K + "key")}
          type="password"
          placeholder={t(K + "keyPh")}
          value={secretKey}
          onChange={(e) => {
            setSecretKey(e.target.value);
            clearStatus();
          }}
          fullWidth
        />

        <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap" }}>
          <ActionButton onClick={() => void encrypt()} loading={busy}>
            {t(K + "encrypt")}
          </ActionButton>
          <ActionButton onClick={() => void decrypt()} loading={busy}>
            {t(K + "decrypt")}
          </ActionButton>
          <TransparentButton label={t(K + "copy")} onClick={() => void copyOutput()} />
          <TransparentButton
            label={t(K + "clear")}
            onClick={() => {
              setInput("");
              setOutput("");
              setSecretKey("");
              clearStatus();
            }}
          />
        </Box>

        <TextField
          label={t(K + "output")}
          value={output}
          onChange={(e) => setOutput(e.target.value)}
          multiline
          minRows={5}
          fullWidth
        />

        <ToolStatusAlerts error={error} success={success} />
      </Stack>
    </PageContainer>
  );
}
