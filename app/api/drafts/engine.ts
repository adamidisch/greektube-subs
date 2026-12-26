import { createHash } from "node:crypto";
import { correctHeard, withLexicon, type SpokenWord } from "../auto-subtitles/lexicon.ts";
import { captureHashOf, captureTokens, type CapturedToken, type YoutubeAsrCapture } from "../auto-subtitles/youtube-words.ts";
import type { TranslationGlossaryEntry } from "../captions/translation-understanding.ts";
import { codeFindings, MEANING, politePlural, type Category, type Finding, type Severity } from "./checks.ts";
import { TaskError, type TaskCall } from "./foundation.ts";
import { applyFixes, choose, clean, fits, groupPhrases, speechUnits, type EnglishFix, type Phrase, type Unit } from "./phrases.ts";
import { englishPrompt, repairPrompt, reviewPrompt, rowsOf, shortenPrompt, translatePrompt, type Facts, type Role, type Shown } from "./prompts.ts";
import { DraftChanged, type DraftStore } from "./store.ts";

/**
 * GreekTube 8.0, phase 1: one private draft per video, approved by the owner.
 * english → (questions) → translate → shorten → review → repair → polish → review … → draft
 * Nothing in this file publishes. Publication needs the owner's approval of exactly the text he saw (owner.ts).
 */
export type Stage = "english" | "translate" | "shorten" | "review" | "repair" | "polish" | "done";
export type Answer = { kind: "fix"; text: string } | { kind: "keep" } | { kind: "omit" };
/** Broken English that only the owner may settle. `at` are word ranges, all of the same misheard words. */
export type Question = { id: string; startMs: number; at: [number, number][]; heard: string; before: string; after: string; why: string; options: string[]; answer?: Answer };
export type PauseReason = "stopped" | "budget" | "month" | "provider" | "refused" | "error";
export type DraftState = {
  schema: 1; videoId: string; captureHash: string; meta: { title: string; channel: string; duration: number };
  status: "running" | "questions" | "paused" | "draft" | "published"; stage: Stage; round: number; queue: number[] | null;
  capUsd: number; spentUsd: number; failures: number; pause?: { reason: PauseReason; code?: string };
  facts?: Facts; modelTurns?: number[]; questions?: Question[];
  phrases?: Phrase[]; el: Record<number, string>; unclear?: Record<number, string[]>;
  findings: Finding[]; changed: number[]; unread: number[]; accepted: string[]; edited: number[];
  startedAt: string; updatedAt: string; publishedAt?: string;
};

export const MONTHLY_USD = Number(process.env.DRAFT_MONTHLY_USD) || 5;
/** Measured in the 8.0 test: about 1.07 $ per hour of video. */
export const capFor = (seconds: number) => Math.min(3, Math.round((0.08 + 1.2 * seconds / 3600) * 100) / 100);
export const REPAIR_ROUNDS = 2;
const BATCH = { english: 36_000, translate: 60, shorten: 30, review: 24, repair: 10, polish: 30 };
const WHOLE_TRANSCRIPT = 20_000;
const MAX_FAILURES = 3;

export class Halt extends Error {
  readonly reason: "time" | "wait" | PauseReason; readonly code?: string;
  constructor(reason: "time" | "wait" | PauseReason, code?: string) { super(`halt ${reason}`); this.name = "Halt"; this.reason = reason; this.code = code; }
}

const sha = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const asText = (value: unknown, max: number) => typeof value === "string" ? value.replace(/\s+/gu, " ").trim().slice(0, max) : "";

/* ---------------- speech: always the same result for the same capture and the same answers ---------------- */

