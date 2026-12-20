import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Scissors, Sparkles, Flame, Languages, Loader2, Check, X } from "lucide-react";
import { runLineAction, type LineActionKind, type LineActionResult } from "@/lib/line-actions";
import { countSyllables } from "@/lib/lyrics-analysis";

interface LineActionToolbarProps {
  activeLine: string;
  context?: string;
  onReplaceLine: (nextLine: string) => void;
}

const QUICK_ACTIONS: Array<{
  kind: LineActionKind;
  label: string;
  icon: typeof Scissors;
}> = [
  { kind: "tighten", label: "Tighten", icon: Scissors },
  { kind: "rhyme", label: "Multi Rhyme", icon: Sparkles },
  { kind: "punchline", label: "Punch Up", icon: Flame },
  { kind: "vibe-hinglish", label: "Hinglish", icon: Languages },
  { kind: "vibe-kanglish", label: "Kanglish", icon: Languages },
];

export function LineActionToolbar({ activeLine, context, onReplaceLine }: LineActionToolbarProps) {
  const [busy, setBusy] = useState<LineActionKind | null>(null);
  const [result, setResult] = useState<LineActionResult | null>(null);

  const trimmed = activeLine.trim();
  if (!trimmed) return null;

  async function trigger(kind: LineActionKind) {
    setBusy(kind);
    try {
      const res = await runLineAction(trimmed, kind, context);
      setResult(res);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="rounded-lg border border-border/60 bg-card/80 backdrop-blur-sm px-2.5 py-2 space-y-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground mr-1">
          Line ({countSyllables(trimmed)} syl)
        </span>
        {QUICK_ACTIONS.map(({ kind, label, icon: Icon }) => (
          <Button
            key={kind}
            type="button"
            variant={result?.action === kind ? "default" : "outline"}
            size="sm"
            disabled={busy !== null}
            onClick={() => trigger(kind)}
            className="h-6 px-2 text-[11px] gap-1"
          >
            {busy === kind ? (
              <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
            ) : (
              <Icon className="h-3 w-3" aria-hidden="true" />
            )}
            {label}
          </Button>
        ))}
        {result && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-6 w-6 ml-auto text-muted-foreground"
            aria-label="Close line suggestions"
            onClick={() => setResult(null)}
          >
            <X className="h-3 w-3" aria-hidden="true" />
          </Button>
        )}
      </div>

      {result && result.options.length > 0 && (
        <div className="space-y-1 pt-1 border-t border-border/40">
          <div className="flex items-center justify-between">
            <span className="text-[10px] text-muted-foreground">
              Click any variation to replace active bar (auto-saves a snapshot):
            </span>
            <Badge variant="outline" className="text-[9px] font-mono py-0 px-1.5">
              {result.engine === "llm" ? "AI" : "offline"}
            </Badge>
          </div>
          {result.options.map((opt, idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => {
                onReplaceLine(opt);
                setResult(null);
              }}
              className="w-full text-left flex items-center justify-between gap-2 rounded-md border border-border/40 bg-background/60 hover:border-primary/60 hover:bg-primary/10 px-2.5 py-1.5 text-xs transition-colors group"
            >
              <span className="truncate">{opt}</span>
              <span className="flex items-center gap-1.5 shrink-0 text-[10px] font-mono text-muted-foreground group-hover:text-primary">
                {countSyllables(opt)} syl
                <Check className="h-3 w-3 opacity-0 group-hover:opacity-100" aria-hidden="true" />
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
