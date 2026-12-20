import { useNavigate } from "@tanstack/react-router";
import { useState, useEffect } from "react";
import { Command } from "cmdk";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { listTracks, type LocalTrack } from "@/lib/local-store";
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
} from "lucide-react";

interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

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
] as const;

export function CommandPalette({ open, onOpenChange }: CommandPaletteProps) {
  const navigate = useNavigate();
  const [tracks, setTracks] = useState<LocalTrack[]>([]);

  // SSR-safe platform detection for shortcut hint
  const isMac = useIsMac();

  // Load recent tracks from IndexedDB when palette opens
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    listTracks().then((all) => {
      if (cancelled) return;
      const sorted = [...all]
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .slice(0, 8);
      setTracks(sorted);
    });
    return () => {
      cancelled = true;
    };
  }, [open]);

  const runCommand = (cb: () => void) => {
    onOpenChange(false);
    cb();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="p-0 gap-0 max-w-[540px] overflow-hidden border-border/60 bg-background/95 backdrop-blur-xl shadow-2xl [&>button]:hidden">
        <DialogTitle className="sr-only">Command Palette</DialogTitle>
        <DialogDescription className="sr-only">Search navigation, actions, and recent tracks.</DialogDescription>
        <Command
          className="flex flex-col"
          loop
        >
          {/* Search input */}
          <div className="flex items-center border-b border-border/50 px-3">
            <Search className="h-4 w-4 shrink-0 text-muted-foreground/60" aria-hidden="true" />
            <Command.Input
              autoFocus
              placeholder="Type a command or search…"
              className="flex h-12 w-full bg-transparent py-3 pl-2 text-sm outline-none placeholder:text-muted-foreground/50"
            />
            <kbd className="pointer-events-none shrink-0 select-none rounded border border-border/60 bg-muted/40 px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
              {isMac ? "⌘K" : "Ctrl+K"}
            </kbd>
          </div>

          <Command.List className="max-h-[360px] overflow-y-auto overscroll-contain p-2">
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
                    onSelect={() =>
                      runCommand(() => navigate({ to: item.to }))
                    }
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
                        // Dispatch custom events that other components can listen to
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
          </Command.List>
        </Command>
      </DialogContent>
    </Dialog>
  );
}
