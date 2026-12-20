import { useNavigate } from "@tanstack/react-router";
import { useState, useEffect } from "react";
import { Command } from "cmdk";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { listTracks, getJournalEntries, type LocalTrack, type JournalEntry } from "@/lib/local-store";
import { listNotes, type MemoryNote } from "@/lib/chat-store";
import { useIsMac } from "@/hooks/use-shortcuts";
import {
  Library,
  Sparkles,
  BookOpen,
  BarChart3,
  Brain,
  Fingerprint,
  Cpu,
  Settings,
  Radio,
  Plus,
  Music,
  Download,
  FileText,
  Search,
  MessageSquare,
  Quote,
  StickyNote,
  History,
  ShieldCheck,
} from "lucide-react";

interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

type LyricHit = {
  key: string;
  trackId: string;
  trackTitle: string;
  line: string;
};

const NAV_COMMANDS = [
  { to: "/library", icon: Library, label: "Library" },
  { to: "/scribble", icon: Sparkles, label: "VibeLyrics" },
  { to: "/chat", icon: MessageSquare, label: "Chat" },
  { to: "/journal", icon: BookOpen, label: "Journal" },
  { to: "/stats", icon: BarChart3, label: "Stats" },
  { to: "/brain", icon: Brain, label: "Brain" },
  { to: "/references", icon: Fingerprint, label: "References" },
  { to: "/connect", icon: Cpu, label: "Connect" },
  { to: "/settings", icon: Settings, label: "Settings" },
  { to: "/live", icon: Radio, label: "Live" },
  { to: "/new", icon: Plus, label: "New Track" },
] as const;

const ACTION_COMMANDS = [
  { id: "toggle-metronome", icon: Music, label: "Toggle metronome" },
  { id: "export-bundle", icon: Download, label: "Export bundle" },
  { id: "open-snapshots", icon: History, label: "Version history / snapshots" },
  { id: "open-backup", icon: ShieldCheck, label: "Encrypted backup (.vvx)" },
] as const;

function extractLyricHits(tracks: LocalTrack[]): LyricHit[] {
  const hits: LyricHit[] = [];
  for (const track of tracks) {
    const sections = track.result?.lyrics?.sections || [];
    for (const sec of sections) {
      for (let i = 0; i < sec.lines.length; i++) {
        const line = sec.lines[i]?.trim();
        if (line && line.length >= 6) {
          hits.push({
            key: `${track.id}-${sec.type}-${i}`,
            trackId: track.id,
            trackTitle: track.title,
            line,
          });
        }
        if (hits.length >= 120) return hits;
      }
    }
  }
  return hits;
}

