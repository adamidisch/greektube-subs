import type { TimedCue } from "../../subtitle-track.ts";
import { renderingPresent } from "../captions/glossary-terms.ts";
import { LEXICON } from "./lexicon.ts";
import type { AutoIssue } from "./publication.ts";

/** A recognition error the model suspected while reading the transcript. Never applied by itself. */
export type HeardSuspect = { heard: string; probably: string };

export function validHeardSuspects(value: unknown): HeardSuspect[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap(item => {
    const row = (item ?? {}) as Record<string, unknown>;
    const heard = typeof row.heard === "string" ? row.heard.trim() : "", probably = typeof row.probably === "string" ? row.probably.trim() : "";
    return heard.length >= 3 && heard.length <= 60 && probably && probably.length <= 60 && heard.toLowerCase() !== probably.toLowerCase() ? [{ heard, probably }] : [];
  }).slice(0, 8);
}

const CONNECTORS = /\p{Ll} (Και|Αλλά|Όμως|Γιατί|Άρα|Οπότε|Έτσι|Δηλαδή|Επίσης|Όταν|Αν|Τώρα|Μετά) (?=\p{L})/u;
const REPEAT = /(?<![\p{L}\p{N}])(\p{Script=Greek}{2,}) \1(?![\p{L}\p{N}])/iu;
/** Doubled on purpose in natural Greek. */
const DOUBLED = new Set(["πολύ", "πάρα", "σιγά", "λίγο", "λίγα", "ναι", "όχι", "ένα", "ένας", "μία", "μια", "δύο", "γρήγορα", "καλά", "ξανά", "μόνο",
  "κάπου", "πότε", "ίσα", "γύρω", "βήμα", "κομμάτι", "τσιν"]);
/** Single English words are often loanwords or names; three in a row are a phrase that was never translated. */
const UNTRANSLATED = /(?<![\p{L}\p{N}-])[a-z]{2,}(?: [a-z]{2,}){2,}(?![\p{L}\p{N}-])/u;
const LOST_DIGIT = /\p{L}+,\d{3}(?!\d)/u;
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
const said = (text: string, phrase: string) => new RegExp(`(?<![\\p{L}\\p{N}])${escape(phrase).replace(/ /gu, "\\s+")}(?![\\p{L}\\p{N}])`, "iu").test(text);

/**
 * Mechanical checks of the finished subtitles (one English and one Greek cue per display). No AI call.
 * A video with any of these is not published until the owner has seen them.
 */
export function findSuspects(english: TimedCue[], greek: TimedCue[], proposals: HeardSuspect[] = []): AutoIssue[] {
  const found: AutoIssue[] = [], seen = new Set<string>();
  const add = (index: number, key: string, issue: string, label: string) => {
    if (seen.has(`${key}:${index}`)) return;
    seen.add(`${key}:${index}`);
    found.push({ start: english[index].start, end: english[index].start + english[index].duration, english: english[index].text,
      issue: `${issue} Ελληνικά: «${greek[index].text}»`, index, label, reason: issue, greek: greek[index].text });
  };
  const join = (cues: TimedCue[], from: number, to: number) => cues.slice(Math.max(0, from), to + 1).map(c => c.text).join(" ");
  const transcript = english.map(c => c.text).join(" ");
  for (let i = 0; i < english.length; i++) {
    const own = english[i].text, line = greek[i].text;
    for (const entry of LEXICON) {
      // A term may start in this subtitle and end in the next one.
      const pair = join(english, i, i + 1), match = pair.match(entry.english);
      if (match && match.index! < own.length) {
        const around = join(greek, i - 1, i + 2);
        if (entry.wrong?.test(join(greek, i, i + 1))) add(i, entry.term, `Λάθος ή κατά λέξη απόδοση του «${entry.term}». Σωστό: «${entry.greek[0]}».`, "Λάθος όρος");
        else if (!entry.idiom && !entry.greek.some(rendering => renderingPresent(around, rendering))) add(i, entry.term, `Ο όρος «${entry.term}» δεν αποδόθηκε όπως στο λεξικό.`, "Όρος λεξικού");
      }
      for (const rule of entry.heard ?? []) {
        if (rule.only && !rule.only.test(transcript)) continue;
        if (said(own, rule.as) || said(line, rule.as)) add(i, rule.as, `Λάθος αναγνώρισης στα αγγλικά: «${rule.as}» αντί για «${rule.is}».`, "Λάθος αναγνώριση");
      }
    }
    const lost = own.match(LOST_DIGIT);
    if (lost) add(i, "digit", `Στα αγγλικά γράφει «${lost[0]}». Ίσως χάθηκε ψηφίο του αριθμού.`, "Χαμένο ψηφίο");
    if (CONNECTORS.test(line)) add(i, "glued", "Δύο προτάσεις χωρίς τελεία ανάμεσά τους.", "Κολλημένες προτάσεις");
    const twice = line.match(REPEAT);
    if (twice && !DOUBLED.has(twice[1].toLowerCase())) add(i, "twice", `Η λέξη «${twice[1]}» γράφτηκε δύο φορές.`, "Διπλή λέξη");
    const left = line.match(UNTRANSLATED)?.[0];
    if (left && said(join(english, i - 1, i + 1), left)) add(i, "english", `Η αγγλική φράση «${left}» έμεινε αμετάφραστη.`, "Αμετάφραστο");
  }
  for (const proposal of proposals) {
    const index = english.findIndex(cue => said(cue.text, proposal.heard));
    if (index >= 0) add(index, `proposal:${proposal.heard}`, `Πιθανό λάθος αναγνώρισης: «${proposal.heard}», ίσως «${proposal.probably}».`, "Πιθανό λάθος ήχου");
  }
  return found.sort((a, b) => a.start - b.start);
}
