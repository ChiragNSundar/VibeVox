import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { z } from "zod";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { getTrack, regenerateLyrics, deleteTrack, rewriteBar, updateBar } from "@/lib/tracks.functions";
import { getDeviceId } from "@/lib/device-id";
import {
  countSyllables, endRhymeKey, rhymeScheme, classifyScheme,
  DEFAULT_BRIEF,
  type StyleBrief, type CadenceMap, type QualityScore,
} from "@/lib/lyrics-analysis";
import { StyleBriefForm } from "@/components/StyleBriefForm";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  TooltipProvider,
} from "@/components/ui/tooltip";
import { Loader2, RefreshCw, Trash2, ChevronDown, Sliders, BookOpen, Zap, History } from "lucide-react";
import { toast } from "sonner";
import { useEffect, useMemo, useState, useCallback, useRef } from "react";
import { addToStyleMemory, sampleStyleExamples, addBurnedPhrasesFromBars, loadBurnedPhrases, loadBurnedVowels } from "@/lib/style-memory";
import { recallStyleExamples, buildRecallQuery } from "@/lib/style-recall";
import { Skeleton } from "@/components/ui/skeleton";
import { PocketGrid, type BarPocketItem } from "@/components/PocketGrid";
import { analyzeRepetition } from "@/lib/track-analytics";

import { getTrack as getLocalTrack, isLocalOnly, getDeviceId as getLocalDeviceId, runLocalPipeline, type LocalTrack } from "@/lib/local-store";
import { type ProgressEvent } from "@/lib/local-pipeline";
import { useNotifications } from "@/hooks/use-notifications";
import { useShortcuts } from "@/hooks/use-shortcuts";
import { loadLlmConfig } from "@/lib/llm-config";

// Extracted track sub-components
import { BarRow, type BarVersion, type BarProposal, type RewriteOpts } from "@/components/track/BarRow";
import { TrackScorecard } from "@/components/track/TrackScorecard";
import { TrackToolbar } from "@/components/track/TrackToolbar";
import { BulkRewriteBar, type BulkOpts, DEFAULT_BULK_OPTS } from "@/components/track/BulkRewriteBar";
import { RhymeLookup } from "@/components/RhymeLookup";
import { JournalDrawer } from "@/components/journal";
import { StudioArsenalDrawer } from "@/components/studio-arsenal";
import { SnapshotHistoryDrawer } from "@/components/SnapshotHistoryDrawer";
import { saveSnapshot, listSnapshots } from "@/lib/snapshots";
import { highlightLyrics, getStanzaRhymeScheme, type RhymeVisionMode } from "@/lib/rhyme-highlighter";
import { getLineStressAnalysis } from "@/lib/cadence-flow";
import { scoreComplexity, detectSemanticDrift } from "@/lib/diagnostics";

type Lyrics = { title: string; sections: { type: string; lines: string[] }[] };

const trackSearchSchema = z.object({
  bar: z.number().catch(0).optional(),
  mode: z.enum(["edit", "view"]).catch("edit").optional(),
});

export const Route = createFileRoute("/_app/track/$id")({
  head: () => ({ meta: [{ title: "Track · VibeVox" }] }),
  validateSearch: trackSearchSchema,
  component: TrackPage,
  errorComponent: ({ error }) => {
    console.error("Track page error:", error);
    return (
      <div className="max-w-md mx-auto text-center space-y-4 py-16">
        <Card className="p-8 space-y-4 border-dashed">
          <div className="text-4xl">🎵</div>
          <h2 className="text-xl font-bold">Track Not Found</h2>
          <p className="text-sm text-muted-foreground">
            This track could not be loaded from studio memory.
          </p>
          <Button onClick={() => window.location.href = "/library"}>Return to Track Library</Button>
        </Card>
      </div>
    );
  },
});

// Local-only per-track state. Lives in localStorage.
// - locked: bars protected from rewrite
// - proposal: pending rewrite alternates + which one is currently shown
// - history: append-only list of prior bar texts (newest first), so accepted
//   rewrites and manual edits can be reverted bar-by-bar without a full regen.
// BarVersion and BarProposal types are now exported from @/components/track/BarRow
type BarLocalState = {
  locked: Record<number, boolean>;
  proposal: Record<number, BarProposal | undefined>;
  history: Record<number, BarVersion[]>;
  stressOverrides: Record<number, Record<number, "/" | "x">>;
};
function loadLocal(trackId: string): BarLocalState {
  if (typeof localStorage === "undefined") return { locked: {}, proposal: {}, history: {}, stressOverrides: {} };
  try {
    const raw = localStorage.getItem(`voxscript:track-local:${trackId}`);
    if (!raw) return { locked: {}, proposal: {}, history: {}, stressOverrides: {} };
    const parsed = JSON.parse(raw);
    // Back-compat: old shape stored proposal as { original, proposed }.
    const proposal: Record<number, BarProposal | undefined> = {};
    for (const [k, v] of Object.entries(parsed.proposal ?? {})) {
      const p = v as { original?: string; proposed?: string; proposals?: string[]; selectedIdx?: number } | undefined;
      if (!p) continue;
      if (Array.isArray(p.proposals)) {
        proposal[Number(k)] = { original: p.original ?? "", proposals: p.proposals, selectedIdx: p.selectedIdx ?? 0 };
      } else if (p.proposed) {
        proposal[Number(k)] = { original: p.original ?? "", proposals: [p.proposed], selectedIdx: 0 };
      }
    }
    return {
      locked: parsed.locked ?? {},
      proposal,
      history: parsed.history ?? {},
      stressOverrides: parsed.stressOverrides ?? {},
    };
  } catch { return { locked: {}, proposal: {}, history: {}, stressOverrides: {} }; }
}
function saveLocal(trackId: string, state: BarLocalState) {
  if (typeof localStorage === "undefined") return;
  try { localStorage.setItem(`voxscript:track-local:${trackId}`, JSON.stringify(state)); } catch { /* quota */ }
}



// Undo/redo. A bar-scoped action captures the slice of local state for one
// bar plus the server text before/after, so we can re-apply or invert without
// re-running any pipeline. Stacks live in memory only (intentional — refresh
// is its own kind of reset).
type BarSlice = {
  proposal?: BarProposal;
  history: BarVersion[];
  locked: boolean;
  stressOverride?: Record<number, "/" | "x">;
};
type UndoAction = {
  label: string;
  barIndex: number;
  serverBefore: string;
  serverAfter: string;
  sliceBefore: BarSlice;
  sliceAfter: BarSlice;
};
function getSlice(s: BarLocalState, i: number): BarSlice {
  return {
    proposal: s.proposal[i],
    history: s.history[i] ?? [],
    locked: !!s.locked[i],
    stressOverride: s.stressOverrides?.[i],
  };
}
function applySlice(s: BarLocalState, i: number, slice: BarSlice): BarLocalState {
  const proposal = { ...s.proposal };
  if (slice.proposal) proposal[i] = slice.proposal; else delete proposal[i];
  const history = { ...s.history, [i]: slice.history };
  const locked = { ...s.locked };
  if (slice.locked) locked[i] = true; else delete locked[i];
  const stressOverrides = { ...(s.stressOverrides ?? {}) };
  if (slice.stressOverride) stressOverrides[i] = slice.stressOverride; else delete stressOverrides[i];
  return { proposal, history, locked, stressOverrides };
}


