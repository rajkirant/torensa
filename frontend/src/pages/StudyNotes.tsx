import React, { useEffect, useMemo, useState } from "react";
import { useLocation } from "react-router-dom";
import AddIcon from "@mui/icons-material/Add";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import CloudDoneOutlinedIcon from "@mui/icons-material/CloudDoneOutlined";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import EditOutlinedIcon from "@mui/icons-material/EditOutlined";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import FolderOutlinedIcon from "@mui/icons-material/FolderOutlined";
import KeyboardReturnIcon from "@mui/icons-material/KeyboardReturn";
import MenuBookOutlinedIcon from "@mui/icons-material/MenuBookOutlined";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import CircularProgress from "@mui/material/CircularProgress";
import Collapse from "@mui/material/Collapse";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import IconButton from "@mui/material/IconButton";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import { alpha, type Theme } from "@mui/material/styles";
import PageContainer from "../components/PageContainer";
import SearchField from "../components/inputs/SearchField";
import { ActionButton } from "../components/buttons/ActionButton";
import { useAuth } from "../utils/auth";
import {
  highlightMatch,
  matchesQuery,
  normalizeQuery,
} from "../utils/highlightMatch";
import {
  LIMITS,
  accountStore,
  browserStore,
  clearBrowserGroups,
  countNotes,
  importBrowserNotes,
  readBrowserGroups,
  type StudyGroup,
  type StudyNote,
} from "../utils/studyNotesStore";

/* ---------- explanation rendering ---------- */

type Segment = { kind: "text" | "code"; content: string };

