// IndexedDB persistence for the VibeVox Chat tab.
//
// Keeps a separate database (`vibevox-chat`) from `voxscript-local` so chat
// history and persistent persona/notes can evolve without bumping the track
// store schema version.
//
// Everything runs 100% locally in the browser (works offline, on Vercel, and
// inside the Electron desktop wrapper).

const DB_NAME = "vibevox-chat";
const DB_VERSION = 1;
const STORES = ["threads", "notes"] as const;
type Store = (typeof STORES)[number];

export type StoredChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: number;
};

export type ChatThread = {
  id: string;
  title: string;
  messages: StoredChatMessage[];
  createdAt: number;
  updatedAt: number;
};

export type MemoryNote = {
  id: string;
  title: string;
  content: string;
  /** When enabled, this note is auto-injected into every chat system prompt. */
  enabled: boolean;
  createdAt: number;
  updatedAt: number;
};

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (typeof indexedDB === "undefined") {
    return Promise.reject(new Error("IndexedDB unavailable"));
  }
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("threads")) {
        const s = db.createObjectStore("threads", { keyPath: "id" });
        s.createIndex("updatedAt", "updatedAt");
      }
      if (!db.objectStoreNames.contains("notes")) {
        const s = db.createObjectStore("notes", { keyPath: "id" });
        s.createIndex("updatedAt", "updatedAt");
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onclose = () => { dbPromise = null; };
      db.onversionchange = () => { db.close(); dbPromise = null; };
      resolve(db);
    };
    req.onerror = () => {
      dbPromise = null;
      reject(req.error);
    };
  });
  return dbPromise;
}

const RETRIABLE = new Set(["InvalidStateError", "AbortError", "QuotaExceededError", "UnknownError"]);

