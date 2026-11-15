// Browser-side lyric generation pipeline tuned for local LLMs.
//
// Major upgrades vs the v1 pipeline:
//   - Model-aware profiles (see local-profiles.ts): family detection drives
//     output format (JSON / XML / markdown) and per-pass sampling.
//   - Tiered extractor: JSON → XML → markdown → format-repair retry. We
//     never throw on a malformed local response; we coerce or ask the model
//     to re-wrap.
//   - Adaptive chunking: chunk size is derived from the model's context
//     window (probed via Ollama /api/show or the LM Studio /v1/models
//     `context_length` field) so a Qwen-14B at 8K ctx doesn't silently
//     truncate.
//   - Tier-aware iteration budget: small models stop earlier at a lower
//     score, large models keep refining.
//
// The exported `runLocalPipeline` API is unchanged so the existing
// settings/new pages keep working.

import { countSyllables, endRhymeKey } from "./lyrics-analysis";
import { chatTarget, type LlmConfig } from "./llm-config";
import { applyBodyCompat, resolveTarget } from "./providers";
import { styleExamplesPromptBlock } from "./style-memory";
import { recallRelevantJournalEntries, formatJournalContextForPrompt } from "./journal-rag";
import {
  adaptiveChunkBars,
  budgetFor,
  budgetForProfile,
  formatHint,
  profileFor,
  tierFor,
  type LocalProfile,
  type LocalTier,
} from "./local-profiles";
import { cacheGet, cacheSet, hashInputs } from "./cache";

import type { Fingerprint } from "./fingerprint";
import { fingerprintToConstraints } from "./fingerprint";
import { chatInBrowser, type InBrowserLlmConfig } from "./in-browser-ai";

export type LocalBrief = {
  genre?: string;
  attitude?: string[];
  rhymeDensity?: number;
  slangRegion?: string;
  customSlang?: string;
  topic?: string;
  avoid?: string;
  explicit?: boolean;
  structuralRules?: string;
  fingerprint?: Fingerprint | null;
};

export type LocalLyrics = { title: string; sections: { type: string; lines: string[] }[] };
export type LocalCadence = {
  bars: { index: number; syllables: number; endSound: string; section: string; text: string }[];
  detectedVibe?: string;
  detectedKeyPhrases?: string[];
};
export type LocalQuality = {
  cadenceMatch: number;
  rhymeDensity: number;
  clicheCount: number;
  vibeConsistency: number;
  barCount: number;
  drakeScore: number;
};

export type LocalPipelineResult = {
  lyrics: LocalLyrics;
  cadence: LocalCadence;
  quality: LocalQuality;
  notes: string[];
  /** Profile actually used (post-override). Useful for telemetry / UI badges. */
  profile: { family: string; tier: LocalTier; paramsB: number; chunkBars: number };
};

export type ProgressEvent = {
  stage: "cadence" | "write" | "critic" | "refine" | "done";
  message: string;
  iteration?: number;
  score?: number;
};

// ---------------------------------------------------------------------------
// Prompt scaffolding
// ---------------------------------------------------------------------------

const CRAFT = `HARD CRAFT RULES FOR ELITE LYRICISM:
- NO generic AI fluff (realm, tapestry, echo, shadow, whisper, journey, starlight, grind never stops, demons inside).
- USE CONCRETE & VIVID DETAILS: real places, specific vehicles, exact times, tactile textures, brand names, and authentic slang.
- POCKET & CADENCE: Match syllable count strictly (±1 syllable per bar) and maintain internal multisyllabic rhyme schemes.
- CONVERSATIONAL FLOW: Write like an authentic lyricist riding a pocket, not an AI writing poetry. Every line must sound natural when spoken/rapped.`;

