import { buildPublication } from "../auto-subtitles/publication.ts";
import type { YoutubeAsrCapture } from "../auto-subtitles/youtube-words.ts";
import type { SubtitleEvent } from "../../subtitle-track.ts";
import { numbersAgree } from "./checks.ts";
import { acceptKey, answerQuestions, digestOf, greekOf, MONTHLY_USD, newDraft, openFindings, speechOf, type DraftState } from "./engine.ts";
import { clean, fits, size } from "./phrases.ts";
import type { DraftStore } from "./store.ts";

export type Built = ReturnType<typeof buildPublication>;
export type OwnerDeps = { store: DraftStore; publish: (state: DraftState, built: Built) => Promise<boolean> };
type Input = Record<string, unknown>;

const STAGES = { english: 5, translate: 15, shorten: 45, review: 60, repair: 75, polish: 85, done: 100 } as const;

/** What the private screen shows. Findings always carry the English, the Greek, the category and the severity. */
export function viewDraft(state: DraftState) {
  const phrases = state.phrases ?? [], ready = state.status === "draft" || state.status === "published";
  const open = ready ? openFindings(state) : [];
  const time = (n: number) => phrases[n - 1]?.s / 1000;
  return {
    videoId: state.videoId, title: state.meta.title, duration: state.meta.duration, status: state.status, stage: state.stage, percent: STAGES[state.stage],
    spentUsd: Math.round(state.spentUsd * 1e4) / 1e4, capUsd: state.capUsd, monthlyUsd: MONTHLY_USD, pause: state.pause,
    startedAt: state.startedAt, updatedAt: state.updatedAt, publishedAt: state.publishedAt,
    questions: (state.questions ?? []).map(q => ({ id: q.id, start: q.startMs / 1000, times: q.at.length, heard: q.heard, before: q.before, after: q.after, why: q.why, options: q.options, answer: q.answer })),
    ...(ready ? {
      digest: digestOf(state), blocking: open.filter(f => f.severity === "major").length,
      findings: open.map(f => ({ n: f.n, start: time(f.n), english: f.en, greek: f.el, category: f.category, severity: f.severity, note: f.note, by: f.by })),
      corrected: state.findings.filter(f => f.status === "fixed").map(f => ({ n: f.n, start: time(f.n), english: f.en, greek: f.el, now: state.el[f.n], category: f.category, severity: f.severity, note: f.note })),
      phrases: phrases.map(p => ({ n: p.n, start: p.s / 1000, end: p.e / 1000, english: p.en, greek: state.el[p.n] ?? "", max: p.max })),
    } : {}),
  };
}

/** The publication package of exactly the approved text. Pure: it writes nothing. */
export function buildDraft(state: DraftState, capture: YoutubeAsrCapture) {
  const { tokens } = speechOf(capture, state.questions), greek = greekOf(state), accepted = new Set(state.accepted);
  const events: SubtitleEvent[] = state.phrases!.map((p, i) => ({ start: p.s / 1000, duration: (p.e - p.s) / 1000, text: greek[i], sourceIndices: [i], timing: "audio_aligned", sourceWordRange: p.t }));
  const numbers = new Set(state.phrases!.flatMap((p, i) => numbersAgree(p.en, greek[i]) || accepted.has(acceptKey({ n: p.n, category: "number", el: greek[i] })) ? [i] : []));
  const answers = (state.questions ?? []).length;
  return buildPublication(events, tokens, state.captureHash, "deepseek-v4-pro", 0, { byOwner: true, acceptedNumbers: numbers,
    note: `GreekTube 8.0: χρόνοι λέξεων από το YouTube, έλεγχος αγγλικού${answers ? ` με ${answers} απαντήσεις του ιδιοκτήτη` : ""}, μετάφραση DeepSeek V4 Pro, έλεγχος νοήματος Gemini 3.8 Flash, διορθώσεις νοήματος Sonnet 5.6. Ο ιδιοκτήτης είδε το προσχέδιο και το ενέκρινε${state.edited.length ? ` με ${state.edited.length} δικές του διορθώσεις` : ""}.` });
}

/** One job per video: a second start returns the job that exists. */
export async function startDraft(store: DraftStore, capture: YoutubeAsrCapture) {
  const known = await store.read(capture.videoId);
  if (known) return { state: known.state, created: false };
  const state = newDraft(capture);
  if (await store.create(state, capture)) return { state, created: true };
  return { state: (await store.read(capture.videoId))!.state, created: false };
}