export type Speech = { words: SpokenWord[]; tokens: CapturedToken[]; units: Unit[]; turns: number[] };
export function speechOf(capture: YoutubeAsrCapture, questions: Question[] = []): Speech {
  const fixes: EnglishFix[] = questions.flatMap(q => q.answer?.kind === "fix" ? q.at.map(([from, to]) => ({ from, to, text: (q.answer as { text: string }).text })) : []);
  let words: SpokenWord[] = [];
  const speakerWords = new Set<number>();
  const tokens = captureTokens(capture, spoken => {
    words = correctHeard(spoken).words;
    // YouTube marks a new speaker with >>. The mark is not speech.
    const marks = new Set(words.filter(word => />>/u.test(word.text)).map(word => word.startMs));
    const fixed = applyFixes(words, fixes);
    fixed.forEach((word, i) => { if (marks.has(word.startMs)) speakerWords.add(i); });
    return fixed.map(word => ({ ...word, text: word.text.replace(/>>+\s*/gu, "") }));
  });
  const turns = tokens.flatMap((token, i) => speakerWords.has(token.wordIndex) && tokens[i - 1]?.wordIndex !== token.wordIndex ? [token.startMs] : []);
  return { words, tokens, units: speechUnits(tokens, turns), turns };
}

/* ---------------- questions about broken English ---------------- */

const bare = (word: string) => word.toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
/** Digits that speech recognition lost: "thousand,500". */
const LOST_DIGIT = /\p{L}+,\d{3}(?!\d)/u;

export function questionsFrom(speech: Speech, broken: unknown[]): Question[] {
  const { tokens, units } = speech, words = speech.words.map(w => ({ ...w, text: w.text.replace(/>>+\s*/gu, "") })), found = new Map<string, Question>();
  const add = (from: number, to: number, why: string, options: string[]) => {
    const said = words.slice(from, to + 1).map(w => w.text).join(" "), key = said.toLowerCase();
    const known = found.get(key);
    if (known) { if (!known.at.some(([a]) => a === from)) known.at.push([from, to]); return; }
    if ([...found.values()].some(q => q.at.some(([a, b]) => from <= b && to >= a))) return;
    found.set(key, { id: sha([from, to, said]).slice(0, 10), startMs: words[from].startMs, at: [[from, to]], heard: said,
      before: words.slice(Math.max(0, from - 12), from).map(w => w.text).join(" "), after: words.slice(to + 1, to + 13).map(w => w.text).join(" "), why, options });
  };
  for (const item of broken) {
    const row = (item ?? {}) as Record<string, unknown>, unit = units[Number(String(row.id).replace(/^u/u, "")) - 1];
    if (!unit) continue;
    const first = tokens[unit.t[0]].wordIndex, last = tokens[unit.t[1]].wordIndex;
    const heard = asText(row.heard, 200).split(" ").map(bare).filter(Boolean);
    // The model may copy words that run into the next unit.
    let from = first, to = last;
    search: for (let i = first; heard.length && i <= last; i++) { for (let k = 0; k < heard.length; k++) if (bare(words[i + k]?.text ?? "") !== heard[k]) continue search; from = i; to = i + heard.length - 1; break; }
    const said = words.slice(from, to + 1).map(w => bare(w.text)).join(" ");
    const options = (Array.isArray(row.options) ? row.options : []).map(o => asText(o, 200)).filter(o => o && bare(o) !== said).slice(0, 3);
    add(from, to, asText(row.why, 160) || "Το αγγλικό δεν βγάζει νόημα.", options);
  }
  words.forEach((word, i) => { if (LOST_DIGIT.test(word.text)) add(i, i, "Ίσως χάθηκε ψηφίο του αριθμού.", []); });
  return [...found.values()].sort((a, b) => a.startMs - b.startMs);
}

/* ---------------- state ---------------- */

export function newDraft(capture: YoutubeAsrCapture): DraftState {
  const { tokens } = speechOf(capture), now = new Date().toISOString();
  const duration = Math.max(Number(capture.durationSeconds) || 0, Math.ceil(tokens.at(-1)!.endMs / 1000));
  return { schema: 1, videoId: capture.videoId, captureHash: captureHashOf(capture), meta: { title: asText(capture.title, 300), channel: asText(capture.channel, 200), duration },
    status: "running", stage: "english", round: 1, queue: null, capUsd: capFor(duration), spentUsd: 0, failures: 0,
    el: {}, findings: [], changed: [], unread: [], accepted: [], edited: [], startedAt: now, updatedAt: now };
}