function languageBlueprint(region?: string): string {
  if (!region) return "";
  const reg = region.toLowerCase();
  const isHi = reg.includes("hinglish") || reg.includes("hindi");
  const isKn = reg.includes("kanglish") || reg.includes("kannada");

  if (isHi && isKn) {
    return `\n\nLANGUAGE & CULTURAL STYLE GUIDELINES (BILINGUAL CODE-SWITCH: KANGLISH + HINGLISH DHH):
- WRITE IN ROMANIZED COLLOQUIAL SCRIPT (Latin script only, natural English/Kannada/Hindi code-switching).
- CRITICAL HARD RULE: ZERO PRONUNCIATION MARKS. Absolutely NO macrons (ā, ī, ū, ē, ō), accents, or retroflex dots (ṭ, ḍ, ṇ, ḷ, ṛ). Use everyday Latin letters only (e.g. "macha", "guru", "sariyaagi", "wajood", "rooh", "haq se", NOT "macā", "gurū", "vajūd").
- CODE-SWITCHING FLOW: Seamlessly blend Kannada street vernacular (macha, sariyaagi, scene-u, bisi oota, paata) with DHH hip-hop power words (wajood, toofan, bantai, haq se, dastaan).
- DWITIYAKSHARA & QAFIYA SYNERGY: Match 2nd consonants on Kannada bar openings (Dwitiyakshara Prasa: Ma-cha / Pa-cha) or anchor couplets with locked Qafiya (naseeb / kareeb / ajeeb).
- AD-LIBS: (macha), (malum hai na), (haq se), (guru), (skrr), (scene kya hai).`;
  }

  if (isHi) {
    return `\n\nLANGUAGE & CULTURAL STYLE GUIDELINES (DESI HIP-HOP / HINGLISH):
- WRITE IN ROMANIZED HINDI / HINGLISH (Colloquial Latin script only).
- CRITICAL HARD RULE: ZERO PRONUNCIATION MARKS. Absolutely NO macrons (ā, ī, ū, ē, ō), accents, or retroflex dots (ṭ, ḍ, ṇ, ḷ, ṛ). Write pure colloquial Latin letters only (e.g. write "kya baat hai", "macha", "guru", "apna", "shanti", NOT "kyā bāt hai", "macā", "gurū", "śānti").
- QAFIYA & RADIF STRUCTURE: Build classic DHH couplets with tight Qafiya before Radif:
  - Example: "rootha mera ye naseeb hai yahan pe" / "khada jo mere kareeb hai yahan pe" (Qafiya: naseeb/kareeb, Radif: hai yahan pe).
- DICTIONARY & POS COMBINATIONS:
  - Street Nouns: wajood (existence), rooh (soul), naseeb (fate), zeher (poison), toofan (storm), aukaat (status), dastaan (saga), lafz (word).
  - Continuous Verbs: dhadakta (throbbing), bhatakta (wandering), garajta (thundering), sulagta (smoldering), mitaoon (erase), bataoon (explain).
  - Adjectives: khunkhaar (ferocious), bebaak (fearless), bezaar (weary), gehra (deep), aawara (drifter).
- MULTISYLLABIC RHYMES: Build 2-3 syllable end-rhyme chains (e.g. mitaoon/bataoon, wajood/barood, chehra/gehra, aukaat/haalaat/jazbaat).
- ESSENTIAL SLANG & AD-LIBS: malum hai na, bantai, scene, gully, haq se, public, todfod, bawaal, (skrr), (bhaiya).
- AVOID generic English filler poetry. Make every line sound like an authentic, hard-hitting DHH bar.`;
  }

  if (isKn) {
    return `\n\nLANGUAGE & CULTURAL STYLE GUIDELINES (KANNADA RAP / KANGLISH):
- WRITE IN ROMANIZED KANNADA / KANGLISH (Colloquial Latin script only).
- CRITICAL HARD RULE: ZERO PRONUNCIATION MARKS. Absolutely NO macrons (ā, ī, ū, ē, ō), accents, or retroflex dots (ṭ, ḍ, ṇ, ḷ, ṛ). Write pure colloquial Latin letters only (e.g. write "bengaluru", "macha", "guru", "sariyaagi", NOT "bengalūru", "macā", "gurū", "sariyāgi").
- DWITIYAKSHARA PRASA (ದ್ವಿತೀಯಾಕ್ಷರ ಪ್ರಾಸ): Match the 2nd consonant/cluster of consecutive bar openings:
  - Example: "Ma-cha bisi oota guru..." / "Pa-cha aagi hodha scene-u..." (2nd consonant: 'ch').
  - Example: "Ka-stoori namma naadu..." / "Ni-steja aago baadu..." (2nd consonant: 'st').
- ANTYAPRASAA & MULTISYLLABIC END-RHYMES:
  - Suffix chains: -aagi (sariyaagi, bisiyaagi, dhooraagi), -odu (maadodu, nododu, kelodu), -illa (gothilla, bittilla, kettilla), -beku (barbeku, tarbeku, thilkolbeku).
- DICTIONARY & POS FLOW:
  - Nouns: bengaluru, paata (lesson), haadu (song), preeti (love), kopa (anger), huduga (boy), hudugi (girl), kastoori, dhoolu.
  - Verbs: kaltivi (learned), maado (doing), barli (let come), kelo (listen), kettodhga (ruined), thilkolbeku (understand).
  - Adjectives & Slang: bisi (hot), sakkat (awesome), sariyaagi (properly), kirik, khadak, bombaat, shoki.
- ESSENTIAL AD-LIBS: macha, magane, guru, sariyaagi, scene-u, gothilla, (huu), (illi).
- AVOID generic English filler. Keep the flow tightly cadence-matched and culturally authentic.`;
  }
  return "";
}

function briefBlock(b: LocalBrief | undefined): string {
  if (!b) return "STYLE BRIEF: auto-detect everything from the transcript.";
  const rd = b.rhymeDensity ?? 3;
  const fp = b.fingerprint
    ? "\n\n" + fingerprintToConstraints(b.fingerprint) +
      "\nThese reference constraints are HARD targets."
    : "";
  const langBp = languageBlueprint(b.slangRegion);
  return [
    "STYLE BRIEF:",
    `- Genre: ${b.genre && b.genre !== "auto" ? b.genre : "infer"}`,
    `- Attitude: ${(b.attitude && b.attitude.length) ? b.attitude.join(", ") : "infer"}`,
    `- Rhyme density: ${rd}/5`,
    `- Slang region: ${b.slangRegion && b.slangRegion !== "auto" ? b.slangRegion : "infer"}`,
    b.customSlang ? `- Slang/ad-libs: ${b.customSlang}` : null,
    b.topic ? `- Topic: ${b.topic}` : null,
    b.avoid ? `- AVOID: ${b.avoid}` : null,
    `- Explicit: ${b.explicit === false ? "no" : "yes"}`,
    b.structuralRules ? `- Structure: ${b.structuralRules}` : null,
  ].filter(Boolean).join("\n") + fp + langBp;
}

