import type { SubtitleEvent, TimedCue } from "../../../subtitle-track.ts";

export type CueEdit = { cueIndex: number; text: string; expectedText: string };
export const MAX_CUE_EDITS = 100;

/** One correction, or many at once ({ edits: [...] }) so that they are saved with a single publication. */
export function parseCueEdits(body: { cueIndex?: unknown; text?: unknown; expectedText?: unknown; edits?: unknown }): { edits: CueEdit[] } | { error: string } {
  const list: unknown[] = body.edits === undefined ? [body] : Array.isArray(body.edits) ? body.edits : [];
  if (!list.length || list.length > MAX_CUE_EDITS) return { error: "Μη έγκυρο αίτημα." };
  const edits: CueEdit[] = [];
  for (const item of list) {
    const row = (item ?? {}) as Record<string, unknown>;
    const cueIndex = typeof row.cueIndex === "number" ? row.cueIndex : NaN;
    const text = typeof row.text === "string" ? row.text.trim() : "";
    if (!Number.isInteger(cueIndex) || cueIndex < 0 || typeof row.expectedText !== "string") return { error: "Μη έγκυρο αίτημα." };
    if (!text) return { error: "Το κείμενο δεν μπορεί να είναι κενό." };
    if (text.length > 500) return { error: "Το κείμενο είναι πολύ μεγάλο." };
    edits.push({ cueIndex, text, expectedText: row.expectedText });
  }
  if (new Set(edits.map(edit => edit.cueIndex)).size !== edits.length) return { error: "Μη έγκυρο αίτημα." };
  return { edits };
}

/** Applies every correction to the cues and to their display events, or none of them. */
export function editAuthoredTrack(cues: TimedCue[], events: SubtitleEvent[], edits: CueEdit[]): { cues: TimedCue[]; events: SubtitleEvent[] } | { error: string; status: number } {
  const nextCues = cues.slice(), nextEvents = events.slice();
  for (const { cueIndex, text, expectedText } of edits) {
    if (cueIndex >= cues.length) return { error: "Δεν βρέθηκε ο υπότιτλος.", status: 404 };
    if (String(cues[cueIndex]?.text ?? "") !== expectedText) return { error: "Ο υπότιτλος άλλαξε στο μεταξύ. Φόρτωσε ξανά τη σελίδα.", status: 409 };
    const owners = events.flatMap((event, index) => event.sourceIndices.includes(cueIndex) ? [index] : []);
    if (owners.length !== 1 || events[owners[0]].sourceIndices.length !== 1)
      return { error: "Αυτός ο υπότιτλος δεν αλλάζει μόνος του. Χρησιμοποίησε την πλήρη επεξεργασία.", status: 409 };
    const duration = events[owners[0]].duration, chars = Array.from(text.replace(/\s+/gu, " ").trim()).length, most = Math.min(84, Math.floor(duration * 17));
    if (chars > most) return { error: `Πολύ μεγάλο για τον χρόνο του (${duration.toFixed(1)} δευτ.): έως ${most} χαρακτήρες, τώρα ${chars}.`, status: 422 };
    nextCues[cueIndex] = { ...cues[cueIndex], text };
    nextEvents[owners[0]] = { ...events[owners[0]], text };
  }
  return { cues: nextCues, events: nextEvents };
}
