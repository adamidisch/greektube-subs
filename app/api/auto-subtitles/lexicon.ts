import type { TranslationGlossaryEntry } from "../captions/translation-understanding.ts";

/**
 * The permanent GreekTube dictionary: the same terms for every video.
 * Used three ways, none of which needs an AI call: speech recognition spellings are corrected before translation,
 * the approved Greek is given to the translator, and the finished subtitles are checked against it.
 * Add entries only on owner approval.
 */
export type LexiconTerm = {
  term: string;
  /** How the term appears in the English text. */
  english: RegExp;
  /** Approved Greek renderings, preferred first. */
  greek: string[];
  /** Greek that shows a wrong or word-for-word rendering. */
  wrong?: RegExp;
  /** Speech recognition spellings, replaced before translation. `only`: the transcript must also mention this. */
  heard?: { as: string; is: string; only?: RegExp }[];
  /** Idioms are advice and a check, never a required wording. */
  idiom?: boolean;
  note?: string;
};

const DIABETES_TALK = /glp|glip|ozempic|oimpic|diabet|weight loss/iu;

export const LEXICON: LexiconTerm[] = [
  { term: "exercise snack", english: /\b(?:exercise|movement|activity)[\s-]snack(?:s|ing)?\b/iu,
    greek: ["μικρή δόση άσκησης", "σύντομη άσκηση", "μικρή δόση κίνησης"], wrong: /σν[αά]κ|κολατσι|μεζ[εέ]/iu,
    note: "A very short bout of physical activity. Never food: do not write «σνακ»." },
  { term: "GLP-1", english: /\bGLP[\s-]?1s?\b/iu, greek: ["GLP-1"],
    heard: [{ as: "glip ones", is: "GLP-1s" }, { as: "glp ones", is: "GLP-1s" }, { as: "glip 1s", is: "GLP-1s" }, { as: "glip one", is: "GLP-1" }, { as: "glip 1", is: "GLP-1" }] },
  { term: "Mounjaro", english: /\bMounjaro\b/iu, greek: ["Mounjaro"], heard: [{ as: "monero", is: "Mounjaro", only: DIABETES_TALK }] },
  { term: "Ozempic", english: /\bOzempic\b/iu, greek: ["Ozempic"], heard: [{ as: "oimpic", is: "Ozempic" }, { as: "o zempic", is: "Ozempic" }] },
  { term: "berberine", english: /\bberberine\b/iu, greek: ["βερβερίνη"], heard: [{ as: "bourberine", is: "berberine" }, { as: "burberine", is: "berberine" }] },
  { term: "GLUT4", english: /\bGLUT[\s-]?4\b/iu, greek: ["GLUT4"], heard: [{ as: "glute 4", is: "GLUT4" }, { as: "glut 4", is: "GLUT4" }] },
  { term: "HIIT", english: /\bHIIT\b/u, greek: ["HIIT", "HIT", "διαλειμματική"], heard: [{ as: "h iii t", is: "HIIT" }] },
  { term: "punches above its weight", idiom: true, english: /\bpunch(?:es|ing)?\s+(?:well\s+|way\s+|far\s+)?above\b(?:\s+(?:its|their|his|her))*\s+weight\b/iu,
    greek: ["δράση πολύ μεγαλύτερη από το μέγεθός του"], wrong: /γροθι|μπουνι|β[αά]ρο|ξεπερν|χτυπ/iu },
  { term: "silver bullet", idiom: true, english: /\bsilver bullet\b/iu, greek: ["μαγική λύση"], wrong: /σφα[ιί]ρ/iu },
  { term: "move the needle", idiom: true, english: /\bmov(?:e|es|ed|ing) the needle\b/iu, greek: ["κάνει διαφορά"], wrong: /βελ[οό]ν/iu },
  { term: "low-hanging fruit", idiom: true, english: /\blow[\s-]hanging fruit\b/iu, greek: ["τα εύκολα κέρδη"], wrong: /φρο[υύ]τ/iu },
  { term: "rule of thumb", idiom: true, english: /\brule of thumb\b/iu, greek: ["γενικός κανόνας"], wrong: /αντ[ιί]χειρ/iu },
  { term: "grain of salt", idiom: true, english: /\b(?:grain|pinch) of salt\b(?!\s+(?:in|to|per))/iu, greek: ["με επιφύλαξη"], wrong: /κ[οό]κκο\S* (?:αλ[αά]τ)/iu },
  { term: "bang for your buck", idiom: true, english: /\bbang for (?:your|the) buck\b/iu, greek: ["μεγαλύτερο όφελος με λιγότερο κόπο"], wrong: /δολ[αά]ρι|μπαμ|[εέ]κρηξ/iu },
  { term: "game changer", idiom: true, english: /\bgame[\s-]changer\b/iu, greek: ["αλλάζει τα δεδομένα"], wrong: /παιχν[ιί]δ/iu },
  { term: "elephant in the room", idiom: true, english: /\belephant in the room\b/iu, greek: ["το προφανές που όλοι αποφεύγουν"], wrong: /ελ[εέ]φαντ/iu },
  { term: "in a nutshell", idiom: true, english: /\bin a nutshell\b/iu, greek: ["με δυο λόγια"], wrong: /καρ[υύ]δ|τσ[οό]φλ/iu },
  { term: "off the charts", idiom: true, english: /\boff the charts?\b/iu, greek: ["εκτός κλίμακας"], wrong: /διαγρ[αά]μμ|χ[αά]ρτ/iu },
  { term: "gut feeling", idiom: true, english: /\bgut feeling\b/iu, greek: ["διαίσθηση"], wrong: /[εέ]ντερ|εντ[εέ]ρ/iu },
  { term: "piece of cake", idiom: true, english: /\ba piece of cake\b/iu, greek: ["πανεύκολο"], wrong: /κ[εέ]ικ|το[υύ]ρτ|κομμ[αά]τι γλυκ/iu },
];

