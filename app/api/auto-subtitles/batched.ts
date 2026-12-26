import { chapterForSlot, type Chapter } from "../../video-chapters.ts";
import { createHash, randomUUID } from "node:crypto";
import type { SubtitleAudioEvidence } from "../../subtitle-audio-evidence.ts";
import { auditSubtitleEvents, PAUSE_BORROW_MS, type SubtitleEvent, type TimedCue } from "../../subtitle-track.ts";
import { FINAL_SUBTITLE_REVIEW_PROMPT, finalCandidateHash, finalReviewEvents, validateFinalReview } from "../captions/final-subtitle-review.ts";
import { assembleWordAuthoring, authorWordPhrases, buildWordAuthoringPacket, parseWordPhrases, planWordAuthoring, wordSemanticKey,
  WORD_TRANSLATION_PROMPT, type NumberFix, type WordAuthoringPacket, type WordAuthoringResult } from "../captions/word-authoring.ts";
import { WordAuthoringProviderError } from "../captions/word-authoring-provider.ts";
import { withLexicon } from "./lexicon.ts";
import { buildPublication, displayNumbersMatch, type AutoIssue } from "./publication.ts";
import { validHeardSuspects, type HeardSuspect } from "./suspects.ts";
import type { TranslationGlossaryEntry } from "../captions/translation-understanding.ts";
import { tokensText, type CapturedToken } from "./youtube-words.ts";

/**
 * Batched automatic subtitles (Phase 2 of the storage/efficiency plan).
 *  - Character budgets are fixed before the first call: the speech is cut into slots from YouTube word timings,
 *    each with maxChars = speech time × 15.5 CPS, and the model writes one Greek text per slot.
 *  - 10 scopes (≈ 900 words) per call; one call for the brief, then translate → (budget repair) → independent review
 *    → (repair of findings → re-review) per batch.
 *  - Hard caps per run: AI calls (including retries) and permanent writes, with one write reserved for the final save.
 *    The remaining budget is checked before every call. Progress is saved once per batch, never per scope.
 *  - Valid work is reused: within a run (saved per batch) and from the previous run of the same capture (same keys).
 */

export const RUN_LIMITS = {
  full: { calls: 30, writes: 10 },
  sample: { calls: 6, writes: 3, seconds: 120 },
} as const;
export const BATCH_SCOPES = 10;
const BUDGET_REPAIR_ROUNDS = 2;
/** Self-healing: flagged scopes that already have texts get up to this many extra passes inside the same run (same call/write caps). */
export const MAX_HEALS = 2;
const HEAL_MARGIN_CHARS = 12;
const BATCH_WORDS = 1100;
const CALL_TIME_RESERVE_MS = 65_000;
const SLOT_CPS = 15.5;
/** Monthly provider budgets; automatic flows stop at half of each (the site keeps reading). */
export const MONTHLY_LIMITS = {
  ai_calls: Number(process.env.AUTO_AI_MONTHLY_CALL_LIMIT) || 1_000,
  ai_tokens: Number(process.env.AUTO_AI_MONTHLY_TOKEN_LIMIT) || 5_000_000,
  neon_bytes: 5 * 1024 ** 3, // Neon Free: 5 GB transfer per month
};
export type UsageMetric = keyof typeof MONTHLY_LIMITS;

/** maxChars: target (15.5 CPS of the speech). hardChars: what the slot alone can show (16.8 CPS, pause borrowed) — the
 *  real gate is the final display event after slots are joined (17 CPS, 2×42, 1–7 s). */
export type Slot = { firstWordId: string; lastWordId: string; english: string; seconds: number; maxChars: number; hardChars: number };
export type ScopeState = {
  chapter?: Chapter;
  id: string; range: [number, number]; status: "pending" | "ready" | "flagged"; issue?: string; healedIssue?: string; attempts?: number;
  texts?: string[]; healed?: number; numberFixes?: NumberFix[]; ownerApproved?: boolean; budgetRepairs?: number; reviewRepairs?: number; reviewRetries?: number; result?: WordAuthoringResult;
};
export type CallLog = { label: string; ok: boolean; ms: number; inChars: number; outChars: number; retry?: boolean };
export type RunUsage = { calls: number; retries: number; failedCalls: number; writes: number; tokensIn: number; tokensOut: number; aiMs: number; log: CallLog[] };
export type RunEstimate = {
  words: number; durationSeconds: number; scopes: number; batches: number;
  calls: number; tokensIn: number; tokensOut: number; writes: number;
  limits: { calls: number; writes: number }; fitsLimits: boolean; batchesWithinLimits: number; coverageWithinLimits: number;
};
export type RunState = {
  schema: 2; heals?: number; kind: "full" | "sample"; videoId: string; runId: string; captureHash: string;
  status: "running" | "complete" | "held" | "budget_exhausted" | "published" | "failed";
  asrSuspects?: HeardSuspect[];
  meta: { title: string; channel: string; duration: number };
  sourceRange: [number, number]; limits: { calls: number; writes: number };
  estimate: RunEstimate; usage: RunUsage; brief?: Record<string, unknown>; scopes?: ScopeState[];
  stopReason?: string; remaining?: AutoIssue[]; issues?: AutoIssue[]; lastError?: string;
  published?: { events: number; fastPages: number; shortPages: number; contentHash?: string };
  measurement?: Record<string, unknown>; startedAt: string; updatedAt: string; finishedAt?: string;
};
export type RunSource = { source: TimedCue[]; evidence: SubtitleAudioEvidence; tokens: CapturedToken[] };
export type AiCall = (system: string, input: unknown, maxTokens: 900 | 1600 | 4000 | 6000, model: "deepseek-flash" | "deepseek-v4-pro") => Promise<unknown>;
export type MonthUsage = Partial<Record<UsageMetric, number>>;