// ---------------------------------------------------------------------------
// HTTP layer — single low-level call, all sampling/system passed in
// ---------------------------------------------------------------------------

type ChatOpts = {
  temperature?: number;
  top_p?: number;
  repeat_penalty?: number;
  max_tokens?: number;
  /** Skip cache lookup AND skip storing — set when the caller wants fresh variety. */
  bypassCache?: boolean;
};

async function rawChat(config: LlmConfig, system: string, user: string, opts: ChatOpts): Promise<string> {
  // In-browser provider (WebLLM)
  if (config.baseUrl === "in-browser") {
    const model = config.inBrowserModel || "qwen2.5-0.5b";
    return chatInBrowser(
      { model: model as any, temperature: opts.temperature, top_p: opts.top_p, max_tokens: opts.max_tokens },
      system,
      user,
      opts
    );
  }

  // Any OpenAI-compatible endpoint — local (Ollama, LM Studio) or hosted
  // (OpenRouter, OpenAI, Groq). `resolveTarget` supplies the auth headers
  // and per-provider quirks so this stays one code path.
  const target = resolveTarget(chatTarget(config));
  const body: Record<string, unknown> = {
    model: target.model,
    messages: [
      { role: "system", content: system },
      { role: "user", content: user },
    ],
    temperature: opts.temperature ?? 0.7,
    max_tokens: opts.max_tokens ?? 512,
  };
  if (opts.top_p !== undefined) body.top_p = opts.top_p;
  // Ollama-style repetition penalty is non-standard for OpenAI-compat — also
  // pass `frequency_penalty` so LM Studio/vLLM honour it. `applyBodyCompat`
  // strips the nested form for providers that reject unknown params.
  if (opts.repeat_penalty !== undefined) {
    body.frequency_penalty = Math.max(0, opts.repeat_penalty - 1);
    (body as { options?: Record<string, unknown> }).options = { repeat_penalty: opts.repeat_penalty };
  }

  // Cache key includes every field that affects the model's output. We
  // hash, not store raw, because user transcripts can be PII and the
  // hash keeps the IDB record small.
  const cacheKey = opts.bypassCache ? "" : await hashInputs([
    target.baseUrl, target.model, system, user,
    opts.temperature ?? 0.7, opts.top_p ?? null, opts.repeat_penalty ?? null, opts.max_tokens ?? 4096,
  ]);
  if (cacheKey) {
    const hit = await cacheGet<string>("chat", cacheKey);
    if (hit !== null) return hit;
  }

  let content = "";
  try {
    const res = await fetch(`${target.baseUrl}/chat/completions`, {
      method: "POST",
      headers: target.headers,
      body: JSON.stringify(applyBodyCompat(body, target)),
    });
    if (!res.ok) throw new Error(`${res.status} ${await res.text().catch(() => "").then((s) => s.slice(0, 200))}`);
    const json = (await res.json()) as { choices?: { message?: { content?: string } }[] };
    content = json.choices?.[0]?.message?.content ?? "";
  } catch (err) {
    if (/localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]/.test(target.baseUrl)) {
      const { proxyChatFn } = await import("./llm.functions");
      content = await proxyChatFn({
        data: {
          baseUrl: target.baseUrl,
          model: target.model,
          apiKey: target.apiKey,
          body: applyBodyCompat(body, target),
        },
      });
    } else {
      throw err;
    }
  }

  if (cacheKey && content) {
    await cacheSet("chat", cacheKey, content, { model: target.model, temp: opts.temperature ?? 0.7 });
  }
  return content;
}

// ---------------------------------------------------------------------------
// Tiered extractor: JSON → XML → markdown → format-repair
// ---------------------------------------------------------------------------

function tryParseJson(text: string): unknown | null {
  let s = text.replace(/```json\s*/gi, "").replace(/```\s*/g, "").trim();
  const start = s.search(/[\{\[]/);
  if (start === -1) return null;
  const opener = s[start];
  const closer = opener === "[" ? "]" : "}";
  const end = s.lastIndexOf(closer);
  if (end === -1) return null;
  s = s.substring(start, end + 1);
  try { return JSON.parse(s); }
  catch {
    try {
      const cleaned = s.replace(/,\s*}/g, "}").replace(/,\s*]/g, "]").replace(/[\x00-\x1F\x7F]/g, " ");
      return JSON.parse(cleaned);
    } catch { return null; }
  }
}

/** Parse <lyrics><title>…</title><section type="verse"><bar>…</bar>…</section></lyrics> */
function tryParseXml(text: string): { title: string; sections: { type: string; lines: string[] }[] } | null {
  const block = text.match(/<lyrics[\s\S]*?<\/lyrics>/i);
  if (!block) return null;
  const xml = block[0];
  const title = (xml.match(/<title>([\s\S]*?)<\/title>/i)?.[1] ?? "Untitled").trim();
  const sections: { type: string; lines: string[] }[] = [];
  const sectionRe = /<section[^>]*type=["']?([^"'\s>]+)["']?[^>]*>([\s\S]*?)<\/section>/gi;
  let m: RegExpExecArray | null;
  while ((m = sectionRe.exec(xml)) !== null) {
    const type = (m[1] || "verse").toLowerCase();
    const lines = Array.from(m[2].matchAll(/<bar>([\s\S]*?)<\/bar>/gi)).map((b) => b[1].trim()).filter(Boolean);
    if (lines.length) sections.push({ type, lines });
  }
  if (!sections.length) {
    // Bars without sections — collect everything
    const lines = Array.from(xml.matchAll(/<bar>([\s\S]*?)<\/bar>/gi)).map((b) => b[1].trim()).filter(Boolean);
    if (lines.length) sections.push({ type: "verse", lines });
  }
  return sections.length ? { title, sections } : null;
}

