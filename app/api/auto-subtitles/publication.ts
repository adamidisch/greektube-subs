import type { SubtitleEvent, TimedCue } from "../../subtitle-track.ts";
import { reviewedTrack, subtitleContentHash } from "../subtitle-track.ts";
import { parseManualSubtitleText } from "../manual-captions/parser.ts";
import { canonicalNumberTokens } from "../captions/numeric-integrity.ts";
import { NUMBER_WORDS, spellRangeNumbers } from "../captions/word-authoring.ts";
import { findSuspects, type HeardSuspect } from "./suspects.ts";
import { evidenceFor, exactSrt, tokensText, type CapturedToken } from "./youtube-words.ts";

/** Same rules as the authoring gate: ranges ("3 to four"), ASR "glute 4" = GLUT4, and a spoken "two" written as 2. */
export function displayNumbersMatch(english: string, greek: string) {
  const left = canonicalNumberTokens(spellRangeNumbers(english).replace(/\bglu(?:t|te)\s?(\d)\b/giu, "GLUT $1")).sort();
  const right = canonicalNumberTokens(greek.replace(/GLUT(\d)/gu, "GLUT $1"));
  const spoken = new Set((english.toLowerCase().match(/\b[a-z]+\b/gu) || []).filter(w => w in NUMBER_WORDS).map(w => NUMBER_WORDS[w]));
  for (const token of left) { const at = right.indexOf(token); if (at < 0) return false; right.splice(at, 1); }
  return right.every(token => spoken.has(token));
}

/** One point the owner must look at. index/label/reason/greek are present for display-level checks (the «Ύποπτα» screen). */
export type AutoIssue = { start: number; end: number; english: string; issue: string; index?: number; label?: string; reason?: string; greek?: string };

/** Pure: one English cue and one Greek cue per display event, approved at the auto_checked level. */
export function buildPublication(trackEvents: SubtitleEvent[], tokens: CapturedToken[], captureHash: string, model: string, ownerScopes = 0,
  review: { proposals?: HeardSuspect[]; byOwner?: boolean; note?: string; acceptedNumbers?: Set<number> } = {}) {
  // The transcript panel, the SRT exports and the numeric check all line up with exactly what is on screen.
  const events = trackEvents as (SubtitleEvent & { sourceWordRange: [number, number] })[];
  const english: TimedCue[] = events.map(event => ({ start: event.start, duration: event.duration,
    text: tokensText(tokens.slice(event.sourceWordRange[0], event.sourceWordRange[1] + 1)) }));
  const greek: TimedCue[] = events.map(event => ({ start: event.start, duration: event.duration, text: event.text }));
  const issues: AutoIssue[] = events.flatMap((event, index) => displayNumbersMatch(english[index].text, event.text) || review.acceptedNumbers?.has(index) ? [] :
    [{ start: event.start, end: event.start + event.duration, english: english[index].text, issue: `Οι αριθμοί διαφέρουν: «${event.text}»` }]);
  if (issues.length) return { issues, suspects: [] as AutoIssue[] };
  const suspects = findSuspects(english, greek, review.proposals);
  const seen = review.byOwner ? suspects.length : 0;
  const regroupedEvidence = evidenceFor(english, tokens, captureHash);
  const regroupedEvents = events.map((event, index) => ({ ...event, sourceIndices: [index] }));
  // A note is given only for a draft that the owner read and approved.
  const reviewNote = review.note ?? `Αυτόματη ροή GreekTube: χρόνοι λέξεων από το YouTube, μετάφραση και ανεξάρτητος έλεγχος νοήματος από ${model} μέσω Platform Foundation, έλεγχοι αναγνωσιμότητας και αριθμών.${ownerScopes ? ` ${ownerScopes} τμήματα έχουν κείμενα εγκεκριμένα από τον ιδιοκτήτη, χωρίς νέο έλεγχο από μοντέλο.` : ""}${seen ? ` Ο ιδιοκτήτης ενέκρινε τη δημοσίευση με ${seen} σημεία που σημάνθηκαν για έλεγχο.` : ""} Δεν έγινε ακρόαση από άνθρωπο.`;
  const reviewed = reviewedTrack(english, greek, regroupedEvents, "approved", reviewNote, regroupedEvidence, ownerScopes || seen || review.note ? "owner_approved" : "auto_checked");
  const englishSrt = exactSrt(english), greekSrt = exactSrt(greek);
  if (subtitleContentHash(parseManualSubtitleText(englishSrt) as TimedCue[]) !== reviewed.sourceHash
    || subtitleContentHash(parseManualSubtitleText(greekSrt) as TimedCue[]) !== reviewed.translationHash)
    throw Error("Τα SRT δεν ταιριάζουν με το εγκεκριμένο timeline.");
  return { english, greek, reviewed, englishSrt, greekSrt, suspects };
}

