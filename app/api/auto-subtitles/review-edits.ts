import type { TimedCue } from "../../subtitle-track.ts";
import { reviewedTrack, type ReviewedSubtitleTrack } from "../subtitle-track.ts";
import { editAuthoredTrack, parseCueEdits, type CueEdit } from "../captions/cue/edit.ts";
import { exactSrt } from "./youtube-words.ts";

/** Corrections of single subtitles made on the «Ύποπτα» screen: [{ cueIndex, text, expectedText }]. */
export function parseReviewEdits(value: unknown): { edits: CueEdit[] } | { error: string } {
  if (value === undefined || value === null) return { edits: [] };
  if (!Array.isArray(value)) return { error: "Μη έγκυρες διορθώσεις." };
  if (!value.length) return { edits: [] };
  return parseCueEdits({ edits: value });
}

type Built = { english: TimedCue[]; greek: TimedCue[]; reviewed: ReviewedSubtitleTrack; greekSrt: string };

/**
 * Applies the owner's corrections to a finished publication package before it is published, with the same rules as
 * a correction of a published subtitle (expected text, length for the display time). All of them or none. Pure.
 */
export function applyReviewEdits<T extends Built>(built: T, edits: CueEdit[]): T | { error: string } {
  if (!edits.length) return built;
  const next = editAuthoredTrack(built.greek, built.reviewed.events, edits);
  if ("error" in next) return { error: next.error };
  try {
    const note = `${built.reviewed.reviewNote} Ο ιδιοκτήτης διόρθωσε ${edits.length} ${edits.length === 1 ? "υπότιτλο" : "υπότιτλους"} κατά τον έλεγχο.`.slice(0, 2000);
    const reviewed = reviewedTrack(built.english, next.cues, next.events, "approved", note, built.reviewed.audioEvidence, "owner_approved");
    return { ...built, greek: next.cues, reviewed, greekSrt: exactSrt(next.cues) };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Ο υπότιτλος δεν περνά τον έλεγχο αναγνωσιμότητας." };
  }
}