/** Everything the owner can do with his draft. `work` means that the engine has something to do again. */
export async function ownerAction(deps: OwnerDeps, videoId: string, input: Input): Promise<{ state: DraftState; work: boolean }> {
  const { store } = deps, row = await store.read(videoId);
  if (!row) throw Error("Δεν υπάρχει προσχέδιο για αυτό το βίντεο.");
  const { state } = row, save = async () => { await store.save(state, row.version); };
  const phrase = () => { const found = state.phrases?.[Number(input.n) - 1]; if (state.status !== "draft" || !found) throw Error("Δεν βρέθηκε ο υπότιτλος."); return found; };

  switch (input.action) {
    case "answer": {
      const source = (await store.source(videoId))!;
      answerQuestions(state, source, input.answers && typeof input.answers === "object" ? input.answers as Input : {});
      await save();
      return { state, work: state.status === "running" };
    }
    case "stop": {
      // The call that is on its way finishes and is kept. Nothing new is sent.
      if (state.status !== "running") throw Error("Η επεξεργασία δεν τρέχει.");
      state.status = "paused"; state.pause = { reason: "stopped" };
      await save();
      return { state, work: false };
    }
    case "resume": {
      // A job that says "running" may have lost its worker. The lease keeps a second worker out.
      if (state.status === "running") return { state, work: true };
      if (state.status !== "paused") throw Error("Δεν υπάρχει κάτι να συνεχίσει.");
      if (state.pause?.reason === "budget") {
        if (input.raiseCap !== true) throw Error(`Έφτασε το όριο των ${state.capUsd} $ για αυτό το βίντεο.`);
        state.capUsd = Math.round(state.capUsd * 150) / 100;
      }
      state.status = "running"; state.failures = 0; delete state.pause;
      await save();
      return { state, work: true };
    }
    case "edit": {
      const found = phrase(), text = clean(String(input.text ?? "")), before = state.el[found.n] ?? "";
      if (input.expected !== before) throw Error("Ο υπότιτλος άλλαξε στο μεταξύ. Φόρτωσε ξανά τη σελίδα.");
      if (!text) throw Error("Γράψε το κείμενο του υποτίτλου.");
      if (!fits(found, text)) throw Error(`Πολύ μεγάλο για τον χρόνο του: έως ${found.max} χαρακτήρες, τώρα ${size(text)}.`);
      if (text !== before) {
        state.el[found.n] = text;
        if (!state.edited.includes(found.n)) state.edited.push(found.n);
        for (const f of state.findings) if (f.n === found.n && f.status === "open") f.status = "fixed";
      }
      await save();
      return { state, work: false };
    }
    case "accept": {
      const found = phrase(), mine = openFindings(state).filter(f => f.n === found.n);
      if (mine.some(f => f.category === "length" || !state.el[found.n])) throw Error("Αυτός ο υπότιτλος δεν χωράει στον χρόνο του. Χρειάζεται διόρθωση.");
      state.accepted = [...new Set([...state.accepted, ...mine.map(acceptKey)])];
      await save();
      return { state, work: false };
    }
    case "approve": {
      if (state.status !== "draft") throw Error("Το προσχέδιο δεν είναι έτοιμο για έγκριση.");
      if (input.digest !== digestOf(state)) throw Error("Το προσχέδιο άλλαξε από τότε που το είδες. Φόρτωσε ξανά τη σελίδα.");
      const blocking = openFindings(state).filter(f => f.severity === "major").length;
      if (blocking) throw Error(blocking === 1 ? "Μένει 1 σημείο για έλεγχο." : `Μένουν ${blocking} σημεία για έλεγχο.`);
      const built = buildDraft(state, (await store.source(videoId))!);
      if (!built.reviewed) throw Error("Ο έλεγχος αριθμών βρήκε διαφορές.");
      if (!await deps.publish(state, built)) throw Error("Η δημοσίευση δεν ολοκληρώθηκε. Το προσχέδιο δεν χάθηκε.");
      state.status = "published"; state.publishedAt = new Date().toISOString();
      await save();
      return { state, work: false };
    }
    default: throw Error("Μη έγκυρη ενέργεια.");
  }
}
