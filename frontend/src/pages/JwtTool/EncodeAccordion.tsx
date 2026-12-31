import { useTranslation } from "react-i18next";
import Box from "@mui/material/Box";
import MenuItem from "@mui/material/MenuItem";
import Select from "@mui/material/Select";
import Stack from "@mui/material/Stack";
import Switch from "@mui/material/Switch";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import FormControlLabel from "@mui/material/FormControlLabel";
import { ActionButton } from "../../components/buttons/ActionButton";
import { TransparentButton } from "../../components/buttons/TransparentButton";
import FlexWrapRow from "../../components/layout/FlexWrapRow";

type EncodeAccordionProps = {
  alg: "HS256" | "HS512";
  setAlg: (value: "HS256" | "HS512") => void;
  autoIat: boolean;
  setAutoIat: (value: boolean) => void;
  useExpiry: boolean;
  setUseExpiry: (value: boolean) => void;
  expiryDateLocal: string;
  setExpiryDateLocal: (value: string) => void;
  payloadText: string;
  setPayloadText: (value: string) => void;
  secret: string;
  setSecret: (value: string) => void;
  jwtOutput: string;
  onCopyGenerated: () => Promise<void>;
  onDecodeGenerated: () => void;
  onGenerate: () => void;
  clearStatus: () => void;
};

export default function EncodeAccordion({
  alg,
  setAlg,
  autoIat,
  setAutoIat,
  useExpiry,
  setUseExpiry,
  expiryDateLocal,
  setExpiryDateLocal,
  payloadText,
  setPayloadText,
  secret,
  setSecret,
  jwtOutput,
  onCopyGenerated,
  onDecodeGenerated,
  onGenerate,
  clearStatus,
}: EncodeAccordionProps) {
  const { t } = useTranslation();
  const K = "tools.jwt.";
  return (
    <Stack spacing={1.5}>
      <Stack
        direction={{ xs: "column", md: "row" }}
        spacing={2}
        alignItems={{ xs: "stretch", md: "flex-end" }}
      >
        <Box sx={{ minWidth: { xs: "100%", md: 220 }, maxWidth: { md: 260 } }}>
          <Typography variant="caption" color="text.secondary">
            {t(K + "algorithm")}
          </Typography>
          <Select
            fullWidth
            size="small"
            value={alg}
            onChange={(e) => {
              setAlg(e.target.value as "HS256" | "HS512");
              clearStatus();
            }}
          >
            <MenuItem value="HS256">HS256</MenuItem>
            <MenuItem value="HS512">HS512</MenuItem>
          </Select>
        </Box>
        {useExpiry && (
          <Box sx={{ width: { xs: "100%", md: 280 } }}>
            <TextField
              label={t(K + "expiry")}
              type="datetime-local"
              value={expiryDateLocal}
              onChange={(e) => {
                setExpiryDateLocal(e.target.value);
                clearStatus();
              }}
              fullWidth
              size="small"
              InputLabelProps={{ shrink: true }}
            />
          </Box>
        )}
        <FlexWrapRow>
          <FormControlLabel
            control={
              <Switch
                checked={autoIat}
                onChange={(e) => {
                  setAutoIat(e.target.checked);
                  clearStatus();
                }}
              />
            }
            label={t(K + "autoIat")}
          />

          <FormControlLabel
            control={
              <Switch
                checked={useExpiry}
                onChange={(e) => {
                  setUseExpiry(e.target.checked);
                  clearStatus();
                }}
              />
            }
            label={t(K + "setExp")}
          />
        </FlexWrapRow>
      </Stack>

      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: "1fr",
          gap: 2,
        }}
      >
        <TextField
          label={t(K + "payloadJson")}
          value={payloadText}
          onChange={(e) => {
            setPayloadText(e.target.value);
            clearStatus();
          }}
          fullWidth
          multiline
          minRows={8}
        />
      </Box>

      <TextField
        label={t(K + "secret")}
        value={secret}
        onChange={(e) => {
          setSecret(e.target.value);
          clearStatus();
        }}
        fullWidth
        helperText={t(K + "secretHelp")}
      />

      <TextField
        label={t(K + "generated")}
        value={jwtOutput}
        fullWidth
        multiline
        minRows={3}
        InputProps={{ readOnly: true }}
      />

      <FlexWrapRow>
        <ActionButton onClick={onGenerate}>
          {t(K + "generate")}
        </ActionButton>
        <TransparentButton
          label={t(K + "copyGenerated")}
          disabled={!jwtOutput.trim()}
          onClick={() => void onCopyGenerated()}
        />
        <TransparentButton
          label={t(K + "decodeGenerated")}
          disabled={!jwtOutput.trim()}
          onClick={onDecodeGenerated}
        />
      </FlexWrapRow>
    </Stack>
  );
}