export class RunStop extends Error {
  readonly reason: "calls" | "writes" | "time" | "monthly" | "provider";
  constructor(reason: "calls" | "writes" | "time" | "monthly" | "provider", message: string) { super(message); this.name = "RunStop"; this.reason = reason; }
}

const wordId = (index: number) => `W${String(index + 1).padStart(6, "0")}`;
const chars = (value: unknown) => JSON.stringify(value ?? "").length;
/** Rough token counts (no usage is returned by the provider): English/JSON ≈ 3.3 chars, Greek ≈ 2.6 chars per token. */
export const tokensForInput = (inputChars: number) => Math.ceil(inputChars / 3.3);
export const tokensForOutput = (outputChars: number) => Math.ceil(outputChars / 2.6);

/* ---------------- slots: character budgets known before the first call ---------------- */

export function slotsFor(packet: WordAuthoringPacket): Slot[] {
  const slots: Slot[] = [];
  let first = 0;
  const close = (last: number) => {
    const words = packet.words.slice(first, last + 1);
    const nextStart = packet.words[last + 1]?.startMs ?? packet.nextWordStartMs;
    const seconds = Math.max(0.5, (Math.min(packet.words[last].endMs + 250, nextStart) - packet.words[first].startMs) / 1000);
    const shown = Math.max(1, (Math.min(nextStart, packet.words[last].endMs + PAUSE_BORROW_MS) - packet.words[first].startMs) / 1000);
    slots.push({ firstWordId: words[0].wordId, lastWordId: words.at(-1)!.wordId, english: words.map(w => w.text).join(" "),
      seconds: Math.round(seconds * 100) / 100, maxChars: Math.max(8, Math.floor(seconds * SLOT_CPS)), hardChars: Math.max(10, Math.floor(shown * 16.8)) });
    first = last + 1;
  };
  for (let i = 0; i < packet.words.length; i++) {
    const word = packet.words[i], next = packet.words[i + 1];
    if (!next) { close(i); break; }
    const span = (word.endMs - packet.words[first].startMs) / 1000;
    const gap = next.startMs - word.endMs;
    const english = packet.words.slice(first, i + 2).map(w => w.text).join(" ").length;
    const nextSpan = (next.endMs - packet.words[first].startMs) / 1000;
    // Slots of about 2 s or more: natural pauses, never across a long pause (events cannot span > 600 ms gaps).
    if ((gap >= 300 && span >= 2) || gap >= 600 || nextSpan > 5 || english > 72) close(i);
  }
  return slots;
}

/* ---------------- references: a subtitle is read alone, a few seconds after the sentence that named its subject ---------------- */

/** Pronoun-like words in a slot's English ("both", "them", "they", "these"/"those", "neither"/"either", a leading it/this/that).
 *  Sent to the model as `refs`, so it checks what each one stands for before it writes «και τα δύο», «τους», «αυτά». */
export function referenceWords(english: string): string[] {
  const found = new Set<string>();
  for (const match of english.toLowerCase().matchAll(/\b(both|them|they|these|those|neither|either)\b/gu)) found.add(match[1]);
  const lead = english.trim().toLowerCase().match(/^(it|this|that)\b/u);
  if (lead) found.add(lead[1]);
  return [...found];
}

export const REFERENCE_RULES = `REFERENCES. Each subtitle is read on its own, often a few seconds after the sentence that introduced its subject.
When the English names the subject or object (vitamin C and iodine, the thyroid, glyphosate), keep that name in the Greek
instead of collapsing it into «και τα δύο», «αυτά», «τους», «το». A slot with refs (both, them, they, these, those, it, this,
that) uses a pronoun in English: look at precedingEnglish and the neighbouring slots, and if a Greek-only viewer could not tell
at once what it stands for, name the referent in the shortest natural Greek («Βιταμίνη C και ιώδιο», «Ο θυρεοειδής»), dropping
a filler word to make room. Use only referents that the supplied English names; never add a fact or strengthen a claim.`;

/* ---------------- prompts (batched wrappers around the existing rules) ---------------- */

export const BRIEF_PROMPT = `You are the senior source analyst for a professional English-to-Greek subtitle translator.
Read the supplied English transcript excerpts (in order; gaps are marked) and return compact JSON only:
{"mainTopic":"one sentence","purpose":"at most two sentences","claimsAndPositions":["≤12 short items"],
"glossary":[{"source":"English term","greek":"Greek rendering","alternates":["other correct renderings"],"note":"optional"}],
"toneAndStance":["≤5 short items"],"fidelityRules":["≤6 short items"]}. glossary: at most 30 domain terms whose Greek
rendering must stay consistent; person names, book and product titles stay in Latin script and are not glossary entries.
Also add "asrSuspects":[{"heard":"words exactly as written","probably":"what was most likely said"}]: at most 8, only
clear speech recognition errors in drug names, medical terms or numbers; an empty list when there are none.
Never invent facts. Preserve hedging, negation and the difference between reporting and endorsing a claim.`;

