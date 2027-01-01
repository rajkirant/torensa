import { useTranslation } from "react-i18next";
import i18n from "i18next";
import React, { useEffect, useMemo, useRef, useState } from "react";

import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import InputAdornment from "@mui/material/InputAdornment";
import Button from "@mui/material/Button";
import IconButton from "@mui/material/IconButton";
import Tooltip from "@mui/material/Tooltip";
import FormControl from "@mui/material/FormControl";
import InputLabel from "@mui/material/InputLabel";
import Select from "@mui/material/Select";
import MenuItem from "@mui/material/MenuItem";
import CircularProgress from "@mui/material/CircularProgress";
import RefreshIcon from "@mui/icons-material/Refresh";
import InsertDriveFileIcon from "@mui/icons-material/InsertDriveFile";
import DownloadIcon from "@mui/icons-material/Download";
import CloseIcon from "@mui/icons-material/Close";
import DragIndicatorIcon from "@mui/icons-material/DragIndicator";

import PageContainer from "../components/PageContainer";
import ToolStatusAlerts from "../components/alerts/ToolStatusAlerts";
import FileDropZone from "../components/inputs/FileDropZone";
import useToolStatus from "../hooks/useToolStatus";
import { apiFetch } from "../utils/api";
import downloadBlob from "../utils/downloadBlob";

const K = "tools.easyShare.";

const CODE_LENGTH = 4;
const MAX_TEXT_LENGTH = 20000;
const MAX_FILE_SIZE = 1_073_741_824; // 1 GB per file via direct Cloudflare upload
const MAX_FILES = 5;
const SHARE_DEBOUNCE_MS = 700;

const sanitizeCode = (value: string) =>
  value.replace(/\D/g, "").slice(0, CODE_LENGTH);

function getFileExt(name: string): string {
  const parts = name.split(".");
  return parts.length > 1
    ? parts[parts.length - 1].toUpperCase().slice(0, 4)
    : "FILE";
}

function getExtColor(name: string): string {
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  if (["jpg", "jpeg", "png", "gif", "webp", "svg", "bmp"].includes(ext))
    return "#10b981";
  if (["pdf"].includes(ext)) return "#ef4444";
  if (["zip", "rar", "7z", "tar", "gz"].includes(ext)) return "#f59e0b";
  if (["mp4", "mov", "avi", "mkv", "webm"].includes(ext)) return "#8b5cf6";
  if (["mp3", "wav", "flac", "aac"].includes(ext)) return "#ec4899";
  if (
    [
      "js",
      "ts",
      "tsx",
      "jsx",
      "py",
      "java",
      "go",
      "rs",
      "css",
      "html",
    ].includes(ext)
  )
    return "#3b82f6";
  if (["xls", "xlsx", "csv"].includes(ext)) return "#22c55e";
  if (["doc", "docx", "txt", "md"].includes(ext)) return "#64748b";
  return "#94a3b8";
}

// ── File Canvas Card ────────────────────────────────────────────────────────

type FileCardProps = {
  file: File;
  index: number;
  total: number;
  onRemove: (index: number) => void;
  onDragStart: (index: number) => void;
  onDragOver: (e: React.DragEvent, index: number) => void;
  onDrop: (index: number) => void;
};

