import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import {
  MessageSquare,
  Plus,
  Send,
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
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "sonner";
import { callChatLlm, type ChatMessage } from "@/lib/chat-client";
import { loadLlmConfig, isLocalConfig } from "@/lib/llm-config";
import { getProvider } from "@/lib/providers";
import {
  buildChatSystemPrompt,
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

function ChatPage() {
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

  // Note editor state
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [noteTitle, setNoteTitle] = useState("");
  const [noteContent, setNoteContent] = useState("");

  // Active provider metadata (read on client mount to stay SSR-safe)
  const [providerLabel, setProviderLabel] = useState("Connect AI");
  const [modelName, setModelName] = useState("");
  const [isLocal, setIsLocal] = useState(true);

  const endRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const cfg = loadLlmConfig();
    setProviderLabel(getProvider(cfg.providerId).label);
    setModelName(cfg.model || "");
    setIsLocal(isLocalConfig(cfg));

    let cancelled = false;
    Promise.all([listThreads(), listNotes()]).then(([loadedThreads, loadedNotes]) => {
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
      setHydrated(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const activeThread = threads.find((t) => t.id === activeThreadId) ?? null;
  const activeNotesCount = notes.filter((n) => n.enabled && n.content.trim().length > 0).length;

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [activeThread?.messages.length, sending]);

  function handleNewChat() {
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

    const isFirst = activeThread.messages.length === 0;
    const withUser: ChatThread = {
      ...activeThread,
      title: isFirst ? deriveThreadTitle(text) : activeThread.title,
      messages: [...activeThread.messages, userMsg],
      updatedAt: Date.now(),
    };

    setThreads((prev) => [withUser, ...prev.filter((t) => t.id !== withUser.id)]);
    try {
      await saveThread(withUser);
    } catch {
      /* best-effort persistence */
    }

    try {
      const systemPrompt = buildChatSystemPrompt(notes);
      const history: ChatMessage[] = [
        { role: "system", content: systemPrompt },
        ...withUser.messages.map((m) => ({ role: m.role, content: m.content })),
      ];

      const reply = await callChatLlm({ messages: history });
      const assistantMsg: StoredChatMessage = {
        id: makeMessageId(),
        role: "assistant",
        content: reply || "(Empty response)",
        createdAt: Date.now(),
      };

      const withReply: ChatThread = {
        ...withUser,
        messages: [...withUser.messages, assistantMsg],
        updatedAt: Date.now(),
      };

      setThreads((prev) => [withReply, ...prev.filter((t) => t.id !== withReply.id)]);
      await saveThread(withReply);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to reach your AI provider.";
      setSendError(`${msg} — check your API key or model under Connect.`);
    } finally {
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
    <div className="flex flex-col md:flex-row gap-4 h-[calc(100dvh-5.5rem)] min-h-[520px]">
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
        {/* Header */}
        <div className="px-4 py-3 border-b border-border/70 flex items-center justify-between gap-3">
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

          <Link to="/connect" title="Switch provider or update API key">
            <Badge variant={isLocal ? "secondary" : "default"} className="gap-1.5 text-[11px] cursor-pointer shrink-0">
              {isLocal ? (
                <Cpu className="h-3 w-3" aria-hidden="true" />
              ) : (
                <Cloud className="h-3 w-3" aria-hidden="true" />
              )}
              <span>{providerLabel}</span>
              {modelName && (
                <span className="hidden sm:inline opacity-80 font-mono">
                  · {modelName.split("/").pop()?.split(":")[0].slice(0, 18)}
                </span>
              )}
            </Badge>
          </Link>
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
                    <p className="whitespace-pre-wrap text-pretty">{msg.content}</p>
                    <div className={`flex items-center gap-2 text-[10px] tabular-nums ${isUser ? "justify-end text-primary-foreground/75" : "justify-between text-muted-foreground"}`}>
                      <span>{new Date(msg.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
                      {!isUser && (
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
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}

          {sending && (
            <div className="flex justify-start" role="status" aria-live="polite">
              <div className="rounded-xl px-3.5 py-2.5 bg-muted/40 border border-border/70 flex items-center gap-2 text-xs text-muted-foreground">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" aria-hidden="true" />
                <span>Thinking…</span>
              </div>
            </div>
          )}
          <div ref={endRef} />
        </div>

        {/* Composer */}
        <div className="p-3 border-t border-border/70 space-y-2 bg-background/40">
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
            <Button
              size="icon"
              className="size-10 shrink-0"
              onClick={() => void handleSend()}
              disabled={sending || !draft.trim()}
              aria-label={sending ? "Sending message" : "Send message"}
              title={sending ? "Waiting for reply…" : "Send (Enter)"}
            >
              {sending ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Send className="h-4 w-4" aria-hidden="true" />
              )}
            </Button>
          </div>
        </div>
      </Card>
    </div>
  );
}