export const BATCH_TRANSLATE_PROMPT = `${WORD_TRANSLATION_PROMPT}

BATCH FORMAT (overrides the return format above). The input has globalBrief and items[]. Each item is one
continuous stretch of speech cut into slots in spoken order. Each slot has the English words spoken in it and maxChars,
the target length in Greek characters (spaces and punctuation included) for its real speech time; hardChars is the most
the slot can ever show. Greek runs longer than English, so condense like a professional subtitler: drop fillers, repeated
words and asides that carry no claim, choose the shorter natural word, keep negation, hedging, numbers and the claim itself.
Aim at maxChars. hardChars is a ceiling that is checked by machine: a text above it is rejected and costs a repair call.
Count characters before you answer; if a text is above hardChars, shorten it. Never exceed hardChars.
Translate every item completely and faithfully. Write exactly one Greek text per slot, in order: meaning may flow from
one slot into the next, but each text must render the words of its own slot. Never leave a slot empty. Use precedingEnglish/followingEnglish only as context.
${REFERENCE_RULES}
If includeChapters is true, optionally add a chapter to the item where a substantial new topic starts.
Use precedingEnglish to avoid repeating a topic across batches. Skip small asides, ads and introductions.
Choose at most three chapters per batch. For each, use the 1-based slot number where the topic begins in that item.
Write a concise natural Greek title (4–64 characters) and one neutral Greek sentence (10–180 characters)
summarizing only what the speaker says. Never add advice, external facts, links or timestamps.
Omit chapter when unsure. Prioritize completing all texts.
Return JSON only: {"items":[{"id":"S001","texts":["...","..."],"chapter":{"slot":1,"title":"...","summary":"..."}}]}.`;

export const BATCH_BUDGET_REPAIR_PROMPT = `You are the GreekTube subtitle editor. Each item lists the Greek texts of consecutive
subtitle slots with the English words of each slot, maxChars (target), hardChars (absolute maximum), overBy (characters
above hardChars, when present) and the issue found when the slots were joined into on-screen subtitles (17 characters per
second, at most two lines of 42 characters, 1–7 seconds). Shorten first every text with overBy, by at least overBy
characters (wordsToCut is a rough guide: about 7 characters per word); then, if the issue remains, bring the texts near
maxChars. If an approved glossary term is missing, use it in the slot that renders those English words and shorten another
word of that slot to make room. Change nothing that already fits. Count characters of every changed text before you answer. Keep the complete meaning: negation, hedging,
numbers (as digits when the English uses digits), units, names in Latin script, attribution and causality. Never strengthen
medical claims. Prefer shorter natural spoken Greek, drop fillers and repetition, use approved glossary alternates.
No comma before και or ή. All-uppercase Greek has no tonos. Return the same number of texts per item, in order.
Keep every pronoun-like slot (refs) clear: name its referent when a Greek-only viewer could not tell what «και τα δύο», «τους», «αυτά» mean.
Return JSON only: {"items":[{"id":"S001","texts":["..."]}]}.`;

export const BATCH_REVIEW_PROMPT = `${FINAL_SUBTITLE_REVIEW_PROMPT}

BATCH FORMAT (overrides the return format above). The input has globalBrief and items[]; review every item independently.
Each item has its own candidateHash and finalEvents (eventId, displayed Greek text, the English words it renders and the
range of source word IDs). Cite sourceWordIds only from the ranges shown for that item (e.g. "W000123").
Also report category ambiguous_reference (severity major) when a displayed Greek text leans on «και τα δύο», «αυτά», «τους», «το»
or a similar pronoun and the Greek-only viewer cannot tell what it stands for from that event or the one before it, while the
English names it (e.g. Greek «Και τα δύο σκοτώνουν…» where the English says vitamin C and iodine). suggestedRepair must name the referent using only English that is shown.
Return JSON only: {"items":[{"id":"S001","status":"approved"|"manual_review_required","candidateHash":"...",
"reviewedEventIds":["E0001"],"findings":[...]}]}.`;

export const BATCH_REVIEW_REPAIR_PROMPT = `You are the GreekTube subtitle editor. An independent bilingual reviewer listed findings for these
Greek subtitle slots. Fix every finding (meaning, omissions, negation, hedging, numbers, units, names, terminology, natural
Greek) while keeping each text near its maxChars and never above hardChars. Never strengthen medical claims. Return the same number of texts per
item, in order. No comma before και or ή. All-uppercase Greek has no tonos.
For ambiguous_reference findings, name the referent in the Greek text (shortest natural form, English-named referents only).
Return JSON only: {"items":[{"id":"S001","texts":["..."]}]}.`;

/* ---------------- state ---------------- */

const emptyUsage = (): RunUsage => ({ calls: 0, retries: 0, failedCalls: 0, writes: 0, tokensIn: 0, tokensOut: 0, aiMs: 0, log: [] });

export function sampleRange(source: TimedCue[], seconds: number): [number, number] {
  let last = 0;
  while (last + 1 < source.length && source[last + 1].start < seconds) last++;
  return [0, last];
}