const FileCard: React.FC<FileCardProps> = ({
  file,
  index,
  onRemove,
  onDragStart,
  onDragOver,
  onDrop,
}) => {
  const ext = getFileExt(file.name);
  const color = getExtColor(file.name);
  const sizeLabel =
    file.size >= 1_048_576
      ? `${(file.size / 1_048_576).toFixed(1)} MB`
      : `${Math.round(file.size / 1024)} KB`;

  return (
    <Box
      draggable
      onDragStart={() => onDragStart(index)}
      onDragOver={(e) => onDragOver(e, index)}
      onDrop={() => onDrop(index)}
      sx={{
        position: "relative",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: 0.75,
        p: 1.5,
        borderRadius: 2,
        border: "1px solid rgba(148,163,184,0.2)",
        bgcolor: "rgba(15,23,42,0.4)",
        cursor: "grab",
        userSelect: "none",
        width: 110,
        transition: "border-color 0.15s, box-shadow 0.15s",
        "&:hover": {
          borderColor: "rgba(148,163,184,0.45)",
          boxShadow: "0 4px 14px rgba(0,0,0,0.35)",
        },
        "&:active": { cursor: "grabbing" },
      }}
    >
      {/* Remove button */}
      <IconButton
        size="small"
        onClick={() => onRemove(index)}
        sx={{
          position: "absolute",
          top: 4,
          right: 4,
          width: 20,
          height: 20,
          bgcolor: "rgba(0,0,0,0.55)",
          color: "#f87171",
          "&:hover": { bgcolor: "rgba(239,68,68,0.25)" },
        }}
      >
        <CloseIcon sx={{ fontSize: 12 }} />
      </IconButton>

      {/* Drag handle */}
      <DragIndicatorIcon
        sx={{
          position: "absolute",
          top: 5,
          left: 4,
          fontSize: 14,
          opacity: 0.35,
        }}
      />

      {/* File type badge */}
      <Box
        sx={{
          width: 52,
          height: 52,
          borderRadius: 1.5,
          bgcolor: `${color}22`,
          border: `1.5px solid ${color}55`,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          gap: 0.25,
        }}
      >
        <InsertDriveFileIcon sx={{ fontSize: 20, color }} />
        <Typography sx={{ fontSize: 9, fontWeight: 700, color, lineHeight: 1 }}>
          {ext}
        </Typography>
      </Box>

      {/* File name */}
      <Tooltip title={file.name} placement="bottom" enterDelay={600}>
        <Typography
          variant="caption"
          sx={{
            maxWidth: 96,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
            textAlign: "center",
            lineHeight: 1.3,
            fontSize: "0.68rem",
          }}
        >
          {file.name}
        </Typography>
      </Tooltip>

      {/* File size */}
      <Typography
        variant="caption"
        color="text.secondary"
        sx={{ fontSize: "0.62rem" }}
      >
        {sizeLabel}
      </Typography>
    </Box>
  );
};

type SharedFileInfo = { name: string; size: number; contentType: string };

type UploadTarget = {
  index: number;
  name: string;
  size: number;
  contentType: string;
  uploadUrl: string;
  method: "PUT";
  headers?: Record<string, string>;
};

type DownloadTarget = {
  downloadUrl: string;
  fileName?: string;
  expiresInSeconds?: number;
};

function normalizeFileInfo(file: unknown): SharedFileInfo[] | null {
  if (!file) return null;
  if (Array.isArray(file)) return file as SharedFileInfo[];
  return [file as SharedFileInfo];
}

function isDownloadTarget(value: unknown): value is DownloadTarget {
  return Boolean(
    value &&
    typeof value === "object" &&
    "downloadUrl" in value &&
    typeof (value as { downloadUrl?: unknown }).downloadUrl === "string",
  );
}

function triggerDirectDownload(url: string): void {
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.rel = "noopener noreferrer";
  anchor.target = "_blank";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
}

// ── Received File Card ──────────────────────────────────────────────────────

type ReceivedFileCardProps = {
  info: SharedFileInfo;
  index: number;
  onDownload: (index: number, name: string) => void;
  disabled: boolean;
};

const ReceivedFileCard: React.FC<ReceivedFileCardProps> = ({
  info,
  index,
  onDownload,
  disabled,
}) => {
  const ext = getFileExt(info.name);
  const color = getExtColor(info.name);
  const sizeLabel =
    info.size >= 1_048_576
      ? `${(info.size / 1_048_576).toFixed(1)} MB`
      : `${Math.round(info.size / 1024)} KB`;

  return (
    <Box
      sx={{
        position: "relative",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: 0.75,
        p: 1.5,
        borderRadius: 2,
        border: "1px solid rgba(148,163,184,0.2)",
        bgcolor: "rgba(15,23,42,0.4)",
        width: 110,
        cursor: disabled ? "default" : "pointer",
        transition: "border-color 0.15s, box-shadow 0.15s",
        "&:hover": disabled
          ? {}
          : {
              borderColor: "rgba(148,163,184,0.45)",
              boxShadow: "0 4px 14px rgba(0,0,0,0.35)",
            },
      }}
      onClick={() => !disabled && onDownload(index, info.name)}
    >
      {/* Download icon */}
      <DownloadIcon
        sx={{
          position: "absolute",
          top: 5,
          right: 5,
          fontSize: 14,
          opacity: 0.5,
        }}
      />

      {/* File type badge */}
      <Box
        sx={{
          width: 52,
          height: 52,
          borderRadius: 1.5,
          bgcolor: `${color}22`,
          border: `1.5px solid ${color}55`,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          gap: 0.25,
        }}
      >
        <InsertDriveFileIcon sx={{ fontSize: 20, color }} />
        <Typography sx={{ fontSize: 9, fontWeight: 700, color, lineHeight: 1 }}>
          {ext}
        </Typography>
      </Box>

      {/* File name */}
      <Tooltip title={info.name} placement="bottom" enterDelay={600}>
        <Typography
          variant="caption"
          sx={{
            maxWidth: 96,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
            textAlign: "center",
            lineHeight: 1.3,
            fontSize: "0.68rem",
          }}
        >
          {info.name}
        </Typography>
      </Tooltip>

      {/* File size */}
      <Typography
        variant="caption"
        color="text.secondary"
        sx={{ fontSize: "0.62rem" }}
      >
        {sizeLabel}
      </Typography>
    </Box>
  );
};

