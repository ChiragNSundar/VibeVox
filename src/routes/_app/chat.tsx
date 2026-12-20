import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import {
  MessageSquare,
  Plus,
  Send,
  Square,
  Trash2,
  BookmarkPlus,
  Brain,
  Loader2,
  Copy,
  Check,
  PanelLeft,
  Pencil,
  X,
  Cpu,
  Cloud,
  Sparkles,
  BookOpen,
  FileText,
  ClipboardCopy,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { toast } from "sonner";
import { streamChatLlm, cleanModelOutput, type ChatMessage } from "@/lib/chat-client";
import { loadLlmConfig, saveLlmConfig, selectProvider, isLocalConfig, type LlmConfig } from "@/lib/llm-config";
import { PROVIDERS, type ProviderId } from "@/lib/providers";
import { listTracks, getJournalEntries, type LocalTrack, type JournalEntry } from "@/lib/local-store";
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
  type ChatThread,
  type MemoryNote,
  type StoredChatMessage,
} from "@/lib/chat-store";

const SCRIBBLE_DRAFT_KEY = "vibevox:scribble-draft";

const QUICK_PROVIDERS: ProviderId[] = [
  "local",
  "google",
  "openai",
  "openrouter",
  "groq",
  "deepseek",
  "mistral",
  "together",
];

export const Route = createFileRoute("/_app/chat")({
  head: () => ({
    meta: [
      { title: "Chat · VibeVox" },
      {
        name: "description",
        content: "Persistent lyric-writing chatbot connected to Gemini, ChatGPT, OpenRouter, or your local LLM with auto-injected artist notes.",
      },
    ],
  }),
  component: ChatPage,
});