export type SpokenWord = { startMs: number; text: string };
export type HeardFix = { heard: string; actual: string; startMs: number };

const bare = (text: string) => text.toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");

/** Replaces known speech recognition errors in the spoken words, before anything is translated. */
export function correctHeard(words: SpokenWord[]): { words: SpokenWord[]; fixes: HeardFix[] } {
  const transcript = words.map(w => w.text).join(" ");
  const rules = LEXICON.flatMap(entry => entry.heard ?? []).filter(rule => !rule.only || rule.only.test(transcript));
  const result: SpokenWord[] = [], fixes: HeardFix[] = [];
  for (let i = 0; i < words.length;) {
    let used = 0;
    for (let count = 3; count && !used; count--) {
      if (i + count > words.length) continue;
      const group = words.slice(i, i + count), said = group.map(w => bare(w.text)).join(" ");
      const rule = rules.find(r => r.as === said);
      if (!rule) continue;
      const lead = group[0].text.match(/^[^\p{L}\p{N}]*/u)![0], trail = group.at(-1)!.text.match(/[^\p{L}\p{N}]*$/u)![0];
      result.push({ ...group[0], text: `${lead}${rule.is}${trail}` });
      fixes.push({ heard: group.map(w => w.text).join(" "), actual: rule.is, startMs: group[0].startMs });
      used = count;
    }
    if (!used) { result.push(words[i]); used = 1; }
    i += used;
  }
  return { words: result, fixes };
}

/** The brief's glossary with the dictionary terms of this video in place of whatever the model proposed for them. */
export function withLexicon(glossary: TranslationGlossaryEntry[], transcript: string): TranslationGlossaryEntry[] {
  const mentioned = LEXICON.filter(entry => entry.english.test(transcript));
  const kept = glossary.filter(row => !mentioned.some(entry => entry.english.test(row.source)));
  return [...mentioned.map(entry => ({ source: entry.term, greek: entry.greek[0],
    ...(entry.greek.length > 1 ? { alternates: entry.greek.slice(1) } : {}), ...(entry.note ? { note: entry.note } : {}) })), ...kept];
}
