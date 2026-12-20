import { useEffect, useMemo, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { History, RotateCcw, Trash2, Save, GitCompare } from "lucide-react";
import {
  listSnapshots,
  saveSnapshot,
  deleteSnapshot,
  computeLineDiff,
  type SnapshotEntry,
} from "@/lib/snapshots";
import { toast } from "sonner";

interface SnapshotHistoryDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  docKey: string;
  docTitle?: string;
  currentContent: string;
  onRestore: (content: string, snapshot: SnapshotEntry) => void;
  onCountChange?: (count: number) => void;
}

function formatTimeAgo(ts: number): string {
  const diffSec = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (diffSec < 60) return "just now";
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return new Date(ts).toLocaleDateString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

export function SnapshotHistoryDrawer({
  open,
  onOpenChange,
  docKey,
  docTitle = "Draft",
  currentContent,
  onRestore,
  onCountChange,
}: SnapshotHistoryDrawerProps) {
  const [snapshots, setSnapshots] = useState<SnapshotEntry[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [label, setLabel] = useState("");

  const refresh = () => {
    const list = listSnapshots(docKey);
    setSnapshots(list);
    onCountChange?.(list.length);
    if (list.length > 0 && (!selectedId || !list.some((s) => s.id === selectedId))) {
      setSelectedId(list[0].id);
    }
  };

  useEffect(() => {
    if (open) refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, docKey]);

  const selected = useMemo(
    () => snapshots.find((s) => s.id === selectedId) || null,
    [snapshots, selectedId],
  );

  const diffLines = useMemo(() => {
    if (!selected) return [];
    return computeLineDiff(selected.content, currentContent);
  }, [selected, currentContent]);

  const diffStats = useMemo(() => {
    let added = 0;
    let removed = 0;
    for (const d of diffLines) {
      if (d.kind === "add") added++;
      if (d.kind === "remove") removed++;
    }
    return { added, removed };
  }, [diffLines]);

  function handleSaveCheckpoint() {
    if (!currentContent.trim()) {
      toast.error("Nothing to snapshot yet.");
      return;
    }
    const created = saveSnapshot(docKey, currentContent, {
      label: label.trim() || "Manual checkpoint",
      auto: false,
    });
    if (created) {
      setLabel("");
      setSelectedId(created.id);
      refresh();
      toast.success("Checkpoint saved");
    }
  }

  function handleDelete(id: string) {
    deleteSnapshot(id);
    refresh();
    toast.success("Snapshot removed");
  }

  function handleRestore(snap: SnapshotEntry) {
    // Safety net: always checkpoint current text before overwriting it.
    if (currentContent.trim() && currentContent !== snap.content) {
      saveSnapshot(docKey, currentContent, {
        label: "Before restore",
        auto: true,
      });
    }
    onRestore(snap.content, snap);
    refresh();
    onOpenChange(false);
    toast.success(`Restored "${snap.label}"`);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[95vw] sm:max-w-2xl max-h-[85vh] flex flex-col gap-4 overflow-hidden">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 font-display">
            <History className="h-4 w-4 text-primary" aria-hidden="true" />
            Version History · {docTitle}
          </DialogTitle>
          <DialogDescription>
            Checkpoints save automatically before AI rewrites and restores. Diff compares the selected snapshot against your current text.
          </DialogDescription>
        </DialogHeader>

        {/* Save manual checkpoint */}
        <div className="flex items-center gap-2">
          <Input
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="Checkpoint label (e.g. Hook v2, Pre-bridge)…"
            className="h-9 text-sm"
            onKeyDown={(e) => {
              if (e.key === "Enter") handleSaveCheckpoint();
            }}
          />
          <Button size="sm" onClick={handleSaveCheckpoint} className="shrink-0 gap-1.5 h-9">
            <Save className="h-3.5 w-3.5" aria-hidden="true" />
            Save
          </Button>
        </div>

        {snapshots.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center text-center p-6 border border-dashed border-border/60 rounded-lg text-muted-foreground text-sm gap-2">
            <History className="h-7 w-7 opacity-40" aria-hidden="true" />
            <p>No snapshots yet.</p>
            <p className="text-xs opacity-80">Save a checkpoint above or run an AI rewrite to capture history automatically.</p>
          </div>
        ) : (
          <div className="flex-1 min-h-0 flex flex-col gap-3 overflow-hidden">
            {/* Timeline list */}
            <div className="max-h-44 overflow-y-auto space-y-1.5 pr-1 border-b border-border/50 pb-3">
              {snapshots.map((snap) => {
                const active = snap.id === selected?.id;
                return (
                  <button
                    key={snap.id}
                    type="button"
                    onClick={() => setSelectedId(snap.id)}
                    className={`w-full text-left rounded-md px-3 py-2 border transition-colors flex items-center justify-between gap-2 ${
                      active
                        ? "border-primary/60 bg-primary/10 text-foreground"
                        : "border-border/50 bg-card/40 hover:bg-muted/40 text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-medium truncate text-foreground">{snap.label}</span>
                        {snap.auto && (
                          <Badge variant="outline" className="text-[9px] py-0 px-1 font-mono">
                            auto
                          </Badge>
                        )}
                      </div>
                      <div className="text-[10px] font-mono text-muted-foreground mt-0.5">
                        {formatTimeAgo(snap.createdAt)} · {snap.lineCount} lines · {snap.wordCount} words
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 text-muted-foreground hover:text-destructive"
                        aria-label={`Delete snapshot ${snap.label}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDelete(snap.id);
                        }}
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </Button>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Diff preview */}
            {selected && (
              <div className="flex-1 min-h-0 flex flex-col gap-2 overflow-hidden">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    <GitCompare className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                    <span className="font-mono">
                      <span className="text-emerald-400">+{diffStats.added}</span>{" "}
                      <span className="text-rose-400">-{diffStats.removed}</span> vs current
                    </span>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => handleRestore(selected)}
                    disabled={selected.content === currentContent}
                    className="gap-1.5 h-8"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    Restore this version
                  </Button>
                </div>

                <div className="flex-1 overflow-y-auto rounded-md border border-border/60 bg-background/60 font-mono text-xs leading-relaxed">
                  {diffLines.map((d, idx) => (
                    <div
                      key={idx}
                      className={`px-3 py-0.5 flex gap-2 whitespace-pre-wrap break-words ${
                        d.kind === "add"
                          ? "bg-emerald-500/12 text-emerald-300"
                          : d.kind === "remove"
                            ? "bg-rose-500/12 text-rose-300 line-through opacity-85"
                            : "text-muted-foreground"
                      }`}
                    >
                      <span className="w-4 shrink-0 select-none opacity-60">
                        {d.kind === "add" ? "+" : d.kind === "remove" ? "−" : " "}
                      </span>
                      <span className="flex-1">{d.text || " "}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
