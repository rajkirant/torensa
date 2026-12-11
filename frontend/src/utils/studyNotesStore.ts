// Storage for the Study Notes tool.
//
// Signed-out visitors keep their groups and notes in this browser
// (localStorage). Signed-in users keep them in their Torensa account through
// /api/study-notes/, so they follow them between devices. Both stores offer
// the same operations and the same limits, so the page doesn't care which
// one it talks to.

import { apiFetch } from "./api";
import { formatApiError } from "./apiError";

export type StudyNote = {
  id: string;
  title: string;
  body: string;
  /** Starred: listed under Favourites. */
  favourite: boolean;
  updatedAt: string;
};

export type StudyGroup = {
  id: string;
  name: string;
  notes: StudyNote[];
};

export type NotePatch = { title?: string; body?: string; groupId?: string; favourite?: boolean };

export interface StudyNotesStore {
  kind: "browser" | "account";
  load(): Promise<StudyGroup[]>;
  addGroup(name: string): Promise<StudyGroup>;
  renameGroup(groupId: string, name: string): Promise<StudyGroup>;
  deleteGroup(groupId: string): Promise<void>;
  addNote(groupId: string, title: string, body: string): Promise<StudyNote>;
  updateNote(noteId: string, patch: NotePatch): Promise<StudyNote>;
  deleteNote(noteId: string): Promise<void>;
}

export const LIMITS = { groupName: 100, title: 200, body: 20000 };

export class StudyNotesError extends Error {}

/* ---------- shared validation (mirrors the API) ---------- */

function cleanGroupName(value: string) {
  const name = value.split(/\s+/).filter(Boolean).join(" ");
  if (!name) throw new StudyNotesError("Enter a group name.");
  if (name.length > LIMITS.groupName) {
    throw new StudyNotesError(`Group name must be at most ${LIMITS.groupName} characters.`);
  }
  return name;
}

function cleanTitle(value: string) {
  const title = value.trim();
  if (!title) throw new StudyNotesError("Enter a topic.");
  if (title.length > LIMITS.title) {
    throw new StudyNotesError(`Topic must be at most ${LIMITS.title} characters.`);
  }
  return title;
}

function cleanBody(value: string) {
  const body = value.replace(/^\n+/, "").replace(/\s+$/, "");
  if (body.length > LIMITS.body) {
    throw new StudyNotesError(`Explanation must be at most ${LIMITS.body} characters.`);
  }
  return body;
}

/* ---------- browser store ---------- */

export const BROWSER_STORAGE_KEY = "torensa_study_notes_v1";

type BrowserData = { version: 1; groups: StudyGroup[] };

function newId() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function readBrowserGroups(): StudyGroup[] {
  try {
    const raw = localStorage.getItem(BROWSER_STORAGE_KEY);
    if (!raw) return [];
    const data = JSON.parse(raw) as Partial<BrowserData>;
    if (!Array.isArray(data.groups)) return [];
    return data.groups
      .filter((g) => g && typeof g.id === "string" && typeof g.name === "string")
      .map((g) => ({
        id: g.id,
        name: g.name,
        notes: (Array.isArray(g.notes) ? g.notes : [])
          .filter((n) => n && typeof n.id === "string" && typeof n.title === "string")
          .map((n) => ({
            id: n.id,
            title: n.title,
            body: typeof n.body === "string" ? n.body : "",
            favourite: n.favourite === true,
            updatedAt: typeof n.updatedAt === "string" ? n.updatedAt : new Date().toISOString(),
          })),
      }));
  } catch {
    return [];
  }
}

function writeBrowserGroups(groups: StudyGroup[]) {
  try {
    localStorage.setItem(BROWSER_STORAGE_KEY, JSON.stringify({ version: 1, groups }));
  } catch {
    throw new StudyNotesError(
      "Your browser didn't let us save. Its storage may be full or turned off.",
    );
  }
}

export function clearBrowserGroups() {
  try {
    localStorage.removeItem(BROWSER_STORAGE_KEY);
  } catch {
    /* ignore */
  }
}

export function countNotes(groups: StudyGroup[]) {
  return groups.reduce((total, group) => total + group.notes.length, 0);
}

