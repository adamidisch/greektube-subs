import { subtitleLines } from "../../subtitle-display.ts";
import { PAUSE_BORROW_MS } from "../../subtitle-track.ts";
import type { SpokenWord } from "../auto-subtitles/lexicon.ts";
import { tokensText, type CapturedToken } from "../auto-subtitles/youtube-words.ts";

/** Reading speed: 15.5 characters per second is the goal, 17 is never passed without a mark. */
export const TARGET_CPS = 15.5;
export const MAX_CPS = 17;
const MAX_CHARS = 84;
const MAX_MS = 6950;

/** A small piece of speech. `t` is its token range, `e` the end of its last word, `next` the start of the word after it. */
export type Unit = { n: number; s: number; e: number; next: number; t: [number, number]; en: string };
/** One subtitle: its English, its time on screen and how many Greek characters fit in it. */
export type Phrase = { n: number; s: number; e: number; t: [number, number]; en: string; target: number; max: number; speakers?: 2 };

const FUNCTION_WORDS = new Set(("a an the to of in on at for with from by as and or but so that which who if is are was were be been am do does did have has had will would can could "
  + "should may might must i you he she it we they my your his her its our their this these those very not no than because when while about into").split(" "));
const STARTERS = new Set("and but because so which who that if when while where although though unless until since or then whether whereas".split(" "));
const bare = (word: string) => word.toLowerCase().replace(/[^a-z']/gu, "");

/** Cuts the speech at sentence ends, commas, pauses and conjunctions. Every word is kept exactly once, in order. */
export function speechUnits(tokens: CapturedToken[], turnsMs: number[] = []): Unit[] {
  const turns = new Set(turnsMs);
  type Word = { a: number; b: number; s: number; e: number; text: string };
  const words: Word[] = [];
  tokens.forEach((token, i) => {
    const last = words.at(-1);
    if (last && tokens[last.a].wordIndex === token.wordIndex) { last.b = i; last.e = token.endMs; last.text += token.piece; }
    else words.push({ a: i, b: i, s: token.startMs, e: token.endMs, text: token.piece });
  });
  const units: Unit[] = [];
  const push = (from: number, to: number) => units.push({ n: units.length + 1, s: words[from].s, e: words[to].e, next: words[to + 1]?.s ?? words[to].e,
    t: [words[from].a, words[to].b], en: tokensText(tokens.slice(words[from].a, words[to].b + 1)) });
  /** How natural it is to cut after word i (lower is better). */
  const cost = (i: number) => {
    const word = words[i], next = words[i + 1], gap = next.s - word.e;
    return (/[.?!]["'”)]*$/u.test(word.text) ? -40 : /[,;:]["'”)]*$/u.test(word.text) ? -25 : 0) - Math.min(30, gap / 20)
      + (STARTERS.has(bare(next.text)) ? -14 : 0) + (FUNCTION_WORDS.has(bare(word.text)) ? 25 : 0);
  };
  let from = 0;
  for (let i = 0; i < words.length; i++) {
    const next = words[i + 1];
    if (!next) { push(from, i); break; }
    const word = words[i], count = i - from + 1, gap = next.s - word.e;
    const natural = turns.has(next.s) || /[.?!]["'”)]*$/u.test(word.text) || gap >= 600 || (count >= 3 && /[,;:]["'”)]*$/u.test(word.text))
      || (count >= 4 && gap >= 250 && !FUNCTION_WORDS.has(bare(word.text))) || (count >= 5 && STARTERS.has(bare(next.text)) && !FUNCTION_WORDS.has(bare(word.text)));
    if (natural) { push(from, i); from = i + 1; continue; }
    const length = words.slice(from, i + 2).reduce((sum, w) => sum + w.text.length + 1, 0);
    if (length <= 66 && next.e - words[from].s <= 4600) continue;
    // Too long to stay whole: go back to the most natural cut.
    let best = i;
    for (let k = Math.min(i, from + 2); k <= i; k++) if (cost(k) - (k - from) <= cost(best) - (best - from)) best = k;
    push(from, best); from = best + 1; i = best;
  }
  return units;
}

/** Latest moment a subtitle may stay on screen: the next word, or a short borrow from the pause. */
const shownUntil = (first: Unit, last: Unit) => Math.max(last.e, Math.min(last.next, last.e + PAUSE_BORROW_MS, first.s + MAX_MS));

/**
 * Joins units into subtitles (lab/group.mjs of the 8.0 test): enough reading time first, sentence ends second.
 * The speech decides how many subtitles there are. A change of speaker is never joined, except when one of the
 * two would stay on screen for less than a second.
 */
export function groupPhrases(units: Unit[], turnsMs: number[] = []): Phrase[] {
  const n = units.length, best = Array<number>(n + 1).fill(Infinity), from = Array<number>(n + 1).fill(0);
  const starts = new Set(units.map(unit => unit.s)), turns = new Set(turnsMs.filter(ms => starts.has(ms)));
  best[0] = 0;
  for (let j = 1; j <= n; j++) for (let i = j - 1; i >= 0 && j - i <= 8; i--) {
    const group = units.slice(i, j), english = group.reduce((sum, u) => sum + u.en.length + 1, -1);
    const shown = shownUntil(units[i], units[j - 1]) - units[i].s;
    if (i < j - 1 && (english > 88 || units[j - 1].e - units[i].s > MAX_MS)) break;
    const need = Math.max(0, english * 1.08 - shown * TARGET_CPS / 1000), last = units[j - 1].en;
    let c = need * need / 12 + (shown < 1000 ? 400 : shown < 1700 ? 14 : 0) + (/[.?!]["”]?$/u.test(last) ? 0 : /[,:;]$/u.test(last) ? 3 : 7) + 2
      + (FUNCTION_WORDS.has(bare(last.split(" ").at(-1)!)) || /\bin order$/u.test(last) ? 8 : 0);
    for (let k = 0; k < group.length - 1; k++) {
      if (/[.?!]["”]?$/u.test(group[k].en)) c += 4;
      if (turns.has(group[k + 1].s)) c += 300;
      const gap = group[k].next - group[k].e; if (gap > 1200) c += gap / 40;
    }
    if (best[i] + c < best[j]) { best[j] = best[i] + c; from[j] = i; }
  }
  const cuts: [number, number][] = [];
  for (let j = n; j > 0; j = from[j]) cuts.unshift([from[j], j]);
  return cuts.map(([i, j], index) => {
    const s = units[i].s, e = shownUntil(units[i], units[j - 1]), group = units.slice(i, j);
    return { n: index + 1, s, e, t: [units[i].t[0], units[j - 1].t[1]], en: group.map(u => u.en).join(" "),
      target: Math.min(MAX_CHARS, Math.floor((e - s) * TARGET_CPS / 1000)), max: Math.min(MAX_CHARS, Math.floor((e - s) * MAX_CPS / 1000)),
      ...(group.slice(1).some(u => turns.has(u.s)) ? { speakers: 2 as const } : {}) };
  });
}

export const clean = (text: string) => text.replace(/\s+/gu, " ").trim().replace(/,\s+(και|κι|ή)(?=\s|$)/gu, " $1");
export const size = (text: string) => Array.from(text).length;
/** Fits the time on screen and two lines of 42 characters. */
export function fits(phrase: Pick<Phrase, "max">, text: string) {
  const lines = subtitleLines(text);
  return size(text) <= phrase.max && lines.length <= 2 && lines.every(line => size(line) <= 42);
}
/** The model never counts characters. Of the versions that fit, the code takes the one closest to the reading goal. */
export function choose(phrase: Pick<Phrase, "max" | "target">, versions: unknown[]) {
  const valid = versions.filter((v): v is string => typeof v === "string" && Boolean(v.trim())).map(clean).filter(v => fits(phrase, v));
  return valid.sort((a, b) => Math.abs(size(a) - phrase.target) - Math.abs(size(b) - phrase.target))[0] ?? null;
}

/** An owner's answer about broken English: words [from, to] were really `text`. */
export type EnglishFix = { from: number; to: number; text: string };
/** Puts the corrected words in place of the broken ones and spreads them over the same time. */
export function applyFixes(words: SpokenWord[], fixes: EnglishFix[]): SpokenWord[] {
  const result = [...words];
  for (const fix of [...fixes].sort((a, b) => b.from - a.from)) {
    const next = fix.text.trim().split(/\s+/u).filter(Boolean);
    if (!next.length || !words[fix.from] || fix.to < fix.from) continue;
    const start = words[fix.from].startMs, end = words[fix.to + 1]?.startMs ?? words[fix.to].startMs + 400;
    result.splice(fix.from, fix.to - fix.from + 1, ...next.map((text, i) => ({ text, startMs: Math.round(start + (end - start) * i / next.length) })));
  }
  return result;
}