// BulkOpts and DEFAULT_BULK_OPTS are now imported from @/components/track/BulkRewriteBar
type BulkPersist = { selectMode: boolean; selectedBars: number[]; bulkOpts: BulkOpts };
function bulkKey(trackId: string) { return `voxscript:track-bulk:${trackId}`; }
function loadBulk(trackId: string): BulkPersist {
  if (typeof localStorage === "undefined") return { selectMode: false, selectedBars: [], bulkOpts: DEFAULT_BULK_OPTS };
  try {
    const raw = localStorage.getItem(bulkKey(trackId));
    if (!raw) return { selectMode: false, selectedBars: [], bulkOpts: DEFAULT_BULK_OPTS };
    const p = JSON.parse(raw) as Partial<BulkPersist>;
    return {
      selectMode: !!p.selectMode,
      selectedBars: Array.isArray(p.selectedBars) ? p.selectedBars.filter((n) => typeof n === "number") : [],
      bulkOpts: { ...DEFAULT_BULK_OPTS, ...(p.bulkOpts ?? {}) },
    };
  } catch { return { selectMode: false, selectedBars: [], bulkOpts: DEFAULT_BULK_OPTS }; }
}
function saveBulk(trackId: string, state: BulkPersist) {
  if (typeof localStorage === "undefined") return;
  try { localStorage.setItem(bulkKey(trackId), JSON.stringify(state)); } catch { /* quota */ }
}