function makeMessageId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `msg_${crypto.randomUUID()}`;
  }
  return `msg_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

function extractTrackLyricsText(track: LocalTrack | undefined): string {
  if (!track) return "";
  if (track.lyrics) {
    try {
      const parsed = JSON.parse(track.lyrics) as {
        sections?: { type?: string; lines?: string[] }[];
      };
      if (parsed?.sections?.length) {
        return parsed.sections
          .map((s) => `[${(s.type || "verse").toUpperCase()}]\n${(s.lines || []).join("\n")}`)
          .join("\n\n");
      }
    } catch {
      /* fall through to transcript */
    }
  }
  return track.transcript || "";
}

function ChatPage() {
  const navigate = useNavigate();
  const [threads, setThreads] = useState<ChatThread[]>([]);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [notes, setNotes] = useState<MemoryNote[]>([]);
  const [hydrated, setHydrated] = useState(false);

  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [sidebarTab, setSidebarTab] = useState<"chats" | "memory">("chats");

  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [streamingMsgId, setStreamingMsgId] = useState<string | null>(null);

  // Live context attachments
  const [attachScribble, setAttachScribble] = useState(false);
  const [attachJournal, setAttachJournal] = useState(false);
  const [attachedTrackId, setAttachedTrackId] = useState<string>("none");
  const [tracks, setTracks] = useState<LocalTrack[]>([]);
  const [journalEntries, setJournalEntries] = useState<JournalEntry[]>([]);
  const [scribbleDraftText, setScribbleDraftText] = useState("");

  // Note editor state
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [noteTitle, setNoteTitle] = useState("");
  const [noteContent, setNoteContent] = useState("");

  // Active provider config (client-side mount to stay SSR-safe)
  const [llmConfig, setLlmConfig] = useState<LlmConfig | null>(null);

  const endRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    setLlmConfig(loadLlmConfig());
    if (typeof localStorage !== "undefined") {
      setScribbleDraftText(localStorage.getItem(SCRIBBLE_DRAFT_KEY) || localStorage.getItem("voxscript:scribble-draft") || "");
    }

    let cancelled = false;
    Promise.all([listThreads(), listNotes(), listTracks(), getJournalEntries()]).then(
      ([loadedThreads, loadedNotes, loadedTracks, loadedJournal]) => {
        if (cancelled) return;
        if (loadedThreads.length > 0) {
          setThreads(loadedThreads);
          setActiveThreadId(loadedThreads[0].id);
        } else {
          const fresh = createEmptyThread();
          setThreads([fresh]);
          setActiveThreadId(fresh.id);
        }
        setNotes(loadedNotes);
        setTracks(loadedTracks);
        setJournalEntries(loadedJournal);
        setHydrated(true);
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);

  const activeThread = threads.find((t) => t.id === activeThreadId) ?? null;
  const activeNotesCount = notes.filter((n) => n.enabled && n.content.trim().length > 0).length;
  const attachedTrack = attachedTrackId !== "none" ? tracks.find((t) => t.id === attachedTrackId) : undefined;
  const isLocal = llmConfig ? isLocalConfig(llmConfig) : true;

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "auto", block: "end" });
  }, [activeThread?.messages.length, sending, streamingMsgId]);

  function refreshScribbleDraft(): string {
    if (typeof localStorage === "undefined") return scribbleDraftText;
    const latest = localStorage.getItem(SCRIBBLE_DRAFT_KEY) || localStorage.getItem("voxscript:scribble-draft") || "";
    setScribbleDraftText(latest);
    return latest;
  }

  function handleProviderChange(providerId: string) {
    if (!llmConfig) return;
    const next = selectProvider(llmConfig, providerId as ProviderId);
    saveLlmConfig(next);
    setLlmConfig(next);
    toast.success(`Switched Chat to ${PROVIDERS[providerId as ProviderId]?.label || providerId}`);
  }

  function handleNewChat() {
    abortRef.current?.abort();
    const fresh = createEmptyThread();
    setThreads((prev) => [fresh, ...prev]);
    setActiveThreadId(fresh.id);
    setSendError(null);
    setDraft("");
    composerRef.current?.focus();
  }

  async function handleDeleteThread(id: string) {
    try {
      await deleteThread(id);
    } catch {
      /* ignore if never persisted */
    }
    setThreads((prev) => {
      const next = prev.filter((t) => t.id !== id);
      if (activeThreadId === id) {
        if (next.length > 0) {
          setActiveThreadId(next[0].id);
        } else {
          const fresh = createEmptyThread();
          setActiveThreadId(fresh.id);
          return [fresh];
        }
      }
      return next;
    });
    toast.success("Chat deleted");
  }

  function buildActiveExtraContext() {
    const scribble = attachScribble ? refreshScribbleDraft() : undefined;
    const track = attachedTrack
      ? { title: attachedTrack.title || "Untitled", lyrics: extractTrackLyricsText(attachedTrack), bpm: attachedTrack.bpm }
      : null;
    const journal = attachJournal ? journalEntries.slice(0, 5) : undefined;
    return { scribbleDraft: scribble, track, journalEntries: journal };
  }

  async function handleCopyContextPack() {
    const text = buildContextPackText({
      notes,
      ...buildActiveExtraContext(),
    });
    try {
      await navigator.clipboard.writeText(text);
      toast.success("Copied context pack — ready to paste into Gemini or ChatGPT");
    } catch {
      toast.error("Could not copy context pack");
    }
  }

  function handleStopStreaming() {
    abortRef.current?.abort();
  }

  async function handleSend() {
    const text = draft.trim();
    if (!text || sending || !activeThread) return;

    setSendError(null);
    setSending(true);
    setDraft("");

    const userMsg: StoredChatMessage = {
      id: makeMessageId(),
      role: "user",
      content: text,
      createdAt: Date.now(),
    };

    const assistantId = makeMessageId();
    const placeholderMsg: StoredChatMessage = {
      id: assistantId,
      role: "assistant",
      content: "",
      createdAt: Date.now(),
    };

    const isFirst = activeThread.messages.length === 0;
    const withUser: ChatThread = {
      ...activeThread,
      title: isFirst ? deriveThreadTitle(text) : activeThread.title,
      messages: [...activeThread.messages, userMsg],
      updatedAt: Date.now(),
    };

    const withPlaceholder: ChatThread = {
      ...withUser,
      messages: [...withUser.messages, placeholderMsg],
      updatedAt: Date.now(),
    };

    setStreamingMsgId(assistantId);
    setThreads((prev) => [withPlaceholder, ...prev.filter((t) => t.id !== withUser.id)]);
    try {
      await saveThread(withUser);
    } catch {
      /* best-effort persistence */
    }

    const controller = new AbortController();
    abortRef.current = controller;

    let latestRaw = "";
    try {
      const systemPrompt = buildChatSystemPrompt(notes, buildActiveExtraContext());
      const history: ChatMessage[] = [
        { role: "system", content: systemPrompt },
        ...withUser.messages.map((m) => ({ role: m.role, content: m.content })),
      ];

      const finalReply = await streamChatLlm({
        config: llmConfig ?? undefined,
        messages: history,
        signal: controller.signal,
        onToken: (_chunk, accumulated) => {
          latestRaw = accumulated;
          const visible = cleanModelOutput(accumulated);
          setThreads((prev) =>
            prev.map((t) =>
              t.id === withUser.id
                ? {
                    ...t,
                    messages: t.messages.map((m) => (m.id === assistantId ? { ...m, content: visible } : m)),
                  }
                : t,
            ),
          );
        },
      });

      const assistantMsg: StoredChatMessage = {
        ...placeholderMsg,
        content: finalReply || cleanModelOutput(latestRaw) || "(Empty response)",
      };

      const withReply: ChatThread = {
        ...withUser,
        messages: [...withUser.messages, assistantMsg],
        updatedAt: Date.now(),
      };

      setThreads((prev) => [withReply, ...prev.filter((t) => t.id !== withReply.id)]);
      await saveThread(withReply);
    } catch (err) {
      if (controller.signal.aborted) {
        const partial = cleanModelOutput(latestRaw);
        if (partial) {
          const stoppedThread: ChatThread = {
            ...withUser,
            messages: [...withUser.messages, { ...placeholderMsg, content: partial }],
            updatedAt: Date.now(),
          };
          setThreads((prev) => [stoppedThread, ...prev.filter((t) => t.id !== stoppedThread.id)]);
          await saveThread(stoppedThread).catch(() => {});
          toast.message("Stopped response");
        } else {
          setThreads((prev) => [withUser, ...prev.filter((t) => t.id !== withUser.id)]);
        }
      } else {
        setThreads((prev) => [withUser, ...prev.filter((t) => t.id !== withUser.id)]);
        const msg = err instanceof Error ? err.message : "Failed to reach your AI provider.";
        setSendError(`${msg} — check your API key or model under Connect.`);
      }
    } finally {
      abortRef.current = null;
      setStreamingMsgId(null);
      setSending(false);
    }
  }

  function handleComposerKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void handleSend();
    }
  }

  async function handleCopyMessage(id: string, content: string) {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1600);
      toast.success("Copied reply");
    } catch {
      toast.error("Could not copy to clipboard");
    }
  }

  async function handleSaveReplyToMemory(content: string) {
    const title = deriveThreadTitle(content.split("\n")[0] || "Saved idea");
    try {
      const saved = await saveNote({
        title,
        content: content.trim(),
        enabled: true,
      });
      setNotes((prev) => [saved, ...prev]);
      setSidebarOpen(true);
      setSidebarTab("memory");
      toast.success("Saved reply to Memory");
    } catch {
      toast.error("Could not save to Memory");
    }
  }

  function handleSendToVibeLyrics(content: string) {
    if (typeof localStorage === "undefined") return;
    const existing = localStorage.getItem(SCRIBBLE_DRAFT_KEY) || "";
    const next = existing.trim() ? `${existing.trim()}\n\n${content.trim()}` : content.trim();
    localStorage.setItem(SCRIBBLE_DRAFT_KEY, next);
    setScribbleDraftText(next);
    toast.success("Appended to VibeLyrics draft", {
      action: {
        label: "Open Studio",
        onClick: () => navigate({ to: "/scribble" }),
      },
    });
  }

  function startEditNote(note: MemoryNote) {
    setEditingNoteId(note.id);
    setNoteTitle(note.title);
    setNoteContent(note.content);
  }

  function resetNoteEditor() {
    setEditingNoteId(null);
    setNoteTitle("");
    setNoteContent("");
  }

  async function handleSaveNote() {
    const content = noteContent.trim();
    if (!content) {
      toast.error("Write something to remember first");
      return;
    }
    const existing = editingNoteId ? notes.find((n) => n.id === editingNoteId) : undefined;
    try {
      const saved = await saveNote({
        id: existing?.id,
        createdAt: existing?.createdAt,
        title: noteTitle.trim() || "Note",
        content,
        enabled: existing?.enabled ?? true,
      });
      setNotes((prev) => [saved, ...prev.filter((n) => n.id !== saved.id)]);
      resetNoteEditor();
      toast.success(existing ? "Memory note updated" : "Saved to Memory");
    } catch {
      toast.error("Could not save note");
    }
  }

  async function handleToggleNote(note: MemoryNote, enabled: boolean) {
    const saved = await saveNote({ ...note, enabled });
    setNotes((prev) => prev.map((n) => (n.id === saved.id ? saved : n)));
  }

  async function handleDeleteNote(id: string) {
    await deleteNote(id);
    setNotes((prev) => prev.filter((n) => n.id !== id));
    if (editingNoteId === id) resetNoteEditor();
    toast.success("Note removed");
  }

  return (
    <div className="flex flex-col md:flex-row gap-4 h-[calc(100dvh-5.5rem)] min-h-[540px]">
      {/* Sidebar: Saved Chats & Persistent Memory Notes */}
      {sidebarOpen && (
        <Card className="w-full md:w-72 shrink-0 flex flex-col overflow-hidden bg-card/70 border-border/80">
          <div className="p-3 border-b border-border/70 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Brain className="h-4 w-4 text-primary shrink-0" aria-hidden="true" />
              <span className="font-display font-semibold text-sm truncate">Chat & Memory</span>
            </div>
            <Button
              variant="ghost"
              size="icon"
              className="size-7 text-muted-foreground"
              onClick={() => setSidebarOpen(false)}
              aria-label="Hide sidebar"
              title="Hide sidebar"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>

          <Tabs
            value={sidebarTab}
            onValueChange={(v) => setSidebarTab(v as "chats" | "memory")}
            className="flex-1 flex flex-col min-h-0"
          >
            <div className="px-3 pt-2.5">
              <TabsList className="grid w-full grid-cols-2">
                <TabsTrigger value="chats" className="text-xs gap-1.5">
                  <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                  Chats
                </TabsTrigger>
                <TabsTrigger value="memory" className="text-xs gap-1.5">
                  <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />
                  Memory
                  <span className="font-mono text-[10px] opacity-80 tabular-nums">
                    {activeNotesCount}
                  </span>
                </TabsTrigger>
              </TabsList>
            </div>

            {/* Threads Tab */}
            <TabsContent value="chats" className="flex-1 flex flex-col min-h-0 px-3 pb-3 pt-2 space-y-2 mt-0">
              <Button size="sm" className="w-full text-xs gap-1.5" onClick={handleNewChat}>
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                New chat
              </Button>
              <div className="flex-1 overflow-y-auto space-y-1 studio-scroll pr-0.5">
                {!hydrated ? (
                  <p className="text-xs text-muted-foreground px-2 py-4 text-center">Loading chats…</p>
                ) : (
                  threads.map((t) => {
                    const active = t.id === activeThreadId;
                    return (
                      <div
                        key={t.id}
                        className={`group flex items-center gap-1 rounded-md px-2 py-1.5 transition-colors duration-150 ease-out ${
                          active
                            ? "bg-secondary text-secondary-foreground"
                            : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setActiveThreadId(t.id);
                            setSendError(null);
                          }}
                          className="flex-1 min-w-0 text-left text-xs truncate cursor-pointer"
                        >
                          {t.title}
                        </button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="size-6 opacity-70 hover:opacity-100 hover:text-destructive shrink-0"
                          onClick={() => void handleDeleteThread(t.id)}
                          aria-label={`Delete chat ${t.title}`}
                          title="Delete chat"
                        >
                          <Trash2 className="h-3 w-3" aria-hidden="true" />
                        </Button>
                      </div>
                    );
                  })
                )}
              </div>
            </TabsContent>

            {/* Persistent Memory & Notes Tab */}
            <TabsContent value="memory" className="flex-1 flex flex-col min-h-0 px-3 pb-3 pt-2 space-y-3 mt-0">
              <p className="text-[11px] text-muted-foreground leading-relaxed text-pretty">
                Enabled notes are automatically injected into every chat so you never have to re-explain your voice, slang, or themes.
              </p>

              <div className="space-y-2 border-b border-border/60 pb-3">
                <Input
                  value={noteTitle}
                  onChange={(e) => setNoteTitle(e.target.value)}
                  placeholder="Title (e.g. Artist Persona, Slang Rules)"
                  aria-label="Memory note title"
                  className="h-8 text-xs"
                />
                <Textarea
                  value={noteContent}
                  onChange={(e) => setNoteContent(e.target.value)}
                  placeholder="Write facts, style rules, themes, or bars to always remember…"
                  aria-label="Memory note content"
                  rows={3}
                  className="text-xs resize-none"
                />
                <div className="flex gap-1.5">
                  <Button size="sm" className="flex-1 text-xs h-8" onClick={() => void handleSaveNote()}>
                    {editingNoteId ? "Update note" : "Add note"}
                  </Button>
                  {editingNoteId && (
                    <Button size="sm" variant="outline" className="text-xs h-8" onClick={resetNoteEditor}>
                      Cancel
                    </Button>
                  )}
                </div>
              </div>

              <div className="flex-1 overflow-y-auto space-y-2 studio-scroll pr-0.5">
                {notes.length === 0 ? (
                  <p className="text-xs text-muted-foreground text-center py-4 text-pretty">
                    No memory notes yet. Add your persona, vibe, or ongoing song ideas above.
                  </p>
                ) : (
                  notes.map((n) => (
                    <div
                      key={n.id}
                      className={`p-2.5 rounded-lg border text-xs space-y-1.5 transition-colors duration-150 ease-out ${
                        n.enabled ? "bg-muted/30 border-border/80" : "bg-muted/10 border-border/40 opacity-65"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold truncate text-foreground">{n.title}</span>
                        <Switch
                          checked={n.enabled}
                          onCheckedChange={(checked) => void handleToggleNote(n, checked)}
                          aria-label={`Include note ${n.title} in chats`}
                        />
                      </div>
                      <p className="text-[11px] text-muted-foreground whitespace-pre-wrap line-clamp-3 text-pretty">
                        {n.content}
                      </p>
                      <div className="flex items-center justify-end gap-1 pt-0.5">
                        <Button
                          variant="ghost"
                          size="icon"
                          className="size-6 text-muted-foreground hover:text-foreground"
                          onClick={() => startEditNote(n)}
                          aria-label={`Edit note ${n.title}`}
                          title="Edit note"
                        >
                          <Pencil className="h-3 w-3" aria-hidden="true" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="size-6 text-muted-foreground hover:text-destructive"
                          onClick={() => void handleDeleteNote(n.id)}
                          aria-label={`Delete note ${n.title}`}
                          title="Delete note"
                        >
                          <Trash2 className="h-3 w-3" aria-hidden="true" />
                        </Button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </TabsContent>
          </Tabs>
        </Card>
      )}

      {/* Main Chat Surface */}
      <Card className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden bg-card/60 border-border/80">
        {/* Header with Quick Provider Switcher */}
        <div className="px-4 py-3 border-b border-border/70 flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 min-w-0">
            {!sidebarOpen && (
              <Button
                variant="ghost"
                size="icon"
                className="size-8 shrink-0"
                onClick={() => setSidebarOpen(true)}
                aria-label="Show chats and memory sidebar"
                title="Show sidebar"
              >
                <PanelLeft className="h-4 w-4" aria-hidden="true" />
              </Button>
            )}
            <div className="min-w-0">
              <h1 className="font-display font-semibold text-base truncate text-balance">
                {activeThread?.title || "Lyric Chat"}
              </h1>
              <p className="text-[11px] text-muted-foreground tabular-nums">
                {activeNotesCount === 0
                  ? "No active memory notes"
                  : `${activeNotesCount} memory note${activeNotesCount === 1 ? "" : "s"} auto-injected`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Select
              value={llmConfig?.providerId ?? "local"}
              onValueChange={handleProviderChange}
            >
              <SelectTrigger className="h-8 w-[150px] text-xs" aria-label="Select AI provider">
                <div className="flex items-center gap-1.5 truncate">
                  {isLocal ? (
                    <Cpu className="h-3.5 w-3.5 text-muted-foreground shrink-0" aria-hidden="true" />
                  ) : (
                    <Cloud className="h-3.5 w-3.5 text-primary shrink-0" aria-hidden="true" />
                  )}
                  <SelectValue />
                </div>
              </SelectTrigger>
              <SelectContent align="end">
                {QUICK_PROVIDERS.map((id) => (
                  <SelectItem key={id} value={id} className="text-xs">
                    {PROVIDERS[id].label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Button
              variant="ghost"
              size="sm"
              className="h-8 text-xs gap-1.5 text-muted-foreground hover:text-foreground"
              onClick={() => void handleCopyContextPack()}
              title="Copy Memory notes and attached context for Gemini or ChatGPT"
            >
              <ClipboardCopy className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Copy Context</span>
            </Button>

            <Link to="/connect">
              <Button variant="outline" size="sm" className="h-8 text-xs">
                Keys
              </Button>
            </Link>
          </div>
        </div>

        {/* Messages */}
        <div
          role="log"
          aria-live="polite"
          aria-label="Chat conversation"
          className="flex-1 overflow-y-auto px-4 py-5 space-y-4 studio-scroll"
        >
          {!activeThread || activeThread.messages.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center max-w-md mx-auto space-y-4 py-8">
              <div className="size-11 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center text-primary">
                <MessageSquare className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="space-y-1.5">
                <h2 className="font-display text-lg font-semibold text-balance">
                  Your lyric partner with memory
                </h2>
                <p className="text-xs sm:text-sm text-muted-foreground text-pretty">
                  Go back and forth on hooks, cadences, rhyme schemes, or concepts. Add your persona and rules under{" "}
                  <strong className="text-foreground">Memory</strong> so you never have to explain them twice.
                </p>
              </div>
              <div className="flex flex-wrap justify-center gap-2 pt-1">
                <Button
                  size="sm"
                  variant="outline"
                  className="text-xs"
                  onClick={() => {
                    setSidebarOpen(true);
                    setSidebarTab("memory");
                  }}
                >
                  <BookmarkPlus className="h-3.5 w-3.5 mr-1.5" aria-hidden="true" />
                  Add memory note
                </Button>
                <Link to="/connect">
                  <Button size="sm" variant="ghost" className="text-xs text-muted-foreground">
                    Configure Gemini / OpenAI key
                  </Button>
                </Link>
              </div>
            </div>
          ) : (
            activeThread.messages.map((msg) => {
              const isUser = msg.role === "user";
              const isStreaming = msg.id === streamingMsgId;
              return (
                <div
                  key={msg.id}
                  className={`flex ${isUser ? "justify-end" : "justify-start"}`}
                >
                  <div
                    className={`max-w-[85%] sm:max-w-[78%] rounded-xl px-3.5 py-2.5 text-sm leading-relaxed space-y-1.5 ${
                      isUser
                        ? "bg-primary text-primary-foreground"
                        : "bg-muted/40 border border-border/70 text-foreground"
                    }`}
                  >
                    <p className="whitespace-pre-wrap text-pretty">
                      {msg.content || (isStreaming ? "Thinking…" : "")}
                    </p>
                    <div
                      className={`flex items-center gap-3 text-[10px] tabular-nums flex-wrap ${
                        isUser ? "justify-end text-primary-foreground/75" : "justify-between text-muted-foreground"
                      }`}
                    >
                      <span>{new Date(msg.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
                      {!isUser && msg.content && !isStreaming && (
                        <div className="flex items-center gap-2.5">
                          <button
                            type="button"
                            onClick={() => void handleSaveReplyToMemory(msg.content)}
                            className="inline-flex items-center gap-1 hover:text-foreground transition-colors cursor-pointer"
                            aria-label="Save reply to Memory"
                          >
                            <BookmarkPlus className="h-3 w-3" aria-hidden="true" />
                            <span>Save</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSendToVibeLyrics(msg.content)}
                            className="inline-flex items-center gap-1 hover:text-primary transition-colors cursor-pointer"
                            aria-label="Send reply to VibeLyrics draft"
                          >
                            <Sparkles className="h-3 w-3" aria-hidden="true" />
                            <span>VibeLyrics</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleCopyMessage(msg.id, msg.content)}
                            className="inline-flex items-center gap-1 hover:text-foreground transition-colors cursor-pointer"
                            aria-label="Copy assistant reply"
                          >
                            {copiedId === msg.id ? (
                              <Check className="h-3 w-3 text-emerald-400" aria-hidden="true" />
                            ) : (
                              <Copy className="h-3 w-3" aria-hidden="true" />
                            )}
                            <span>{copiedId === msg.id ? "Copied" : "Copy"}</span>
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
          <div ref={endRef} />
        </div>

        {/* Live Context Attach Bar + Composer */}
        <div className="p-3 border-t border-border/70 space-y-2 bg-background/40">
          {/* Context chips */}
          <div className="flex items-center gap-1.5 flex-wrap text-xs">
            <span className="text-[11px] text-muted-foreground mr-1">Attach:</span>
            <button
              type="button"
              aria-pressed={attachScribble}
              onClick={() => {
                if (!attachScribble) refreshScribbleDraft();
                setAttachScribble((p) => !p);
              }}
              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] transition-colors duration-150 ease-out cursor-pointer ${
                attachScribble
                  ? "bg-primary text-primary-foreground border-primary font-medium"
                  : "border-border text-muted-foreground hover:text-foreground"
              }`}
            >
              <Sparkles className="h-3 w-3" aria-hidden="true" />
              VibeLyrics draft
            </button>

            <button
              type="button"
              aria-pressed={attachJournal}
              onClick={() => setAttachJournal((p) => !p)}
              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] transition-colors duration-150 ease-out cursor-pointer ${
                attachJournal
                  ? "bg-primary text-primary-foreground border-primary font-medium"
                  : "border-border text-muted-foreground hover:text-foreground"
              }`}
            >
              <BookOpen className="h-3 w-3" aria-hidden="true" />
              Journal ({Math.min(5, journalEntries.length)})
            </button>

            <Select value={attachedTrackId} onValueChange={setAttachedTrackId}>
              <SelectTrigger className="h-6 w-auto min-w-[130px] max-w-[200px] text-[11px] px-2 rounded-full" aria-label="Attach track context">
                <FileText className="h-3 w-3 mr-1 shrink-0 text-muted-foreground" aria-hidden="true" />
                <SelectValue placeholder="Attach track…" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none" className="text-xs">No track attached</SelectItem>
                {tracks.slice(0, 20).map((t) => (
                  <SelectItem key={t.id} value={t.id} className="text-xs">
                    {t.title || "Untitled"}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {sendError && (
            <div role="alert" className="text-xs text-destructive bg-destructive/10 border border-destructive/30 rounded-md px-3 py-2">
              {sendError}
            </div>
          )}

          <div className="flex items-end gap-2">
            <Textarea
              ref={composerRef}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={handleComposerKeyDown}
              placeholder="Ask about a hook, rhyme scheme, verse critique, or concept… (Enter to send, Shift+Enter for newline)"
              aria-label="Message your lyric chatbot"
              rows={2}
              className="min-h-[48px] max-h-40 resize-y text-sm"
            />
            {sending ? (
              <Button
                variant="destructive"
                size="icon"
                className="size-10 shrink-0"
                onClick={handleStopStreaming}
                aria-label="Stop generating"
                title="Stop generating"
              >
                <Square className="h-4 w-4 fill-current" aria-hidden="true" />
              </Button>
            ) : (
              <Button
                size="icon"
                className="size-10 shrink-0"
                onClick={() => void handleSend()}
                disabled={!draft.trim()}
                aria-label="Send message"
                title="Send (Enter)"
              >
                <Send className="h-4 w-4" aria-hidden="true" />
              </Button>
            )}
          </div>
        </div>
      </Card>
    </div>
  );
}
