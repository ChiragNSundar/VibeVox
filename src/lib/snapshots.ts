// Version snapshots & undo history stored locally in localStorage.
// Scoped per document key (e.g. "scribble:draft", "track:<id>").

export type SnapshotEntry = {
  id: string;
  docKey: string;
  label: string;
  content: string;
  createdAt: number;
  lineCount: number;
  wordCount: number;
  auto?: boolean;
};

export type DiffLine = {
  kind: "same" | "add" | "remove";
  text: string;
  oldLineNo?: number;
  newLineNo?: number;
};

const STORAGE_KEY = "vibevox:snapshots:v1";
const MAX_PER_DOC = 30;
const MAX_CONTENT_BYTES = 120_000;

function countWords(text: string): number {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
}

function countLines(text: string): number {
  if (!text.trim()) return 0;
  return text.split(/\r?\n/).filter((l) => l.trim().length > 0).length;
}

function makeId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `snap-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function loadAllSnapshots(): SnapshotEntry[] {
  if (typeof localStorage === "undefined") return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SnapshotEntry[]) : [];
  } catch {
    return [];
  }
}

export function saveAllSnapshots(entries: SnapshotEntry[]): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
  } catch {
    // Gracefully prune oldest auto snapshots if storage quota is tight.
    const trimmed = entries.filter((e) => !e.auto).slice(0, 40);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed));
    } catch {
      // Ignore quota exhaustion.
    }
  }
}

export function listSnapshots(docKey: string): SnapshotEntry[] {
  return loadAllSnapshots()
    .filter((s) => s.docKey === docKey)
    .sort((a, b) => b.createdAt - a.createdAt);
}

/**
 * Save a snapshot for `docKey`. Deduplicates consecutive identical content
 * so auto-checkpoints never spam the history timeline.
 */
export function saveSnapshot(
  docKey: string,
  content: string,
  opts: { label?: string; auto?: boolean } = {},
): SnapshotEntry | null {
  if (!content.trim()) return null;
  const clamped = content.slice(0, MAX_CONTENT_BYTES);
  const all = loadAllSnapshots();
  const docSnaps = all
    .filter((s) => s.docKey === docKey)
    .sort((a, b) => b.createdAt - a.createdAt);

  if (docSnaps[0] && docSnaps[0].content === clamped) {
    return docSnaps[0];
  }

  const entry: SnapshotEntry = {
    id: makeId(),
    docKey,
    label: (opts.label || (opts.auto ? "Auto checkpoint" : "Manual checkpoint")).trim().slice(0, 80),
    content: clamped,
    createdAt: Date.now(),
    lineCount: countLines(clamped),
    wordCount: countWords(clamped),
    auto: Boolean(opts.auto),
  };

  const keptDoc = [entry, ...docSnaps].slice(0, MAX_PER_DOC);
  const others = all.filter((s) => s.docKey !== docKey);
  saveAllSnapshots([...keptDoc, ...others]);
  return entry;
}

export function deleteSnapshot(id: string): void {
  const next = loadAllSnapshots().filter((s) => s.id !== id);
  saveAllSnapshots(next);
}

export function clearSnapshots(docKey?: string): void {
  if (!docKey) {
    saveAllSnapshots([]);
    return;
  }
  saveAllSnapshots(loadAllSnapshots().filter((s) => s.docKey !== docKey));
}

/**
 * Compute a clean line-level diff between `oldText` (snapshot) and `newText` (current).
 * Uses LCS for typical lyric lengths and falls back to simple positional comparison
 * for very large documents to stay instant.
 */
export function computeLineDiff(oldText: string, newText: string): DiffLine[] {
  const a = oldText.length ? oldText.split(/\r?\n/) : [];
  const b = newText.length ? newText.split(/\r?\n/) : [];
  const n = a.length;
  const m = b.length;

  if (n * m > 40_000) {
    const out: DiffLine[] = [];
    const maxLen = Math.max(n, m);
    for (let i = 0; i < maxLen; i++) {
      if (i < n && i < m && a[i] === b[i]) {
        out.push({ kind: "same", text: a[i], oldLineNo: i + 1, newLineNo: i + 1 });
      } else {
        if (i < n) out.push({ kind: "remove", text: a[i], oldLineNo: i + 1 });
        if (i < m) out.push({ kind: "add", text: b[i], newLineNo: i + 1 });
      }
    }
    return out;
  }

  const dp: Uint16Array[] = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      if (a[i] === b[j]) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1];
      }
    }
  }

  const result: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      result.push({ kind: "same", text: a[i], oldLineNo: i + 1, newLineNo: j + 1 });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      result.push({ kind: "remove", text: a[i], oldLineNo: i + 1 });
      i++;
    } else {
      result.push({ kind: "add", text: b[j], newLineNo: j + 1 });
      j++;
    }
  }
  while (i < n) {
    result.push({ kind: "remove", text: a[i], oldLineNo: i + 1 });
    i++;
  }
  while (j < m) {
    result.push({ kind: "add", text: b[j], newLineNo: j + 1 });
    j++;
  }
  return result;
}
