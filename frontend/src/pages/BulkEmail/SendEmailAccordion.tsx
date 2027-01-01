import { useTranslation } from "react-i18next";
import { useState } from "react";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import CircularProgress from "@mui/material/CircularProgress";
import FormControl from "@mui/material/FormControl";
import FormHelperText from "@mui/material/FormHelperText";
import InputLabel from "@mui/material/InputLabel";
import MenuItem from "@mui/material/MenuItem";
import Select from "@mui/material/Select";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { apiFetch } from "../../utils/api";
import { formatApiError } from "../../utils/apiError";
import FilePickerButton from "../../components/inputs/FilePickerButton";
import ToolStatusAlerts from "../../components/alerts/ToolStatusAlerts";
import { TransparentButton } from "../../components/buttons/TransparentButton";

const K = "tools.sendEmailAccordion.";

type SMTPConfig = {
  id: number;
  smtp_email: string;
  provider: string;
};

type ContactGroup = {
  id: number;
  group_name: string;
  contacts: Array<{
    id: number;
    name: string;
    email: string;
  }>;
};

type Props = {
  smtpConfigs: SMTPConfig[];
  contactGroups: ContactGroup[];
  selectedConfigId: number | "";
  setSelectedConfigId: (id: number | "") => void;
};

export default function SendEmailAccordion({
  smtpConfigs,
  contactGroups,
  selectedConfigId,
  setSelectedConfigId,
}: Props) {
  const { t } = useTranslation();
  const [emails, setEmails] = useState("");
  const [selectedGroupId, setSelectedGroupId] = useState<number | "">("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [files, setFiles] = useState<FileList | null>(null);

  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  function addGroupRecipients() {
    setError("");
    setSuccess("");

    if (!selectedGroupId) {
      setError(t(K + "errGroup"));
      return;
    }

    const selectedGroup = contactGroups.find((g) => g.id === selectedGroupId);
    if (!selectedGroup) {
      setError(t(K + "errGroupMissing"));
      return;
    }

    const groupEmails = selectedGroup.contacts
      .map((c) => (c.email || "").trim())
      .filter(Boolean);

    if (groupEmails.length === 0) {
      setError(t(K + "errGroupEmpty"));
      return;
    }

    const existingEmails = emails
      .split(/[\n,;]+/)
      .map((e) => e.trim())
      .filter(Boolean);

    const mergedEmails = Array.from(
      new Set(
        [...existingEmails, ...groupEmails].map((e) => e.toLowerCase()),
      ),
    );

    setEmails(mergedEmails.join(", "));
    setSuccess(
      t(K + "added", { n: groupEmails.length, group: selectedGroup.group_name }),
    );
  }

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setSuccess("");

    if (!selectedConfigId) {
      setError(t(K + "errSmtp"));
      return;
    }

    const emailList = emails
      .split(/[\n,;]+/)
      .map((e) => e.trim())
      .filter(Boolean);

    if (emailList.length === 0) {
      setError(t(K + "errRecipient"));
      return;
    }

    if (subject.trim().length < 3) {
      setError(t(K + "errSubject"));
      return;
    }

    if (body.trim().length < 10) {
      setError(t(K + "errMessage"));
      return;
    }

    setSending(true);

    try {
      const formData = new FormData();
      formData.append("smtp_config_id", String(selectedConfigId));
      formData.append("to", JSON.stringify(emailList));
      formData.append("subject", subject);
      formData.append("body", body);
      files &&
        Array.from(files).forEach((f) => formData.append("attachments", f));

      const res = await apiFetch("/api/send-email/", {
        method: "POST",
        credentials: "include",
        body: formData,
      });

      const data = await res.json();

      if (!res.ok) {
        setError(formatApiError(data, t(K + "errSend1")));
        return;
      }

      setSuccess(t(K + "sent", { n: emailList.length }));
      setEmails("");
      setSubject("");
      setBody("");
      setFiles(null);
    } catch {
      setError(t(K + "errSend2"));
    } finally {
      setSending(false);
    }
  }

  return (
    <Box component="form" onSubmit={handleSend}>
      {/* SMTP selector */}
      <FormControl fullWidth sx={{ mb: 2 }}>
        <InputLabel id="smtp-select-label">
          {t(K + "smtp")}
        </InputLabel>
        <Select
          labelId="smtp-select-label"
          value={selectedConfigId}
          label={t(K + "smtp")}
          onChange={(e) => setSelectedConfigId(e.target.value as number)}
          required
        >
          <MenuItem value="">
            <em>{t(K + "account")}</em>
          </MenuItem>
          {smtpConfigs.map((cfg) => (
            <MenuItem key={cfg.id} value={cfg.id}>
              {cfg.smtp_email} (OAuth)
            </MenuItem>
          ))}
        </Select>
      </FormControl>

      {/* Recipients */}
      <FormControl fullWidth sx={{ mb: 1 }}>
        <InputLabel id="contact-group-select-label">
          {t(K + "group")}
        </InputLabel>
        <Select
          labelId="contact-group-select-label"
          value={selectedGroupId}
          label={t(K + "group")}
          onChange={(e) => setSelectedGroupId(e.target.value as number)}
        >
          <MenuItem value="">
            <em>{t(K + "none")}</em>
          </MenuItem>
          {contactGroups.map((group) => (
            <MenuItem key={group.id} value={group.id}>
              {group.group_name} ({group.contacts?.length || 0})
            </MenuItem>
          ))}
        </Select>
        <FormHelperText>
          {t(K + "groupHint")}
        </FormHelperText>
      </FormControl>

      <TransparentButton
        label={t(K + "addGroup")}
        type="button"
        disabled={!contactGroups.length}
        onClick={addGroupRecipients}
        sx={{ mb: 2, fontWeight: 700 }}
      />

      {!contactGroups.length && (
        <Alert severity="info" sx={{ mb: 2 }}>
          {t(K + "noGroups")}
        </Alert>
      )}

      <TextField
        label={t(K + "recipients")}
        placeholder="email1@gmail.com, email2@gmail.com; email3@gmail.com"
        multiline
        rows={4}
        value={emails}
        onChange={(e) => setEmails(e.target.value)}
        helperText={t(K + "recipientsHint")}
        fullWidth
        margin="normal"
      />

      {/* Subject */}
      <TextField
        label={t(K + "subject")}
        value={subject}
        onChange={(e) => setSubject(e.target.value)}
        fullWidth
        margin="normal"
      />

      {/* Message body */}
      <TextField
        label={t(K + "message")}
        multiline
        rows={6}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        fullWidth
        margin="normal"
      />

      {/* Attachments */}
      <Box sx={{ mt: 2 }}>
        <Typography variant="body2" sx={{ mb: 1 }}>
          {t(K + "attachments")}
        </Typography>
        <FilePickerButton
          variant="outlined"
          label={t(K + "choose")}
          multiple
          onFilesSelected={setFiles}
        />
        {files && (
          <Typography variant="caption" sx={{ ml: 2 }}>
            {t(K + "selected", { n: files.length })}
          </Typography>
        )}
      </Box>

      {/* Alerts */}
      <ToolStatusAlerts error={error} success={success} />

      <Button
        type="submit"
        variant="contained"
        fullWidth
        disabled={sending || smtpConfigs.length === 0}
        sx={{
          mt: 4,
          py: 1.4,
          fontWeight: 700,
          textTransform: "none",
          borderRadius: 2,
        }}
      >
        {sending ? (
          <>
            <CircularProgress size={20} sx={{ color: "inherit", mr: 1 }} />
            {t(K + "sending")}
          </>
        ) : (
          t(K + "send")
        )}
      </Button>
    </Box>
  );
}