// ── Main Component ──────────────────────────────────────────────────────────

const TextShareContent: React.FC = () => {
  const { t } = useTranslation();
  const [mode, setMode] = useState<"" | "send" | "receive">("");
  const [code, setCode] = useState("");
  const [text, setText] = useState("");
  const [expiresAt, setExpiresAt] = useState<string | null>(null);
  const [receivedFileInfo, setReceivedFileInfo] = useState<
    SharedFileInfo[] | null
  >(null);
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [fileShared, setFileShared] = useState(false);
  const [isSharing, setIsSharing] = useState(false);
  const [isFetching, setIsFetching] = useState(false);
  const skipShareRef = useRef(false);
  const shareTimerRef = useRef<number | null>(null);
  const dragIndexRef = useRef<number | null>(null);
  const codeRef = useRef(code);
  codeRef.current = code;

  const { error, success, info, setError, setSuccess, setInfo, clear } =
    useToolStatus();

  const remainingChars = useMemo(
    () => i18n.t(K + "chars", { n: text.length, max: MAX_TEXT_LENGTH }),
    [text.length],
  );

  // ── Sharing ────────────────────────────────────────────────────────────────

  const shareContent = async (value: string, files: File[]) => {
    const hasText = Boolean(value.trim());
    const hasFiles = files.length > 0;

    if (!hasText && !hasFiles) return;

    setIsSharing(true);
    clear();

    try {
      // Delete old share first
      if (code.length === CODE_LENGTH) {
        await apiFetch(`/api/text-share/${code}/delete/`, {
          method: "DELETE",
        }).catch(() => {});
      }

      let res: Response;
      let data: unknown = null;

      if (hasFiles) {
        const initRes = await apiFetch("/api/text-share/uploads/init/", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            text: hasText ? value : "",
            files: files.map((file) => ({
              name: file.name,
              size: file.size,
              contentType: file.type || "application/octet-stream",
            })),
          }),
        });

        data = await initRes.json().catch(() => null);
        if (!initRes.ok) {
          if (initRes.status === 413) {
            setError(
              data && typeof data === "object" && "error" in data
                ? String((data as { error?: unknown }).error || "")
                : t(K + "errLimit"),
            );
            return;
          }
          setError(
            data && typeof data === "object" && "error" in data
              ? String(
                  (data as { error?: unknown }).error ||
                    t(K + "errPrepare"),
                )
              : t(K + "errPrepare"),
          );
          return;
        }

        const uploadTargets = Array.isArray(
          (data as { uploadTargets?: unknown })?.uploadTargets,
        )
          ? (data as { uploadTargets: UploadTarget[] }).uploadTargets
          : [];

        if (uploadTargets.length !== files.length) {
          setError(t(K + "errSession"));
          return;
        }

        for (const [index, file] of files.entries()) {
          const target = uploadTargets[index];
          const uploadRes = await fetch(target.uploadUrl, {
            method: target.method,
            headers: target.headers,
            body: file,
          });
          if (!uploadRes.ok) {
            const codeToDelete =
              data && typeof data === "object" && "code" in data
                ? String((data as { code?: unknown }).code || "")
                : "";
            if (codeToDelete.length === CODE_LENGTH) {
              await apiFetch(`/api/text-share/${codeToDelete}/delete/`, {
                method: "DELETE",
              }).catch(() => {});
            }
            setError(t(K + "errUpload", { name: file.name }));
            return;
          }
        }

        res = await apiFetch(
          `/api/text-share/uploads/${String((data as { code?: unknown }).code || "")}/complete/`,
          {
            method: "POST",
          },
        );
        data = await res.json().catch(() => null);
      } else {
        const formData = new FormData();
        if (hasText) formData.append("text", value);

        res = await apiFetch("/api/text-share/", {
          method: "POST",
          body: formData,
        });
        data = await res.json().catch(() => null);
      }

      if (!res.ok) {
        if (res.status === 413) {
          setError(
            hasFiles
              ? t(K + "errRejected")
              : t(K + "errRejectedServer"),
          );
          return;
        }
        setError(
          data && typeof data === "object" && "error" in data
            ? String(
                (data as { error?: unknown }).error ||
                  t(K + "errCode"),
              )
            : t(K + "errCode"),
        );
        return;
      }

      setCode(
        data && typeof data === "object" && "code" in data
          ? String((data as { code?: unknown }).code || "")
          : "",
      );
      setExpiresAt(
        data && typeof data === "object" && "expiresAt" in data
          ? String((data as { expiresAt?: unknown }).expiresAt || "") || null
          : null,
      );
      setReceivedFileInfo(
        normalizeFileInfo(
          data && typeof data === "object" && "file" in data
            ? (data as { file?: unknown }).file
            : null,
        ),
      );
      setFileShared(
        Boolean(
          data &&
          typeof data === "object" &&
          "file" in data &&
          (data as { file?: unknown }).file,
        ),
      );
      setSuccess(
        hasFiles
          ? t(K + "codeCloud")
          : t(K + "code"),
      );
    } catch {
      setError(t(K + "errServer"));
    } finally {
      setIsSharing(false);
    }
  };

  // ── Fetching ───────────────────────────────────────────────────────────────

  const fetchText = async (value: string) => {
    if (value.length !== CODE_LENGTH) {
      setError(t(K + "errDigits"));
      return;
    }
    setIsFetching(true);
    clear();
    try {
      const res = await apiFetch(`/api/text-share/${value}/`, {
        method: "GET",
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.error || t(K + "errNotFound"));
        return;
      }
      skipShareRef.current = true;
      setText(String(data.text || ""));
      setExpiresAt(data.expiresAt || null);
      setReceivedFileInfo(normalizeFileInfo(data.file));
      setSelectedFiles([]);
      setFileShared(Boolean(data.file));
      setSuccess(t(K + "textLoaded"));
    } catch {
      setError(t(K + "errServer"));
    } finally {
      setIsFetching(false);
    }
  };

  const fetchLatestByIp = async () => {
    setIsFetching(true);
    try {
      const res = await apiFetch("/api/text-share/latest/", { method: "GET" });
      const data = await res.json().catch(() => null);
      if (!res.ok) return;
      skipShareRef.current = true;
      setCode(String(data.code || ""));
      setText(String(data.text || ""));
      setExpiresAt(data.expiresAt || null);
      setReceivedFileInfo(normalizeFileInfo(data.file));
      setSelectedFiles([]);
      setFileShared(Boolean(data.file));
      setSuccess(t(K + "latestLoaded"));
    } catch {
      // Silent fail
    } finally {
      setIsFetching(false);
    }
  };

  const downloadSharedFile = async (index: number, fileName: string) => {
    if (code.length !== CODE_LENGTH) return;
    clear();
    setIsFetching(true);
    try {
      const res = await apiFetch(
        `/api/text-share/file/${code}/download/?index=${index}`,
        { method: "GET" },
      );
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        setError(data?.error || t(K + "errDownload"));
        return;
      }

      const contentType = res.headers.get("content-type") || "";
      if (contentType.includes("application/json")) {
        const data = await res.json().catch(() => null);
        if (!isDownloadTarget(data)) {
          setError(t(K + "errDownloadPrep"));
          return;
        }
        triggerDirectDownload(data.downloadUrl);
        setSuccess(t(K + "downloadStarted"));
        return;
      }

      const blob = await res.blob();
      downloadBlob(blob, fileName);
      setSuccess(t(K + "downloaded"));
    } catch {
      setError(t(K + "errServer"));
    } finally {
      setIsFetching(false);
    }
  };

  // ── Auto-share on text or file change ─────────────────────────────────────

  useEffect(() => {
    if (mode !== "send") return;
    if (shareTimerRef.current) window.clearTimeout(shareTimerRef.current);

    if (skipShareRef.current) {
      skipShareRef.current = false;
      return;
    }

    const hasText = Boolean(text.trim());
    const hasFiles = selectedFiles.length > 0;

    if (!hasText && !hasFiles) {
      // Everything cleared — delete old share
      if (codeRef.current.length === CODE_LENGTH) {
        void apiFetch(`/api/text-share/${codeRef.current}/delete/`, {
          method: "DELETE",
        }).catch(() => {});
      }
      setCode("");
      setExpiresAt(null);
      setReceivedFileInfo(null);
      setFileShared(false);
      return;
    }

    shareTimerRef.current = window.setTimeout(() => {
      void shareContent(text, selectedFiles);
    }, SHARE_DEBOUNCE_MS);

    return () => {
      if (shareTimerRef.current) window.clearTimeout(shareTimerRef.current);
    };
  }, [text, selectedFiles, mode]);

  useEffect(() => {
    if (mode === "receive") {
      void fetchLatestByIp();
    }
  }, [mode]);

  // ── File handlers ──────────────────────────────────────────────────────────

  const addFiles = (incoming: File[]) => {
    const oversized = incoming.filter((f) => f.size > MAX_FILE_SIZE);
    if (oversized.length) {
      setError(t(K + "errOversized", { name: oversized[0].name }));
      return;
    }
    setSelectedFiles((prev) => {
      const combined = [...prev, ...incoming];
      return combined.slice(0, MAX_FILES);
    });
    setFileShared(false);
  };

  const removeFile = (index: number) => {
    setSelectedFiles((prev) => prev.filter((_, i) => i !== index));
    setFileShared(false);
  };

  const clearSelectedFiles = () => {
    setSelectedFiles([]);
    setFileShared(false);
  };

  // ── Drag-to-reorder handlers ───────────────────────────────────────────────

  const handleDragStart = (index: number) => {
    dragIndexRef.current = index;
  };

  const handleDragOver = (e: React.DragEvent, _index: number) => {
    e.preventDefault();
  };

  const handleDrop = (targetIndex: number) => {
    const fromIndex = dragIndexRef.current;
    if (fromIndex === null || fromIndex === targetIndex) return;
    setSelectedFiles((prev) => {
      const next = [...prev];
      const [moved] = next.splice(fromIndex, 1);
      next.splice(targetIndex, 0, moved);
      return next;
    });
    dragIndexRef.current = null;
  };

  // ── Code input handler ─────────────────────────────────────────────────────

  const handleCodeChange = (value: string) => {
    const next = sanitizeCode(value);
    setCode(next);
    setError();
    setSuccess();
    setReceivedFileInfo(null);
    setFileShared(false);
    setExpiresAt(null);
    if (next.length === CODE_LENGTH) void fetchText(next);
  };

  const handleClearAll = () => {
    setText("");
    setCode("");
    setExpiresAt(null);
    setReceivedFileInfo(null);
    setSelectedFiles([]);
    setFileShared(false);
    clear();
  };

  // ── Render ─────────────────────────────────────────────────────────────────

  return (
    <Stack spacing={2.5}>
      <Stack
        spacing={2}
        sx={{
          p: { xs: 1.5, sm: 2 },
          borderRadius: 2,
          border: "1px solid rgba(59,130,246,0.35)",
          background:
            "linear-gradient(140deg, rgba(59,130,246,0.16) 0%, rgba(15,23,42,0.12) 55%, rgba(14,165,233,0.12) 100%)",
        }}
      >
        <FormControl fullWidth>
          <InputLabel id="file-share-mode-label" shrink>
            {t(K + "mode")}
          </InputLabel>
          <Select
            labelId="file-share-mode-label"
            value={mode}
            label={t(K + "mode")}
            renderValue={(selected) =>
              selected === ""
                ? t(K + "selectMode")
                : selected === "send"
                  ? t(K + "modeSend")
                  : t(K + "modeReceive")
            }
            onChange={(e) => {
              const next = e.target.value as "" | "send" | "receive";
              setMode(next);
              if (next === "receive") {
                setCode("");
                setText("");
                setSelectedFiles([]);
                setReceivedFileInfo(null);
                setFileShared(false);
                setExpiresAt(null);
              } else if (next === "send") {
                setCode("");
                setText("");
                setSelectedFiles([]);
                setReceivedFileInfo(null);
                setFileShared(false);
                setExpiresAt(null);
              }
              clear();
              setInfo("");
              setSuccess();
              setError();
            }}
            displayEmpty
          >
            <MenuItem value="" disabled>
              {t(K + "selectMode")}
            </MenuItem>
            <MenuItem value="send">{t(K + "modeSend")}</MenuItem>
            <MenuItem value="receive">{t(K + "modeReceive")}</MenuItem>
          </Select>
        </FormControl>

        {mode === "receive" && (
          <Stack spacing={0.75}>
            <Stack
              direction="row"
              alignItems="center"
              spacing={1.5}
              flexWrap="wrap"
              useFlexGap
            >
              <Typography
                variant="body2"
                color="text.secondary"
                sx={{ fontWeight: 600, flex: "1 1 260px" }}
              >
                {isFetching
                  ? t(K + "checking")
                  : t(K + "receiveHint")}
                <Box
                  component="span"
                  sx={{
                    display: "inline-block",
                    ml: 0.5,
                    animation: "arrowNudge 1.1s ease-in-out infinite",
                    "@keyframes arrowNudge": {
                      "0%": { transform: "translateX(0)" },
                      "50%": { transform: "translateX(6px)" },
                      "100%": { transform: "translateX(0)" },
                    },
                  }}
                >
                  {"\u2192"}
                </Box>
              </Typography>
              <Box sx={{ width: 120 }}>
                <TextField
                  aria-label={t(K + "accessCode")}
                  value={code}
                  onChange={(e) => handleCodeChange(e.target.value)}
                  inputProps={{
                    inputMode: "numeric",
                    pattern: "[0-9]*",
                    maxLength: 4,
                  }}
                  placeholder="0000"
                  InputProps={{
                    startAdornment: (
                      <InputAdornment position="start">#</InputAdornment>
                    ),
                    endAdornment: (
                      <InputAdornment position="end">
                        <IconButton
                          aria-label={t(K + "loadLatest")}
                          onClick={() => void fetchLatestByIp()}
                          disabled={isFetching}
                          edge="end"
                        >
                          <RefreshIcon fontSize="small" />
                        </IconButton>
                      </InputAdornment>
                    ),
                  }}
                />
              </Box>
            </Stack>
          </Stack>
        )}

        {mode === "send" && (
          <>
            <FileDropZone
              multiple
              disabled={isSharing || selectedFiles.length >= MAX_FILES}
              onFilesSelected={(fileList) => {
                if (fileList) addFiles(Array.from(fileList));
              }}
              onClear={clearSelectedFiles}
              clearDisabled={selectedFiles.length === 0 || isSharing}
              fileType="file"
              label={
                selectedFiles.length >= MAX_FILES
                  ? t(K + "limitReached", { max: MAX_FILES })
                  : t(K + "drop")
              }
            />

            {selectedFiles.length > 0 && (
              <Box
                sx={{
                  display: "flex",
                  flexWrap: "wrap",
                  gap: 1.5,
                  p: 1.5,
                  borderRadius: 2,
                  border: "1px solid rgba(148,163,184,0.18)",
                  bgcolor: "rgba(15,23,42,0.25)",
                  minHeight: 100,
                }}
              >
                {selectedFiles.map((file, i) => (
                  <FileCard
                    key={`${file.name}-${i}`}
                    file={file}
                    index={i}
                    total={selectedFiles.length}
                    onRemove={removeFile}
                    onDragStart={handleDragStart}
                    onDragOver={handleDragOver}
                    onDrop={handleDrop}
                  />
                ))}
              </Box>
            )}
            <TextField
              label={t(K + "text")}
              value={text}
              onChange={(e) => {
                const next = e.target.value.slice(0, MAX_TEXT_LENGTH);
                setText(next);
                setInfo("");
              }}
              placeholder={t(K + "textPh")}
              multiline
              minRows={2}
              fullWidth
              helperText={remainingChars}
            />
          </>
        )}

        {/* Received file info (from fetched code) */}
        {mode === "receive" &&
          receivedFileInfo &&
          receivedFileInfo.length > 0 &&
          selectedFiles.length === 0 && (
            <Stack spacing={1}>
              <Stack
                direction="row"
                justifyContent="space-between"
                alignItems="center"
              >
                <Typography variant="caption" color="text.secondary">
                  {t(K + "received", { count: receivedFileInfo.length })}
                </Typography>
                <IconButton
                  size="small"
                  aria-label={t(K + "clearReceived")}
                  onClick={() => setReceivedFileInfo(null)}
                >
                  <CloseIcon sx={{ fontSize: 16 }} />
                </IconButton>
              </Stack>
              <Box
                sx={{
                  display: "flex",
                  flexWrap: "wrap",
                  gap: 1.5,
                  p: 1.5,
                  borderRadius: 2,
                  border: "1px solid rgba(148,163,184,0.18)",
                  bgcolor: "rgba(15,23,42,0.25)",
                  minHeight: 100,
                }}
              >
                {receivedFileInfo.map((rf, i) => (
                  <ReceivedFileCard
                    key={`${rf.name}-${i}`}
                    info={rf}
                    index={i}
                    onDownload={(idx, name) =>
                      void downloadSharedFile(idx, name)
                    }
                    disabled={isFetching || !fileShared}
                  />
                ))}
              </Box>
            </Stack>
          )}

        {mode === "receive" && text.trim().length > 0 && (
          <TextField
            label={t(K + "sharedText")}
            value={text}
            InputProps={{ readOnly: true }}
            multiline
            minRows={2}
            fullWidth
            helperText={t(K + "chars", { n: text.length, max: MAX_TEXT_LENGTH })}
          />
        )}

        {/* Actions */}
        {mode === "send" && (
          <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
            <Button
              variant="outlined"
              onClick={() => void shareContent(text, selectedFiles)}
              disabled={
                (!text.trim() && selectedFiles.length === 0) || isSharing
              }
            >
              {isSharing ? (
                <Stack direction="row" spacing={1} alignItems="center">
                  <CircularProgress size={16} thickness={5} />
                  <span>{t(K + "generating")}</span>
                </Stack>
              ) : (
                t(K + "generate")
              )}
            </Button>
            <Button variant="text" onClick={handleClearAll}>
              {t(K + "clear")}
            </Button>
            {!isSharing && code.length === CODE_LENGTH && (
              <Stack
                direction="row"
                spacing={1.5}
                alignItems="center"
                flexWrap="wrap"
              >
                <Typography
                  variant="body2"
                  color="error.main"
                  sx={{ whiteSpace: "nowrap", fontWeight: 700 }}
                >
                  {t(K + "codeHint")}{" "}
                  <Box
                    component="span"
                    sx={{
                      display: "inline-block",
                      ml: 0.5,
                      animation: "arrowNudge 1.1s ease-in-out infinite",
                      "@keyframes arrowNudge": {
                        "0%": { transform: "translateX(0)" },
                        "50%": { transform: "translateX(6px)" },
                        "100%": { transform: "translateX(0)" },
                      },
                    }}
                  >
                    {"\u2192"}
                  </Box>
                </Typography>
                <Box sx={{ width: 100 }}>
                  <TextField
                    label={t(K + "accessCode")}
                    value={code}
                    inputProps={{ readOnly: true }}
                    InputProps={{
                      startAdornment: (
                        <InputAdornment position="start">#</InputAdornment>
                      ),
                    }}
                    fullWidth
                  />
                </Box>
              </Stack>
            )}
            <Typography variant="caption" color="text.secondary">
              {t(K + "limits", { files: MAX_FILES, size: MAX_FILE_SIZE / 1_073_741_824 })}
            </Typography>
          </Stack>
        )}

        {/* Expiry */}
        {mode === "send" && expiresAt && (
          <Typography variant="caption" color="text.secondary">
            {t(K + "expires", { time: new Date(expiresAt).toLocaleTimeString(i18n.language === "en" ? undefined : i18n.language) })}
          </Typography>
        )}
      </Stack>

      <ToolStatusAlerts error={error} success={success} info={info} />
    </Stack>
  );
};

const TextShare: React.FC = () => {
  return (
    <PageContainer maxWidth={680}>
      <TextShareContent />
    </PageContainer>
  );
};

export default TextShare;