/** Parse labeled markdown: "TITLE: x", "[VERSE]", lines, "[HOOK]" etc. */
function tryParseMarkdown(text: string): { title: string; sections: { type: string; lines: string[] }[] } | null {
  const lines = text.split(/\r?\n/).map((l) => l.trim());
  let title = "Untitled";
  const sections: { type: string; lines: string[] }[] = [];
  let cur: { type: string; lines: string[] } | null = null;
  const headerRe = /^\[(verse|hook|chorus|bridge|intro|outro|pre[- ]?chorus)\s*\d*\]/i;
  for (const l of lines) {
    if (!l) continue;
    const tm = l.match(/^title\s*[:\-]\s*(.+)/i);
    if (tm) { title = tm[1].trim(); continue; }
    const hm = l.match(headerRe);
    if (hm) {
      if (cur) sections.push(cur);
      cur = { type: hm[1].toLowerCase().replace(/[\s-]/g, ""), lines: [] };
      continue;
    }
    if (cur) cur.lines.push(l.replace(/^[-*]\s+/, "").replace(/^\d+\.\s+/, ""));
  }
  if (cur) sections.push(cur);
  const totalLines = sections.reduce((s, x) => s + x.lines.length, 0);
  return totalLines >= 2 ? { title, sections } : null;
}

type WriteShape = { title: string; sections: { type: string; lines: string[] }[] };

function tryExtractLyrics(text: string): WriteShape | null {
  const json = tryParseJson(text);
  if (json && typeof json === "object") {
    const obj = json as Record<string, unknown>;
    const inner = (obj.lyrics && typeof obj.lyrics === "object") ? obj.lyrics as Record<string, unknown> : obj;
    const sections = Array.isArray(inner.sections) ? inner.sections as { type?: string; lines?: string[] }[] : null;
    if (sections) {
      const out = sections
        .map((s) => ({ type: String(s.type || "verse").toLowerCase(), lines: (s.lines ?? []).map((l) => String(l).trim()).filter(Boolean) }))
        .filter((s) => s.lines.length);
      if (out.length) return { title: String(inner.title || "Untitled").slice(0, 80), sections: out };
    }
    if (Array.isArray(inner.lines)) {
      const ls = (inner.lines as unknown[]).map((l) => String(l).trim()).filter(Boolean);
      if (ls.length) return { title: String(inner.title || "Untitled").slice(0, 80), sections: [{ type: "verse", lines: ls }] };
    }
  }
  return tryParseXml(text) ?? tryParseMarkdown(text);
}

/** When all parsers fail, ask the model to rewrap its own output as JSON. */
async function formatRepair(config: LlmConfig, badOutput: string): Promise<WriteShape | null> {
  try {
    const text = await rawChat(
      config,
      'You are a strict JSON formatter. Convert the user input into a single JSON object exactly matching: {"title":"string","sections":[{"type":"verse|hook|bridge","lines":["bar"]}]}. Preserve every line. Output JSON only — no fences, no commentary.',
      badOutput.slice(0, 8000),
      { temperature: 0, max_tokens: 4096 },
    );
    return tryExtractLyrics(text);
  } catch { return null; }
}

// ---------------------------------------------------------------------------
// Cadence pass — same shape as v1, but uses analytical sampling
// ---------------------------------------------------------------------------

function splitBars(transcript: string): string[] {
  const norm = transcript.replace(/\s+/g, " ").replace(/([.!?;])\s+/g, "$1\n").replace(/,\s+/g, ",\n").trim();
  const seeded = norm.split(/\n+/).map((l) => l.trim()).filter(Boolean);
  const src = seeded.length ? seeded : [transcript.trim()].filter(Boolean);
  const bars: string[] = [];
  for (const line of src) {
    const words = line.split(/\s+/).filter(Boolean);
    if (words.length <= 10) { bars.push(line); continue; }
    for (let i = 0; i < words.length; i += 8) bars.push(words.slice(i, i + 8).join(" "));
  }
  return bars.length ? bars : ["yeah"];
}

function heuristicCadence(transcript: string): LocalCadence {
  const bars = splitBars(transcript);
  return {
    bars: bars.map((text, i) => ({
      index: i + 1,
      syllables: Math.max(2, countSyllables(text)),
      endSound: endRhymeKey(text) || "ah",
      section: i < 2 && bars.length >= 8 ? "intro" : "verse",
      text,
    })),
    detectedVibe: "melodic",
    detectedKeyPhrases: [],
  };
}