/** Estimate shown once before a run starts. Repairs are assumed at 1 call (sample) or 1.5 calls (full run) per batch until a sample measures them. */
export function estimateRun(run: RunSource, kind: RunState["kind"], range: [number, number], measured?: { repairCallsPerBatch?: number }): RunEstimate {
  const limits = { calls: RUN_LIMITS[kind].calls, writes: RUN_LIMITS[kind].writes };
  const source = run.source.slice(range[0], range[1] + 1);
  const words = source.reduce((n, cue) => n + (cue.text.match(/[\p{L}\p{N}]+/gu)?.length ?? 0), 0);
  const placeholderBrief = { mainTopic: "estimate", glossary: [] };
  const empty = run.source.map(cue => ({ ...cue, text: "" }));
  const scopes = planWordAuthoring(run.source, empty, run.evidence, placeholderBrief).filter(s => s.range[0] >= range[0] && s.range[1] <= range[1]).length;
  const batches = Math.ceil(scopes / BATCH_SCOPES);
  const repairs = Math.ceil(batches * (measured?.repairCallsPerBatch ?? (kind === "sample" ? 1 : 1.5)));
  const calls = 1 + batches * 2 + repairs;
  const englishChars = source.reduce((n, cue) => n + cue.text.length + 1, 0);
  const tokensIn = tokensForInput(Math.min(englishChars, 14_000) + 1500) + tokensForInput(englishChars * 2.2 + batches * 9000) + tokensForInput(englishChars * 3.4 + batches * 11000);
  const tokensOut = 900 + tokensForOutput(englishChars * 1.2 + batches * 500) + tokensForOutput(batches * 2500);
  const writes = 1 + batches + 1;
  const callsPerBatch = 2 + repairs / Math.max(1, batches);
  const batchesWithinLimits = Math.max(0, Math.min(batches, Math.floor((limits.calls - 1) / callsPerBatch), limits.writes - 2));
  return { words, durationSeconds: Math.round((source.at(-1)!.start + source.at(-1)!.duration - source[0].start)), scopes, batches,
    calls, tokensIn, tokensOut, writes: Math.min(writes, limits.writes), limits, fitsLimits: calls <= limits.calls && writes <= limits.writes,
    batchesWithinLimits, coverageWithinLimits: batches ? Math.round(100 * batchesWithinLimits / batches) : 100 };
}

export function newRun(videoId: string, kind: RunState["kind"], run: RunSource, captureHash: string, meta: RunState["meta"], previous?: RunState | null): RunState {
  const range = kind === "sample" ? sampleRange(run.source, RUN_LIMITS.sample.seconds) : [0, run.source.length - 1] as [number, number];
  const now = new Date().toISOString();
  const state: RunState = { schema: 2, kind, videoId, runId: randomUUID(), captureHash, status: "running", meta, sourceRange: range,
    limits: { calls: RUN_LIMITS[kind].calls, writes: RUN_LIMITS[kind].writes }, estimate: estimateRun(run, kind, range), usage: emptyUsage(),
    startedAt: now, updatedAt: now };
  // Reuse: same capture → same brief → same scope keys → finished scopes need no new calls.
  if (previous && previous.captureHash === captureHash && previous.brief) {
    state.brief = previous.brief;
    state.asrSuspects = previous.asrSuspects;
    // Paid work is never bought twice: finished scopes carry over as they are, unfinished ones keep their saved texts
    // and are measured and reviewed again under the current rules.
    state.scopes = previous.scopes?.filter(s => s.range[0] >= range[0] && s.range[1] <= range[1])
      .map(s => s.status === "ready" && s.result ? { ...s } : { id: s.id, range: s.range, status: "pending" as const, ...(s.texts ? { texts: [...s.texts], chapter: s.chapter } : {}) });
  }
  return state;
}

/* ---------------- budget ---------------- */

export function writesLeft(state: RunState) { return state.limits.writes - state.usage.writes; }
/** A batch may start only if, after saving it, one write is still left for the final save. */
export function canStartBatch(state: RunState) { return writesLeft(state) >= 2; }

export function monthlyStop(month: MonthUsage, state: RunState, pending: { calls?: number; tokens?: number } = {}) {
  const used = { ai_calls: (month.ai_calls ?? 0) + (pending.calls ?? 0), ai_tokens: (month.ai_tokens ?? 0) + (pending.tokens ?? 0), neon_bytes: month.neon_bytes ?? 0 };
  const over = (Object.keys(MONTHLY_LIMITS) as UsageMetric[]).find(metric => used[metric] >= MONTHLY_LIMITS[metric] / 2);
  void state;
  return over ? `Μηνιαίο όριο: ${over} στο 50% (${used[over]} / ${MONTHLY_LIMITS[over]}).` : null;
}

type Ctx = { run: RunSource; call: AiCall; deadline: number; now: () => number; month: MonthUsage; sinceSave: { calls: number; tokens: number } };

async function ai(state: RunState, ctx: Ctx, label: string, system: string, input: unknown, maxTokens: 900 | 1600 | 4000 | 6000,
  model: "deepseek-flash" | "deepseek-v4-pro" = "deepseek-v4-pro") {
  for (let attempt = 0; ; attempt++) {
    // Checked before every call, retries included.
    if (state.usage.calls + 1 > state.limits.calls) throw new RunStop("calls", `Εξαντλήθηκε το όριο των ${state.limits.calls} κλήσεων AI.`);
    const monthly = monthlyStop(ctx.month, state, ctx.sinceSave);
    if (monthly) throw new RunStop("monthly", monthly);
    if (ctx.deadline - ctx.now() < CALL_TIME_RESERVE_MS) throw new RunStop("time", "Τέλος χρόνου βήματος.");
    const inChars = chars(input) + system.length, started = ctx.now();
    state.usage.calls++; ctx.sinceSave.calls++;
    if (attempt) state.usage.retries++;
    const tokensIn = tokensForInput(inChars);
    state.usage.tokensIn += tokensIn; ctx.sinceSave.tokens += tokensIn;
    try {
      const output = await ctx.call(system, input, maxTokens, model);
      const outChars = chars(output), tokensOut = tokensForOutput(outChars);
      state.usage.tokensOut += tokensOut; ctx.sinceSave.tokens += tokensOut;
      state.usage.aiMs += ctx.now() - started;
      state.usage.log.push({ label, ok: true, ms: ctx.now() - started, inChars, outChars, ...(attempt ? { retry: true } : {}) });
      return output as Record<string, unknown>;
    } catch (error) {
      state.usage.failedCalls++; state.usage.aiMs += ctx.now() - started;
      state.usage.log.push({ label, ok: false, ms: ctx.now() - started, inChars, outChars: 0, ...(attempt ? { retry: true } : {}) });
      if (!(error instanceof WordAuthoringProviderError) || attempt >= 1) throw new RunStop("provider", `Ο πάροχος απέτυχε (${label}).`);
    }
  }
}