const go = (state: DraftState, stage: Stage, round = 1, queue: number[] | null = null) => { state.stage = stage; state.round = round; state.queue = queue; };

/** After the questions: the final English is cut into subtitles. Costs nothing. */
function cut(state: DraftState, capture: YoutubeAsrCapture) {
  const speech = speechOf(capture, state.questions);
  state.phrases = groupPhrases(speech.units, speech.turns.length ? speech.turns : state.modelTurns);
  state.unclear = {};
  for (const q of state.questions ?? []) if (q.answer?.kind === "omit") for (const [from] of q.at) {
    const ms = speech.words[from].startMs, phrase = [...state.phrases].reverse().find(p => p.s <= ms + 2);
    if (phrase) (state.unclear[phrase.n] ??= []).push(q.heard);
  }
  go(state, "translate");
}

export const greekOf = (state: DraftState) => (state.phrases ?? []).map(p => state.el[p.n] ?? "");
export const acceptKey = (f: Pick<Finding, "n" | "category" | "el">) => `${f.n}|${f.category}|${f.el}`;
/** What is still open for the text as it is now: the reviewer's findings plus the code checks. */
export function openFindings(state: DraftState): Finding[] {
  const phrases = state.phrases ?? [], greek = greekOf(state);
  const unread: Finding[] = state.unread.filter(n => n > 0 && !state.edited.includes(n)).map(n => ({ n, en: phrases[n - 1].en, el: greek[n - 1], category: "unchecked", severity: "major", note: "Ο ελεγκτής δεν απάντησε για αυτή τη φράση.", by: "code", status: "open" }));
  const accepted = new Set(state.accepted);
  return [...state.findings.filter(f => f.status === "open"), ...unread, ...codeFindings(phrases, greek)]
    .filter(f => !accepted.has(acceptKey(f)) || f.category === "length").sort((a, b) => a.n - b.n);
}
export const digestOf = (state: DraftState) => sha([state.videoId, state.captureHash, (state.questions ?? []).map(q => q.answer ?? null), greekOf(state)]).slice(0, 16);

/* ---------------- one step ---------------- */

export type EngineDeps = { store: DraftStore; call: TaskCall; now?: () => number; stepMs?: number };

/**
 * Works on one video until its time ends, a question comes up, money runs out or the draft is ready.
 * "again": call it again soon. "wait": the provider failed for a moment. "stop": nothing more to do now.
 */