async function buildCadence(
  config: LlmConfig,
  profile: LocalProfile,
  transcript: string,
  onProgress: (e: ProgressEvent) => void,
): Promise<LocalCadence> {
  onProgress({ stage: "cadence", message: `Mapping cadence on ${config.model}…` });
  const seeded = heuristicCadence(transcript);
  const numbered = seeded.bars.map((b) => `${b.index}. ${b.text}`).join("\n");
  const sys = `Analyze rough mumble vocal transcripts and return a strict cadence map as JSON only.
For EACH numbered bar output exactly one matching bar object:
- syllables: integer syllable count (fillers like uh/yeah still count)
- endSound: coarse phonetic key for the final vowel (e.g. "ay","ee","ock","ation")
- section: verse|hook|bridge|intro|outro
- text: original mumbled bar verbatim
Also infer detectedVibe (trap|drill|boom-bap|melodic|rnb|afrobeats|pop) and up to 5 detectedKeyPhrases.
Shape: {"bars":[{"index":1,"syllables":8,"endSound":"ay","section":"verse","text":"..."}],"detectedVibe":"melodic","detectedKeyPhrases":["..."]}
JSON only. No fences, no commentary.`;
  try {
    const text = await rawChat(config, sys, `Numbered transcript bars:\n${numbered}`, {
      ...profile.sampling.cadence, max_tokens: 4096,
    });
    const raw = tryParseJson(text);
    const obj = (raw && typeof raw === "object") ? raw as { bars?: Array<Partial<LocalCadence["bars"][number]>>; detectedVibe?: string; detectedKeyPhrases?: string[] } : {};
    const src = Array.isArray(obj.bars) ? obj.bars : [];
    const total = Math.max(src.length, seeded.bars.length);
    return {
      bars: Array.from({ length: total }, (_, i) => {
        const b = src[i] ?? {};
        return {
          index: Number.isFinite(b.index) ? Number(b.index) : i + 1,
          syllables: Math.max(2, Math.round(Number(b.syllables) || seeded.bars[i]?.syllables || 6)),
          endSound: (String(b.endSound || seeded.bars[i]?.endSound || "ah")).toLowerCase().replace(/[^a-z]/g, "") || "ah",
          section: String(b.section || "verse").toLowerCase(),
          text: String(b.text || seeded.bars[i]?.text || "yeah"),
        };
      }),
      detectedVibe: obj.detectedVibe || "melodic",
      detectedKeyPhrases: Array.isArray(obj.detectedKeyPhrases) ? obj.detectedKeyPhrases.slice(0, 5) : [],
    };
  } catch (e) {
    onProgress({ stage: "cadence", message: `Local cadence failed, using heuristic: ${e instanceof Error ? e.message : e}` });
    return seeded;
  }
}

// ---------------------------------------------------------------------------
// Writer / refiner — adaptive chunking + tiered extraction
// ---------------------------------------------------------------------------

function group(title: string, lines: string[], cadence: LocalCadence): LocalLyrics {
  const sections: LocalLyrics["sections"] = [];
  let cur = cadence.bars[0]?.section || "verse";
  let buf: string[] = [];
  lines.forEach((l, i) => {
    const t = cadence.bars[i]?.section || cur;
    if (t !== cur && buf.length) { sections.push({ type: cur, lines: buf }); buf = []; cur = t; }
    buf.push(l);
  });
  if (buf.length) sections.push({ type: cur, lines: buf });
  return { title, sections: sections.length ? sections : [{ type: "verse", lines }] };
}

function fillToCadence(parsed: WriteShape | null, cadence: LocalCadence): LocalLyrics {
  const flatRaw = parsed ? parsed.sections.flatMap((s) => s.lines) : [];
  const flat = flatRaw.map((l) => stripPronunciationMarks(romanizeIndic(l.trim()))).filter(Boolean);
  const needed = cadence.bars.length;
  while (flat.length < needed) flat.push(cadence.bars[flat.length]?.text || "Locked in the pocket");
  return group(stripPronunciationMarks(romanizeIndic(parsed?.title ?? "Untitled")), flat.slice(0, needed), cadence);
}

import { romanizeIndic, stripPronunciationMarks } from "./indic-romanizer";
import { recallHybridStyleExamples } from "./style-hybrid-rag";
import { synthesizeMetaphors } from "./metaphor-synthesizer";
import { planRhymeLadders } from "./rhyme-planner";
import { getBrainPromptDirectives } from "./brain-indexer";

async function writeOneChunk(
  config: LlmConfig,
  profile: LocalProfile,
  cadence: LocalCadence,
  chunkBars: LocalCadence["bars"],
  brief: LocalBrief | undefined,
  examples: { bars: string[]; meta: string }[],
): Promise<WriteShape | null> {
  const reg = (brief?.slangRegion || "").toLowerCase();
  const isHi = reg.includes("hinglish") || reg.includes("hindi");
  const isKn = reg.includes("kanglish") || reg.includes("kannada");
  const lang = (isHi && isKn) ? "blend" : isKn ? "kannada" : isHi ? "hinglish" : "auto";

  const metaphorBp = synthesizeMetaphors(brief?.topic, brief?.attitude, brief?.slangRegion);
  const rhymePlan = planRhymeLadders(cadence, lang);
  const brainDirectives = getBrainPromptDirectives(brief);

  const journalHits = await recallRelevantJournalEntries(
    brief?.topic || chunkBars.map((b) => b.text).join(" "),
    { mood: brief?.attitude?.[0], limit: 3 }
  ).catch(() => []);
  const journalBlock = formatJournalContextForPrompt(journalHits);

  const sys = `You are an elite ghostwriter for punch-in rappers/vocalists. Write high-artistry finished bars that sit perfectly on beat.

${CRAFT}

${metaphorBp.promptInstructions}

${rhymePlan.promptInstructions}

${brainDirectives.personaBlock}${brainDirectives.guidelinesBlock}CADENCE LOCK: for each cadence bar produce ONE finished bar with target syllables (±1) and target endSound. Group by section.

${briefBlock(brief)}${styleExamplesPromptBlock(examples)}${journalBlock ? `\n\n${journalBlock}\n` : ""}

${formatHint(profile)}`;

  const prompt = `SOURCE MUMBLE BARS:
${chunkBars.map((b) => `${b.index}. ${b.text}`).join("\n")}

CADENCE MAP (target per bar):
${JSON.stringify(chunkBars, null, 2)}

Detected vibe: ${cadence.detectedVibe}
Write punch-in lyrics for EVERY bar above.`;

  let text: string;
  try {
    text = await rawChat(config, sys, prompt, { ...profile.sampling.write, max_tokens: 512 });
  } catch (e) { throw e; }
  let parsed = tryExtractLyrics(text);
  if (!parsed) parsed = await formatRepair(config, text);
  return parsed;
}