/** Splits an explanation into plain text and ``` fenced ``` code blocks. */
function splitCode(body: string): Segment[] {
  const segments: Segment[] = [];
  const fence = /```[^\n`]*\n?([\s\S]*?)```/g;
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = fence.exec(body)) !== null) {
    if (match.index > last) segments.push({ kind: "text", content: body.slice(last, match.index) });
    segments.push({ kind: "code", content: match[1].replace(/\n$/, "") });
    last = match.index + match[0].length;
  }
  if (last < body.length) segments.push({ kind: "text", content: body.slice(last) });
  return segments;
}

function NoteBody({ body, query }: { body: string; query: string }) {
  if (!body.trim()) {
    return (
      <Typography variant="body2" color="text.secondary" sx={{ fontStyle: "italic" }}>
        No explanation yet.
      </Typography>
    );
  }
  return (
    <Stack spacing={1}>
      {splitCode(body).map((segment, index) =>
        segment.kind === "code" ? (
          <Box
            key={index}
            component="pre"
            sx={{
              m: 0,
              p: 1.5,
              borderRadius: 1.5,
              overflowX: "auto",
              fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
              fontSize: "0.85rem",
              lineHeight: 1.5,
              backgroundColor: "#0f172a",
              color: "#e2e8f0",
              border: "1px solid rgba(148,163,184,0.25)",
            }}
          >
            {highlightMatch(segment.content, query)}
          </Box>
        ) : segment.content.trim() ? (
          <Typography key={index} variant="body2" sx={{ whiteSpace: "pre-wrap", lineHeight: 1.7 }}>
            {highlightMatch(segment.content.replace(/^\n+|\n+$/g, ""), query)}
          </Typography>
        ) : null,
      )}
    </Stack>
  );
}

/** A short piece of the explanation around the first match, for search results. */
function snippet(body: string, query: string) {
  const flat = body.replace(/```[^\n`]*\n?/g, "").replace(/\s+/g, " ").trim();
  if (!flat) return "";
  const at = query ? flat.toLocaleLowerCase().indexOf(query) : -1;
  const start = at > 60 ? at - 60 : 0;
  const text = flat.slice(start, start + 180);
  return (start > 0 ? "…" : "") + text + (start + 180 < flat.length ? "…" : "");
}

/* ---------- editor ---------- */

type EditorProps = {
  initialTitle?: string;
  initialBody?: string;
  groups?: StudyGroup[];
  initialGroupId?: string;
  saving: boolean;
  submitLabel: string;
  onSave: (title: string, body: string, groupId?: string) => void;
  onCancel: () => void;
};

function NoteEditor({
  initialTitle = "",
  initialBody = "",
  groups,
  initialGroupId,
  saving,
  submitLabel,
  onSave,
  onCancel,
}: EditorProps) {
  const [title, setTitle] = useState(initialTitle);
  const [body, setBody] = useState(initialBody);
  const [groupId, setGroupId] = useState(initialGroupId);
  const save = () => onSave(title, body, groupId);
  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      save();
    }
  };
  return (
    <Stack
      spacing={1.5}
      sx={{
        p: 2,
        borderRadius: 2,
        border: "1px solid rgba(14,165,166,0.45)",
        background: "linear-gradient(140deg, rgba(14,165,166,0.14), rgba(15,23,42,0.1))",
      }}
    >
      <TextField
        label="Topic"
        placeholder="e.g. What does @Transactional do?"
        value={title}
        onChange={(event) => setTitle(event.target.value)}
        onKeyDown={onKeyDown}
        inputProps={{ maxLength: LIMITS.title }}
        size="small"
        autoFocus
        fullWidth
      />
      <TextField
        label="Explanation"
        placeholder={"Write the answer in your own words.\n\nPut code between ``` lines to show it as code."}
        value={body}
        onChange={(event) => setBody(event.target.value)}
        onKeyDown={onKeyDown}
        inputProps={{ maxLength: LIMITS.body }}
        multiline
        minRows={6}
        maxRows={24}
        fullWidth
        helperText="Tip: put code between ``` lines to show it in a code box. Ctrl+Enter saves."
      />
      {groups && groups.length > 1 && groupId !== undefined && (
        <TextField
          select
          label="Group"
          size="small"
          value={groupId}
          onChange={(event) => setGroupId(event.target.value)}
          sx={{ maxWidth: 320 }}
        >
          {groups.map((group) => (
            <MenuItem key={group.id} value={group.id}>
              {group.name}
            </MenuItem>
          ))}
        </TextField>
      )}
      <Stack direction="row" spacing={1} justifyContent="flex-end">
        <Button onClick={onCancel} disabled={saving} sx={{ textTransform: "none" }}>
          Cancel
        </Button>
        <ActionButton onClick={save} loading={saving} disabled={!title.trim()}>
          {submitLabel}
        </ActionButton>
      </Stack>
    </Stack>
  );
}

/* ---------- page ---------- */

type Confirm = { title: string; message: string; action: () => Promise<void> } | null;

type SearchResult =
  | { kind: "group"; group: StudyGroup }
  | { kind: "note"; group: StudyGroup; note: StudyNote };

/** Marks the result that Enter opens. */
function EnterHint() {
  return (
    <KeyboardReturnIcon data-enter-hint aria-hidden fontSize="small" sx={{ color: "primary.main", flexShrink: 0 }} />
  );
}

const activeResultSx = {
  borderColor: "primary.main",
  backgroundColor: (theme: Theme) => alpha(theme.palette.primary.main, 0.08),
};

