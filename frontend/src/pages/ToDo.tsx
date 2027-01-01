import { useTranslation } from "react-i18next";
import i18n from "i18next";
import React, { useEffect, useState } from "react";
import AddIcon from "@mui/icons-material/Add";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import EditNoteOutlinedIcon from "@mui/icons-material/EditNoteOutlined";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import FolderOpenOutlinedIcon from "@mui/icons-material/FolderOpenOutlined";
import ListAltOutlinedIcon from "@mui/icons-material/ListAltOutlined";
import VisibilityOffOutlinedIcon from "@mui/icons-material/VisibilityOffOutlined";
import VisibilityOutlinedIcon from "@mui/icons-material/VisibilityOutlined";
import Button from "@mui/material/Button";
import Checkbox from "@mui/material/Checkbox";
import IconButton from "@mui/material/IconButton";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import Box from "@mui/material/Box";
import CircularProgress from "@mui/material/CircularProgress";
import Collapse from "@mui/material/Collapse";
import PageContainer from "../components/PageContainer";
import SearchField from "../components/inputs/SearchField";
import { ActionButton } from "../components/buttons/ActionButton";
import { apiFetch } from "../utils/api";
import { formatApiError } from "../utils/apiError";
import {
  highlightMatch,
  matchesQuery,
  normalizeQuery,
} from "../utils/highlightMatch";

const K = "tools.toDo.";

type TodoItem = {
  id: number;
  text: string;
  completed: boolean;
  /** Optional note on a completed item. */
  note?: string;
};

const NOTE_MAX_LENGTH = 500;
type TodoCategory = { id: number; name: string; items: TodoItem[] };

const HIDE_COMPLETED_KEY = "torensa_todo_hide_completed";

function loadHiddenCompleted(): Record<number, boolean> {
  try {
    return JSON.parse(localStorage.getItem(HIDE_COMPLETED_KEY) ?? "{}");
  } catch {
    return {};
  }
}