export async function runDraftStep(deps: EngineDeps, videoId: string): Promise<{ next: "again" | "wait" | "stop"; status: DraftState["status"] | null }> {
  const now = deps.now ?? Date.now, { store } = deps;
  const held = await store.lease(videoId, 330);
  if (!held) {
    // Another worker has the video, or one died and its lease is still counting. A running job is tried again later.
    const known = await store.read(videoId);
    return known?.state.status === "running" ? { next: "wait", status: "running" } : { next: "stop", status: known?.state.status ?? null };
  }
  const { state, source } = held;
  let version = held.version;
  const deadline = now() + (deps.stepMs ?? 110_000);
  const save = async () => { version = await store.save(state, version); };
  const leave = async (next: "again" | "wait" | "stop") => { version = await store.save(state, version, true); return { next, status: state.status }; };
  if (state.status !== "running") return await leave("stop");

  /** The only place that pays. An answer that is already saved is read from the database. */
  const paid = async (role: Role, prompt: string) => {
    const key = sha([role, state.stage, state.round, prompt]);
    const saved = await store.answer(videoId, key);
    if (saved) return saved;
    if (now() >= deadline) throw new Halt("time");
    // At least two characters per token, at the highest price of any role.
    const ceiling = (prompt.length * 1 + (role === "repair" ? 4000 * 10 : 6000 * 3.96)) / 1e6;
    const spent = await store.spent(videoId), left = state.capUsd - spent.videoUsd, monthLeft = MONTHLY_USD - spent.monthUsd;
    state.spentUsd = spent.videoUsd;
    if (left < ceiling) throw new Halt("budget");
    if (monthLeft < ceiling) throw new Halt("month");
    await store.begin(videoId, key, role, ceiling);
    try {
      const answer = await deps.call(role, prompt, Math.min(left, monthLeft));
      // Saved before it is read, also when it was cut.
      await store.finish(videoId, key, ceiling, answer.costUsd, answer);
      state.spentUsd = spent.videoUsd + answer.costUsd; state.failures = 0;
      return { text: answer.text, finish: answer.finish };
    } catch (error) {
      if (!(error instanceof TaskError)) throw error;
      const charged = error.chargedUsd ?? ceiling;
      await store.finish(videoId, key, ceiling, charged, null);
      state.spentUsd = spent.videoUsd + charged;
      if (error.code === "BUDGET_EXCEEDED") throw new Halt("budget", error.code);
      if (!error.temporary) throw new Halt("refused", error.code);
      state.failures += 1;
      throw state.failures >= MAX_FAILURES ? new Halt("provider", error.code) : new Halt("wait", error.code);
    }
  };

  try {
    while (state.status === "running") { await advance(state, source, paid); await save(); }
    return await leave("stop");
  } catch (error) {
    // The owner stopped the job while a call was on its way. Its answer is already saved.
    if (error instanceof DraftChanged) { await store.release(videoId); return { next: "stop", status: "paused" }; }
    if (error instanceof Halt && error.reason === "time") return await leave("again");
    if (error instanceof Halt && error.reason === "wait") return await leave("wait");
    state.status = "paused";
    state.pause = error instanceof Halt ? { reason: error.reason as PauseReason, code: error.code } : { reason: "error" };
    if (!(error instanceof Halt)) console.error("[drafts]", videoId, error instanceof Error ? error.message : error);
    return await leave("stop");
  }
}

type Paid = (role: Role, prompt: string) => Promise<{ text: string; finish: string }>;

