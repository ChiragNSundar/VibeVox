// Full local VibeVox backup & restore (.vvx) with optional Web Crypto AES-GCM 256-bit encryption.
// Uses PBKDF2-SHA256 (210,000 iterations) + random 16-byte salt + random 12-byte IV.

import {
  exportBundle,
  importBundle,
  getJournalEntries,
  saveJournalEntry,
  type Bundle,
  type JournalEntry,
} from "./local-store";
import { listThreads, listNotes, saveThread, saveNote, type ChatThread, type MemoryNote } from "./chat-store";
import { loadAllSnapshots, saveAllSnapshots, type SnapshotEntry } from "./snapshots";
import { loadStyleMemory, type StyleMemoryEntry } from "./style-memory";
import { loadLlmConfig, saveLlmConfig, type LlmConfig } from "./llm-config";

const SCRIBBLE_DRAFT_KEYS = ["vibevox:scribble-draft", "voxscript:scribble-draft"];
const STYLE_MEMORY_KEY = "voxscript:style-memory";
const PBKDF2_ITERATIONS = 210_000;

export type VvxPayload = {
  schema: "vibevox-backup";
  version: 1;
  exportedAt: string;
  bundle: Bundle;
  journal: JournalEntry[];
  styleMemory: StyleMemoryEntry[];
  chatThreads: ChatThread[];
  chatNotes: MemoryNote[];
  snapshots: SnapshotEntry[];
  scribbleDraft: string;
  llmConfig?: LlmConfig;
};

export type VvxEnvelope = {
  format: "vvx";
  version: 1;
  encrypted: boolean;
  kdf?: "PBKDF2-SHA256";
  iterations?: number;
  salt?: string;
  iv?: string;
  ciphertext?: string;
  payload?: VvxPayload;
};

function bytesToBase64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

async function deriveAesKey(passphrase: string, salt: Uint8Array, iterations: number): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey(
    "raw",
    enc.encode(passphrase),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: salt as BufferSource, iterations, hash: "SHA-256" },
    baseKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

export function isEncryptedVvx(rawJson: string): boolean {
  try {
    const parsed = JSON.parse(rawJson) as Partial<VvxEnvelope>;
    return parsed?.format === "vvx" && parsed.encrypted === true;
  } catch {
    return false;
  }
}

export async function buildBackupPayload(options: { includeApiKeys?: boolean } = {}): Promise<VvxPayload> {
  const [bundle, journal, chatThreads, chatNotes] = await Promise.all([
    exportBundle(),
    getJournalEntries().catch(() => []),
    listThreads().catch(() => []),
    listNotes().catch(() => []),
  ]);

  let scribbleDraft = "";
  if (typeof localStorage !== "undefined") {
    for (const k of SCRIBBLE_DRAFT_KEYS) {
      const val = localStorage.getItem(k);
      if (val && val.trim()) {
        scribbleDraft = val;
        break;
      }
    }
  }

  const rawCfg = loadLlmConfig();
  const llmConfig: LlmConfig = options.includeApiKeys
    ? rawCfg
    : { ...rawCfg, apiKeys: {} };

  return {
    schema: "vibevox-backup",
    version: 1,
    exportedAt: new Date().toISOString(),
    bundle,
    journal,
    styleMemory: loadStyleMemory(),
    chatThreads,
    chatNotes,
    snapshots: loadAllSnapshots(),
    scribbleDraft,
    llmConfig,
  };
}

export async function serializeBackup(
  payload: VvxPayload,
  passphrase?: string,
): Promise<string> {
  const cleanPass = passphrase?.trim() || "";
  if (!cleanPass) {
    const env: VvxEnvelope = {
      format: "vvx",
      version: 1,
      encrypted: false,
      payload,
    };
    return JSON.stringify(env, null, 2);
  }

  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKey(cleanPass, salt, PBKDF2_ITERATIONS);
  const plainBytes = new TextEncoder().encode(JSON.stringify(payload));
  const cipherBuf = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, plainBytes);

  const env: VvxEnvelope = {
    format: "vvx",
    version: 1,
    encrypted: true,
    kdf: "PBKDF2-SHA256",
    iterations: PBKDF2_ITERATIONS,
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(cipherBuf)),
  };
  return JSON.stringify(env);
}