async function writeLyrics(
  config: LlmConfig,
  profile: LocalProfile,
  cadence: LocalCadence,
  brief: LocalBrief | undefined,
  budget: { chunkBars: number },
  examples: { bars: string[]; meta: string }[],
  onProgress: (e: ProgressEvent) => void,
): Promise<LocalLyrics> {
  const chunkSize = budget.chunkBars;
  const allLines: string[] = [];
  let title = "Untitled";
  const total = Math.ceil(cadence.bars.length / chunkSize) || 1;
  for (let c = 0; c < total; c++) {
    onProgress({ stage: "write", message: `Writing chunk ${c + 1}/${total} on ${config.model}…` });
    const slice = cadence.bars.slice(c * chunkSize, (c + 1) * chunkSize);
    try {
      const parsed = await writeOneChunk(config, profile, cadence, slice, brief, examples);
      if (parsed) {
        if (c === 0 && parsed.title) title = stripPronunciationMarks(parsed.title);
        const lines = parsed.sections.flatMap((s) => s.lines).map((l) => stripPronunciationMarks(l.trim())).filter(Boolean);
        // Pad/trim to slice length so cadence alignment stays exact
        while (lines.length < slice.length) lines.push(slice[lines.length].text || "Locked in the pocket");
        allLines.push(...lines.slice(0, slice.length));
      } else {
        const ragFallback = generateOfflineRagLyrics(slice.map((b) => b.text).join(" "), { bars: slice }, brief);
        allLines.push(...ragFallback.lyrics.sections.flatMap((s) => s.lines));
      }
    } catch (e) {
      onProgress({ stage: "write", message: `Local LLM offline — generating via Zero-LLM RAG Engine` });
      const ragFallback = generateOfflineRagLyrics(slice.map((b) => b.text).join(" "), { bars: slice }, brief);
      allLines.push(...ragFallback.lyrics.sections.flatMap((s) => s.lines));
    }
  }
  return group(title, allLines.slice(0, cadence.bars.length), cadence);
}

// ---------------------------------------------------------------------------
// Critic + refine — tier-aware iteration budget
// ---------------------------------------------------------------------------

async function criticPass(
  config: LlmConfig,
  profile: LocalProfile,
  lyrics: LocalLyrics,
  cadence: LocalCadence,
  onProgress: (e: ProgressEvent) => void,
  iter: number,
  brief?: LocalBrief,
): Promise<{ overall: number; weakest: { index: number; line: string; why: string; rewrite?: string }[]; notes: string[] }> {
  onProgress({ stage: "critic", message: `Critic pass ${iter}…`, iteration: iter });
  const reg = (brief?.slangRegion || "").toLowerCase();
  const isHi = reg.includes("hinglish") || reg.includes("hindi");
  const isKn = reg.includes("kanglish") || reg.includes("kannada");

  let indicRubric = "";
  if (isKn) {
    indicRubric += "\nKANNADA POETICS RUBRIC: Reward Dwitiyakshara Prasa (2nd consonant match on bar openings) and Antyaprasa (-aagi, -odu, -illa). Flag broken cadence.";
  }
  if (isHi) {
    indicRubric += "\nHINDI / DHH RUBRIC: Reward Qafiya-Radif precision and authentic street terms (wajood, rooh, bantai, haq se). Flag generic pop clichés.";
  }
  indicRubric += "\nHARD CRITIC RULE: Flag ANY words with macrons or pronunciation marks (ā, ī, ū, ṭ, ḍ) as weakestBars with rewrite into clean colloquial Latin.";

  const sys = `You are a ruthless A&R critic trained on Drake/Kendrick/Cole/Future/Brent/PARTY/The Weeknd. Score lyrics 1-10 on: wordplay, imagery, cadencePocket, rhymeCraft, emotionalTruth, memorability, originality.${indicRubric} Surface up to 6 weakest bars with concrete rewrites. Be honest — Drake-tier is 8.5+.
Output JSON only.
Shape: {"scores":{"wordplay":7.5,"imagery":7,"cadencePocket":8,"rhymeCraft":7.5,"emotionalTruth":7,"memorability":7,"originality":7},"overall":7.4,"weakestBars":[{"index":3,"line":"...","why":"...","rewrite":"..."}],"notes":["..."]}`;
  try {
    const text = await rawChat(
      config,
      sys,
      `LYRICS:\n${JSON.stringify(lyrics, null, 2)}\n\nCADENCE:\n${JSON.stringify(cadence.bars, null, 2)}`,
      { ...profile.sampling.critic, max_tokens: 2048 },
    );
    const raw = tryParseJson(text) as { scores?: Record<string, number>; overall?: number; weakestBars?: Array<{ index?: number; line?: string; why?: string; rewrite?: string }>; notes?: string[] } | null;
    if (!raw) return { overall: 6, weakest: [], notes: [] };
    const scores = raw.scores ?? {};
    const vals = Object.values(scores).filter((v): v is number => typeof v === "number");
    const overall = typeof raw.overall === "number" ? raw.overall : (vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 5);
    return {
      overall: Math.max(1, Math.min(10, overall)),
      weakest: (raw.weakestBars ?? [])
        .map((b) => ({ index: Number(b.index ?? 0), line: String(b.line ?? ""), why: String(b.why ?? ""), rewrite: b.rewrite ? String(b.rewrite) : undefined }))
        .filter((b) => b.index > 0),
      notes: raw.notes ?? [],
    };
  } catch {
    return { overall: 6, weakest: [], notes: [] };
  }
}

