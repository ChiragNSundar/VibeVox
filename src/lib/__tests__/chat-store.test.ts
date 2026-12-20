import { describe, it, expect, beforeEach } from "vitest";
import {
  buildChatSystemPrompt,
  buildContextPackText,
  createEmptyThread,
  deleteNote,
  deleteThread,
  deriveThreadTitle,
  listNotes,
  listThreads,
  saveNote,
  saveThread,
} from "../chat-store";

describe("chat-store", () => {
  beforeEach(async () => {
    const [threads, notes] = await Promise.all([listThreads(), listNotes()]);
    await Promise.all(threads.map((t) => deleteThread(t.id)));
    await Promise.all(notes.map((n) => deleteNote(n.id)));
  });

  it("saves, lists, and deletes chat threads sorted by updatedAt desc", async () => {
    const first = createEmptyThread("First");
    await saveThread(first);
    await new Promise((r) => setTimeout(r, 5));
    const second = createEmptyThread("Second");
    await saveThread({
      ...second,
      messages: [{ id: "m1", role: "user", content: "Give me a hook", createdAt: Date.now() }],
    });

    const loaded = await listThreads();
    expect(loaded).toHaveLength(2);
    expect(loaded[0].title).toBe("Second");
    expect(loaded[0].messages).toHaveLength(1);

    await deleteThread(second.id);
    const remaining = await listThreads();
    expect(remaining).toHaveLength(1);
    expect(remaining[0].title).toBe("First");
  });

  it("derives concise titles from first user message", () => {
    expect(deriveThreadTitle("  Late   night hook ideas  ")).toBe("Late night hook ideas");
    expect(deriveThreadTitle("   ")).toBe("New chat");
    const long = "A".repeat(60);
    expect(deriveThreadTitle(long).endsWith("…")).toBe(true);
    expect(deriveThreadTitle(long).length).toBeLessThanOrEqual(42);
  });

  it("saves, toggles, and injects only enabled memory notes into system prompt", async () => {
    const active = await saveNote({
      title: "Artist Persona",
      content: "Kanglish + English melodic trap, no generic hustle clichés.",
      enabled: true,
    });
    await saveNote({
      title: "Paused Theme",
      content: "Old album concept",
      enabled: false,
    });

    const notes = await listNotes();
    expect(notes).toHaveLength(2);

    const prompt = buildChatSystemPrompt(notes);
    expect(prompt).toContain("Artist Persona");
    expect(prompt).toContain("Kanglish + English melodic trap");
    expect(prompt).not.toContain("Paused Theme");

    await deleteNote(active.id);
    expect(await listNotes()).toHaveLength(1);
  });

  it("includes attached draft, track, and journal entries in system prompt and context pack", async () => {
    const note = await saveNote({
      title: "Tone",
      content: "Raw, introspective, zero clichés.",
      enabled: true,
    });

    const bundle = {
      notes: [note],
      scribbleDraft: "Late night rain on Indiranagar glass",
      track: { title: "Midnight Drive", bpm: 92, lyrics: "Cruising through the haze" },
      journalEntries: [{ mood: "Late Night", tags: ["focus"], content: "Feeling hungry to level up" }],
    };

    const sys = buildChatSystemPrompt(bundle.notes, bundle);
    expect(sys).toContain("Raw, introspective, zero clichés.");
    expect(sys).toContain("Indiranagar glass");
    expect(sys).toContain("Midnight Drive");
    expect(sys).toContain("92 BPM");
    expect(sys).toContain("Late Night");

    const pack = buildContextPackText(bundle);
    expect(pack).toContain("# VibeVox Studio Context");
    expect(pack).toContain("**Tone:**");
    expect(pack).toContain("## Active VibeLyrics Draft");
    expect(pack).toContain("## Track: Midnight Drive");
  });
});