/* ---------------- one batch ---------------- */

function briefInput(source: TimedCue[], range: [number, number]) {
  const cues = source.slice(range[0], range[1] + 1);
  const full = cues.map(c => c.text).join(" ");
  if (full.length <= 14_000) return full;
  // Long video: evenly spaced excerpts (beginning, middle, end) so terminology from the whole talk is seen.
  const parts = 7, size = Math.floor(14_000 / parts), step = Math.floor(full.length / parts);
  return Array.from({ length: parts }, (_, i) => full.slice(i * step, i * step + size)).join(" […] ");
}

function packetFor(ctx: Ctx, state: RunState, scope: ScopeState) {
  const empty = ctx.run.source.map(cue => ({ ...cue, text: "" }));
  return buildWordAuthoringPacket(ctx.run.source, empty, ctx.run.evidence, scope.range, state.brief!);
}

type Built = { packet: WordAuthoringPacket; slots: Slot[]; events?: SubtitleEvent[]; problem?: string };
function build(ctx: Ctx, state: RunState, scope: ScopeState): Built {
  const base = packetFor(ctx, state, scope), slots = slotsFor(base);
  const packet = scope.numberFixes?.length ? { ...base, numberFixes: scope.numberFixes } : base;
  if (!scope.texts || scope.texts.length !== slots.length) return { packet, slots, problem: "missing translation" };
  try {
    const phrases = parseWordPhrases({ phrases: slots.map((slot, i) => ({ firstWordId: slot.firstWordId, lastWordId: slot.lastWordId, text: scope.texts![i] })) }, packet);
    return { packet, slots, events: authorWordPhrases(packet, phrases) };
  } catch (error) { return { packet, slots, problem: error instanceof Error ? error.message : "invalid" }; }
}

function textsFrom(response: Record<string, unknown>, id: string, count: number) {
  const items = Array.isArray(response.items) ? response.items as { id?: unknown; texts?: unknown }[] : [];
  const item = items.find(entry => entry?.id === id);
  return Array.isArray(item?.texts) && item.texts.length === count && item.texts.every(t => typeof t === "string" && t.trim())
    ? (item.texts as string[]).map(t => t.replace(/\s+/gu, " ").trim().replace(/,\s+(και|ή)(?=\s|$)/gu, " $1")
      // All-uppercase Greek words carry no tonos (house rule, mechanical).
      .replace(/[\p{Lu}\u0386-\u038F]{2,}/gu, word => word === word.toUpperCase() ? word.normalize("NFD").replace(/\u0301/gu, "").normalize("NFC") : word)) : null;
}

/** margin: on healing passes the model is shown a slightly lower ceiling, because it overshoots by a few characters (the machine still gates on the real hardChars). */
const slotView = (slots: Slot[], texts?: string[], margin = 0) => slots.map((slot, i) => {
  const shown = Math.max(8, slot.hardChars - margin), overBy = texts ? Array.from(texts[i] || "").length - shown : 0;
  const refs = referenceWords(slot.english);
  return { english: slot.english, ...(refs.length ? { refs } : {}), maxChars: Math.min(slot.maxChars, shown), hardChars: shown, ...(texts ? { text: texts[i] } : {}), ...(overBy > 0 ? { overBy, wordsToCut: Math.ceil(overBy / 7) } : {}) };
});

function reviewItem(id: string, built: Built) {
  const contextKey = wordSemanticKey(built.packet), events = built.events!;
  return { id, candidateHash: finalCandidateHash(contextKey, events), finalEvents: finalReviewEvents(events).map((event, i) => {
    const range = events[i].sourceWordRange!;
    return { eventId: event.eventId, text: event.text, english: built.packet.words.filter(w => Number(w.wordId.slice(1)) - 1 >= range[0] && Number(w.wordId.slice(1)) - 1 <= range[1]).map(w => w.text).join(" "),
      sourceWordIds: `${wordId(range[0])}–${wordId(range[1])}` };
  }) };
}

function accept(scope: ScopeState, built: Built, review: unknown) {
  const contextKey = wordSemanticKey(built.packet);
  const finalReview = validateFinalReview(review, contextKey, built.events!, built.packet.words.map(w => w.wordId));
  const packet = built.packet;
  scope.result = { status: "draft_ready", sourceHash: packet.sourceHash, translationHash: packet.translationHash, audioSha256: packet.audioSha256,
    wordTimelineHash: packet.wordTimelineHash, sourceCueRange: packet.sourceCueRange, modelBilingualQa: "approved", humanAudioReview: false,
    phrases: built.slots.map((slot, i) => ({ firstWordId: slot.firstWordId, lastWordId: slot.lastWordId, text: scope.texts![i], hardBreakBefore: false })),
    events: built.events!, finalReview };
  scope.status = "ready"; scope.issue = undefined;
}

function itemFrom(response: Record<string, unknown>, id: string) {
  const items = Array.isArray(response.items) ? response.items as Record<string, unknown>[] : [];
  const item = items.find(entry => entry?.id === id);
  if (!item) return null;
  const { id: _id, ...review } = item; void _id;
  return review;
}