export default function StudyNotes() {
  const { user } = useAuth();
  const location = useLocation();
  const store = user ? accountStore : browserStore;

  const [groups, setGroups] = useState<StudyGroup[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [busy, setBusy] = useState(false);

  const [openGroupId, setOpenGroupId] = useState<string | null>(null);
  const [newGroupName, setNewGroupName] = useState("");
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [search, setSearch] = useState("");
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [browserLeftovers, setBrowserLeftovers] = useState<StudyGroup[]>([]);

  const query = normalizeQuery(search);
  const openGroup = groups.find((group) => group.id === openGroupId) ?? null;

  // (Re)load whenever the user signs in or out.
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    setOpenGroupId(null);
    setEditing(null);
    store
      .load()
      .then((loaded) => {
        if (!cancelled) setGroups(loaded);
      })
      .catch((reason: Error) => {
        if (!cancelled) setError(reason.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    setBrowserLeftovers(user ? readBrowserGroups() : []);
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError("");
    setInfo("");
    try {
      await action();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  };

  /* ----- groups ----- */

  const addGroup = () =>
    run(async () => {
      const group = await store.addGroup(newGroupName);
      setGroups((current) => [...current, group]);
      setNewGroupName("");
      setOpenGroupId(group.id);
      setSearch("");
      setEditing("new");
    });

  const renameGroup = () =>
    renaming &&
    run(async () => {
      const updated = await store.renameGroup(renaming.id, renaming.name);
      setGroups((current) =>
        current.map((group) => (group.id === updated.id ? { ...group, name: updated.name } : group)),
      );
      setRenaming(null);
    });

  const askDeleteGroup = (group: StudyGroup) =>
    setConfirm({
      title: `Delete "${group.name}"?`,
      message:
        group.notes.length === 0
          ? "This group is empty."
          : `Its ${group.notes.length} topic${group.notes.length === 1 ? "" : "s"} will be deleted too. This can't be undone.`,
      action: async () => {
        await store.deleteGroup(group.id);
        setGroups((current) => current.filter((g) => g.id !== group.id));
        if (openGroupId === group.id) setOpenGroupId(null);
      },
    });

  /* ----- notes ----- */

  const addNote = (title: string, body: string) =>
    openGroup &&
    run(async () => {
      const note = await store.addNote(openGroup.id, title, body);
      setGroups((current) =>
        current.map((group) =>
          group.id === openGroup.id ? { ...group, notes: [...group.notes, note] } : group,
        ),
      );
      setEditing(null);
      setExpanded((current) => ({ ...current, [note.id]: true }));
    });

  const saveNote = (note: StudyNote, fromGroupId: string, title: string, body: string, groupId?: string) =>
    run(async () => {
      const moving = groupId !== undefined && groupId !== fromGroupId;
      const updated = await store.updateNote(note.id, {
        title,
        body,
        ...(moving ? { groupId } : {}),
      });
      setGroups((current) =>
        current.map((group) => {
          if (moving && group.id === fromGroupId) {
            return { ...group, notes: group.notes.filter((n) => n.id !== note.id) };
          }
          if (moving && group.id === groupId) return { ...group, notes: [...group.notes, updated] };
          if (!moving && group.id === fromGroupId) {
            return { ...group, notes: group.notes.map((n) => (n.id === note.id ? updated : n)) };
          }
          return group;
        }),
      );
      setEditing(null);
      if (moving) {
        const target = groups.find((g) => g.id === groupId);
        setInfo(`Moved "${updated.title}" to ${target?.name ?? "the other group"}.`);
      }
    });

  const askDeleteNote = (note: StudyNote, groupId: string) =>
    setConfirm({
      title: "Delete this topic?",
      message: `"${note.title}" and its explanation will be deleted. This can't be undone.`,
      action: async () => {
        await store.deleteNote(note.id);
        setGroups((current) =>
          current.map((group) =>
            group.id === groupId ? { ...group, notes: group.notes.filter((n) => n.id !== note.id) } : group,
          ),
        );
      },
    });

  /* ----- browser to account ----- */

  const leftoverCount = countNotes(browserLeftovers);
  const copyLeftovers = () =>
    run(async () => {
      const result = await importBrowserNotes(browserLeftovers);
      setGroups(result.groups);
      clearBrowserGroups();
      setBrowserLeftovers([]);
      setInfo(
        result.addedNotes === 0
          ? "Those topics were already in your account. Removed the copy from this browser."
          : `Copied ${result.addedNotes} topic${result.addedNotes === 1 ? "" : "s"} to your account.`,
      );
    });

  /* ----- search ----- */

  // Search on the groups page: groups whose name matches come first, then topics.
  const searchResults = useMemo(() => {
    if (!query) return [];
    const results: SearchResult[] = groups
      .filter((group) => matchesQuery(group.name, query))
      .map((group) => ({ kind: "group" as const, group }));
    for (const group of groups) {
      for (const note of group.notes) {
        if (matchesQuery(note.title, query) || matchesQuery(note.body, query)) {
          results.push({ kind: "note", group, note });
        }
      }
    }
    return results;
  }, [groups, query]);

  const visibleNotes = useMemo(() => {
    if (!openGroup) return [];
    if (!query) return openGroup.notes;
    return openGroup.notes.filter(
      (note) => matchesQuery(note.title, query) || matchesQuery(note.body, query),
    );
  }, [openGroup, query]);

  // The result Enter opens: the first one, unless the arrow keys moved it.
  const [activeIndex, setActiveIndex] = useState(0);
  useEffect(() => setActiveIndex(0), [query, openGroupId]);
  const resultCount = !query ? 0 : openGroup ? visibleNotes.length : searchResults.length;
  const activeResult = Math.max(0, Math.min(activeIndex, resultCount - 1));

  const openNote = (groupId: string, noteId: string) => {
    setOpenGroupId(groupId);
    setEditing(null);
    setSearch("");
    setExpanded((current) => ({ ...current, [noteId]: true }));
    setTimeout(() => {
      const card = document.getElementById(`note-${noteId}`);
      card?.scrollIntoView({ behavior: "smooth", block: "start" });
      card?.querySelector<HTMLElement>("button[aria-expanded]")?.focus({ preventScroll: true });
    }, 50);
  };

  const openGroupById = (groupId: string) => {
    setOpenGroupId(groupId);
    setEditing(null);
    setSearch("");
    setTimeout(() => document.getElementById("study-group-heading")?.focus(), 50);
  };

  const openSearchResult = (result: SearchResult) =>
    result.kind === "group" ? openGroupById(result.group.id) : openNote(result.group.id, result.note.id);

  /** Enter opens the highlighted result; the arrow keys move the highlight. */
  const onSearchKeyDown = (event: React.KeyboardEvent) => {
    if (resultCount === 0) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const next =
        event.key === "ArrowDown" ? Math.min(activeResult + 1, resultCount - 1) : Math.max(activeResult - 1, 0);
      setActiveIndex(next);
      const id = openGroup ? `note-${visibleNotes[next].id}` : `search-result-${next}`;
      requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ block: "nearest" }));
    } else if (event.key === "Enter" && !event.nativeEvent.isComposing) {
      event.preventDefault();
      if (openGroup) openNote(openGroup.id, visibleNotes[activeResult].id);
      else openSearchResult(searchResults[activeResult]);
    }
  };

  const groupHits = searchResults.filter((result) => result.kind === "group").length;
  const topicHits = searchResults.length - groupHits;
  const resultSummary = [
    groupHits ? `${groupHits} group${groupHits === 1 ? "" : "s"}` : "",
    topicHits ? `${topicHits} topic${topicHits === 1 ? "" : "s"}` : "",
  ]
    .filter(Boolean)
    .join(" and ");

  const allExpanded = visibleNotes.length > 0 && visibleNotes.every((note) => expanded[note.id]);
  const toggleAll = () =>
    setExpanded((current) => {
      const next = { ...current };
      for (const note of visibleNotes) next[note.id] = !allExpanded;
      return next;
    });

  const signInHref = `/login?redirect=${encodeURIComponent(location.pathname)}`;

  /* ----- render ----- */

  return (
    <PageContainer maxWidth={960}>
      <Stack spacing={2.5}>
        {user ? (
          <Stack direction="row" spacing={1} alignItems="center" sx={{ color: "text.secondary" }}>
            <CloudDoneOutlinedIcon fontSize="small" color="success" />
            <Typography variant="body2">
              Saved to your Torensa account, so your notes are on every device you sign in on.
            </Typography>
          </Stack>
        ) : (
          <Alert
            severity="info"
            action={
              <Button color="inherit" size="small" href={signInHref} sx={{ textTransform: "none" }}>
                Sign in
              </Button>
            }
          >
            Your notes are saved in this browser only. Sign in to keep them in your account and use
            them on any device.
          </Alert>
        )}

        {user && leftoverCount > 0 && (
          <Alert
            severity="warning"
            action={
              <Button color="inherit" size="small" onClick={copyLeftovers} disabled={busy} sx={{ textTransform: "none" }}>
                Copy to my account
              </Button>
            }
          >
            You have {leftoverCount} topic{leftoverCount === 1 ? "" : "s"} saved in this browser
            from before you signed in.
          </Alert>
        )}

        {error && (
          <Alert severity="error" onClose={() => setError("")}>
            {error}
          </Alert>
        )}
        {info && (
          <Alert severity="success" onClose={() => setInfo("")}>
            {info}
          </Alert>
        )}

        {loading ? (
          <CircularProgress sx={{ alignSelf: "center", my: 4 }} />
        ) : !openGroup ? (
          /* ================= groups ================= */
          <Stack spacing={2.5}>
            <Stack
              direction={{ xs: "column", sm: "row" }}
              spacing={1.5}
              sx={{
                p: { xs: 2, sm: 2.5 },
                borderRadius: 2,
                border: "1px solid rgba(14,165,166,0.35)",
                background: "linear-gradient(140deg, rgba(14,165,166,0.18), rgba(15,23,42,0.12))",
              }}
            >
              <TextField
                label="New group"
                placeholder="e.g. Java, Spring Boot, SQL"
                value={newGroupName}
                onChange={(event) => setNewGroupName(event.target.value)}
                onKeyDown={(event) => event.key === "Enter" && newGroupName.trim() && addGroup()}
                inputProps={{ maxLength: LIMITS.groupName }}
                size="small"
                sx={{ flex: 1 }}
              />
              <ActionButton onClick={addGroup} disabled={!newGroupName.trim() || busy} startIcon={<AddIcon />}>
                Add group
              </ActionButton>
            </Stack>

            {groups.length > 0 && (
              <SearchField
                value={search}
                onChange={setSearch}
                onKeyDown={onSearchKeyDown}
                enterKeyHint="go"
                placeholder="Search groups, topics and explanations"
              />
            )}

            {query ? (
              searchResults.length === 0 ? (
                <Typography color="text.secondary" sx={{ textAlign: "center", py: 3 }} aria-live="polite">
                  No groups or topics match "{search.trim()}".
                </Typography>
              ) : (
                <Stack spacing={1}>
                  <Typography variant="body2" color="text.secondary" aria-live="polite">
                    Found {resultSummary}. Press Enter to open the highlighted one.
                  </Typography>
                  {searchResults.map((result, index) => (
                    <Box
                      key={result.kind === "group" ? `group-${result.group.id}` : `note-${result.note.id}`}
                      id={`search-result-${index}`}
                      role="button"
                      tabIndex={0}
                      onClick={() => openSearchResult(result)}
                      onKeyDown={(event) => event.key === "Enter" && openSearchResult(result)}
                      sx={{
                        p: 1.5,
                        borderRadius: 2,
                        cursor: "pointer",
                        border: "1px solid rgba(148,163,184,0.25)",
                        "&:hover": { borderColor: "primary.main" },
                        ...(index === activeResult ? activeResultSx : {}),
                      }}
                    >
                      {result.kind === "group" ? (
                        <Stack direction="row" spacing={1} alignItems="center">
                          <FolderOutlinedIcon color="primary" fontSize="small" />
                          <Typography fontWeight={700} sx={{ flex: 1, minWidth: 0, overflowWrap: "anywhere" }}>
                            {highlightMatch(result.group.name, query)}
                          </Typography>
                          <Typography variant="body2" color="text.secondary" sx={{ whiteSpace: "nowrap" }}>
                            {result.group.notes.length} topic{result.group.notes.length === 1 ? "" : "s"}
                          </Typography>
                          {index === activeResult && <EnterHint />}
                        </Stack>
                      ) : (
                        <>
                          <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 0.5 }}>
                            <Chip size="small" label={result.group.name} variant="outlined" />
                            <Typography fontWeight={700} sx={{ flex: 1, minWidth: 0, overflowWrap: "anywhere" }}>
                              {highlightMatch(result.note.title, query)}
                            </Typography>
                            {index === activeResult && <EnterHint />}
                          </Stack>
                          <Typography variant="body2" color="text.secondary">
                            {highlightMatch(snippet(result.note.body, query), query)}
                          </Typography>
                        </>
                      )}
                    </Box>
                  ))}
                </Stack>
              )
            ) : groups.length === 0 ? (
              <Box sx={{ textAlign: "center", py: 7, opacity: 0.75 }}>
                <MenuBookOutlinedIcon sx={{ fontSize: 48, mb: 1, color: "primary.main" }} />
                <Typography variant="h6">Start with a group</Typography>
                <Typography variant="body2" color="text.secondary">
                  Make a group for each subject you're learning, like Java or Spring Boot, then add
                  topics and their explanations to it.
                </Typography>
              </Box>
            ) : (
              <Box
                sx={{
                  display: "grid",
                  gap: 1.5,
                  gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))",
                }}
              >
                {groups.map((group) =>
                  renaming?.id === group.id ? (
                    <Stack key={group.id} spacing={1} sx={{ p: 1.5, borderRadius: 2, border: "1px solid", borderColor: "primary.main" }}>
                      <TextField
                        size="small"
                        label="Group name"
                        value={renaming.name}
                        autoFocus
                        inputProps={{ maxLength: LIMITS.groupName }}
                        onChange={(event) => setRenaming({ id: group.id, name: event.target.value })}
                        onKeyDown={(event) => {
                          if (event.key === "Enter") renameGroup();
                          if (event.key === "Escape") setRenaming(null);
                        }}
                      />
                      <Stack direction="row" spacing={1} justifyContent="flex-end">
                        <Button size="small" onClick={() => setRenaming(null)} sx={{ textTransform: "none" }}>
                          Cancel
                        </Button>
                        <ActionButton size="small" onClick={renameGroup} loading={busy} disabled={!renaming.name.trim()}>
                          Save
                        </ActionButton>
                      </Stack>
                    </Stack>
                  ) : (
                    <Stack
                      key={group.id}
                      direction="row"
                      alignItems="flex-start"
                      sx={{
                        pr: 1,
                        pt: 1,
                        borderRadius: 2,
                        border: "1px solid rgba(148,163,184,0.25)",
                        backgroundColor: "rgba(148,163,184,0.06)",
                        transition: "border-color 0.15s",
                        "&:hover, &:focus-within": { borderColor: "primary.main" },
                      }}
                    >
                      <ButtonBase
                        aria-label={`Open ${group.name}`}
                        onClick={() => {
                          setOpenGroupId(group.id);
                          setEditing(null);
                        }}
                        sx={{
                          flex: 1,
                          minWidth: 0,
                          gap: 1,
                          p: 2,
                          pt: 1,
                          pr: 1,
                          alignItems: "flex-start",
                          justifyContent: "flex-start",
                          textAlign: "left",
                          borderRadius: 2,
                        }}
                      >
                        <FolderOutlinedIcon color="primary" sx={{ mt: 0.25 }} />
                        <Box component="span" sx={{ display: "block", flex: 1, minWidth: 0 }}>
                          <Typography component="span" display="block" fontWeight={700} sx={{ overflowWrap: "anywhere" }}>
                            {group.name}
                          </Typography>
                          <Typography component="span" display="block" variant="body2" color="text.secondary">
                            {group.notes.length} topic{group.notes.length === 1 ? "" : "s"}
                          </Typography>
                        </Box>
                      </ButtonBase>
                      <Tooltip title="Rename group">
                        <IconButton
                          size="small"
                          aria-label={`Rename ${group.name}`}
                          onClick={() => setRenaming({ id: group.id, name: group.name })}
                        >
                          <EditOutlinedIcon fontSize="small" />
                        </IconButton>
                      </Tooltip>
                      <Tooltip title="Delete group">
                        <IconButton size="small" aria-label={`Delete ${group.name}`} onClick={() => askDeleteGroup(group)}>
                          <DeleteOutlineIcon fontSize="small" />
                        </IconButton>
                      </Tooltip>
                    </Stack>
                  ),
                )}
              </Box>
            )}
          </Stack>
        ) : (
          /* ================= one group ================= */
          <Stack spacing={2}>
            <Box>
              <Button
                startIcon={<ArrowBackIcon />}
                onClick={() => {
                  setOpenGroupId(null);
                  setEditing(null);
                  setSearch("");
                }}
                sx={{ textTransform: "none", ml: -1 }}
              >
                All groups
              </Button>
              <Stack direction="row" spacing={1.5} alignItems="baseline">
                <Typography
                  variant="h5"
                  component="h2"
                  id="study-group-heading"
                  tabIndex={-1}
                  fontWeight={800}
                  sx={{ flex: 1, minWidth: 0, overflowWrap: "anywhere", "&:focus": { outline: "none" } }}
                >
                  {openGroup.name}
                </Typography>
                <Typography variant="body2" color="text.secondary" sx={{ whiteSpace: "nowrap" }}>
                  {openGroup.notes.length} topic{openGroup.notes.length === 1 ? "" : "s"}
                </Typography>
              </Stack>
            </Box>

            {editing === "new" ? (
              <NoteEditor
                saving={busy}
                submitLabel="Add topic"
                onSave={(title, body) => addNote(title, body)}
                onCancel={() => setEditing(null)}
              />
            ) : (
              <ActionButton startIcon={<AddIcon />} onClick={() => setEditing("new")} sx={{ alignSelf: "flex-start" }}>
                Add topic
              </ActionButton>
            )}

            {openGroup.notes.length > 0 && (
              <Stack direction={{ xs: "column", sm: "row" }} spacing={1} alignItems={{ sm: "center" }}>
                <Box sx={{ flex: 1 }}>
                  <SearchField
                    value={search}
                    onChange={setSearch}
                    onKeyDown={onSearchKeyDown}
                    enterKeyHint="go"
                    placeholder={`Search in ${openGroup.name}`}
                  />
                </Box>
                <Button onClick={toggleAll} size="small" sx={{ textTransform: "none", whiteSpace: "nowrap" }}>
                  {allExpanded ? "Hide all answers" : "Show all answers"}
                </Button>
              </Stack>
            )}

            {openGroup.notes.length === 0 && editing !== "new" ? (
              <Typography color="text.secondary" sx={{ textAlign: "center", py: 5 }}>
                No topics in {openGroup.name} yet. Add your first one.
              </Typography>
            ) : query && visibleNotes.length === 0 ? (
              <Typography color="text.secondary" sx={{ textAlign: "center", py: 3 }} aria-live="polite">
                No topics in {openGroup.name} match "{search.trim()}".
              </Typography>
            ) : (
              <Stack spacing={1.25}>
                {query && (
                  <Typography variant="body2" color="text.secondary" aria-live="polite">
                    {visibleNotes.length} of {openGroup.notes.length} topics match. Press Enter to open the
                    highlighted one.
                  </Typography>
                )}
                {visibleNotes.map((note, index) =>
                  editing === note.id ? (
                    <NoteEditor
                      key={note.id}
                      initialTitle={note.title}
                      initialBody={note.body}
                      groups={groups}
                      initialGroupId={openGroup.id}
                      saving={busy}
                      submitLabel="Save changes"
                      onSave={(title, body, groupId) => saveNote(note, openGroup.id, title, body, groupId)}
                      onCancel={() => setEditing(null)}
                    />
                  ) : (
                    <Box
                      key={note.id}
                      id={`note-${note.id}`}
                      sx={{
                        borderRadius: 2,
                        border: "1px solid rgba(148,163,184,0.25)",
                        backgroundColor: "rgba(148,163,184,0.06)",
                        overflow: "hidden",
                        scrollMarginTop: 80,
                        ...(query && index === activeResult ? activeResultSx : {}),
                      }}
                    >
                      <Stack direction="row" alignItems="center" sx={{ pr: 1 }}>
                        <ButtonBase
                          aria-expanded={Boolean(expanded[note.id] || query)}
                          aria-controls={`note-body-${note.id}`}
                          onClick={() =>
                            query
                              ? openNote(openGroup.id, note.id)
                              : setExpanded((current) => ({ ...current, [note.id]: !current[note.id] }))
                          }
                          sx={{
                            flex: 1,
                            minWidth: 0,
                            gap: 1,
                            px: 2,
                            py: 1.25,
                            justifyContent: "flex-start",
                            textAlign: "left",
                          }}
                        >
                          <ExpandMoreIcon
                            fontSize="small"
                            sx={{
                              transition: "transform 0.15s",
                              transform: expanded[note.id] || query ? "rotate(180deg)" : "none",
                              color: "text.secondary",
                            }}
                          />
                          <Typography component="span" display="block" fontWeight={700} sx={{ flex: 1, overflowWrap: "anywhere" }}>
                            {highlightMatch(note.title, query)}
                          </Typography>
                        </ButtonBase>
                        {query && index === activeResult && <EnterHint />}
                        <Tooltip title="Edit topic">
                          <IconButton size="small" aria-label={`Edit ${note.title}`} onClick={() => setEditing(note.id)}>
                            <EditOutlinedIcon fontSize="small" />
                          </IconButton>
                        </Tooltip>
                        <Tooltip title="Delete topic">
                          <IconButton
                            size="small"
                            aria-label={`Delete ${note.title}`}
                            onClick={() => askDeleteNote(note, openGroup.id)}
                          >
                            <DeleteOutlineIcon fontSize="small" />
                          </IconButton>
                        </Tooltip>
                      </Stack>
                      <Collapse in={Boolean(expanded[note.id] || query)} unmountOnExit>
                        <Box
                          id={`note-body-${note.id}`}
                          sx={{ px: 2, pb: 2, pt: 0.5, borderTop: "1px solid rgba(148,163,184,0.15)" }}
                        >
                          <NoteBody body={note.body} query={query} />
                        </Box>
                      </Collapse>
                    </Box>
                  ),
                )}
              </Stack>
            )}
          </Stack>
        )}
      </Stack>

      <Dialog open={confirm !== null} onClose={() => !busy && setConfirm(null)} maxWidth="xs" fullWidth>
        <DialogTitle>{confirm?.title}</DialogTitle>
        <DialogContent>
          <Typography variant="body2">{confirm?.message}</Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirm(null)} disabled={busy} sx={{ textTransform: "none" }}>
            Cancel
          </Button>
          <ActionButton
            color="error"
            loading={busy}
            onClick={() => {
              const action = confirm?.action;
              if (!action) return;
              run(async () => {
                try {
                  await action();
                } finally {
                  setConfirm(null);
                }
              });
            }}
          >
            Delete
          </ActionButton>
        </DialogActions>
      </Dialog>
    </PageContainer>
  );
}