export async function parseBackup(rawText: string, passphrase?: string): Promise<VvxPayload> {
  const parsed = JSON.parse(rawText) as VvxEnvelope;
  if (!parsed || parsed.format !== "vvx") {
    throw new Error("Invalid backup file: expected a VibeVox .vvx archive.");
  }

  let payload: VvxPayload;
  if (parsed.encrypted) {
    const cleanPass = passphrase?.trim() || "";
    if (!cleanPass) {
      throw new Error("Passphrase required to decrypt this backup.");
    }
    if (!parsed.salt || !parsed.iv || !parsed.ciphertext) {
      throw new Error("Corrupted encrypted backup metadata.");
    }
    const salt = base64ToBytes(parsed.salt);
    const iv = base64ToBytes(parsed.iv);
    const ciphertext = base64ToBytes(parsed.ciphertext);
    const iters = Math.max(10_000, Number(parsed.iterations || PBKDF2_ITERATIONS));
    const key = await deriveAesKey(cleanPass, salt, iters);
    let plainBuf: ArrayBuffer;
    try {
      plainBuf = await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: iv as BufferSource },
        key,
        ciphertext as BufferSource,
      );
    } catch {
      throw new Error("Wrong passphrase or tampered backup file.");
    }
    payload = JSON.parse(new TextDecoder().decode(plainBuf)) as VvxPayload;
  } else {
    if (!parsed.payload) throw new Error("Backup file is missing its payload.");
    payload = parsed.payload;
  }

  if (payload.schema !== "vibevox-backup") {
    throw new Error("Unsupported backup schema inside .vvx archive.");
  }
  return payload;
}

export type RestoreSummary = {
  tracks: number;
  bars: number;
  audio: number;
  journal: number;
  styleMemory: number;
  chatThreads: number;
  chatNotes: number;
  snapshots: number;
};

export async function restoreBackupPayload(payload: VvxPayload): Promise<RestoreSummary> {
  const summary: RestoreSummary = {
    tracks: 0,
    bars: 0,
    audio: 0,
    journal: 0,
    styleMemory: 0,
    chatThreads: 0,
    chatNotes: 0,
    snapshots: 0,
  };

  if (payload.bundle) {
    const res = await importBundle(payload.bundle, { overwrite: false });
    summary.tracks = res.tracks;
    summary.bars = res.bars;
    summary.audio = res.audio;
  }

  if (Array.isArray(payload.journal)) {
    for (const j of payload.journal) {
      if (j && j.content) {
        await saveJournalEntry({
          id: j.id,
          content: j.content,
          mood: j.mood,
          tags: j.tags,
          createdAt: j.createdAt,
          updatedAt: j.updatedAt,
          embedding: j.embedding,
        });
        summary.journal++;
      }
    }
  }

  if (Array.isArray(payload.styleMemory) && payload.styleMemory.length > 0 && typeof localStorage !== "undefined") {
    const existing = loadStyleMemory();
    const seen = new Set(existing.map((e) => e.id));
    const merged = [...existing];
    for (const entry of payload.styleMemory) {
      if (entry && entry.id && !seen.has(entry.id)) {
        merged.push(entry);
        seen.add(entry.id);
        summary.styleMemory++;
      }
    }
    localStorage.setItem(STYLE_MEMORY_KEY, JSON.stringify(merged));
  }

  if (Array.isArray(payload.chatThreads)) {
    for (const t of payload.chatThreads) {
      if (t && t.id) {
        await saveThread(t);
        summary.chatThreads++;
      }
    }
  }

  if (Array.isArray(payload.chatNotes)) {
    for (const n of payload.chatNotes) {
      if (n && n.title !== undefined) {
        await saveNote({
          id: n.id,
          title: n.title,
          content: n.content,
          enabled: n.enabled,
        });
        summary.chatNotes++;
      }
    }
  }

  if (Array.isArray(payload.snapshots) && payload.snapshots.length > 0) {
    const existing = loadAllSnapshots();
    const seen = new Set(existing.map((s) => s.id));
    const merged = [...existing];
    for (const s of payload.snapshots) {
      if (s && s.id && !seen.has(s.id)) {
        merged.push(s);
        seen.add(s.id);
        summary.snapshots++;
      }
    }
    saveAllSnapshots(merged);
  }

  if (payload.scribbleDraft && typeof localStorage !== "undefined") {
    if (!localStorage.getItem("vibevox:scribble-draft")) {
      localStorage.setItem("vibevox:scribble-draft", payload.scribbleDraft);
    }
  }

  if (payload.llmConfig) {
    const current = loadLlmConfig();
    saveLlmConfig({
      ...current,
      ...payload.llmConfig,
      apiKeys: { ...current.apiKeys, ...(payload.llmConfig.apiKeys || {}) },
    });
  }

  return summary;
}

export function triggerVvxDownload(content: string, filename?: string): void {
  if (typeof window === "undefined") return;
  const date = new Date().toISOString().slice(0, 10);
  const name = filename || `vibevox-backup-${date}.vvx`;
  const blob = new Blob([content], { type: "application/octet-stream" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