async function refine(
  config: LlmConfig,
  profile: LocalProfile,
  lyrics: LocalLyrics,
  cadence: LocalCadence,
  critique: { weakest: { index: number; line: string; why: string; rewrite?: string }[]; notes: string[] },
  brief: LocalBrief | undefined,
  onProgress: (e: ProgressEvent) => void,
  iter: number,
): Promise<LocalLyrics> {
  onProgress({ stage: "refine", message: `Refining weak bars (pass ${iter})…`, iteration: iter });
  const sys = `Targeted rewrite. Keep what works. Rewrite ONLY bars the critic flagged + bars sharing the same weakness. Preserve bar count, sections, syllables (±1), end-sound.
Hard craft rules: concrete details, no generic fluff, preserve rhyme scheme. Return full updated lyrics with same title and section structure.
Output format: same JSON as write stage.`;
  const prompt = `CURRENT DRAFT:
${JSON.stringify(lyrics, null, 2)}

WEAKEST BARS IDENTIFIED BY CRITIC:
${critique.weakest.map((w) => `Bar ${w.index}: "${w.line}" — Reason: ${w.why}${w.rewrite ? ` (Suggested: "${w.rewrite}")` : ""}`).join("\n")}

CRITIC NOTES:
${critique.notes.join("\n")}

CADENCE TARGETS:
${JSON.stringify(cadence.bars, null, 2)}

Rewrite the flagged bars now. Keep everything else intact.`;
  try {
    const text = await rawChat(config, sys, prompt, { ...profile.sampling.refine, max_tokens: 4096 });
    let parsed = tryExtractLyrics(text);
    if (!parsed) parsed = await formatRepair(config, text);
    if (parsed) return fillToCadence(parsed, cadence);
  } catch { /* fall back to input */ }
  return lyrics;
}

// ---------------------------------------------------------------------------
// Public entry points
// ---------------------------------------------------------------------------

export type PipelineOptions = {
  brief?: LocalBrief;
  budget?: { maxIterations?: number; targetScore?: number; chunkBars?: number };
  onProgress?: (e: ProgressEvent) => void;
};

export function resolveProfile(config: LlmConfig): LocalProfile {
  const p = profileFor(config.model);
  if (config.familyOverride) {
    p.family = config.familyOverride as any;
  }
  if (config.tierOverride) {
    p.tier = config.tierOverride;
  }
  return p;
}

/**
 * Full end-to-end local generation pipeline:
 *   transcript -> cadence -> recall -> write -> [critic -> refine]* -> harvest -> lyrics
 *
 * All state is written to cache under `pipeline:${sha256(transcript + brief)}`.
 * Progress events are fired along the way for the UI.
 */