/** Advances the run by at most one batch. Mutates state; throws RunStop when a cap or the step time is reached. */
export async function advanceBatch(state: RunState, ctx: Ctx) {
  if (!state.brief) {
    const brief = await ai(state, ctx, "brief", BRIEF_PROMPT, { transcript: briefInput(ctx.run.source, state.sourceRange) }, 4000, "deepseek-flash");
    if (typeof brief.mainTopic !== "string" || !Array.isArray(brief.glossary)) throw new RunStop("provider", "Η ανάλυση του βίντεο δεν επέστρεψε σωστή μορφή.");
    const { asrSuspects, ...rest } = brief;
    // Suspected errors are shown to the owner, never handed to the translator as facts.
    state.asrSuspects = validHeardSuspects(asrSuspects);
    const proposed = (brief.glossary as TranslationGlossaryEntry[]).filter(entry => entry && typeof entry.source === "string" && typeof entry.greek === "string").slice(0, 30);
    state.brief = { ...rest, glossary: withLexicon(proposed, ctx.run.source.slice(state.sourceRange[0], state.sourceRange[1] + 1).map(c => c.text).join(" ")) };
  }
  if (!state.scopes) {
    const empty = ctx.run.source.map(cue => ({ ...cue, text: "" }));
    state.scopes = planWordAuthoring(ctx.run.source, empty, ctx.run.evidence, state.brief)
      .filter(s => s.range[0] >= state.sourceRange[0] && s.range[1] <= state.sourceRange[1])
      .map((s, i) => s.status === "ready" ? { id: `S${String(i + 1).padStart(3, "0")}`, range: s.range, status: "pending" as const }
        : { id: `S${String(i + 1).padStart(3, "0")}`, range: s.range, status: "flagged" as const, issue: s.issue || "Χρειάζεται έλεγχο χρονισμού." });
  }
  const batch: ScopeState[] = [];
  let words = 0;
  for (const scope of state.scopes) {
    if (scope.status !== "pending") continue;
    const count = packetFor(ctx, state, scope).words.length;
    if (batch.length && (batch.length >= BATCH_SCOPES || words + count > BATCH_WORDS)) break;
    batch.push(scope); words += count;
  }
  if (!batch.length) return;
  const globalBrief = state.brief;

  // 1. Translate (only scopes without saved texts: paid work is never repeated).
  const untranslated = batch.filter(scope => !scope.texts);
  if (untranslated.length) {
    const items = untranslated.map(scope => { const packet = packetFor(ctx, state, scope);
      return { id: scope.id, precedingEnglish: packet.readOnlyContext.precedingEnglish, followingEnglish: packet.readOnlyContext.followingEnglish, slots: slotView(slotsFor(packet)) }; });
    const response = await ai(state, ctx, "translate", BATCH_TRANSLATE_PROMPT, { globalBrief, items, includeChapters: state.kind === "full" }, 6000);
    let chapterCount = 0;
    for (const scope of untranslated) {
      const packet = packetFor(ctx, state, scope);
      const slots = slotsFor(packet);
      const texts = textsFrom(response, scope.id, slots.length);
      if (texts) {
        scope.texts = texts;
        const proposal = itemFrom(response, scope.id)?.chapter;
        if (state.kind === "full" && proposal && chapterCount < 3) {
          const times = new Map(packet.words.map(word => [word.wordId, word.startMs]));
          scope.chapter = chapterForSlot(proposal, slots.map(slot => times.get(slot.firstWordId) ?? NaN));
          if (scope.chapter) chapterCount++;
        }
      }
      else if ((scope.attempts = (scope.attempts ?? 0) + 1) >= 2) { scope.status = "flagged"; scope.issue = "Η μετάφραση δεν επέστρεψε σωστή μορφή."; }
    }
  }

  // 2. One budget/validation repair call for every translated scope that does not fit yet.
  let built = new Map(batch.filter(s => s.texts && s.status === "pending").map(scope => [scope.id, build(ctx, state, scope)]));
  // The model cannot count characters reliably, so each repair round is measured again by the machine (at most two rounds).
  let noRoom = false;
  for (let round = 0; round < BUDGET_REPAIR_ROUNDS; round++) {
    const broken = batch.filter(scope => built.get(scope.id)?.problem && (scope.budgetRepairs ?? 0) < BUDGET_REPAIR_ROUNDS);
    if (!broken.length) break;
    if (round && state.usage.calls + 2 > state.limits.calls) { noRoom = true; break; } // keep one call for the meaning review
    const response = await ai(state, ctx, "repair", BATCH_BUDGET_REPAIR_PROMPT, { globalBrief, items: broken.map(scope => {
      const b = built.get(scope.id)!; return { id: scope.id, issue: b.problem, slots: slotView(b.slots, scope.texts, (scope.healed ?? 0) * HEAL_MARGIN_CHARS) }; }) }, 6000);
    for (const scope of broken) {
      scope.budgetRepairs = (scope.budgetRepairs ?? 0) + 1;
      const texts = textsFrom(response, scope.id, built.get(scope.id)!.slots.length);
      if (texts) { scope.texts = texts; built.set(scope.id, build(ctx, state, scope)); }
    }
  }
  for (const scope of batch) {
    const b = built.get(scope.id);
    if (b?.problem && ((scope.budgetRepairs ?? 0) >= BUDGET_REPAIR_ROUNDS || (noRoom && (scope.budgetRepairs ?? 0) >= 1))) { scope.status = "flagged"; const over = slotView(b.slots, scope.texts).flatMap((view, i) => view.overBy ? [`#${i + 1} +${view.overBy}`] : []);
    scope.issue = `Χρειάζεται διόρθωση: ${b.problem}${over.length ? ` (υπέρβαση χαρακτήρων: ${over.join(", ")})` : ""}`.slice(0, 300); }
  }

  // 3. Independent meaning review of every candidate, then one repair round for findings.
  for (let round = 0; round < 2; round++) {
    const candidates = batch.filter(scope => scope.status === "pending" && built.get(scope.id)?.events);
    if (!candidates.length) break;
    const response = await ai(state, ctx, round ? "re-review" : "review", BATCH_REVIEW_PROMPT,
      { globalBrief, items: candidates.map(scope => reviewItem(scope.id, built.get(scope.id)!)) }, 4000);
    const findings: { scope: ScopeState; findings: unknown[] }[] = [];
    for (const scope of candidates) {
      const review = itemFrom(response, scope.id);
      try { accept(scope, built.get(scope.id)!, review); }
      catch (error) {
        const list = Array.isArray((review as { findings?: unknown })?.findings) ? (review as { findings: unknown[] }).findings : [];
        if (list.length && (scope.reviewRepairs ?? 0) < 1) findings.push({ scope, findings: list.slice(0, 20) });
        else if (!list.length && (scope.reviewRetries = (scope.reviewRetries ?? 0) + 1) < 2) { /* malformed: reviewed again next batch */ }
        else { scope.status = "flagged"; scope.issue = (list[0] as { explanation?: string })?.explanation?.slice(0, 300) || (error instanceof Error ? error.message : "Ο έλεγχος νοήματος απέτυχε."); }
      }
    }
    if (!findings.length || round) {
      for (const { scope, findings: list } of findings) { scope.status = "flagged"; scope.issue = (list[0] as { explanation?: string })?.explanation?.slice(0, 300) || "Ευρήματα ελέγχου νοήματος."; }
      break;
    }
    const repair = await ai(state, ctx, "review-repair", BATCH_REVIEW_REPAIR_PROMPT, { globalBrief, items: findings.map(({ scope, findings: list }) => ({
      id: scope.id, findings: list, slots: slotView(built.get(scope.id)!.slots, scope.texts, (scope.healed ?? 0) * HEAL_MARGIN_CHARS) })) }, 6000);
    for (const { scope } of findings) {
      scope.reviewRepairs = (scope.reviewRepairs ?? 0) + 1;
      const texts = textsFrom(repair, scope.id, built.get(scope.id)!.slots.length);
      const next = texts ? build(ctx, state, { ...scope, texts }) : null;
      if (texts && next && !next.problem) { scope.texts = texts; built.set(scope.id, next); }
      else { scope.status = "flagged"; scope.issue = "Η διόρθωση μετά τον έλεγχο νοήματος δεν χωράει."; }
    }
    built = new Map(built);
  }
}

