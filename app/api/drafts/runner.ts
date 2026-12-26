import { database } from "@/db/postgres";
import type { Sql } from "../published-store";
import { TRANSCRIPT_VERSION } from "../shared-cache";
import { publishTranscript } from "../transcript-blob";
import { runDraftStep } from "./engine";
import { foundationTask } from "./foundation";
import type { OwnerDeps } from "./owner";
import { createDraftStore } from "./store";

const sql: Sql = async (text, params) => await database().query(text, params ?? []) as Record<string, unknown>[];
export const store = createDraftStore(sql);
export const ownerDeps: OwnerDeps = {
  store,
  publish: async (state, built) => await publishTranscript(state.videoId, TRANSCRIPT_VERSION, { status: "ready", videoId: state.videoId,
    transcriptVersion: TRANSCRIPT_VERSION, title: state.meta.title, channel: state.meta.channel, duration: state.meta.duration, sourceLanguage: "en",
    cues: built.greek, englishCues: built.english, subtitleTrack: built.reviewed }),
};
export const step = (videoId: string) => runDraftStep({ store, call: foundationTask }, videoId);