async function tx<T>(name: Store, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => Promise<T> | T): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= 2; attempt++) {
    try {
      const db = await openDb();
      return await new Promise<T>((resolve, reject) => {
        const t = db.transaction(name, mode);
        t.onerror = () => reject(t.error);
        t.onabort = () => reject(t.error);
        const store = t.objectStore(name);
        Promise.resolve(fn(store)).then(
          (v) => resolve(v),
          (e) => {
            try { t.abort(); } catch { /* ignore */ }
            reject(e);
          },
        );
      });
    } catch (err) {
      lastError = err;
      const errName = (err as DOMException)?.name;
      const msg = String((err as Error)?.message || err);
      const retry = (errName && RETRIABLE.has(errName)) || msg.includes("connection is closing");
      if (!retry || attempt >= 2) break;
      dbPromise = null;
      await new Promise((r) => setTimeout(r, 100 * (attempt + 1)));
    }
  }
  throw lastError;
}

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((res, rej) => {
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}

function makeId(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

// ---------- Threads ----------

export function createEmptyThread(title = "New chat"): ChatThread {
  const now = Date.now();
  return { id: makeId("chat"), title, messages: [], createdAt: now, updatedAt: now };
}

export async function listThreads(): Promise<ChatThread[]> {
  try {
    const all = await tx<ChatThread[]>("threads", "readonly", (s) =>
      req(s.getAll() as IDBRequest<ChatThread[]>),
    );
    return all.sort((a, b) => b.updatedAt - a.updatedAt);
  } catch {
    return [];
  }
}

export async function saveThread(thread: ChatThread): Promise<ChatThread> {
  const updated: ChatThread = { ...thread, updatedAt: Date.now() };
  await tx("threads", "readwrite", (s) => req(s.put(updated)));
  return updated;
}

export async function deleteThread(id: string): Promise<void> {
  await tx("threads", "readwrite", (s) => req(s.delete(id)));
}

export function deriveThreadTitle(firstUserMessage: string): string {
  const cleaned = firstUserMessage.replace(/\s+/g, " ").trim();
  if (!cleaned) return "New chat";
  return cleaned.length > 42 ? `${cleaned.slice(0, 41).trimEnd()}…` : cleaned;
}

// ---------- Persistent Memory & Notes ----------

export async function listNotes(): Promise<MemoryNote[]> {
  try {
    const all = await tx<MemoryNote[]>("notes", "readonly", (s) =>
      req(s.getAll() as IDBRequest<MemoryNote[]>),
    );
    return all.sort((a, b) => b.updatedAt - a.updatedAt);
  } catch {
    return [];
  }
}

export async function saveNote(
  note: Omit<MemoryNote, "id" | "createdAt" | "updatedAt"> & { id?: string; createdAt?: number },
): Promise<MemoryNote> {
  const now = Date.now();
  const saved: MemoryNote = {
    id: note.id ?? makeId("note"),
    title: note.title.trim() || "Untitled note",
    content: note.content.trim(),
    enabled: note.enabled,
    createdAt: note.createdAt ?? now,
    updatedAt: now,
  };
  await tx("notes", "readwrite", (s) => req(s.put(saved)));
  return saved;
}

export async function deleteNote(id: string): Promise<void> {
  await tx("notes", "readwrite", (s) => req(s.delete(id)));
}

// ---------- System prompt assembly ----------

const BASE_SYSTEM_PROMPT =
  "You are a sharp, collaborative songwriting and lyricism partner inside VibeVox. " +
  "Help the artist brainstorm themes, refine cadence and rhyme schemes, critique bars honestly, " +
  "and respect their voice without rewriting everything into generic clichés. " +
  "Keep replies focused, concrete, and formatted cleanly for a songwriter.";

export type ChatContextBundle = {
  notes: MemoryNote[];
  scribbleDraft?: string;
  track?: { title: string; lyrics?: string; bpm?: number } | null;
  journalEntries?: { mood: string; content: string; tags?: string[] }[];
};

export function buildChatSystemPrompt(notes: MemoryNote[], extra?: Omit<ChatContextBundle, "notes">): string {
  const parts: string[] = [BASE_SYSTEM_PROMPT];

  const active = notes.filter((n) => n.enabled && n.content.trim().length > 0);
  if (active.length > 0) {
    const formatted = active
      .map((n) => `- ${n.title}: ${n.content.trim()}`)
      .join("\n");
    parts.push(`Persistent Artist Memory & Notes (always keep in mind without making the user repeat them):\n${formatted}`);
  }

  if (extra?.scribbleDraft?.trim()) {
    parts.push(`Current VibeLyrics Draft:\n${extra.scribbleDraft.trim()}`);
  }

  if (extra?.track) {
    const header = extra.track.bpm
      ? `Attached Track: "${extra.track.title}" (${extra.track.bpm} BPM)`
      : `Attached Track: "${extra.track.title}"`;
    parts.push(extra.track.lyrics?.trim() ? `${header}\n${extra.track.lyrics.trim()}` : header);
  }

  if (extra?.journalEntries && extra.journalEntries.length > 0) {
    const jLines = extra.journalEntries
      .slice(0, 5)
      .map((e) => `- [${e.mood}]${e.tags?.length ? ` (${e.tags.join(", ")})` : ""}: ${e.content.trim().slice(0, 320)}`)
      .join("\n");
    parts.push(`Recent Writer's Headspace (Journal):\n${jLines}`);
  }

  return parts.join("\n\n");
}

/**
 * Formats a clean Markdown context pack suitable for pasting into web Gemini
 * or ChatGPT (or injecting via Electron's 1-click Copy Context button).
 */
export function buildContextPackText(bundle: ChatContextBundle): string {
  const sections: string[] = ["# VibeVox Studio Context"];
  const active = bundle.notes.filter((n) => n.enabled && n.content.trim().length > 0);

  if (active.length > 0) {
    sections.push(
      "## Artist Memory & Rules\n" +
        active.map((n) => `- **${n.title}:** ${n.content.trim()}`).join("\n"),
    );
  }
  if (bundle.scribbleDraft?.trim()) {
    sections.push(`## Active VibeLyrics Draft\n${bundle.scribbleDraft.trim()}`);
  }
  if (bundle.track?.lyrics?.trim()) {
    sections.push(`## Track: ${bundle.track.title}\n${bundle.track.lyrics.trim()}`);
  }
  if (bundle.journalEntries && bundle.journalEntries.length > 0) {
    sections.push(
      "## Recent Headspace Notes\n" +
        bundle.journalEntries
          .slice(0, 5)
          .map((e) => `- [${e.mood}] ${e.content.trim().slice(0, 280)}`)
          .join("\n"),
    );
  }
  return sections.join("\n\n");
}