export default function ToDo() {
  const { t } = useTranslation();
  const [categories, setCategories] = useState<TodoCategory[]>([]);
  const [categoryName, setCategoryName] = useState("");
  const [itemDrafts, setItemDrafts] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  // Categories start collapsed; this holds the ones the user opened.
  const [expandedCategories, setExpandedCategories] = useState<
    Record<number, boolean>
  >({});
  // Categories whose completed items are hidden (remembered in this browser).
  const [hideCompleted, setHideCompleted] =
    useState<Record<number, boolean>>(loadHiddenCompleted);
  const [search, setSearch] = useState("");
  const query = normalizeQuery(search);
  const searching = query.length > 0;

  useEffect(() => {
    try {
      localStorage.setItem(HIDE_COMPLETED_KEY, JSON.stringify(hideCompleted));
    } catch {
      /* ignore */
    }
  }, [hideCompleted]);

  useEffect(() => {
    let cancelled = false;
    apiFetch("/api/todo/categories/")
      .then(async (response) => {
        if (!response.ok) {
          const data = await response.json().catch(() => null);
          throw new Error(
            formatApiError(
              data,
              i18n.t(K + "errLoad", { status: response.status }),
            ),
          );
        }
        const data = await response.json();
        if (!cancelled) setCategories(data);
      })
      .catch((reason: Error) => {
        if (!cancelled) setError(reason.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const addCategory = async () => {
    const name = categoryName.trim();
    if (!name) return;
    try {
      const response = await apiFetch("/api/todo/categories/", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      if (!response.ok) {
        const data = await response.json().catch(() => null);
        setError(
          formatApiError(
            data,
            t(K + "errCategory", { status: response.status }),
          ),
        );
        return;
      }
      const category = await response.json();
      setCategories((current) => [...current, category]);
      // Open a new category so items can be added to it straight away.
      setExpandedCategories((current) => ({ ...current, [category.id]: true }));
      setCategoryName("");
    } catch {
      setError(t(K + "errServer"));
    }
  };

  const addItem = async (categoryId: number) => {
    const text = (itemDrafts[categoryId] || "").trim();
    if (!text) return;
    try {
      const response = await apiFetch(
        `/api/todo/categories/${categoryId}/items/`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text }),
        },
      );
      if (!response.ok) {
        const data = await response.json().catch(() => null);
        setError(
          formatApiError(data, t(K + "errAdd", { status: response.status })),
        );
        return;
      }
      const item = await response.json();
      setCategories((current) =>
        current.map((category) =>
          category.id === categoryId
            ? { ...category, items: [...category.items, item] }
            : category,
        ),
      );
      setItemDrafts((current) => ({ ...current, [categoryId]: "" }));
    } catch {
      setError(t(K + "errServer"));
    }
  };

  // Item whose note is being edited, and the draft text.
  const [noteEditing, setNoteEditing] = useState<number | null>(null);
  const [noteDraft, setNoteDraft] = useState("");

  const setItemNote = (categoryId: number, itemId: number, note: string) => {
    setCategories((current) =>
      current.map((category) =>
        category.id === categoryId
          ? {
              ...category,
              items: category.items.map((item) =>
                item.id === itemId ? { ...item, note } : item,
              ),
            }
          : category,
      ),
    );
  };

  const startNote = (item: TodoItem) => {
    setNoteEditing(item.id);
    setNoteDraft(item.note ?? "");
  };

  const saveNote = async (categoryId: number, item: TodoItem) => {
    const note = noteDraft.trim();
    const previous = item.note ?? "";
    setNoteEditing(null);
    if (note === previous) return;
    setItemNote(categoryId, item.id, note);
    try {
      const response = await apiFetch(`/api/todo/items/${item.id}/`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ note }),
      });
      if (!response.ok) {
        const data = await response.json().catch(() => null);
        setItemNote(categoryId, item.id, previous);
        setError(
          formatApiError(data, t(K + "errNote", { status: response.status })),
        );
      }
    } catch {
      setItemNote(categoryId, item.id, previous);
      setError(t(K + "errServer"));
    }
  };

  const toggleItem = async (categoryId: number, itemId: number) => {
    const category = categories.find((entry) => entry.id === categoryId);
    const item = category?.items.find((entry) => entry.id === itemId);
    if (!item) return;
    const completed = !item.completed;
    setCategories((current) =>
      current.map((category) =>
        category.id === categoryId
          ? {
              ...category,
              items: category.items.map((item) =>
                item.id === itemId ? { ...item, completed } : item,
              ),
            }
          : category,
      ),
    );
    const response = await apiFetch(`/api/todo/items/${itemId}/`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ completed }),
    });
    if (!response.ok) {
      setCategories((current) =>
        current.map((entry) =>
          entry.id === categoryId
            ? {
                ...entry,
                items: entry.items.map((entryItem) =>
                  entryItem.id === itemId
                    ? { ...entryItem, completed: item.completed }
                    : entryItem,
                ),
              }
            : entry,
        ),
      );
      setError(t(K + "errUpdate"));
    }
  };

  const removeItem = async (categoryId: number, itemId: number) => {
    const response = await apiFetch(`/api/todo/items/${itemId}/`, {
      method: "DELETE",
    });
    if (!response.ok) {
      setError(t(K + "errRemove"));
      return;
    }
    setCategories((current) =>
      current.map((category) =>
        category.id === categoryId
          ? {
              ...category,
              items: category.items.filter((item) => item.id !== itemId),
            }
          : category,
      ),
    );
  };

  const removeCategory = async (categoryId: number) => {
    const response = await apiFetch(`/api/todo/categories/${categoryId}/`, {
      method: "DELETE",
    });
    if (!response.ok) {
      setError(t(K + "errRemoveCat"));
      return;
    }
    setCategories((current) =>
      current.filter((category) => category.id !== categoryId),
    );
    setExpandedCategories((current) => {
      const next = { ...current };
      delete next[categoryId];
      return next;
    });
  };

  const toggleHideCompleted = (categoryId: number) => {
    setHideCompleted((current) => {
      const next = { ...current };
      if (next[categoryId]) delete next[categoryId];
      else next[categoryId] = true;
      return next;
    });
  };

  const toggleCategory = (categoryId: number) => {
    setExpandedCategories((current) => ({
      ...current,
      [categoryId]: !current[categoryId],
    }));
  };

  // While searching, keep only categories whose name or items match.
  const visibleCategories = categories
    .map((category) => ({
      category,
      nameMatches: searching && matchesQuery(category.name, query),
      matchingItems: searching
        ? category.items.filter(
            (item) =>
              matchesQuery(item.text, query) ||
              (item.completed && matchesQuery(item.note ?? "", query)),
          )
        : category.items,
    }))
    .filter(
      ({ nameMatches, matchingItems }) =>
        !searching || nameMatches || matchingItems.length > 0,
    );

  return (
    <PageContainer maxWidth={900}>
      <Stack spacing={3}>
        {loading && <CircularProgress sx={{ alignSelf: "center" }} />}
        {error && <Typography color="error">{error}</Typography>}
        <Box
          sx={{
            p: { xs: 2, sm: 2.5 },
            borderRadius: 2,
            border: "1px solid rgba(14,165,166,0.35)",
            background:
              "linear-gradient(140deg, rgba(14,165,166,0.18), rgba(15,23,42,0.12))",
          }}
        >
          <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5}>
            <TextField
              label={t(K + "newCat")}
              placeholder={t(K + "newCatPh")}
              value={categoryName}
              onChange={(event) => setCategoryName(event.target.value)}
              onKeyDown={(event) => event.key === "Enter" && addCategory()}
              size="small"
              sx={{ flex: 1 }}
            />
            <ActionButton
              onClick={addCategory}
              startIcon={<FolderOpenOutlinedIcon />}
            >
              {t(K + "createCat")}
            </ActionButton>
          </Stack>
        </Box>

        {categories.length > 0 && (
          <SearchField
            value={search}
            onChange={setSearch}
            placeholder={t(K + "search")}
          />
        )}

        {searching && visibleCategories.length === 0 && (
          <Typography color="text.secondary" sx={{ textAlign: "center", py: 3 }}>
            {t(K + "noMatch", { search: search.trim() })}
          </Typography>
        )}

        {categories.length === 0 ? (
          <Box sx={{ textAlign: "center", py: 7, opacity: 0.65 }}>
            <ListAltOutlinedIcon
              sx={{ fontSize: 48, mb: 1, color: "primary.main" }}
            />
            <Typography variant="h6">{t(K + "emptyTitle")}</Typography>
            <Typography variant="body2" color="text.secondary">
              {t(K + "emptyBody")}
            </Typography>
          </Box>
        ) : (
          <Stack spacing={2}>
            {visibleCategories.map(({ category, nameMatches, matchingItems }) => {
              const completed = category.items.filter(
                (item) => item.completed,
              ).length;
              // Search results are always shown, even in collapsed categories
              // and including hidden completed items.
              const isExpanded = searching || Boolean(expandedCategories[category.id]);
              const hidingCompleted = Boolean(hideCompleted[category.id]);
              const visibleItems = searching
                ? nameMatches
                  ? category.items
                  : matchingItems
                : hidingCompleted
                  ? category.items.filter((item) => !item.completed)
                  : category.items;
              return (
                <Box
                  key={category.id}
                  sx={{
                    border: "1px solid rgba(148,163,184,0.25)",
                    borderRadius: 2,
                    overflow: "hidden",
                    backgroundColor: "rgba(2,6,23,0.2)",
                  }}
                >
                  <Stack
                    direction="row"
                    alignItems="center"
                    spacing={1}
                    onClick={() => toggleCategory(category.id)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        toggleCategory(category.id);
                      }
                    }}
                    role="button"
                    tabIndex={0}
                    aria-expanded={isExpanded}
                    sx={{
                      px: 2,
                      py: 1.25,
                      borderBottom: "1px solid rgba(148,163,184,0.2)",
                      cursor: "pointer",
                      userSelect: "none",
                    }}
                  >
                    <FolderOpenOutlinedIcon color="primary" fontSize="small" />
                    <Typography fontWeight={700} sx={{ flex: 1 }}>
                      {highlightMatch(category.name, query)}
                    </Typography>
                    <Typography variant="caption" color="text.secondary">
                      {completed}/{category.items.length}
                    </Typography>
                    <Tooltip
                      title={
                        hidingCompleted
                          ? t(K + "showDone")
                          : t(K + "hideDone")
                      }
                    >
                      <IconButton
                        size="small"
                        onClick={(event) => {
                          event.stopPropagation();
                          toggleHideCompleted(category.id);
                        }}
                        aria-pressed={hidingCompleted}
                        aria-label={hidingCompleted ? t(K + "showDoneIn", { name: category.name }) : t(K + "hideDoneIn", { name: category.name })}
                      >
                        {hidingCompleted ? (
                          <VisibilityOffOutlinedIcon fontSize="small" />
                        ) : (
                          <VisibilityOutlinedIcon fontSize="small" />
                        )}
                      </IconButton>
                    </Tooltip>
                    <Tooltip title={t(K + "removeCat")}>
                      <IconButton
                        size="small"
                        onClick={(event) => {
                          event.stopPropagation();
                          void removeCategory(category.id);
                        }}
                        aria-label={t(K + "removeCatAria", { name: category.name })}
                      >
                        <DeleteOutlineIcon fontSize="small" />
                      </IconButton>
                    </Tooltip>
                    <ExpandMoreIcon
                      sx={{
                        transform: isExpanded
                          ? "rotate(180deg)"
                          : "rotate(0deg)",
                        transition: "transform 180ms ease",
                      }}
                    />
                  </Stack>
                  <Collapse in={isExpanded} timeout="auto" unmountOnExit>
                    {visibleItems.map((item) => {
                      // Notes belong to completed items; an unchecked item
                      // keeps its note but does not show it.
                      const note = item.completed ? (item.note ?? "") : "";
                      const editingNote =
                        item.completed && noteEditing === item.id;
                      return (
                      <Box
                        key={item.id}
                        sx={{
                          px: 1.5,
                          py: 0.5,
                          "&:nth-of-type(odd)": {
                            backgroundColor: "rgba(148,163,184,0.05)",
                          },
                        }}
                      >
                      <Stack direction="row" alignItems="center" spacing={1}>
                        <Checkbox
                          checked={item.completed}
                          onChange={() => void toggleItem(category.id, item.id)}
                          sx={{ p: 0.5 }}
                        />
                        <Typography
                          sx={{
                            flex: 1,
                            textDecoration: item.completed
                              ? "line-through"
                              : "none",
                            opacity: item.completed ? 0.55 : 1,
                          }}
                        >
                          {highlightMatch(item.text, query)}
                        </Typography>
                        {item.completed && (
                          <Tooltip
                            title={note ? t(K + "editNote") : t(K + "addNote")}
                          >
                            <IconButton
                              size="small"
                              color={note ? "primary" : "default"}
                              onClick={() =>
                                editingNote
                                  ? setNoteEditing(null)
                                  : startNote(item)
                              }
                              aria-label={t(K + "noteFor", { text: item.text })}
                            >
                              <EditNoteOutlinedIcon fontSize="small" />
                            </IconButton>
                          </Tooltip>
                        )}
                        <Tooltip title={t(K + "removeItem")}>
                          <IconButton
                            size="small"
                            onClick={() =>
                              void removeItem(category.id, item.id)
                            }
                            aria-label={t(K + "removeItemAria", { text: item.text })}
                          >
                            <DeleteOutlineIcon fontSize="small" />
                          </IconButton>
                        </Tooltip>
                      </Stack>
                      {editingNote ? (
                        <TextField
                          autoFocus
                          fullWidth
                          multiline
                          maxRows={4}
                          size="small"
                          placeholder={t(K + "addNote")}
                          value={noteDraft}
                          onChange={(event) =>
                            setNoteDraft(
                              event.target.value.slice(0, NOTE_MAX_LENGTH),
                            )
                          }
                          onBlur={() => void saveNote(category.id, item)}
                          onKeyDown={(event) => {
                            if (event.key === "Enter" && !event.shiftKey) {
                              event.preventDefault();
                              (event.target as HTMLElement).blur();
                            } else if (event.key === "Escape") {
                              setNoteDraft(item.note ?? "");
                              setNoteEditing(null);
                            }
                          }}
                          inputProps={{ "aria-label": t(K + "noteFor", { text: item.text }) }}
                          sx={{ mt: 0.5, mb: 0.5, pl: 4.5 }}
                        />
                      ) : (
                        note && (
                          <Typography
                            variant="body2"
                            color="text.secondary"
                            onClick={() => startNote(item)}
                            sx={{
                              pl: 5,
                              pb: 0.5,
                              cursor: "pointer",
                              whiteSpace: "pre-wrap",
                              wordBreak: "break-word",
                            }}
                          >
                            {highlightMatch(note, query)}
                          </Typography>
                        )
                      )}
                      </Box>
                      );
                    })}
                    {!searching && hidingCompleted && completed > 0 && (
                      <Stack
                        direction="row"
                        alignItems="center"
                        spacing={1}
                        sx={{ px: 2, pt: 1 }}
                      >
                        <Typography variant="caption" color="text.secondary">
                          {t(K + "hiddenDone", { n: completed })}
                        </Typography>
                        <Button
                          size="small"
                          onClick={() => toggleHideCompleted(category.id)}
                          sx={{ textTransform: "none", minWidth: 0 }}
                        >
                          {t(K + "show")}
                        </Button>
                      </Stack>
                    )}
                    <Stack direction="row" spacing={1} sx={{ p: 1.5 }}>
                      <TextField
                        label={t(K + "addItem")}
                        value={itemDrafts[category.id] || ""}
                        onChange={(event) =>
                          setItemDrafts((current) => ({
                            ...current,
                            [category.id]: event.target.value,
                          }))
                        }
                        onKeyDown={(event) =>
                          event.key === "Enter" && void addItem(category.id)
                        }
                        size="small"
                        fullWidth
                      />
                      <IconButton
                        color="primary"
                        onClick={() => void addItem(category.id)}
                        aria-label={t(K + "addItemTo", { name: category.name })}
                      >
                        <AddIcon />
                      </IconButton>
                    </Stack>
                  </Collapse>
                </Box>
              );
            })}
          </Stack>
        )}
      </Stack>
    </PageContainer>
  );
}