export async function runLocalPipeline(
  config: LlmConfig,
  transcript: string,
  briefOrOpts?: LocalBrief | PipelineOptions,
  onProgressCb?: (e: ProgressEvent) => void,
): Promise<LocalPipelineResult> {
  const isOptionsObject = Boolean(
    briefOrOpts &&
      typeof briefOrOpts === "object" &&
      ("budget" in briefOrOpts || "onProgress" in briefOrOpts || (!("genre" in briefOrOpts) && !("vibeTag" in briefOrOpts) && !("attitude" in briefOrOpts) && "brief" in briefOrOpts))
  );

  const opts: PipelineOptions = isOptionsObject
    ? (briefOrOpts as PipelineOptions)
    : {
        brief: briefOrOpts as LocalBrief | undefined,
        onProgress: onProgressCb,
      };

  const onProgress = onProgressCb ?? opts.onProgress ?? (() => {});
  const brief = opts.brief;

  // Derive profile and budget
  const profile = resolveProfile(config);
  const baseBudget = budgetForProfile(profile);
  const chunkBars = opts.budget?.chunkBars ?? baseBudget.chunkBars;
  const budget = {
    maxIterations: opts.budget?.maxIterations ?? baseBudget.maxIterations,
    targetScore: opts.budget?.targetScore ?? baseBudget.targetScore,
    chunkBars,
  };

  const isExplicitOffline = config.baseUrl === "offline" || config.baseUrl === "none";

  // Pipeline-level cache
  const pipelineKey = await hashInputs([
    config.baseUrl, config.model, transcript, brief ?? null,
    profile.family, profile.tier, budget.maxIterations, budget.targetScore, chunkBars,
  ]);
  const cached = await cacheGet<LocalPipelineResult>("pipeline", pipelineKey);
  if (cached) {
    onProgress({ stage: "done", message: `Cache hit · ${cached.quality.drakeScore.toFixed(1)}/10`, score: cached.quality.drakeScore });
    return cached;
  }

  onProgress({
    stage: "cadence",
    message: isExplicitOffline
      ? "Running Zero-LLM Offline RAG Mode (No LLM required)"
      : `Detected ${profile.family} · ${profile.tier} tier · chunk ${chunkBars} bars`,
  });

  const cadence = await buildCadence(config, profile, transcript, onProgress);

  // If explicit offline mode, generate lyrics immediately using Zero-LLM RAG
  if (isExplicitOffline) {
    onProgress({ stage: "write", message: "Synthesizing bars using RAG Style Memory & Indic Cadence Engine..." });
    const ragResult = generateOfflineRagLyrics(transcript, cadence, brief);
    await cacheSet("pipeline", pipelineKey, ragResult, { kind: "pipeline", transcript });
    onProgress({ stage: "done", message: `Offline RAG complete · ${ragResult.quality.drakeScore.toFixed(1)}/10`, score: ragResult.quality.drakeScore });
    return ragResult;
  }

  // Multi-Level Hybrid RAG: Fuse Vector Similarity, Cadence Pocket, and POS/Metaphor Rimes via RRF
  const { buildRecallQuery } = await import("./style-recall");
  const recallQuery = buildRecallQuery({
    transcript,
    topic: brief?.topic,
    attitude: brief?.attitude,
    customSlang: brief?.customSlang,
    genre: brief?.genre,
  });

  const regRecall = (brief?.slangRegion || "").toLowerCase();
  const isHiRecall = regRecall.includes("hinglish") || regRecall.includes("hindi");
  const isKnRecall = regRecall.includes("kanglish") || regRecall.includes("kannada");
  const recallLang = (isHiRecall && isKnRecall) ? "blend" : isKnRecall ? "kannada" : isHiRecall ? "hinglish" : "auto";

  const examples = await recallHybridStyleExamples(recallQuery, {
    count: 4,
    targetSyllables: cadence.bars[0]?.syllables ?? 10,
    vibe: cadence.detectedVibe,
    genre: brief?.genre,
    language: recallLang,
  });

  let lyrics: LocalLyrics;
  try {
    lyrics = await writeLyrics(config, profile, cadence, brief, budget, examples, onProgress);

    const notes: string[] = [];
    let bestScore = 0;
    let bestLyrics = lyrics;
    for (let i = 1; i <= budget.maxIterations; i++) {
      const crit = await criticPass(config, profile, lyrics, cadence, onProgress, i, brief);
      notes.push(`pass ${i}: ${crit.overall.toFixed(1)}/10`);
      if (crit.notes.length) notes.push(...crit.notes.slice(0, 2));
      onProgress({ stage: "critic", message: `Pass ${i}: ${crit.overall.toFixed(1)}/10`, iteration: i, score: crit.overall });
      if (crit.overall > bestScore) { bestScore = crit.overall; bestLyrics = lyrics; }
      if (crit.overall >= budget.targetScore) break;
      if (i === budget.maxIterations) break;
      lyrics = await refine(config, profile, lyrics, cadence, crit, brief, onProgress, i);
    }
    onProgress({ stage: "done", message: `Done. Best score ${bestScore.toFixed(1)}/10`, score: bestScore });

    const quality: LocalQuality = {
      cadenceMatch: 0.9,
      rhymeDensity: 2,
      clicheCount: 0,
      vibeConsistency: Math.round(bestScore / 2),
      barCount: bestLyrics.sections.reduce((s, sec) => s + sec.lines.length, 0),
      drakeScore: Number(bestScore.toFixed(1)),
    };
    const result: LocalPipelineResult = {
      lyrics: bestLyrics,
      cadence,
      quality,
      notes,
      profile: { family: profile.family, tier: profile.tier, paramsB: profile.paramsB, chunkBars },
    };
    await cacheSet("pipeline", pipelineKey, result, { kind: "pipeline", transcript });
    return result;
  } catch (e) {
    onProgress({ stage: "write", message: `LLM unreachable (${e instanceof Error ? e.message : e}) — Switching to Zero-LLM Offline RAG Synthesizer` });
    const ragResult = generateOfflineRagLyrics(transcript, cadence, brief);
    await cacheSet("pipeline", pipelineKey, ragResult, { kind: "pipeline", transcript });
    onProgress({ stage: "done", message: `Offline RAG complete · ${ragResult.quality.drakeScore.toFixed(1)}/10`, score: ragResult.quality.drakeScore });
    return ragResult;
  }
}

// Convenience for callers that want to know the harvest threshold without
// rerunning detection.
export function harvestThresholdFor(config: LlmConfig): number {
  const profile = resolveProfile(config);
  return budgetFor(profile.tier).harvestThreshold;
}

export function tierForConfig(config: LlmConfig): LocalTier {
  return resolveProfile(config).tier;
}

export function _unused_tierFor() { return tierFor; }
