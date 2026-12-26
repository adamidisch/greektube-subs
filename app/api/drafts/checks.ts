import type { TimedCue } from "../../subtitle-track.ts";
import { displayNumbersMatch } from "../auto-subtitles/publication.ts";
import { findSuspects } from "../auto-subtitles/suspects.ts";
import { fits, size, type Phrase } from "./phrases.ts";

export type Severity = "major" | "minor";
export type Category = "hedge" | "lost" | "wrong" | "name" | "number" | "greek" | "length" | "term" | "unchecked";
/** Every finding carries the English, the Greek it was about, its category and its severity. */
export type Finding = { n: number; en: string; el: string; category: Category; severity: Severity; note: string; by: "model" | "code"; status: "open" | "fixed" | "accepted" };

export const MEANING: Category[] = ["hedge", "lost", "wrong", "name", "number"];

const PLURAL_WORDS = /^(?:εσείς|εσάς)$/u;
const PLURAL_VERB = /^\p{L}+(?:ετε|είτε|άτε|[σψξ]τε|ντε)$/u;
const NOT_PLURAL = new Set(["ώστε", "πέντε"]);
export const politePlural = (text: string) => (text.toLowerCase().match(/\p{L}+/gu) ?? []).some(w => PLURAL_WORDS.test(w) || (PLURAL_VERB.test(w) && !/μαστε$/u.test(w) && !NOT_PLURAL.has(w)));

/** The numbers of both languages agree. «Δεκαετία του '50» is how Greek says 1950s. */
export const numbersAgree = (english: string, greek: string) =>
  displayNumbersMatch(english, greek.replace(/(?<!\d)['’΄]([1-9]0)(?!\d)/gu, (whole, tens: string) => english.match(new RegExp(`\\b(1[89]${tens})s?\\b`, "u"))?.[1] ?? whole));

/** Checks that need no model: length, numbers, names in Latin letters, polite plural, dictionary terms and mechanical slips. */
export function codeFindings(phrases: Phrase[], greek: string[]): Finding[] {
  const found: Finding[] = [];
  const add = (i: number, category: Category, severity: Severity, note: string) =>
    found.push({ n: phrases[i].n, en: phrases[i].en, el: greek[i], category, severity, note, by: "code", status: "open" });
  phrases.forEach((phrase, i) => {
    const text = greek[i];
    if (!text) { add(i, "lost", "major", "Δεν υπάρχει ελληνικό κείμενο."); return; }
    if (!fits(phrase, text)) add(i, "length", "major", `Πολύ μεγάλο για τον χρόνο του: ${size(text)} χαρακτήρες, χωρούν ${phrase.max}.`);
    if (!numbersAgree(phrase.en, text)) add(i, "number", "major", "Οι αριθμοί δεν είναι ίδιοι με τα αγγλικά.");
    const around = phrases.slice(Math.max(0, i - 1), i + 2).map(p => p.en).join(" ").toLowerCase();
    const latin = (text.match(/[A-Z][a-z]{3,}/gu) ?? []).filter(word => !around.includes(word.toLowerCase()));
    if (latin.length) add(i, "name", "major", `Δεν υπάρχει έτσι στα αγγλικά: ${latin.join(", ")}.`);
    if (politePlural(text)) add(i, "greek", "minor", "Πληθυντικός αντί για ενικό.");
  });
  const cue = (text: string, p: Phrase): TimedCue => ({ start: p.s / 1000, duration: (p.e - p.s) / 1000, text });
  for (const issue of findSuspects(phrases.map(p => cue(p.en, p)), phrases.map((p, i) => cue(greek[i] || "", p))))
    add(issue.index!, "term", issue.label === "Λάθος όρος" || issue.label === "Αμετάφραστο" ? "major" : "minor", issue.reason ?? issue.issue);
  return found;
}