export const browserStore: StudyNotesStore = {
  kind: "browser",
  async load() {
    return readBrowserGroups();
  },
  async addGroup(rawName) {
    const name = cleanGroupName(rawName);
    const groups = readBrowserGroups();
    if (groups.some((g) => g.name.toLocaleLowerCase() === name.toLocaleLowerCase())) {
      throw new StudyNotesError("You already have a group with this name.");
    }
    const group: StudyGroup = { id: newId(), name, notes: [] };
    writeBrowserGroups([...groups, group]);
    return group;
  },
  async renameGroup(groupId, rawName) {
    const name = cleanGroupName(rawName);
    const groups = readBrowserGroups();
    const group = groups.find((g) => g.id === groupId);
    if (!group) throw new StudyNotesError("Group not found.");
    if (
      groups.some(
        (g) => g.id !== groupId && g.name.toLocaleLowerCase() === name.toLocaleLowerCase(),
      )
    ) {
      throw new StudyNotesError("You already have a group with this name.");
    }
    group.name = name;
    writeBrowserGroups(groups);
    return group;
  },
  async deleteGroup(groupId) {
    writeBrowserGroups(readBrowserGroups().filter((g) => g.id !== groupId));
  },
  async addNote(groupId, rawTitle, rawBody) {
    const title = cleanTitle(rawTitle);
    const body = cleanBody(rawBody);
    const groups = readBrowserGroups();
    const group = groups.find((g) => g.id === groupId);
    if (!group) throw new StudyNotesError("Group not found.");
    const note: StudyNote = { id: newId(), title, body, favourite: false, updatedAt: new Date().toISOString() };
    group.notes.push(note);
    writeBrowserGroups(groups);
    return note;
  },
  async updateNote(noteId, patch) {
    const groups = readBrowserGroups();
    const from = groups.find((g) => g.notes.some((n) => n.id === noteId));
    const note = from?.notes.find((n) => n.id === noteId);
    if (!from || !note) throw new StudyNotesError("Topic not found.");
    if (patch.favourite !== undefined) note.favourite = patch.favourite;
    if (patch.title !== undefined) note.title = cleanTitle(patch.title);
    if (patch.body !== undefined) note.body = cleanBody(patch.body);
    // Starring a topic is not an edit.
    if (patch.title !== undefined || patch.body !== undefined || patch.groupId !== undefined) {
      note.updatedAt = new Date().toISOString();
    }
    if (patch.groupId !== undefined && patch.groupId !== from.id) {
      const to = groups.find((g) => g.id === patch.groupId);
      if (!to) throw new StudyNotesError("Group not found.");
      from.notes = from.notes.filter((n) => n.id !== noteId);
      to.notes.push(note);
    }
    writeBrowserGroups(groups);
    return note;
  },
  async deleteNote(noteId) {
    const groups = readBrowserGroups();
    for (const group of groups) {
      group.notes = group.notes.filter((n) => n.id !== noteId);
    }
    writeBrowserGroups(groups);
  },
};

/* ---------- account store ---------- */

type ApiNote = { id: number; title: string; body: string; favourite?: boolean; updatedAt: string };
type ApiGroup = { id: number; name: string; notes: ApiNote[] };

const toNote = (n: ApiNote): StudyNote => ({
  id: String(n.id),
  title: n.title,
  body: n.body,
  favourite: n.favourite === true,
  updatedAt: n.updatedAt,
});

const toGroup = (g: ApiGroup): StudyGroup => ({
  id: String(g.id),
  name: g.name,
  notes: g.notes.map(toNote),
});

async function call<T>(url: string, fallback: string, method = "GET", body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await apiFetch(url, {
      method,
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new StudyNotesError("Couldn't reach Torensa. Check your connection and try again.");
  }
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new StudyNotesError(formatApiError(data, `${fallback} (${response.status}).`));
  }
  return (await response.json()) as T;
}

export const accountStore: StudyNotesStore = {
  kind: "account",
  async load() {
    const groups = await call<ApiGroup[]>("/api/study-notes/groups/", "Couldn't load your notes");
    return groups.map(toGroup);
  },
  async addGroup(name) {
    cleanGroupName(name);
    return toGroup(
      await call<ApiGroup>("/api/study-notes/groups/", "Couldn't add the group", "POST", { name }),
    );
  },
  async renameGroup(groupId, name) {
    cleanGroupName(name);
    return toGroup(
      await call<ApiGroup>(`/api/study-notes/groups/${groupId}/`, "Couldn't rename the group", "PATCH", { name }),
    );
  },
  async deleteGroup(groupId) {
    await call(`/api/study-notes/groups/${groupId}/`, "Couldn't delete the group", "DELETE");
  },
  async addNote(groupId, title, body) {
    cleanTitle(title);
    cleanBody(body);
    return toNote(
      await call<ApiNote>(`/api/study-notes/groups/${groupId}/notes/`, "Couldn't add the topic", "POST", {
        title,
        body,
      }),
    );
  },
  async updateNote(noteId, patch) {
    if (patch.title !== undefined) cleanTitle(patch.title);
    if (patch.body !== undefined) cleanBody(patch.body);
    const payload: Record<string, unknown> = { ...patch };
    if (patch.groupId !== undefined) payload.groupId = Number(patch.groupId);
    return toNote(
      await call<ApiNote>(`/api/study-notes/notes/${noteId}/`, "Couldn't save the topic", "PATCH", payload),
    );
  },
  async deleteNote(noteId) {
    await call(`/api/study-notes/notes/${noteId}/`, "Couldn't delete the topic", "DELETE");
  },
};

/** Copies browser notes into the account. Returns the account's groups. */
export async function importBrowserNotes(groups: StudyGroup[]) {
  const result = await call<{ addedGroups: number; addedNotes: number; groups: ApiGroup[] }>(
    "/api/study-notes/import/",
    "Couldn't copy your notes to your account",
    "POST",
    {
      groups: groups.map((g) => ({
        name: g.name,
        notes: g.notes.map((n) => ({ title: n.title, body: n.body, favourite: n.favourite })),
      })),
    },
  );
  return {
    addedGroups: result.addedGroups,
    addedNotes: result.addedNotes,
    groups: result.groups.map(toGroup),
  };
}
