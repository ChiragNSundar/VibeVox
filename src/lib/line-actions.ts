// Per-line songwriting transforms with dual engine:
// Uses the active LLM when configured and reachable; falls back instantly to
// deterministic zero-LLM syllable/rhyme/wordplay transformations offline.

import { countSyllables } from "./lyrics-analysis";
import { loadLlmConfig, chatTarget } from "./llm-config";
import { resolveTarget, applyBodyCompat } from "./providers";

export type LineActionKind = "tighten" | "rhyme" | "punchline" | "vibe-en" | "vibe-hinglish" | "vibe-kanglish";

export type LineActionResult = {
  options: string[];
  engine: "llm" | "offline";
  action: LineActionKind;
};

const FILLER_WORDS = new Set([
  "just", "really", "very", "literally", "actually", "basically", "kinda", "sorta",
  "maybe", "like", "then", "that", "there", "here", "even", "still", "always",
]);

const PUNCH_TWISTS = [
  "turn the quiet into pressure, watch the whole room freeze",
  "they chase the flashing lights, I build the storm behind the glass",
  "talk cheap when it echoes, my silence pays the tax",
  "counted every scar like currency, now the debt is paid",
];

const RHYME_ENDINGS: Record<string, string[]> = {
  night: ["spotlight", "frostbite", "sidelight", "stage fright"],
  light: ["midnight", "insight", "skyline bright", "no fight"],
  time: ["rhyme scheme", "overtime", "prime line", "wind chime"],
  mind: ["design", "blind sign", "outline", "goldmine"],
  flow: ["undertow", "afterglow", "tempo slow", "window glow"],
  road: ["heavy load", "secret code", "overload", "crossroad"],
  rain: ["windowpane", "silver chain", "hurricane", "fast lane"],
  fire: ["wire", "higher", "empire", "crossfire"],
  dark: ["neon spark", "question mark", "leave a mark", "after dark"],
  cold: ["story told", "solid gold", "never fold", "iron hold"],
};

function tightenOffline(line: string): string[] {
  const words = line.trim().split(/\s+/).filter(Boolean);
  if (words.length <= 2) return [line.trim()];

  const out: string[] = [];
  // Pass 1: drop one filler word if present
  const fillerIdx = words.findIndex((w) => FILLER_WORDS.has(w.toLowerCase().replace(/[^a-z]/g, "")));
  if (fillerIdx !== -1) {
    const next = words.filter((_, i) => i !== fillerIdx).join(" ");
    if (next) out.push(next);
  }
  // Pass 2: natural contractions
  const contracted = line
    .replace(/\bdo not\b/gi, "don't")
    .replace(/\bcannot\b/gi, "can't")
    .replace(/\bwill not\b/gi, "won't")
    .replace(/\bi am\b/gi, "I'm")
    .replace(/\bwe are\b/gi, "we're")
    .replace(/\btrying to\b/gi, "tryna")
    .replace(/\bgoing to\b/gi, "gonna")
    .replace(/\bwant to\b/gi, "wanna");
  if (contracted !== line) out.push(contracted.trim());

  // Pass 3: drop redundant leading conjunction
  if (/^(and|but|so|because|while|when)\s+/i.test(line.trim())) {
    out.push(line.trim().replace(/^(and|but|so|because|while|when)\s+/i, ""));
  }

  // Pass 4: trim one trailing weak word if nothing else changed
  if (out.length === 0 && words.length > 3) {
    out.push(words.slice(0, -1).join(" "));
  }
  return Array.from(new Set(out.filter(Boolean))).slice(0, 3);
}

function multisyllabicRhymeOffline(line: string): string[] {
  const words = line.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const lastRaw = words[words.length - 1];
  const lastClean = lastRaw.toLowerCase().replace(/[^a-z]/g, "");
  const prefix = words.slice(0, -1).join(" ");

  const swaps = RHYME_ENDINGS[lastClean];
  if (swaps && swaps.length > 0) {
    return swaps.slice(0, 3).map((s) => (prefix ? `${prefix} ${s}` : s));
  }
  return [
    `${line.trim()}, double-time sightline`,
    `${line.trim()}, cold rhyme design`,
    `${line.trim()}, shadow on the skyline`,
  ];
}