/** Gives scopes that failed (but have work to improve) another pass inside the same run. Never exceeds the run's call/write caps:
 *  needs room for a repair, a review and a final save. Scopes flagged for timing before any translation are left alone. */
export function healFlagged(state: RunState): number {
  if (state.kind !== "full" || (state.heals ?? 0) >= MAX_HEALS || !state.scopes) return 0;
  if (state.limits.calls - state.usage.calls < 3 || !canStartBatch(state)) return 0;
  // A scope that fails again for the very same reason is stuck: no more credits are spent on it in this run.
  const healable = state.scopes.filter(scope => scope.status === "flagged" && (scope.texts || (scope.attempts ?? 0) > 0) && scope.issue !== scope.healedIssue);
  for (const scope of healable) {
    scope.healedIssue = scope.issue;
    scope.status = "pending"; scope.healed = (scope.healed ?? 0) + 1;
    scope.budgetRepairs = 0; scope.reviewRepairs = 0; scope.reviewRetries = 0; scope.attempts = 0; scope.issue = undefined;
  }
  if (healable.length) state.heals = (state.heals ?? 0) + 1;
  return healable.length;
}

export function remainingIssues(state: RunState, source: TimedCue[]): AutoIssue[] {
  return (state.scopes ?? []).filter(scope => scope.status !== "ready").map(scope => {
    const cues = source.slice(scope.range[0], scope.range[1] + 1);
    return { start: cues[0].start, end: cues.at(-1)!.start + cues.at(-1)!.duration, english: cues.map(c => c.text).join(" ").slice(0, 300),
      issue: scope.status === "flagged" ? scope.issue || "Χρειάζεται έλεγχο." : "Δεν μεταφράστηκε ακόμα (όριο)." };
  });
}

export type NumberFixes = Record<string, NumberFix[]>;

export function validNumberFixes(value: unknown): NumberFixes {
  if (value === undefined || value === null) return {};
  if (typeof value !== "object" || Array.isArray(value)) throw Error("Μη έγκυρες διορθώσεις αριθμών.");
  for (const list of Object.values(value as NumberFixes)) {
    if (!Array.isArray(list) || list.length > 5 || list.some(fix => !/^\d{1,7}$/u.test(fix?.heard) || !/^(?:\d{1,7}|\d{1,3}(?:\.\d{3})+)$/u.test(fix?.actual)))
      throw Error("Μη έγκυρες διορθώσεις αριθμών.");
  }
  return value as NumberFixes;
}

/** Owner-written texts for unfinished scopes: the same machine gates, no AI call. Works on a copy of the state;
 *  a scope that passes becomes ready, approved by the owner instead of the model reviewer. Pure: no write. */
