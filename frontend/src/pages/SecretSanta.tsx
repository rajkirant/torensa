import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import Divider from "@mui/material/Divider";
import FormControl from "@mui/material/FormControl";
import FormControlLabel from "@mui/material/FormControlLabel";
import InputLabel from "@mui/material/InputLabel";
import MenuItem from "@mui/material/MenuItem";
import Select from "@mui/material/Select";
import Stack from "@mui/material/Stack";
import Switch from "@mui/material/Switch";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import CardGiftcardIcon from "@mui/icons-material/CardGiftcard";
import CasinoIcon from "@mui/icons-material/Casino";
import ContentCopyIcon from "@mui/icons-material/ContentCopy";
import IosShareIcon from "@mui/icons-material/IosShare";

import PageContainer from "../components/PageContainer";
import ToolStatusAlerts from "../components/alerts/ToolStatusAlerts";
import { ActionButton } from "../components/buttons/ActionButton";
import { TransparentButton } from "../components/buttons/TransparentButton";
import { WhatsAppShareButton } from "../components/buttons/WhatsAppShareButton";
import {
  MAX_NAME_LENGTH,
  MAX_PEOPLE,
  MIN_PEOPLE,
  type RevealData,
  type SecretSantaRule,
  decodeReveal,
  drawSecretSanta,
  encodeReveal,
  findDuplicate,
  parseNames,
  revealTokenFromHash,
} from "../utils/secretSanta";

const STORAGE_KEY = "torensa:secret-santa";
// English default saved by earlier versions; replaced with the page's own
// language default on load.
const LEGACY_DEFAULT_EVENT = "Secret Santa";
const K = "tools.secretSanta.";

type SavedDraw = {
  event: string;
  budget: string;
  date: string;
  namesText: string;
  rules: SecretSantaRule[];
  pairs: Record<string, string> | null;
};

const EMPTY_DRAW: SavedDraw = {
  event: "",
  budget: "",
  date: "",
  namesText: "",
  rules: [],
  pairs: null,
};

function loadSaved(defaultEvent: string): SavedDraw {
  const fresh = { ...EMPTY_DRAW, event: defaultEvent };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return fresh;
    const saved = { ...fresh, ...(JSON.parse(raw) as Partial<SavedDraw>) };
    if (saved.event === LEGACY_DEFAULT_EVENT) saved.event = defaultEvent;
    return saved;
  } catch {
    return fresh;
  }
}

function save(draw: SavedDraw) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(draw));
  } catch {
    // Private browsing or full storage: the draw still works, it just
    // won't be there after a reload.
  }
}