function TrackPage() {
  const { id } = Route.useParams();
  const navigate = useNavigate();
  const { addNotification } = useNotifications();
  const qc = useQueryClient();
  const fetchTrack = useServerFn(getTrack);
  const regenFn = useServerFn(regenerateLyrics);
  const deleteFn = useServerFn(deleteTrack);
  const rewriteFn = useServerFn(rewriteBar);
  const updateFn = useServerFn(updateBar);
  const [busy, setBusy] = useState(false);
  const [editingBrief, setEditingBrief] = useState(false);
  const [briefDraft, setBriefDraft] = useState<StyleBrief>(DEFAULT_BRIEF);
  const [local, setLocal] = useState<BarLocalState>(() => loadLocal(id));
  const [rewritingIdx, setRewritingIdx] = useState<number | null>(null);
  const initialBulk = useMemo(() => loadBulk(id), [id]);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedBars, setSelectedBars] = useState<Set<number>>(new Set());
  const [journalDrawerOpen, setJournalDrawerOpen] = useState(false);
  const [arsenalOpen, setArsenalOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [snapshotCount, setSnapshotCount] = useState(0);
  const [bulkPending, setBulkPending] = useState<Set<number>>(() => new Set());
  const [bulkRunning, setBulkRunning] = useState(false);
  const [bulkOpts, setBulkOpts] = useState<BulkOpts>(initialBulk.bulkOpts);
  const [undoStack, setUndoStack] = useState<UndoAction[]>([]);
  const [redoStack, setRedoStack] = useState<UndoAction[]>([]);
  const UNDO_MAX = 100;
  const pushAction = useCallback((act: UndoAction) => {
    setUndoStack((s) => [...s, act].slice(-UNDO_MAX));
    setRedoStack([]);
  }, []);

  useEffect(() => { saveLocal(id, local); }, [id, local]);
  useEffect(() => {
    saveBulk(id, { selectMode, selectedBars: Array.from(selectedBars), bulkOpts });
  }, [id, selectMode, selectedBars, bulkOpts]);

  const [isClient, setIsClient] = useState(false);
  useEffect(() => { setIsClient(true); }, []);

  // Load track from local store first, then fall back to server
  const { data: trackData, isLoading: isQueryLoading } = useQuery({
    queryKey: ["track", id],
    enabled: isClient,
    staleTime: 0,
    refetchOnMount: "always",
    queryFn: async () => {
      if (typeof window === "undefined") return null;
      try {
        for (let i = 0; i < 10; i++) {
          const localTrack = await getLocalTrack(id);
          if (localTrack) return { ...localTrack, isLocal: true };
          await new Promise((r) => setTimeout(r, 200));
        }
        if (!isLocalOnly()) {
          const cloud = await fetchTrack({ data: { deviceId: getDeviceId(), id } }).catch(() => null);
          if (cloud) return { ...cloud, isLocal: false };
        }
      } catch {
        /* ignore */
      }
      return null;
    },
    refetchInterval: (q) => {
      const t = q.state.data as { status?: string } | undefined;
      return t && t.status !== "done" && t.status !== "error" ? 2500 : false;
    },
  });

  const isLoading = !isClient || isQueryLoading;

  const isLocalTrack = Boolean(trackData?.isLocal);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let createdUrl: string | null = null;

    async function loadAudio() {
      const url = (trackData as any)?.audio_url;
      if (url) {
        if (active) setAudioUrl(url);
        return;
      }
      const key = (trackData as any)?.audioKey;
      if (key) {
        try {
          const blob = await getLocalBlob(key);
          if (blob && active) {
            createdUrl = URL.createObjectURL(blob);
            setAudioUrl(createdUrl);
          }
        } catch (e) {
          console.warn("Failed to load local audio blob:", e);
        }
      } else {
        if (active) setAudioUrl(null);
      }
    }

    loadAudio();

    return () => {
      active = false;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [trackData]);

  const safeParseJson = (val: any) => {
    if (!val) return null;
    if (typeof val === "string") {
      try {
        return JSON.parse(val);
      } catch {
        return null;
      }
    }
    return val;
  };

  const normalizedLyrics = useMemo(() => {
    const raw = safeParseJson(trackData?.lyrics ?? (trackData as any)?.lyrics);
    if (!raw) return null;
    let title = raw.title || "Untitled";
    let sections: Array<{ type: string; lines: string[] }> = [];

    if (Array.isArray(raw.sections)) {
      sections = raw.sections.map((s: any) => ({
        type: s?.type || "verse",
        lines: Array.isArray(s?.lines) ? s.lines.map(String) : [],
      }));
    } else if (Array.isArray(raw.lines)) {
      sections = [{ type: "verse", lines: raw.lines.map(String) }];
    } else if (typeof raw === "string") {
      sections = [{ type: "verse", lines: [raw] }];
    }

    if (!sections.length) {
      sections = [{ type: "verse", lines: [] }];
    }

    return { title, sections };
  }, [trackData]);

  const lyrics = normalizedLyrics;

  const cadence = useMemo(() => {
    const raw = safeParseJson((trackData as any)?.cadenceMap ?? (trackData as any)?.cadence_map ?? (trackData as any)?.cadence);
    if (!raw) return null;
    return {
      bars: Array.isArray(raw.bars) ? raw.bars : [],
      detectedVibe: raw.detectedVibe || "melodic",
      detectedKeyPhrases: Array.isArray(raw.detectedKeyPhrases) ? raw.detectedKeyPhrases : [],
    };
  }, [trackData]);

  const quality = useMemo(() => safeParseJson((trackData as any)?.quality), [trackData]);
  const styleBrief = useMemo(() => safeParseJson((trackData as any)?.styleBrief ?? (trackData as any)?.style_brief), [trackData]);
  const isProcessing = trackData ? (trackData.status !== "done" && trackData.status !== "error") : true;

  const flatLines = useMemo(() => lyrics ? lyrics.sections.flatMap((s) => s.lines) : [], [lyrics]);

  const lineStressMap = useMemo(() => {
    return flatLines.map((l) => getLineStressAnalysis(l));
  }, [flatLines]);

  const complexityResult = useMemo(() => {
    if (flatLines.length < 2) return null;
    return scoreComplexity(flatLines);
  }, [flatLines]);

  const semanticDrift = useMemo(() => {
    if (flatLines.length < 6) return null;
    return detectSemanticDrift(flatLines, lyrics?.title || styleBrief?.topic || "");
  }, [flatLines, lyrics?.title, styleBrief?.topic]);

  const handleToggleStressOverride = (barIndex: number, sylIdx: number) => {
    const currentOverrides = local.stressOverrides?.[barIndex] ?? {};
    const originalChar = lineStressMap[barIndex]?.chars[sylIdx] || "x";
    const currentChar = currentOverrides[sylIdx] || originalChar;
    const toggled = currentChar === "/" ? "x" : "/";

    const nextOverrides = { ...currentOverrides, [sylIdx]: toggled };
    const before = local;
    const sliceBefore = getSlice(before, barIndex);

    const nextLocal: BarLocalState = {
      ...before,
      stressOverrides: {
        ...(before.stressOverrides ?? {}),
        [barIndex]: nextOverrides,
      },
    };
    saveLocal(id, nextLocal);
    setLocal(nextLocal);

    const sliceAfter = getSlice(nextLocal, barIndex);
    pushAction({
      label: `Toggle stress pulse bar #${barIndex + 1}`,
      barIndex,
      serverBefore: flatLines[barIndex] || "",
      serverAfter: flatLines[barIndex] || "",
      sliceBefore,
      sliceAfter,
    });
  };

  const handleResetStressOverrides = (barIndex: number) => {
    const before = local;
    const sliceBefore = getSlice(before, barIndex);
    const nextOverrides = { ...(before.stressOverrides ?? {}) };
    delete nextOverrides[barIndex];

    const nextLocal: BarLocalState = {
      ...before,
      stressOverrides: nextOverrides,
    };
    saveLocal(id, nextLocal);
    setLocal(nextLocal);

    const sliceAfter = getSlice(nextLocal, barIndex);
    pushAction({
      label: `Reset stress pattern bar #${barIndex + 1}`,
      barIndex,
      serverBefore: flatLines[barIndex] || "",
      serverAfter: flatLines[barIndex] || "",
      sliceBefore,
      sliceAfter,
    });
  };

  const barPocketItems = useMemo<BarPocketItem[]>(() => {
    if (!flatLines.length) return [];
    return flatLines.map((line, idx) => ({
      index: idx,
      text: line,
      syllables: countSyllables(line),
      endSound: endRhymeKey(line),
      stressPattern: lineStressMap[idx]?.rawPattern,
    }));
  }, [flatLines, lineStressMap]);
  const scheme = useMemo(() => classifyScheme(rhymeScheme(flatLines)), [flatLines]);
  const warnings = useMemo(() => analyzeRepetition(flatLines), [flatLines]);
  const badBarSet = useMemo(() => {
    const s = new Set<number>();
    for (const w of warnings) for (const i of w.badBarIndices) s.add(i);
    return s;
  }, [warnings]);
  const [focusedBar, setFocusedBar] = useState<number | null>(null);
  const focusedBarRef = useRef<number | null>(null);
  useEffect(() => { focusedBarRef.current = focusedBar; }, [focusedBar]);

  // Rhyme Vision & Highlighting state
  const [rhymeVision, setRhymeVision] = useState<RhymeVisionMode>("standard");
  const [rhymeLookupWord, setRhymeLookupWord] = useState("");
  const [rhymeLookupOpen, setRhymeLookupOpen] = useState(false);

  const highlightedResults = useMemo(() => {
    if (!flatLines.length) return [];
    return highlightLyrics(flatLines, rhymeVision);
  }, [flatLines, rhymeVision]);

  const stanzaScheme = useMemo(() => {
    if (!flatLines.length) return { raw: "", name: "", lineLetters: [], colors: [] };
    return getStanzaRhymeScheme(flatLines);
  }, [flatLines]);

  // Auto-harvest into style memory when the track scores Drake-tier.
  useEffect(() => {
    if (!lyrics || !trackData || trackData.status !== "done") return;
    const score = quality?.drakeScore ?? 0;
    if (score >= 8.0) {
      const bars = lyrics.sections.flatMap((s) => s.lines);
      const vibe = (cadence as (CadenceMap & { detectedVibe?: string }) | null)?.detectedVibe;
      addToStyleMemory({
        title: lyrics.title,
        drakeScore: score,
        vibe,
        genre: styleBrief?.genre,
        attitude: styleBrief?.attitude,
        bars,
      });
      addBurnedPhrasesFromBars(bars);
    }
  }, [trackData?.status, id]); // eslint-disable-line react-hooks/exhaustive-deps

  const getUpdatedLocalTrack = (newLyricsObj: any, newCadenceObj?: any, newQualityObj?: any): LocalTrack => {
    const t = trackData as any;
    return {
      id: t?.id || id,
      deviceId: t?.deviceId || getLocalDeviceId(),
      title: newLyricsObj?.title || t?.title || "Untitled",
      status: t?.status || "done",
      bpm: t?.bpm,
      beatsPerBar: t?.beatsPerBar,
      createdAt: t?.createdAt || Date.now(),
      updatedAt: Date.now(),
      transcript: t?.transcript || t?.raw_transcript || "",
      briefJson: typeof t?.briefJson === "string" ? t.briefJson : JSON.stringify(t?.briefJson ?? {}),
      audioKey: t?.audioKey,
      lyrics: typeof newLyricsObj === "string" ? newLyricsObj : JSON.stringify(newLyricsObj),
      cadenceMap: typeof newCadenceObj === "string" ? newCadenceObj : JSON.stringify(newCadenceObj ?? t?.cadenceMap ?? cadence ?? {}),
      quality: typeof newQualityObj === "string" ? newQualityObj : JSON.stringify(newQualityObj ?? t?.quality ?? quality ?? {}),
      styleBrief: typeof t?.styleBrief === "string" ? t.styleBrief : JSON.stringify(t?.styleBrief ?? styleBrief ?? {}),
    };
  };

  const updateBarText = async (barIndex: number, newText: string) => {
    if (!lyrics) return;
    const currentLine = flatLines[barIndex] || "";
    if (currentLine.trim() === newText.trim()) return;
    try {
      if (isLocalTrack) {
        let lineIdx = 0;
        let found = false;
        for (const section of lyrics.sections) {
          for (let i = 0; i < section.lines.length; i++) {
            if (lineIdx === barIndex) {
              section.lines[i] = newText;
              found = true;
              break;
            }
            lineIdx++;
          }
          if (found) break;
        }
        const updatedTrack = getUpdatedLocalTrack(lyrics);
        await putLocalTrack(updatedTrack);
      } else {
        await updateFn({ data: { deviceId: getDeviceId(), trackId: id, barIndex, text: newText } });
      }
      const before = local;
      const prevHist = before.history[barIndex] ?? [];
      const entry: BarVersion = { text: currentLine, ts: Date.now(), source: "manual" };
      const nextHist = [entry, ...prevHist].slice(0, 12);
      setLocal((s) => ({ ...s, history: { ...s.history, [barIndex]: nextHist } }));
      qc.invalidateQueries({ queryKey: ["track", id] });
      toast.success("Bar updated");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to update bar");
    }
  };

  const regenerate = async (override?: StyleBrief) => {
    setBusy(true);
    try {
      const effectiveBrief = override ?? styleBrief ?? undefined;
      if (isLocalTrack) {
        const config = loadLlmConfig();
        const transcript = (trackData as any)?.transcript || (trackData as any)?.raw_transcript || "";
        if (!transcript) throw new Error("No transcript available for local regeneration");
        const result = await runLocalPipeline(config, transcript, effectiveBrief, (e: ProgressEvent) => addNotification(e));
        const updatedTrack = getUpdatedLocalTrack(result.lyrics, result.cadence, result.quality);
        await putLocalTrack(updatedTrack);
        qc.invalidateQueries({ queryKey: ["track", id] });
        qc.invalidateQueries({ queryKey: ["tracks"] });
        toast.success("Rewriting with the new brief…");
        setEditingBrief(false);
        return;
      }
      const transcript = (trackData as any)?.raw_transcript || (trackData as any)?.transcript;
      const query = buildRecallQuery({
        transcript: transcript || undefined,
        topic: effectiveBrief?.topic,
        attitude: effectiveBrief?.attitude,
        customSlang: effectiveBrief?.customSlang,
        genre: effectiveBrief?.genre,
      });
      const recalled = query
        ? await recallStyleExamples(query, { count: 3, filter: { genre: effectiveBrief?.genre } })
        : [];
      const styleExamples = recalled.length ? recalled : sampleStyleExamples(3, { genre: effectiveBrief?.genre });
      const burnedPhrases = loadBurnedPhrases().slice(0, 40);
      const burnedVowels = loadBurnedVowels().slice(0, 30);
      await regenFn({
        data: { deviceId: getDeviceId(), trackId: id, styleBrief: override ?? styleBrief ?? undefined, styleExamples, burnedPhrases, burnedVowels },
      });
      qc.invalidateQueries({ queryKey: ["track", id] });
      toast.success("Rewriting with the new brief…");
      setEditingBrief(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed");
    } finally {
      setBusy(false);
    }
  };

  const onDelete = async () => {
    if (!confirm("Delete this track?")) return;
    try {
      if (isLocalTrack) {
        await deleteLocalTrack(id);
        qc.invalidateQueries({ queryKey: ["tracks", "local"] });
      } else {
        await deleteFn({ data: { deviceId: getDeviceId(), id } });
        qc.invalidateQueries({ queryKey: ["tracks"] });
      }
      navigate({ to: "/library" });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed");
    }
  };



  const rewriteWeakestAxis = () => {
    if (!quality?.councilByRole) return;
    const weakest = Object.entries(quality.councilByRole).sort((a: any, b: any) => Number(a[1]) - Number(b[1]))[0];
    if (!weakest) return;
    const [role] = weakest;
    const directive: Record<string, string> = {
      pocket: "Lock the cadence harder — every bar must hit syllable target ±0 and stress where the mumble stressed. Kill any bar that jaw-breaks.",
      wordplay: "Push wordplay: 2-3 syllable end-rhymes, internal rhymes inside every bar, at least two double-entendres in the verse.",
      authenticity: "Strip every cliché and AI-tell. Make it sound like a real human artist with a specific voice — concrete brands/places/objects, not abstractions.",
    };
    const augmented: StyleBrief = {
      ...DEFAULT_BRIEF,
      ...(styleBrief ?? {}),
      structuralRules: [(styleBrief?.structuralRules ?? "").trim(), directive[role] ?? ""].filter(Boolean).join("\n"),
    };
    toast.message(`Rewriting to lift "${role}" axis…`);
    regenerate(augmented);
  };


  const runBarRewrite = async (
    barIndex: number,
    original: string,
    opts: RewriteOpts,
    mode: "replace" | "append" = "replace",
  ) => {
    setRewritingIdx(barIndex);
    try {
      let proposals: string[];
      let effectiveCustom = opts.custom || "";
      if (opts.stressPattern || opts.targetSyllables) {
        const cadenceConstraints = [
          opts.targetSyllables ? `Strict cadence constraint: exactly ${opts.targetSyllables} syllables.` : "",
          opts.stressPattern ? `Follow rhythmic stress pattern '${opts.stressPattern}' (/ = stressed beat pulse, x = unstressed).` : "",
        ].filter(Boolean);
        if (cadenceConstraints.length) {
          effectiveCustom = effectiveCustom ? `${effectiveCustom} | ${cadenceConstraints.join(" ")}` : cadenceConstraints.join(" ");
        }
      }

      if (isLocalTrack) {
        // Local rewrite using local pipeline
        const config = loadLlmConfig();
        const transcript = (trackData as any)?.transcript || (trackData as any)?.raw_transcript || "";
        const brief = (trackData as any)?.styleBrief || (trackData as any)?.style_brief || undefined;
        const result = await runLocalPipeline(config, transcript, brief, (e: ProgressEvent) => addNotification(e));
        proposals = result.lyrics.sections.flatMap((s) => s.lines).slice(barIndex, barIndex + opts.count);
      } else {
        const r = await rewriteFn({
          data: {
            deviceId: getDeviceId(),
            trackId: id,
            barIndex,
            count: opts.count,
            options: { keepEndSound: opts.keepEndSound, swapMetaphor: opts.swapMetaphor, raiseDensity: opts.raiseDensity, custom: effectiveCustom },
            burnedPhrases: loadBurnedPhrases().slice(0, 40),
            burnedVowels: loadBurnedVowels().slice(0, 30),
          },
        });
        proposals = (r.proposals && r.proposals.length ? r.proposals : [r.proposal]).filter(Boolean) as string[];
      }
      setLocal((s) => {
        const existing = s.proposal[barIndex];
        const merged = mode === "append" && existing
          ? Array.from(new Set([...existing.proposals, ...proposals]))
          : proposals;
        return {
          ...s,
          proposal: {
            ...s.proposal,
            [barIndex]: { original, proposals: merged, selectedIdx: mode === "append" && existing ? existing.proposals.length : 0 },
          },
        };
      });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Rewrite failed");
    } finally {
      setRewritingIdx(null);
    }
  };

  const selectAlternate = (barIndex: number, delta: number) => {
    setLocal((s) => {
      const p = s.proposal[barIndex];
      if (!p || !p.proposals.length) return s;
      const next = (p.selectedIdx + delta + p.proposals.length) % p.proposals.length;
      return { ...s, proposal: { ...s.proposal, [barIndex]: { ...p, selectedIdx: next } } };
    });
  };

  const acceptProposal = async (barIndex: number, originalLine: string) => {
    const before = local;
    const p = before.proposal[barIndex];
    if (!p) return;
    const chosen = p.proposals[p.selectedIdx];
    if (!chosen) return;
    try {
      if (isLocalTrack) {
        if (!lyrics) return;
        let lineIdx = 0;
        let found = false;
        for (const section of lyrics.sections) {
          for (let i = 0; i < section.lines.length; i++) {
            if (lineIdx === barIndex) {
              section.lines[i] = chosen;
              found = true;
              break;
            }
            lineIdx++;
          }
          if (found) break;
        }
        const updatedTrack = getUpdatedLocalTrack(lyrics);
        await putLocalTrack(updatedTrack);
      } else {
        await updateFn({ data: { deviceId: getDeviceId(), trackId: id, barIndex, text: chosen } });
      }
      const sliceBefore = getSlice(before, barIndex);
      const nextProp = { ...before.proposal };
      delete nextProp[barIndex];
      const prevHist = before.history[barIndex] ?? [];
      const newest = prevHist[0];
      const entry: BarVersion = { text: originalLine, ts: Date.now(), source: newest ? "rewrite" : "original" };
      const nextHist = newest && newest.text === originalLine ? prevHist : [entry, ...prevHist].slice(0, 12);
      const nextState: BarLocalState = { ...before, proposal: nextProp, history: { ...before.history, [barIndex]: nextHist } };
      setLocal(nextState);
      pushAction({
        label: "Accept rewrite", barIndex,
        serverBefore: originalLine, serverAfter: chosen,
        sliceBefore, sliceAfter: getSlice(nextState, barIndex),
      });
      addBurnedPhrasesFromBars([chosen]);
      qc.invalidateQueries({ queryKey: ["track", id] });
      toast.success("Bar updated");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Save failed");
    }
  };

  const restoreVersion = async (barIndex: number, version: BarVersion, currentLine: string) => {
    try {
      if (isLocalTrack) {
        if (!lyrics) return;
        let lineIdx = 0;
        let found = false;
          for (const section of lyrics.sections) {
            for (let i = 0; i < section.lines.length; i++) {
              if (lineIdx === barIndex) {
                section.lines[i] = version.text;
                found = true;
                break;
              }
              lineIdx++;
            }
            if (found) break;
          }
          const updatedTrack = getUpdatedLocalTrack(lyrics);
          await putLocalTrack(updatedTrack);
      } else {
        await updateFn({ data: { deviceId: getDeviceId(), trackId: id, barIndex, text: version.text } });
      }
      const before = local;
      const sliceBefore = getSlice(before, barIndex);
      const prevHist = before.history[barIndex] ?? [];
      const entry: BarVersion = { text: currentLine, ts: Date.now(), source: "rewrite" };
      const nextHist = [entry, ...prevHist.filter((v) => v.ts !== version.ts)].slice(0, 12);
      const nextState: BarLocalState = { ...before, history: { ...before.history, [barIndex]: nextHist } };
      setLocal(nextState);
      pushAction({
        label: "Restore version", barIndex,
        serverBefore: currentLine, serverAfter: version.text,
        sliceBefore, sliceAfter: getSlice(nextState, barIndex),
      });
      qc.invalidateQueries({ queryKey: ["track", id] });
      toast.success("Restored earlier version");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Restore failed");
    }
  };

  const revertProposal = (barIndex: number) => {
    const before = local;
    if (!before.proposal[barIndex]) return;
    const sliceBefore = getSlice(before, barIndex);
    const nextProp = { ...before.proposal };
    delete nextProp[barIndex];
    const nextState: BarLocalState = { ...before, proposal: nextProp };
    setLocal(nextState);
    pushAction({
      label: "Discard alternate", barIndex,
      serverBefore: "", serverAfter: "",
      sliceBefore, sliceAfter: getSlice(nextState, barIndex),
    });
  };

  const doUndo = useCallback(async () => {
    const act = undoStack[undoStack.length - 1];
    if (!act) return;
    try {
      if (act.serverBefore !== act.serverAfter) {
        if (isLocalTrack) {
          if (!lyrics) return;
          let lineIdx = 0;
          let found = false;
          for (const section of lyrics.sections) {
            for (let i = 0; i < section.lines.length; i++) {
              if (lineIdx === act.barIndex) {
                section.lines[i] = act.serverBefore;
                found = true;
                break;
              }
              lineIdx++;
            }
            if (found) break;
          }
          const updatedTrack = getUpdatedLocalTrack(lyrics);
          await putLocalTrack(updatedTrack);
        } else {
          await updateFn({ data: { deviceId: getDeviceId(), trackId: id, barIndex: act.barIndex, text: act.serverBefore } });
        }
        qc.invalidateQueries({ queryKey: ["track", id] });
      }
      setLocal((s) => applySlice(s, act.barIndex, act.sliceBefore));
      setUndoStack((s) => s.slice(0, -1));
      setRedoStack((s) => [...s, act]);
      toast.success(`Undid: ${act.label}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Undo failed");
    }
  }, [undoStack, id, qc, updateFn, isLocalTrack, trackData]);

  const doRedo = useCallback(async () => {
    const act = redoStack[redoStack.length - 1];
    if (!act) return;
    try {
      if (act.serverBefore !== act.serverAfter) {
        if (isLocalTrack) {
          if (!lyrics) return;
          let lineIdx = 0;
          let found = false;
          for (const section of lyrics.sections) {
            for (let i = 0; i < section.lines.length; i++) {
              if (lineIdx === act.barIndex) {
                section.lines[i] = act.serverAfter;
                found = true;
                break;
              }
              lineIdx++;
            }
            if (found) break;
          }
          const updatedTrack = getUpdatedLocalTrack(lyrics);
          await putLocalTrack(updatedTrack);
        } else {
          await updateFn({ data: { deviceId: getDeviceId(), trackId: id, barIndex: act.barIndex, text: act.serverAfter } });
        }
        qc.invalidateQueries({ queryKey: ["track", id] });
      }
      setLocal((s) => applySlice(s, act.barIndex, act.sliceAfter));
      setRedoStack((s) => s.slice(0, -1));
      setUndoStack((s) => [...s, act].slice(-UNDO_MAX));
      toast.success(`Redid: ${act.label}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Redo failed");
    }
  }, [redoStack, id, qc, updateFn, isLocalTrack, trackData]);

  // Track Editor shortcuts
  useShortcuts({
    extra: [
      {
        id: "editor-save",
        group: "Editor",
        key: "s",
        ctrl: true,
        label: "Save / commit snapshot",
        action: () => {
          toast.success("All edits and bar states committed");
          return true;
        },
      },
      {
        id: "editor-bulk",
        group: "Editor",
        key: "b",
        alt: true,
        label: "Toggle bulk select mode",
        action: () => {
          setSelectMode((p) => !p);
          return true;
        },
      },
      {
        id: "editor-undo",
        group: "Editor",
        key: "z",
        ctrl: true,
        label: "Undo bar edit",
        action: () => {
          void doUndo();
          return true;
        },
      },
      {
        id: "editor-redo",
        group: "Editor",
        key: "z",
        ctrl: true,
        shift: true,
        label: "Redo bar edit",
        action: () => {
          void doRedo();
          return true;
        },
      },
    ],
  });



  const toggleLock = (barIndex: number) => {
    setLocal((s) => ({ ...s, locked: { ...s.locked, [barIndex]: !s.locked[barIndex] } }));
  };


  const toggleBarSelected = (barIndex: number) => {
    setSelectedBars((s) => {
      const n = new Set(s);
      if (n.has(barIndex)) n.delete(barIndex); else n.add(barIndex);
      return n;
    });
  };

  const selectAllBars = () => {
    setSelectedBars(new Set(flatLines.map((_, i) => i).filter((i) => !local.locked[i] && flatLines[i]?.trim())));
  };
  const clearSelection = () => setSelectedBars(new Set());

  const exitSelectMode = () => {
    setSelectMode(false);
    setSelectedBars(new Set());
  };

  const runBulkRewrite = async () => {
    const targets = Array.from(selectedBars).filter((i) => !local.locked[i] && flatLines[i]?.trim()).sort((a, b) => a - b);
    if (!targets.length) { toast.error("No eligible bars selected"); return; }
    setBulkRunning(true);
    setBulkPending(new Set(targets));
    const burnedPhrases = loadBurnedPhrases().slice(0, 40);
    const burnedVowels = loadBurnedVowels().slice(0, 30);
    let ok = 0, fail = 0;
    // Bounded concurrency so we don't fan out 30+ requests in parallel.
    const CONC = 4;
    let cursor = 0;
    const worker = async () => {
      while (true) {
        const i = cursor++;
        if (i >= targets.length) return;
        const barIndex = targets[i];
        const original = flatLines[barIndex] ?? "";
        try {
          const r = await rewriteFn({
            data: {
              deviceId: getDeviceId(),
              trackId: id,
              barIndex,
              count: bulkOpts.count,
              options: { keepEndSound: bulkOpts.keepEndSound, swapMetaphor: bulkOpts.swapMetaphor, raiseDensity: bulkOpts.raiseDensity, custom: bulkOpts.custom },
              burnedPhrases,
              burnedVowels,
            },
          });
          const proposals = (r.proposals && r.proposals.length ? r.proposals : [r.proposal]).filter(Boolean) as string[];
          if (!proposals.length) { fail++; }
          else {
            ok++;
            setLocal((s) => ({
              ...s,
              proposal: {
                ...s.proposal,
                [barIndex]: { original, proposals, selectedIdx: 0 },
              },
            }));
          }
        } catch {
          fail++;
        } finally {
          setBulkPending((s) => { const n = new Set(s); n.delete(barIndex); return n; });
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(CONC, targets.length) }, worker));
    setBulkRunning(false);
    setBulkPending(new Set());
    toast.success(`Generated alternates for ${ok} bar${ok === 1 ? "" : "s"}${fail ? ` · ${fail} failed` : ""}. Review and accept inline.`);
  };

  const bulkAcceptAll = async () => {
    const pendingBars = Object.keys(local.proposal).map(Number).filter((i) => selectedBars.has(i));
    if (!pendingBars.length) { toast.error("Nothing to accept"); return; }
    for (const i of pendingBars) {
      const original = flatLines[i] ?? "";
      await acceptProposal(i, original);
    }
  };

  const bulkDiscardAll = () => {
    for (const i of selectedBars) revertProposal(i);
  };


  // Keyboard shortcuts. Ignored when typing in inputs/textareas. The
  // focused-bar arrow keys give power users hands-on-keyboard navigation.
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || target?.isContentEditable) return;

      // Undo / redo. Handle BEFORE the modifier-key bail-out below.
      if ((e.metaKey || e.ctrlKey) && !e.altKey && (e.key === "z" || e.key === "Z")) {
        e.preventDefault();
        if (e.shiftKey) doRedo(); else doUndo();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && !e.altKey && (e.key === "y" || e.key === "Y")) {
        e.preventDefault();
        doRedo();
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      // Toggle bulk-rewrite mode
      if (e.key === "b" || e.key === "B") { e.preventDefault(); setSelectMode((s) => !s); return; }
      if (e.key === "Escape" && selectMode) { e.preventDefault(); exitSelectMode(); return; }

      // Focused-bar navigation
      const lineCount = flatLines.length;
      if (!lineCount) return;
      const cur = focusedBarRef.current;
      if (e.key === "ArrowDown" || e.key === "j") {
        e.preventDefault();
        setFocusedBar((c) => (c === null ? 0 : Math.min(lineCount - 1, c + 1)));
        return;
      }
      if (e.key === "ArrowUp" || e.key === "k") {
        e.preventDefault();
        setFocusedBar((c) => (c === null ? 0 : Math.max(0, c - 1)));
        return;
      }
      if (cur === null) return;

      if ((e.key === "s" || e.key === "S") && selectMode) {
        e.preventDefault();
        toggleBarSelected(cur);
        return;
      }

      const prop = local.proposal[cur];
      if (prop) {
        if (e.key === "ArrowLeft") { e.preventDefault(); selectAlternate(cur, -1); return; }
        if (e.key === "ArrowRight") { e.preventDefault(); selectAlternate(cur, 1); return; }
        if (e.key === "a" || e.key === "A" || e.key === "Enter") {
          e.preventDefault();
          acceptProposal(cur, flatLines[cur] ?? "");
          return;
        }
        if (e.key === "d" || e.key === "D") { e.preventDefault(); revertProposal(cur); return; }
      }
      if (e.key === "r" || e.key === "R") {
        if (local.locked[cur]) return;
        e.preventDefault();
        runBarRewrite(cur, flatLines[cur] ?? "", { ...bulkOpts, count: bulkOpts.count }, "replace");
      }
      if (e.key === "l" || e.key === "L") { e.preventDefault(); toggleLock(cur); }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flatLines, local, selectMode, bulkOpts, doUndo, doRedo]);

  // --- All hooks called above. Conditional rendering below. ---
  if (isLoading) {
    return (
      <div className="max-w-3xl mx-auto space-y-6" aria-busy="true" aria-label="Loading track">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0 space-y-2 flex-1">
            <Skeleton className="h-9 w-2/3" />
            <Skeleton className="h-4 w-1/3" />
          </div>
          <div className="flex gap-2 shrink-0">
            <Skeleton className="h-9 w-28" />
            <Skeleton className="h-9 w-9" />
          </div>
        </div>
        <Card className="p-4"><Skeleton className="h-12 w-full" /></Card>
        <Card className="p-4 space-y-3">
          <Skeleton className="h-3 w-32" />
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="space-y-2">
                <Skeleton className="h-3 w-20" />
                <Skeleton className="h-1.5 w-full" />
              </div>
            ))}
          </div>
        </Card>
        <Card className="p-6 space-y-4">
          <Skeleton className="h-5 w-24" />
          <div className="space-y-2">
            {Array.from({ length: 8 }).map((_, i) => (
              <Skeleton key={i} className="h-6" style={{ width: `${60 + ((i * 13) % 35)}%` }} />
            ))}
          </div>
        </Card>
      </div>
    );
  }

  if (!trackData) {
    return (
      <div className="max-w-md mx-auto text-center space-y-4 py-16">
        <Card className="p-8 space-y-4 border-dashed">
          <div className="text-4xl">ðŸŽµ</div>
          <h2 className="text-xl font-bold">Track Not Found</h2>
          <p className="text-sm text-muted-foreground">
            This track was not found in your local studio memory.
          </p>
          <Button onClick={() => navigate({ to: "/library" })}>Go to Track Library</Button>
        </Card>
      </div>
    );
  }

  useEffect(() => {
    setSnapshotCount(listSnapshots(`track:${id}`).length);
  }, [id]);

  const currentTrackText = useMemo(() => {
    if (!lyrics) return "";
    return lyrics.sections
      .map((s) => `[${s.type}]\n${s.lines.join("\n")}`)
      .join("\n\n");
  }, [lyrics]);

  const handleRestoreTrackSnapshot = useCallback(
    async (content: string) => {
      if (!lyrics) return;
      const blocks = content.split(/\r?\n\s*\r?\n/);
      const sections: { type: string; lines: string[] }[] = [];
      for (const block of blocks) {
        const rawLines = block.split(/\r?\n/).map((l) => l.trimEnd());
        if (!rawLines.some((l) => l.trim())) continue;
        const headerMatch = rawLines[0].trim().match(/^\[(.+)\]$/);
        if (headerMatch) {
          sections.push({
            type: headerMatch[1].trim(),
            lines: rawLines.slice(1).filter((l) => l.trim().length > 0),
          });
        } else {
          sections.push({
            type: "Verse",
            lines: rawLines.filter((l) => l.trim().length > 0),
          });
        }
      }
      if (sections.length === 0) return;
      const nextLyrics = { ...lyrics, sections };
      if (isLocalTrack) {
        const updatedTrack = getUpdatedLocalTrack(nextLyrics);
        await putLocalTrack(updatedTrack);
        qc.invalidateQueries({ queryKey: ["local-track", id] });
      } else {
        const nextFlat = sections.flatMap((s) => s.lines);
        for (let i = 0; i < Math.min(nextFlat.length, flatLines.length); i++) {
          if (nextFlat[i] !== flatLines[i]) {
            await updateFn({ data: { deviceId: getDeviceId(), trackId: id, barIndex: i, text: nextFlat[i] } });
          }
        }
        qc.invalidateQueries({ queryKey: ["track", id] });
      }
      setSnapshotCount(listSnapshots(`track:${id}`).length);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [lyrics, isLocalTrack, id, flatLines],
  );

  let cursor = 0;

  return (
    <TooltipProvider delayDuration={150}>
      <div className="max-w-3xl mx-auto space-y-6">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h1 className="font-display text-3xl font-semibold truncate text-balance">
              {lyrics?.title || (trackData as any)?.title || "Untitled"}
            </h1>
            <p className="text-sm text-muted-foreground mt-1 text-pretty">
              {isProcessing
                ? (trackData as any)?.status === "transcribing" ? "Mapping cadence…" : "Writing & editing lyrics…"
                : (trackData as any)?.status === "error" ? "Something went wrong" : `Lyrics ready · scheme ${scheme}`}
            </p>
          </div>
          <div className="flex gap-2 shrink-0">
            <Button
              variant="outline" size="sm"
              onClick={() => setArsenalOpen(true)}
              className="gap-1.5 text-xs text-amber-400 border-amber-500/30 hover:bg-amber-500/10 cursor-pointer"
              title="Open Studio Arsenal: Punchlines & Hooks"
            >
              <Zap className="h-4 w-4 text-amber-400" aria-hidden="true" /> Arsenal
            </Button>
            <Button
              variant="outline" size="sm"
              onClick={() => setJournalDrawerOpen(true)}
              className="gap-1.5 text-xs text-indigo-400 border-indigo-500/30 hover:bg-indigo-500/10 cursor-pointer"
              title="Open Writer's Headspace & Quick Journal"
            >
              <BookOpen className="h-4 w-4 text-indigo-400" aria-hidden="true" /> Headspace
            </Button>
            <Button
              variant="outline" size="sm"
              onClick={() => setHistoryOpen(true)}
              className="gap-1.5 text-xs cursor-pointer"
              title="Open Version History & Snapshots"
            >
              <History className="h-4 w-4 text-primary" aria-hidden="true" />
              History
              {snapshotCount > 0 && (
                <span className="text-[10px] font-mono px-1 rounded bg-primary/15 text-primary">
                  {snapshotCount}
                </span>
              )}
            </Button>
            <Button
              variant="outline" size="sm"
              onClick={() => {
                if (currentTrackText.trim()) {
                  saveSnapshot(`track:${id}`, currentTrackText, { label: "Before regenerate", auto: true });
                  setSnapshotCount(listSnapshots(`track:${id}`).length);
                }
                regenerate();
              }}
              disabled={busy || isProcessing || !((trackData as any)?.transcript || (trackData as any)?.raw_transcript)}
            >
              <RefreshCw className="h-4 w-4 mr-1.5" aria-hidden="true" /> Regenerate
            </Button>
            <Button variant="ghost" size="icon" onClick={onDelete} aria-label="Delete track">
              <Trash2 className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
        </div>

        {audioUrl && (
          <Card className="p-4">
            <audio controls src={audioUrl} className="w-full" />
          </Card>
        )}

        {quality && (
          <TrackScorecard
            quality={quality}
            busy={busy}
            isProcessing={isProcessing}
            onRewriteWeakest={rewriteWeakestAxis}
          />
        )}

        {barPocketItems.length > 0 && (
          <PocketGrid bars={barPocketItems} title="Bar Pocket & Syllable Grid" />
        )}

        <Collapsible open={editingBrief} onOpenChange={(o) => {
          setEditingBrief(o);
          if (o) setBriefDraft({ ...DEFAULT_BRIEF, ...(styleBrief ?? {}) });
        }}>
          <CollapsibleTrigger asChild>
            <button type="button" className="w-full flex items-center justify-between p-3 rounded-md border border-border hover:border-primary/50 transition-colors text-sm">
              <span className="flex items-center gap-2 font-display font-semibold">
                <Sliders className="h-4 w-4 text-primary" aria-hidden="true" />
                Style brief
                <span className="text-xs font-normal text-muted-foreground">
                  {styleBrief ? "— edit & rewrite" : "— none set"}
                </span>
              </span>
              <ChevronDown className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
            </button>
          </CollapsibleTrigger>
          <CollapsibleContent className="mt-3 space-y-3">
            <StyleBriefForm value={briefDraft} onChange={setBriefDraft} />
            <div className="flex justify-end">
              <Button onClick={() => regenerate(briefDraft)} disabled={busy || isProcessing}>
                <RefreshCw className="h-4 w-4 mr-1.5" /> Rewrite with this brief
              </Button>
            </div>
          </CollapsibleContent>
        </Collapsible>

        {(trackData as any)?.status === "error" && (
          <Card className="p-4 border-destructive/40 bg-destructive/5 text-sm text-destructive">
            {(trackData as any)?.error || "Unknown error"}
          </Card>
        )}

        {isProcessing && (
          <Card className="p-10 text-center" role="status" aria-live="polite" aria-busy="true">
            <Loader2 className="h-6 w-6 text-primary mx-auto mb-3 animate-spin" aria-hidden="true" />
            <div className="text-sm text-muted-foreground">
              Hang tight — this updates automatically.
            </div>
          </Card>
        )}

        {lyrics && (
          <Card className="p-6">
            <TrackToolbar
              lyrics={lyrics}
              cadence={cadence}
              scheme={scheme}
              warnings={warnings}
              undoStack={undoStack}
              redoStack={redoStack}
              selectMode={selectMode}
              rhymeVision={rhymeVision}
              stanzaSchemeName={stanzaScheme.name}
              complexityResult={complexityResult}
              semanticDrift={semanticDrift}
              onSetRhymeVision={setRhymeVision}
              onUndo={doUndo}
              onRedo={doRedo}
              onToggleSelectMode={() => setSelectMode(true)}
              onExitSelectMode={exitSelectMode}
            />
            {selectMode && (
              <div className="mb-4 flex items-center justify-between text-xs text-muted-foreground border-b border-border pb-2">
                <span>
                  {selectedBars.size} bar{selectedBars.size === 1 ? "" : "s"} selected
                  {" · "}locked bars are skipped
                </span>
                <div className="flex gap-2">
                  <button onClick={selectAllBars} className="hover:text-foreground underline-offset-2 hover:underline">Select all</button>
                  <button onClick={clearSelection} className="hover:text-foreground underline-offset-2 hover:underline">Clear</button>
                </div>
              </div>
            )}
            <div className="space-y-6">
              {lyrics.sections.map((s, i) => (
                <div key={i}>
                  <div className="text-xs uppercase tracking-wider text-primary mb-2">
                    {s.type}
                  </div>
                  <div className="font-display text-lg leading-relaxed space-y-1">
                    {s.lines.map((line, li) => {
                      const idx = cursor++;
                      const bar = cadence?.bars[idx];
                      const got = countSyllables(line);
                      const gotEnd = endRhymeKey(line);
                      const ok = bar ? Math.abs(bar.syllables - got) <= 1 : true;
                      const locked = !!local.locked[idx];
                      const proposal = local.proposal[idx];
                      const history = local.history[idx] ?? [];
                      return (
                        <BarRow
                          key={li}
                          line={line}
                          bar={bar}
                          barIndex={idx}
                          got={got}
                          gotEnd={gotEnd}
                          ok={ok}
                          locked={locked}
                          proposal={proposal}
                          history={history}
                          rewriting={rewritingIdx === idx || bulkPending.has(idx)}
                          selectMode={selectMode}
                          selected={selectedBars.has(idx)}
                          focused={focusedBar === idx}
                          repeatWarn={badBarSet.has(idx)}
                          highlightedHtml={highlightedResults[idx]?.html}
                          schemeLetter={highlightedResults[idx]?.schemeLetter}
                          rhymeGroupClass={highlightedResults[idx]?.rhymeGroupClass}
                          hasInternalRhyme={highlightedResults[idx]?.hasInternalRhyme}
                          stressPattern={lineStressMap[idx]?.rawPattern}
                          stressOverride={local.stressOverrides?.[idx]}
                          onFocus={() => setFocusedBar(idx)}
                          onToggleSelect={() => toggleBarSelected(idx)}
                          onRewrite={(opts) => runBarRewrite(idx, line, opts, "replace")}
                          onMoreAlternates={(opts) => runBarRewrite(idx, line, opts, "append")}
                          onSelectAlternate={(delta) => selectAlternate(idx, delta)}
                          onAccept={() => acceptProposal(idx, line)}
                          onRevert={() => revertProposal(idx)}
                          onToggleLock={() => toggleLock(idx)}
                          onRestore={(v) => restoreVersion(idx, v, line)}
                          onWordClick={(word) => {
                            setRhymeLookupWord(word);
                            setRhymeLookupOpen(true);
                          }}
                          onUpdateLine={(newLine) => updateBarText(idx, newLine)}
                          onToggleStressOverride={handleToggleStressOverride}
                          onResetStressOverrides={handleResetStressOverrides}
                        />
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>

            <RhymeLookup
              open={rhymeLookupOpen}
              onOpenChange={setRhymeLookupOpen}
              defaultWord={rhymeLookupWord}
              targetSyllables={focusedBar !== null ? (cadence?.bars[focusedBar]?.syllables ?? countSyllables(flatLines[focusedBar] || "")) : undefined}
              targetStress={focusedBar !== null ? lineStressMap[focusedBar]?.rawPattern : undefined}
            />
          </Card>
        )}

        {selectMode && (
          <BulkRewriteBar
            selectedCount={selectedBars.size}
            bulkOpts={bulkOpts}
            bulkRunning={bulkRunning}
            onOptsChange={setBulkOpts}
            onRun={runBulkRewrite}
            onAcceptAll={bulkAcceptAll}
            onDiscardAll={bulkDiscardAll}
          />
        )}



        {((trackData as any)?.transcript || (trackData as any)?.raw_transcript) && (
          <Collapsible>
            <CollapsibleTrigger asChild>
              <button className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground">
                <ChevronDown className="h-4 w-4" />
                View raw transcript
              </button>
            </CollapsibleTrigger>
            <CollapsibleContent>
              <Card className="p-4 mt-2 text-sm text-muted-foreground whitespace-pre-line">
                {(trackData as any)?.transcript || (trackData as any)?.raw_transcript}
              </Card>
            </CollapsibleContent>
          </Collapsible>
        )}

        <JournalDrawer
          open={journalDrawerOpen}
          onOpenChange={setJournalDrawerOpen}
        />

        <StudioArsenalDrawer
          open={arsenalOpen}
          onOpenChange={setArsenalOpen}
          recentLines={flatLines}
        />

        <SnapshotHistoryDrawer
          open={historyOpen}
          onOpenChange={setHistoryOpen}
          docKey={`track:${id}`}
          docTitle={lyrics?.title || (trackData as any)?.title || "Track"}
          currentContent={currentTrackText}
          onCountChange={setSnapshotCount}
          onRestore={handleRestoreTrackSnapshot}
        />
      </div>
    </TooltipProvider>
  );
}