export function applyOwnerTexts(state: RunState, run: RunSource, proposals: Record<string, unknown> = {}, fixes: NumberFixes = {}) {
  const ctx = { run } as Ctx, next = structuredClone(state);
  const scopes = (next.scopes ?? []).filter(scope => scope.status !== "ready" || Object.hasOwn(proposals, scope.id)).map(scope => {
    const saved = scope.texts, count = slotsFor(packetFor(ctx, next, scope)).length;
    const supplied = Object.hasOwn(proposals, scope.id);
    const proposed = supplied ? textsFrom({ items: [{ id: scope.id, texts: proposals[scope.id] }] }, scope.id, count) : undefined;
    const texts = proposed === null ? undefined : proposed ?? saved;
    const candidate: ScopeState = { ...scope, texts, ...(fixes[scope.id] ? { numberFixes: fixes[scope.id] } : {}) };
    const built = build(ctx, next, candidate);
    const problem = proposed === null ? `expected ${count} texts` : built.problem;
    if (supplied && !problem && built.events) {
      const events = finalReviewEvents(built.events), contextKey = wordSemanticKey(built.packet);
      accept(candidate, built, { status: "approved", candidateHash: finalCandidateHash(contextKey, built.events), reviewedEventIds: events.map(e => e.eventId), findings: [] });
      Object.assign(scope, candidate, { ownerApproved: true });
    }
    const starts = new Map(built.packet.words.map(w => [w.wordId, w.startMs]));
    return { id: scope.id, applied: supplied ? !problem && scope.status === "ready" : scope.status === "ready", ...(problem ? { problem } : {}),
      slots: built.slots.map((slot, i) => [slot.english, slot.hardChars, texts?.[i] ?? "", Math.floor((starts.get(slot.firstWordId) ?? 0) / 1000), saved?.[i] ?? ""] as const),
      numberDiffs: (built.events ?? []).flatMap(event => {
        const range = event.sourceWordRange!, english = tokensText(correctedTokens(ctx, next, candidate).slice(range[0], range[1] + 1));
        return displayNumbersMatch(english, event.text) ? [] : [{ start: event.start, english, greek: event.text }];
      }) };
  });
  return { state: next, scopes };
}

/** The English words with the owner-approved number corrections of the given scopes applied (a copy). */
function correctedTokens(ctx: Ctx, state: RunState, ...only: ScopeState[]) {
  const scopes = (only.length ? only : state.scopes ?? []).filter(scope => scope.numberFixes?.length);
  if (!scopes.length) return ctx.run.tokens;
  const tokens = ctx.run.tokens.map(token => ({ ...token }));
  for (const scope of scopes) {
    const indices = packetFor(ctx, state, scope).words.map(w => Number(w.wordId.slice(1)) - 1);
    for (const fix of scope.numberFixes!) {
      const exact = new RegExp(`(?<!\\d)${fix.heard}(?!\\d)`, "u");
      const hits = indices.filter(i => exact.test(tokens[i]?.piece ?? ""));
      if (hits.length !== 1) throw Error(`Η διόρθωση αριθμού ${fix.heard} δεν αντιστοιχεί σε ακριβώς μία λέξη στο ${scope.id}.`);
      tokens[hits[0]].piece = tokens[hits[0]].piece.replace(exact, fix.actual.replace(/\./gu, ""));
    }
  }
  return tokens;
}

/** Full-run publication package (pure). Throws when anything is missing or fails a gate. */
export function publicationPackage(state: RunState, run: RunSource, model: string, byOwner = false) {
  const results = (state.scopes ?? []).map(scope => { if (scope.status !== "ready" || !scope.result) throw Error("Λείπει ολοκληρωμένο τμήμα."); return scope.result; });
  const empty = run.source.map(cue => ({ ...cue, text: "" }));
  const track = assembleWordAuthoring(run.source, empty, run.evidence, results, { numbers: false });
  return buildPublication(track.events, correctedTokens({ run } as Ctx, state), state.captureHash, model, (state.scopes ?? []).filter(s => s.ownerApproved).length,
    { proposals: state.asrSuspects, byOwner });
}

/** Sample measurement shown before a full run. */
export function measure(state: RunState) {
  const events = (state.scopes ?? []).flatMap(scope => scope.result?.events ?? []);
  const audit = events.length ? auditSubtitleEvents(events) : null;
  const cps = events.map(e => Array.from(e.text.replace(/\s+/gu, "")).length / e.duration);
  const batches = Math.max(1, state.usage.log.filter(l => l.label === "translate").length);
  const repairs = state.usage.log.filter(l => l.label === "repair" || l.label === "review-repair" || l.label === "re-review").length;
  return {
    calls: state.usage.calls, retries: state.usage.retries, failedCalls: state.usage.failedCalls, writes: state.usage.writes,
    tokensInEstimate: state.usage.tokensIn, tokensOutEstimate: state.usage.tokensOut, aiSeconds: Math.round(state.usage.aiMs / 1000),
    scopes: state.scopes?.length ?? 0, ready: state.scopes?.filter(s => s.status === "ready").length ?? 0,
    flagged: state.scopes?.filter(s => s.status === "flagged").length ?? 0, events: events.length,
    readable: audit?.readable ?? false, fastPages: audit?.fastPages ?? null, shortPages: audit?.shortPages ?? null,
    maxCps: cps.length ? Math.round(Math.max(...cps) * 10) / 10 : null, medianCps: cps.length ? Math.round([...cps].sort((a, b) => a - b)[Math.floor(cps.length / 2)] * 10) / 10 : null,
    repairCallsPerBatch: Math.round((repairs / batches) * 100) / 100, calls_log: state.usage.log,
  };
}

export const stateDigest = (state: RunState) => createHash("sha256").update(JSON.stringify(state.scopes ?? [])).digest("hex").slice(0, 12);