/** One batch of the current stage. The caller saves after it. */
async function advance(state: DraftState, source: YoutubeAsrCapture, paid: Paid) {
  if (state.stage === "english") return await readEnglish(state, source, paid);
  const phrases = state.phrases!, facts = state.facts!, byN = (n: number) => phrases[n - 1], all = phrases.map(p => p.n);
  const batchOf = (count: number) => state.queue!.slice(0, count), done = (count: number) => { state.queue = state.queue!.slice(count); };
  const unclear = (n: number) => state.unclear?.[n] ? { ...byN(n), en: `${byN(n).en} [not understandable, leave out: ${state.unclear[n].join("; ")}]` } : byN(n);
  const item = (n: number, problem?: string): Shown => ({ phrase: unclear(n), el: state.el[n] ?? "", prev: state.el[n - 1], next: state.el[n + 1], problem });
  const change = (n: number, text: string) => { state.el[n] = text; if (!state.changed.includes(n)) state.changed.push(n); };

  switch (state.stage) {
    case "translate": {
      state.queue ??= all.filter(n => !state.el[n]);
      if (!state.queue.length) {
        const missing = all.filter(n => !state.el[n]);
        if (missing.length && state.round < 3) return go(state, "translate", state.round + 1);
        // A few empty phrases can be written by hand. Many mean that something is wrong.
        if (missing.length > Math.max(3, all.length / 20)) throw new Halt("provider", "EMPTY_ANSWER");
        return go(state, "shorten");
      }
      const count = state.round === 1 ? BATCH.translate : 12, batch = batchOf(count), whole = phrases.map(p => p.en).join(" ");
      const context = whole.length <= WHOLE_TRANSCRIPT ? whole : phrases.slice(Math.max(0, batch[0] - 26), batch.at(-1)! + 15).map(p => p.en).join(" ");
      const before = [batch[0] - 3, batch[0] - 2, batch[0] - 1].flatMap(n => state.el[n] ? [state.el[n]] : []);
      const answer = await paid("translate", translatePrompt(facts, context, batch.map(unclear), before));
      for (const [n, text] of rowsOf(answer.text, "items", batch)) if (clean(text)) state.el[n] = clean(text);
      return done(count);
    }
    case "shorten": {
      const wrong = (n: number) => Boolean(state.el[n]) && (!fits(byN(n), state.el[n]) || politePlural(state.el[n]));
      state.queue ??= all.filter(wrong);
      if (!state.queue.length) return state.round < 2 && all.some(wrong) ? go(state, "shorten", state.round + 1) : go(state, "review", 1, all);
      const batch = batchOf(BATCH.shorten);
      const answer = await paid("shorten", shortenPrompt(facts, batch.map(n => item(n, fits(byN(n), state.el[n]) ? "πληθυντικός αντί για ενικό" : undefined))));
      for (const [n, ...versions] of rowsOf(answer.text, "items", batch)) {
        const singular = versions.filter(v => !politePlural(v)), next = choose(byN(n), singular) ?? choose(byN(n), versions);
        if (next) state.el[n] = next;
      }
      return done(BATCH.shorten);
    }
    case "review": {
      if (!state.queue!.length) {
        // Every phrase needs a verdict. The ones without get one more chance, then a person sees them.
        const again = state.unread.filter(n => n < 0).map(n => -n);
        if (again.length) { state.unread = [...state.unread.filter(n => n > 0), ...again]; return void (state.queue = again); }
        state.changed = [];
        return state.round <= REPAIR_ROUNDS ? go(state, "repair", state.round) : finish(state);
      }
      const batch = batchOf(BATCH.review), judged = new Set(batch);
      const context = new Set(batch.flatMap(n => [n - 2, n - 1, n, n + 1, n + 2]).filter(n => n >= 1 && n <= all.length));
      const items = [...context].sort((a, b) => a - b).map(n => ({ phrase: unclear(n), el: state.el[n] ?? "", judge: judged.has(n) }));
      const answer = await paid("review", reviewPrompt(facts, items)), heard = new Set<number>();
      for (const [n, verdict, severity, note] of rowsOf(answer.text, "v", batch)) {
        if (verdict !== "ok" && !["hedge", "lost", "wrong", "name", "greek"].includes(verdict)) continue;
        heard.add(n);
        // This verdict replaces the older one about the same phrase.
        if (verdict === "ok") for (const old of state.findings) { if (old.n === n && old.status === "open") old.status = "fixed"; }
        else state.findings = state.findings.filter(old => old.n !== n || old.status !== "open");
        if (verdict !== "ok") state.findings.push({ n, en: byN(n).en, el: state.el[n] ?? "", category: verdict as Category, severity: (severity === "minor" ? "minor" : "major") as Severity,
          note: asText(note, 200) || "Ο ελεγκτής δεν έγραψε αιτία.", by: "model", status: "open" });
      }
      const second = new Set(state.unread);
      // -n: ask once more. n: no answer twice.
      state.unread = [...state.unread.filter(n => !judged.has(Math.abs(n))), ...batch.filter(n => !heard.has(n)).map(n => second.has(n) ? n : -n)];
      return done(BATCH.review);
    }
    case "repair": {
      const meaning = openFindings(state).filter(f => MEANING.includes(f.category) && f.el);
      state.queue ??= [...new Set(meaning.map(f => f.n))];
      if (!state.queue.length) return go(state, "polish", state.round);
      const batch = batchOf(BATCH.repair);
      const problem = (n: number) => meaning.filter(f => f.n === n).map(f => `${f.category}: ${f.note}`).join(" ");
      const answer = await paid("repair", repairPrompt(facts, batch.map(n => item(n, problem(n)))));
      for (const [n, ...versions] of rowsOf(answer.text, "items", batch)) { const next = choose(byN(n), versions); if (next && next !== state.el[n]) change(n, next); }
      return done(BATCH.repair);
    }
    case "polish": {
      // Wording and length never go to the expensive model.
      const wording = openFindings(state).filter(f => (f.category === "greek" || f.category === "length") && f.el && !state.changed.includes(f.n));
      state.queue ??= [...new Set(wording.map(f => f.n))];
      if (!state.queue.length) return state.changed.length ? go(state, "review", state.round + 1, [...state.changed].sort((a, b) => a - b)) : finish(state);
      const batch = batchOf(BATCH.polish), problem = (n: number) => wording.filter(f => f.n === n).map(f => f.note).join(" ");
      const answer = await paid("shorten", shortenPrompt(facts, batch.map(n => item(n, problem(n)))));
      for (const [n, ...versions] of rowsOf(answer.text, "items", batch)) { const next = choose(byN(n), versions); if (next && next !== state.el[n]) change(n, next); }
      return done(BATCH.polish);
    }
  }
}

