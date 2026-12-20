import { beforeEach, describe, expect, it } from "vitest";
import {
  clearSnapshots,
  computeLineDiff,
  deleteSnapshot,
  listSnapshots,
  saveSnapshot,
} from "../snapshots";
import { offlineLineAction } from "../line-actions";
import {
  isEncryptedVvx,
  parseBackup,
  serializeBackup,
  type VvxPayload,
} from "../encrypted-backup";

beforeEach(() => {
  localStorage.clear();
  clearSnapshots();
});

describe("Version snapshots & diff engine", () => {
  it("saves, deduplicates consecutive identical content, and orders newest first", () => {
    const a = saveSnapshot("scribble:draft", "line one\nline two", { label: "First" });
    const dup = saveSnapshot("scribble:draft", "line one\nline two", { label: "Duplicate" });
    expect(dup?.id).toBe(a?.id);

    const b = saveSnapshot("scribble:draft", "line one\nline two\nline three", { label: "Second" });
    const list = listSnapshots("scribble:draft");
    expect(list.length).toBe(2);
    expect(list[0].id).toBe(b?.id);
    expect(list[0].lineCount).toBe(3);

    deleteSnapshot(a!.id);
    expect(listSnapshots("scribble:draft").length).toBe(1);
  });

  it("caps snapshots at 30 per document", () => {
    for (let i = 0; i < 35; i++) {
      saveSnapshot("doc:cap", `bar version ${i}`, { auto: true });
    }
    expect(listSnapshots("doc:cap").length).toBe(30);
  });

  it("computes accurate line-level diffs", () => {
    const diff = computeLineDiff("alpha\nbeta\ngamma", "alpha\nbeta edited\ngamma\ndelta");
    expect(diff.filter((d) => d.kind === "same").map((d) => d.text)).toEqual(["alpha", "gamma"]);
    expect(diff.filter((d) => d.kind === "remove").map((d) => d.text)).toEqual(["beta"]);
    expect(diff.filter((d) => d.kind === "add").map((d) => d.text)).toEqual(["beta edited", "delta"]);
  });
});

describe("Per-line offline actions", () => {
  it("tightens filler words and offers contractions", () => {
    const out = offlineLineAction("I am just trying to find the light", "tighten");
    expect(out.length).toBeGreaterThan(0);
    expect(out.some((l) => !l.includes("just") || l.includes("I'm") || l.includes("tryna"))).toBe(true);
  });

  it("generates multisyllabic rhymes, punchlines, and Hinglish/Kanglish vibe shifts", () => {
    expect(offlineLineAction("walking through the cold night", "rhyme").length).toBeGreaterThanOrEqual(2);
    expect(offlineLineAction("running from the clock", "punchline").length).toBe(3);
    expect(offlineLineAction("late night grind", "vibe-hinglish").some((l) => /bhai|raat|yaar/i.test(l))).toBe(true);
    expect(offlineLineAction("late night grind", "vibe-kanglish").some((l) => /macha|raatri|namma/i.test(l))).toBe(true);
  });
});

describe("Encrypted .vvx backup archive", () => {
  const samplePayload: VvxPayload = {
    schema: "vibevox-backup",
    version: 1,
    exportedAt: "2026-12-20T09:00:00.000Z",
    bundle: { schema: "voxscript-local-bundle", version: 1, exportedAt: "2026-12-20T09:00:00.000Z", tracks: [], bars: [], audio: [] } as unknown as VvxPayload["bundle"],
    journal: [],
    styleMemory: [],
    chatThreads: [],
    chatNotes: [],
    snapshots: [],
    scribbleDraft: "neon rain on the windowpane",
  };

  it("roundtrips plaintext .vvx archives cleanly", async () => {
    const raw = await serializeBackup(samplePayload);
    expect(isEncryptedVvx(raw)).toBe(false);
    const parsed = await parseBackup(raw);
    expect(parsed.scribbleDraft).toBe("neon rain on the windowpane");
  });

  it("encrypts with AES-256-GCM, roundtrips with right passphrase, and rejects wrong passphrase", async () => {
    const encrypted = await serializeBackup(samplePayload, "studio-secret-2026");
    expect(isEncryptedVvx(encrypted)).toBe(true);
    expect(encrypted).not.toContain("neon rain on the windowpane");

    const parsed = await parseBackup(encrypted, "studio-secret-2026");
    expect(parsed.scribbleDraft).toBe("neon rain on the windowpane");

    await expect(parseBackup(encrypted, "wrong-pass")).rejects.toThrow(/Wrong passphrase/i);
    await expect(parseBackup(encrypted)).rejects.toThrow(/Passphrase required/i);
  });
});