export function CommandPalette({ open, onOpenChange }: CommandPaletteProps) {
  const navigate = useNavigate();
  const [tracks, setTracks] = useState<LocalTrack[]>([]);
  const [lyricHits, setLyricHits] = useState<LyricHit[]>([]);
  const [draftLines, setDraftLines] = useState<string[]>([]);
  const [journalEntries, setJournalEntries] = useState<JournalEntry[]>([]);
  const [notes, setNotes] = useState<MemoryNote[]>([]);
  const [query, setQuery] = useState("");

  // SSR-safe platform detection for shortcut hint
  const isMac = useIsMac();

  // Load recent tracks + searchable lyrics, journal, draft, and memory notes when palette opens
  useEffect(() => {
    if (!open) {
      setQuery("");
      return;
    }
    let cancelled = false;
    Promise.all([
      listTracks().catch(() => [] as LocalTrack[]),
      getJournalEntries().catch(() => [] as JournalEntry[]),
      listNotes().catch(() => [] as MemoryNote[]),
    ]).then(([allTracks, allJournal, allNotes]) => {
      if (cancelled) return;
      const sorted = [...allTracks].sort((a, b) => b.updatedAt - a.updatedAt);
      setTracks(sorted.slice(0, 8));
      setLyricHits(extractLyricHits(sorted));
      setJournalEntries(allJournal.slice(0, 30));
      setNotes(allNotes.slice(0, 30));
    });

    try {
      const draft =
        localStorage.getItem("vibevox:scribble-draft") ||
        localStorage.getItem("voxscript:scribble-draft") ||
        "";
      setDraftLines(
        draft
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter((l) => l.length >= 6)
          .slice(0, 40),
      );
    } catch {
      setDraftLines([]);
    }

    return () => {
      cancelled = true;
    };
  }, [open]);

  const runCommand = (cb: () => void) => {
    onOpenChange(false);
    cb();
  };

  const hasQuery = query.trim().length > 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="p-0 gap-0 max-w-[560px] overflow-hidden border-border/60 bg-background/95 backdrop-blur-xl shadow-2xl [&>button]:hidden">
        <DialogTitle className="sr-only">Command Palette</DialogTitle>
        <DialogDescription className="sr-only">
          Search navigation, actions, tracks, lyric lines, journal thoughts, and memory notes.
        </DialogDescription>
        <Command className="flex flex-col" loop>
          {/* Search input */}
          <div className="flex items-center border-b border-border/50 px-3">
            <Search className="h-4 w-4 shrink-0 text-muted-foreground/60" aria-hidden="true" />
            <Command.Input
              autoFocus
              value={query}
              onValueChange={setQuery}
              placeholder="Search commands, lyrics, journal, or notes…"
              className="flex h-12 w-full bg-transparent py-3 pl-2 text-sm outline-none placeholder:text-muted-foreground/50"
            />
            <kbd className="pointer-events-none shrink-0 select-none rounded border border-border/60 bg-muted/40 px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
              {isMac ? "⌘K" : "Ctrl+K"}
            </kbd>
          </div>

          <Command.List className="max-h-[400px] overflow-y-auto overscroll-contain p-2">
            <Command.Empty className="py-8 text-center text-sm text-muted-foreground">
              No results found.
            </Command.Empty>

            {/* Navigation group */}
            <Command.Group
              heading="Navigation"
              className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-muted-foreground/70"
            >
              {NAV_COMMANDS.map((item) => {
                const Icon = item.icon;
                return (
                  <Command.Item
                    key={item.to}
                    value={item.label}
                    onSelect={() => runCommand(() => navigate({ to: item.to }))}
                    className="group flex items-center gap-3 rounded-md px-2 py-2 text-sm cursor-pointer select-none aria-selected:bg-accent aria-selected:text-accent-foreground transition-colors"
                  >
                    <Icon className="h-4 w-4 shrink-0 text-muted-foreground group-aria-selected:text-accent-foreground transition-colors" aria-hidden="true" />
                    <span className="flex-1">{item.label}</span>
                  </Command.Item>
                );
              })}
            </Command.Group>

            {/* Actions group */}
            <Command.Group
              heading="Actions"
              className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-muted-foreground/70"
            >
              {ACTION_COMMANDS.map((action) => {
                const Icon = action.icon;
                return (
                  <Command.Item
                    key={action.id}
                    value={action.label}
                    onSelect={() =>
                      runCommand(() => {
                        if (action.id === "open-backup") {
                          navigate({ to: "/settings" });
                          return;
                        }
                        if (action.id === "open-snapshots") {
                          navigate({ to: "/scribble" });
                          setTimeout(() => {
                            window.dispatchEvent(
                              new CustomEvent("vibevox:command", { detail: { action: "open-snapshots" } }),
                            );
                          }, 80);
                          return;
                        }
                        window.dispatchEvent(
                          new CustomEvent("vibevox:command", {
                            detail: { action: action.id },
                          }),
                        );
                      })
                    }
                    className="group flex items-center gap-3 rounded-md px-2 py-2 text-sm cursor-pointer select-none aria-selected:bg-accent aria-selected:text-accent-foreground transition-colors"
                  >
                    <Icon className="h-4 w-4 shrink-0 text-muted-foreground group-aria-selected:text-accent-foreground transition-colors" aria-hidden="true" />
                    <span className="flex-1">{action.label}</span>
                  </Command.Item>
                );
              })}
            </Command.Group>

            {/* Recent Tracks group */}
            {tracks.length > 0 && (
              <Command.Group
                heading="Recent Tracks"
                className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-muted-foreground/70"
              >
                {tracks.map((track) => (
                  <Command.Item
                    key={track.id}
                    value={track.title}
                    onSelect={() =>
                      runCommand(() =>
                        navigate({ to: "/track/$id", params: { id: track.id } }),
                      )
                    }
                    className="group flex items-center gap-3 rounded-md px-2 py-2 text-sm cursor-pointer select-none aria-selected:bg-accent aria-selected:text-accent-foreground transition-colors"
                  >
                    <FileText className="h-4 w-4 shrink-0 text-muted-foreground group-aria-selected:text-accent-foreground transition-colors" aria-hidden="true" />
                    <span className="flex-1 truncate">{track.title}</span>
                    <span className="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-mono text-muted-foreground bg-muted/50 border border-border/40 group-aria-selected:text-accent-foreground group-aria-selected:bg-accent-foreground/10 group-aria-selected:border-accent-foreground/20 transition-colors">
                      {track.status}
                    </span>
                  </Command.Item>
                ))}
              </Command.Group>
            )}

            {/* Deep search groups — shown while typing so default view stays clean */}
            {hasQuery && draftLines.length > 0 && (
              <Command.Group
                heading="VibeLyrics Draft"
                className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-muted-foreground/70"
              >
                {draftLines.map((line, i) => (
                  <Command.Item
                    key={`draft-${i}`}
                    value={`draft ${line}`}
                    onSelect={() => runCommand(() => navigate({ to: "/scribble" }))}
                    className="group flex items-center gap-3 rounded-md px-2 py-2 text-sm cursor-pointer select-none aria-selected:bg-accent aria-selected:text-accent-foreground transition-colors"
                  >
                    <Sparkles className="h-3.5 w-3.5 shrink-0 text-primary group-aria-selected:text-accent-foreground" aria-hidden="true" />
                    <span className="flex-1 truncate">{line}</span>
                  </Command.Item>
                ))}
              </Command.Group>
            )}

            {hasQuery && lyricHits.length > 0 && (
              <Command.Group
                heading="Lyric Lines"
                className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-muted-foreground/70"
              >
                {lyricHits.map((hit) => (
                  <Command.Item
                    key={hit.key}
                    value={`lyric ${hit.line} ${hit.trackTitle}`}
                    onSelect={() =>
                      runCommand(() =>
                        navigate({ to: "/track/$id", params: { id: hit.trackId } }),
                      )
                    }
                    className="group flex items-center gap-3 rounded-md px-2 py-2 text-sm cursor-pointer select-none aria-selected:bg-accent aria-selected:text-accent-foreground transition-colors"
                  >
                    <Quote className="h-3.5 w-3.5 shrink-0 text-muted-foreground group-aria-selected:text-accent-foreground" aria-hidden="true" />
                    <span className="flex-1 truncate">{hit.line}</span>
                    <span className="shrink-0 max-w-[120px] truncate text-[10px] font-mono text-muted-foreground group-aria-selected:text-accent-foreground">
                      {hit.trackTitle}
                    </span>
                  </Command.Item>
                ))}
              </Command.Group>
            )}

            {hasQuery && journalEntries.length > 0 && (
              <Command.Group
                heading="Journal Thoughts"
                className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-muted-foreground/70"
              >
                {journalEntries.map((entry) => (
                  <Command.Item
                    key={entry.id}
                    value={`journal ${entry.mood} ${entry.content}`}
                    onSelect={() => runCommand(() => navigate({ to: "/journal" }))}
                    className="group flex items-center gap-3 rounded-md px-2 py-2 text-sm cursor-pointer select-none aria-selected:bg-accent aria-selected:text-accent-foreground transition-colors"
                  >
                    <BookOpen className="h-3.5 w-3.5 shrink-0 text-muted-foreground group-aria-selected:text-accent-foreground" aria-hidden="true" />
                    <span className="flex-1 truncate">{entry.content}</span>
                    <span className="shrink-0 text-[10px] font-mono text-muted-foreground group-aria-selected:text-accent-foreground">
                      {entry.mood}
                    </span>
                  </Command.Item>
                ))}
              </Command.Group>
            )}

            {hasQuery && notes.length > 0 && (
              <Command.Group
                heading="Chat Memory Notes"
                className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-muted-foreground/70"
              >
                {notes.map((note) => (
                  <Command.Item
                    key={note.id}
                    value={`note ${note.title} ${note.content}`}
                    onSelect={() => runCommand(() => navigate({ to: "/chat" }))}
                    className="group flex items-center gap-3 rounded-md px-2 py-2 text-sm cursor-pointer select-none aria-selected:bg-accent aria-selected:text-accent-foreground transition-colors"
                  >
                    <StickyNote className="h-3.5 w-3.5 shrink-0 text-muted-foreground group-aria-selected:text-accent-foreground" aria-hidden="true" />
                    <span className="font-medium truncate max-w-[140px]">{note.title}</span>
                    <span className="flex-1 truncate text-xs text-muted-foreground group-aria-selected:text-accent-foreground">
                      {note.content}
                    </span>
                  </Command.Item>
                ))}
              </Command.Group>
            )}
          </Command.List>
        </Command>
      </DialogContent>
    </Dialog>
  );
}