function finish(state: DraftState) { state.unread = state.unread.map(Math.abs); state.status = "draft"; go(state, "done"); }

async function readEnglish(state: DraftState, source: YoutubeAsrCapture, paid: Paid) {
  const speech = speechOf(source), blocks: Unit[][] = [[]];
  let length = 0;
  for (const unit of speech.units) { if (length > BATCH.english) { blocks.push([]); length = 0; } blocks.at(-1)!.push(unit); length += unit.en.length + 6; }
  const topics: string[] = [], glossary: TranslationGlossaryEntry[] = [], turns: number[] = [], broken: unknown[] = [];
  let speakers = "";
  for (const block of blocks) {
    const answer = await paid("english", englishPrompt(state.meta, block));
    let read: Record<string, unknown>;
    try { read = JSON.parse(answer.text.slice(answer.text.indexOf("{"), answer.text.lastIndexOf("}") + 1)) as Record<string, unknown>; } catch { read = {}; }
    // Without a readable check of the English nothing is translated.
    if (typeof read.topic !== "string" || !Array.isArray(read.broken)) {
      if (state.round >= 2) throw new Halt("provider", "ENGLISH_CHECK_UNREADABLE");
      state.round += 1; return;
    }
    topics.push(asText(read.topic, 300)); speakers ||= asText(read.speakers, 300); broken.push(...read.broken);
    for (const row of Array.isArray(read.glossary) ? read.glossary as Record<string, unknown>[] : []) {
      const en = asText(row?.en, 80), el = asText(row?.el, 80);
      if (en && el && glossary.length < 60 && !glossary.some(g => g.source.toLowerCase() === en.toLowerCase())) glossary.push({ source: en, greek: el });
    }
    for (const turn of Array.isArray(read.turns) ? read.turns : []) { const unit = speech.units[Number(String(turn).replace(/^u/u, "")) - 1]; if (unit) turns.push(unit.s); }
  }
  state.facts = { title: state.meta.title, channel: state.meta.channel, topic: topics.join(" "), speakers, glossary: withLexicon(glossary, speech.units.map(u => u.en).join(" ")) };
  state.modelTurns = turns;
  state.questions = questionsFrom(speech, broken);
  if (state.questions.length) state.status = "questions"; else cut(state, source);
}

/* ---------------- the owner's answers ---------------- */

export function answerQuestions(state: DraftState, source: YoutubeAsrCapture, answers: Record<string, unknown>) {
  if (state.status !== "questions") throw Error("Δεν υπάρχουν ανοιχτές ερωτήσεις.");
  for (const question of state.questions ?? []) {
    const given = answers[question.id] as Record<string, unknown> | undefined;
    if (!given) continue;
    if (given.kind === "keep" || given.kind === "omit") question.answer = { kind: given.kind };
    else if (given.kind === "fix") {
      const text = asText(given.text, 200);
      if (!/[\p{L}\p{N}]/u.test(text)) throw Error("Γράψε τι ακούγεται στα αγγλικά.");
      question.answer = { kind: "fix", text };
    } else throw Error("Μη έγκυρη απάντηση.");
  }
  // Translation starts only when every question has an answer.
  if (state.questions!.every(q => q.answer)) { cut(state, source); state.status = "running"; }
}