function punchlineOffline(line: string): string[] {
  const core = line.trim().replace(/[.!?]+$/, "");
  const words = core.split(/\s+/).filter(Boolean);
  const anchor = words[words.length - 1]?.replace(/[^a-zA-Z0-9'-]/g, "") || "truth";
  return [
    `${core} — even my silence hits like ${anchor}`,
    `${core}, they read the page while I own the pen`,
    PUNCH_TWISTS[core.length % PUNCH_TWISTS.length],
  ];
}

function vibeShiftOffline(line: string, lang: "en" | "hinglish" | "kanglish"): string[] {
  const core = line.trim().replace(/[.!?]+$/, "");
  if (lang === "hinglish") {
    return [
      `${core}, scene alag hai bhai`,
      `${core} — raat bhar grind, koi shor nahi`,
      `Dil se likha ${core.toLowerCase()}, sab sach hai yaar`,
    ];
  }
  if (lang === "kanglish") {
    return [
      `${core}, macha scene-u full fire`,
      `${core} — raatri poora grind, stop aagalla`,
      `Namma style-u ${core.toLowerCase()}, kirik irli`,
    ];
  }
  return [
    `${core}, razor sharp in the cold light`,
    `${core} — no cap, built it out the static`,
    core,
  ];
}

function buildPrompt(line: string, action: LineActionKind, context?: string): string {
  const syl = countSyllables(line);
  const target = {
    tighten: `Tighten this rap/lyric bar by 1–2 syllables (currently ${syl} syllables) without losing punch or meaning.`,
    rhyme: "Rewrite the ending of this lyric bar with stronger multisyllabic internal/end rhymes.",
    punchline: "Flip this lyric bar into a harder punchline with clever contrast, imagery, or double entendre.",
    "vibe-en": "Rewrite this lyric bar in crisp, modern English hip-hop cadence.",
    "vibe-hinglish": "Rewrite this lyric bar in authentic colloquial Hinglish (Latin script, Desi Hip-Hop feel, no diacritics).",
    "vibe-kanglish": "Rewrite this lyric bar in authentic colloquial Kanglish / Bengaluru street rap (Latin script, no diacritics).",
  }[action];

  return [
    target,
    "Return EXACTLY 3 alternative single-line bars, one per line, with NO numbering, bullets, or commentary.",
    context ? `Nearby context:\n${context.slice(0, 500)}` : "",
    `Original bar: ${line.trim()}`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

function parseOptions(raw: string): string[] {
  return raw
    .split(/\r?\n/)
    .map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").replace(/^["']|["']$/g, "").trim())
    .filter((l) => l.length > 3 && l.length < 220)
    .slice(0, 3);
}

export function offlineLineAction(line: string, action: LineActionKind): string[] {
  if (action === "tighten") return tightenOffline(line);
  if (action === "rhyme") return multisyllabicRhymeOffline(line);
  if (action === "punchline") return punchlineOffline(line);
  if (action === "vibe-hinglish") return vibeShiftOffline(line, "hinglish");
  if (action === "vibe-kanglish") return vibeShiftOffline(line, "kanglish");
  return vibeShiftOffline(line, "en");
}

export async function runLineAction(
  line: string,
  action: LineActionKind,
  context?: string,
): Promise<LineActionResult> {
  const cleanLine = line.trim();
  if (!cleanLine) return { options: [], engine: "offline", action };

  const cfg = loadLlmConfig();
  const isOffline = cfg.baseUrl === "offline" || cfg.baseUrl === "none" || cfg.baseUrl === "in-browser";

  if (!isOffline) {
    try {
      const target = resolveTarget(chatTarget(cfg));
      if (target.baseUrl) {
        const body = applyBodyCompat(
          {
            model: target.model,
            messages: [
              { role: "system", content: "You are an elite lyric ghostwriter. Output only 3 raw lyric lines." },
              { role: "user", content: buildPrompt(cleanLine, action, context) },
            ],
            temperature: action === "tighten" ? 0.35 : 0.8,
            max_tokens: 220,
          },
          target,
        );
        const res = await fetch(`${target.baseUrl.replace(/\/+$/, "")}/chat/completions`, {
          method: "POST",
          headers: target.headers,
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(12_000),
        });
        if (res.ok) {
          const json = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
          const content = (json.choices?.[0]?.message?.content || "")
            .replace(/<think>[\s\S]*?<\/think>/gi, "")
            .trim();
          const parsed = parseOptions(content);
          if (parsed.length > 0) {
            return { options: parsed, engine: "llm", action };
          }
        }
      }
    } catch {
      // Fall back cleanly to deterministic zero-LLM engine.
    }
  }

  return {
    options: offlineLineAction(cleanLine, action),
    engine: "offline",
    action,
  };
}