/** "2026-12-20" (from the date picker) -> "Sun, 20 Dec 2026". */
function formatDate(value: string | undefined, locale: string) {
  if (!value) return "";
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return value;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return date.toLocaleDateString(locale, {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const copied = document.execCommand("copy");
    area.remove();
    return copied;
  }
}

function RevealView({
  data,
  onStartOwn,
}: {
  data: RevealData | null;
  onStartOwn: () => void;
}) {
  const { t, i18n } = useTranslation();
  const [shown, setShown] = useState(false);

  if (!data) {
    return (
      <Stack spacing={2} alignItems="flex-start">
        <Alert severity="error" sx={{ width: "100%" }}>
          {t(K + "revealBroken")}
        </Alert>
        <TransparentButton label={t(K + "revealStartOwn")} onClick={onStartOwn} />
      </Stack>
    );
  }

  const date = formatDate(data.date, i18n.language);

  return (
    <Stack spacing={2} alignItems="center" sx={{ textAlign: "center", py: 1 }}>
      <Typography component="p" sx={{ fontSize: 48, lineHeight: 1 }} aria-hidden="true">
        🎅
      </Typography>
      <Typography variant="h5" component="h2" fontWeight={700} data-clarity-mask="true">
        {t(K + "revealHi", { name: data.giver })}
      </Typography>
      {data.event && (
        <Typography color="text.secondary" data-clarity-mask="true">
          {data.event}
        </Typography>
      )}

      {!shown ? (
        <>
          <Typography>
            {t(K + "revealIntro")}
          </Typography>
          <ActionButton
            startIcon={<CardGiftcardIcon />}
            onClick={() => setShown(true)}
            sx={{ px: 3, py: 1.2 }}
          >
            {t(K + "revealShow")}
          </ActionButton>
        </>
      ) : (
        <Box
          sx={{
            width: "100%",
            maxWidth: 420,
            borderRadius: 3,
            px: 3,
            py: 3,
            border: "2px dashed",
            borderColor: "primary.main",
          }}
        >
          <Typography>{t(K + "revealBuyingFor")}</Typography>
          <Typography
            component="p"
            fontWeight={800}
            sx={{ fontSize: { xs: 32, sm: 40 }, my: 1, wordBreak: "break-word" }}
            data-clarity-mask="true"
          >
            {data.receiver}
          </Typography>
          {data.budget && (
            <Typography>{t(K + "revealBudget", { budget: data.budget })}</Typography>
          )}
          {date && <Typography>{t(K + "revealDate", { date })}</Typography>}
          <Typography color="text.secondary" sx={{ mt: 1.5 }}>
            {t(K + "revealKeepSecret")}
          </Typography>
        </Box>
      )}

      <Divider flexItem />
      <Typography color="text.secondary">
        {t(K + "revealOrganising")}
      </Typography>
      <TransparentButton label={t(K + "revealStartFree")} onClick={onStartOwn} />
    </Stack>
  );
}

export default function SecretSanta() {
  const { t } = useTranslation();
  const defaultEvent = t(K + "defaultEvent");
  const [revealToken, setRevealToken] = useState(() =>
    revealTokenFromHash(window.location.hash),
  );
  const reveal = useMemo(
    () => (revealToken ? decodeReveal(revealToken) : null),
    [revealToken],
  );

  const [draw, setDraw] = useState<SavedDraw>(() => loadSaved(defaultEvent));
  const [ruleA, setRuleA] = useState("");
  const [ruleB, setRuleB] = useState("");
  const [showMatches, setShowMatches] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const canShare = typeof navigator !== "undefined" && "share" in navigator;

  useEffect(() => {
    const onHashChange = () => setRevealToken(revealTokenFromHash(window.location.hash));
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  useEffect(() => {
    save(draw);
  }, [draw]);

  // The language pack can load after the first render, and the visitor can
  // switch language: keep an untouched default event name in step.
  const [lastDefault, setLastDefault] = useState(defaultEvent);
  useEffect(() => {
    if (defaultEvent === lastDefault) return;
    setDraw((current) =>
      current.event === lastDefault || current.event === LEGACY_DEFAULT_EVENT
        ? { ...current, event: defaultEvent }
        : current,
    );
    setLastDefault(defaultEvent);
  }, [defaultEvent, lastDefault]);

  const names = useMemo(() => parseNames(draw.namesText), [draw.namesText]);
  const nameSet = useMemo(() => new Set(names), [names]);
  const rules = draw.rules.filter(([a, b]) => nameSet.has(a) && nameSet.has(b));

  const update = (changes: Partial<SavedDraw>) =>
    setDraw((current) => ({ ...current, ...changes }));

  const startOwn = () => {
    window.history.replaceState(
      null,
      "",
      window.location.pathname + window.location.search,
    );
    setRevealToken(null);
  };

  const addRule = () => {
    if (!ruleA || !ruleB || ruleA === ruleB) return;
    const exists = rules.some(
      ([a, b]) => (a === ruleA && b === ruleB) || (a === ruleB && b === ruleA),
    );
    if (!exists) update({ rules: [...rules, [ruleA, ruleB]], pairs: null });
    setRuleA("");
    setRuleB("");
  };

  const runDraw = () => {
    setError(null);
    setSuccess(null);
    setShowMatches(false);
    if (names.length < MIN_PEOPLE) {
      setError(t(K + "errMinPeople", { count: MIN_PEOPLE }));
      return;
    }
    if (names.length > MAX_PEOPLE) {
      setError(t(K + "errMaxPeople", { count: MAX_PEOPLE }));
      return;
    }
    const tooLong = names.find((name) => name.length > MAX_NAME_LENGTH);
    if (tooLong) {
      setError(t(K + "errTooLong", { name: tooLong.slice(0, 20), max: MAX_NAME_LENGTH }));
      return;
    }
    const duplicate = findDuplicate(names);
    if (duplicate) {
      setError(t(K + "errDuplicate", { name: duplicate }));
      return;
    }
    const pairs = drawSecretSanta(names, rules);
    if (!pairs) {
      setError(t(K + "errNoDraw"));
      return;
    }
    update({ rules, pairs });
    setSuccess(t(K + "drawn"));
  };

  const linkFor = (giver: string) => {
    const receiver = draw.pairs?.[giver];
    if (!receiver) return "";
    const token = encodeReveal({
      giver,
      receiver,
      event: draw.event.trim() || undefined,
      budget: draw.budget.trim() || undefined,
      date: draw.date || undefined,
    });
    return `${window.location.origin}${window.location.pathname}#s=${token}`;
  };

  const messageFor = (giver: string) => {
    const event = draw.event.trim() || defaultEvent;
    return t(K + "message", { name: giver, event, link: linkFor(giver) });
  };

  const copyLink = async (giver: string) => {
    const copied = await copyText(linkFor(giver));
    setError(copied ? null : t(K + "copyFailed"));
    setSuccess(copied ? t(K + "linkCopied", { name: giver }) : null);
  };

  const shareLink = async (giver: string) => {
    try {
      await navigator.share({ text: messageFor(giver) });
    } catch {
      // Closing the share sheet throws; nothing to do.
    }
  };

  const copyAllLinks = async () => {
    const lines = names.map((giver) => `${giver}: ${linkFor(giver)}`).join("\n");
    const copied = await copyText(lines);
    setSuccess(copied ? t(K + "allCopied") : null);
    setError(copied ? null : t(K + "allCopyFailed"));
  };

  const startOver = () => {
    setDraw({ ...EMPTY_DRAW, event: defaultEvent });
    setShowMatches(false);
    setError(null);
    setSuccess(null);
  };

  if (revealToken) {
    return (
      <PageContainer maxWidth={720}>
        <RevealView data={reveal} onStartOwn={startOwn} />
      </PageContainer>
    );
  }

  const drawn = Boolean(draw.pairs) && names.every((name) => draw.pairs?.[name]);

  return (
    <PageContainer maxWidth={720}>
      <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
        <TextField
          label={t(K + "eventName")}
          value={draw.event}
          onChange={(event) => update({ event: event.target.value.slice(0, 60) })}
          fullWidth
          size="small"
        />
        <TextField
          label={t(K + "budget")}
          placeholder={t(K + "budgetPlaceholder")}
          value={draw.budget}
          onChange={(event) => update({ budget: event.target.value.slice(0, 30) })}
          fullWidth
          size="small"
        />
        <TextField
          label={t(K + "date")}
          type="date"
          value={draw.date}
          onChange={(event) => update({ date: event.target.value })}
          fullWidth
          size="small"
          slotProps={{ inputLabel: { shrink: true } }}
        />
      </Stack>

      <Box data-clarity-mask="true">
        <TextField
          label={t(K + "participants")}
          placeholder={t(K + "namesPlaceholder")}
          helperText={t(K + "namesHelper", { count: names.length })}
          value={draw.namesText}
          onChange={(event) => update({ namesText: event.target.value, pairs: null })}
          multiline
          minRows={5}
          fullWidth
        />
      </Box>

      <Box data-clarity-mask="true">
        <Typography fontWeight={600} gutterBottom>
          {t(K + "rulesTitle")}
        </Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
          {t(K + "rulesHint")}
        </Typography>
        <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5} alignItems={{ sm: "center" }}>
          <FormControl size="small" fullWidth disabled={names.length < 2}>
            <InputLabel id="rule-a-label">{t(K + "rulePerson")}</InputLabel>
            <Select
              labelId="rule-a-label"
              label={t(K + "rulePerson")}
              value={nameSet.has(ruleA) ? ruleA : ""}
              onChange={(event) => setRuleA(event.target.value)}
            >
              {names.map((name) => (
                <MenuItem key={name} value={name}>
                  {name}
                </MenuItem>
              ))}
            </Select>
          </FormControl>
          <FormControl size="small" fullWidth disabled={names.length < 2}>
            <InputLabel id="rule-b-label">{t(K + "ruleOther")}</InputLabel>
            <Select
              labelId="rule-b-label"
              label={t(K + "ruleOther")}
              value={nameSet.has(ruleB) ? ruleB : ""}
              onChange={(event) => setRuleB(event.target.value)}
            >
              {names
                .filter((name) => name !== ruleA)
                .map((name) => (
                  <MenuItem key={name} value={name}>
                    {name}
                  </MenuItem>
                ))}
            </Select>
          </FormControl>
          <Button
            variant="outlined"
            onClick={addRule}
            disabled={!ruleA || !ruleB || ruleA === ruleB}
            sx={{ textTransform: "none", flexShrink: 0 }}
          >
            {t(K + "addRule")}
          </Button>
        </Stack>
        {rules.length > 0 && (
          <Stack direction="row" flexWrap="wrap" gap={1} sx={{ mt: 1.5 }}>
            {rules.map(([a, b]) => (
              <Chip
                key={`${a}|${b}`}
                label={`${a} ⇄ ${b}`}
                onDelete={() =>
                  update({
                    rules: rules.filter(([x, y]) => !(x === a && y === b)),
                    pairs: null,
                  })
                }
              />
            ))}
          </Stack>
        )}
      </Box>

      <ActionButton startIcon={<CasinoIcon />} onClick={runDraw} sx={{ py: 1.2 }}>
        {drawn ? t(K + "drawAgain") : t(K + "drawNames")}
      </ActionButton>

      <ToolStatusAlerts error={error} success={success} />

      {drawn && (
        <Stack spacing={2}>
          <Alert severity="info">
            {t(K + "sendInfo")}
          </Alert>

          <Stack spacing={1.5} data-clarity-mask="true">
            {names.map((giver) => (
              <Stack
                key={giver}
                direction={{ xs: "column", sm: "row" }}
                spacing={1}
                alignItems={{ sm: "center" }}
                sx={{
                  p: 1.5,
                  borderRadius: 2,
                  border: "1px solid",
                  borderColor: "divider",
                }}
              >
                <Typography fontWeight={700} sx={{ flex: 1, wordBreak: "break-word" }}>
                  {giver}
                </Typography>
                <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                  <Button
                    size="small"
                    variant="outlined"
                    startIcon={<ContentCopyIcon />}
                    onClick={() => copyLink(giver)}
                    sx={{ textTransform: "none" }}
                  >
                    {t(K + "copyLink")}
                  </Button>
                  <WhatsAppShareButton
                    size="small"
                    label={t(K + "whatsapp")}
                    onClick={() =>
                      window.open(
                        `https://api.whatsapp.com/send?text=${encodeURIComponent(messageFor(giver))}`,
                        "_blank",
                        "noopener,noreferrer",
                      )
                    }
                  />
                  {canShare && (
                    <Button
                      size="small"
                      variant="outlined"
                      startIcon={<IosShareIcon />}
                      onClick={() => shareLink(giver)}
                      sx={{ textTransform: "none" }}
                    >
                      {t(K + "share")}
                    </Button>
                  )}
                </Stack>
              </Stack>
            ))}
          </Stack>

          <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5}>
            <TransparentButton label={t(K + "copyAll")} onClick={copyAllLinks} />
            <TransparentButton label={t(K + "startOver")} onClick={startOver} color="inherit" />
          </Stack>

          <Box>
            <FormControlLabel
              control={
                <Switch
                  checked={showMatches}
                  onChange={(event) => setShowMatches(event.target.checked)}
                />
              }
              label={t(K + "showMatches")}
            />
            {showMatches && (
              <Stack spacing={0.5} sx={{ mt: 1 }} data-clarity-mask="true">
                {names.map((giver) => (
                  <Typography key={giver}>
                    {giver} → {draw.pairs?.[giver]}
                  </Typography>
                ))}
              </Stack>
            )}
          </Box>
        </Stack>
      )}
    </PageContainer>
  );
}
