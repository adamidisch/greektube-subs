import type { Sql } from "../published-store.ts";
import type { YoutubeAsrCapture } from "../auto-subtitles/youtube-words.ts";
import type { DraftState } from "./engine.ts";

const METRIC = "draft_micro_usd";
const month = () => new Date().toISOString().slice(0, 7);
const micro = (usd: number) => Math.round(usd * 1e6);

export class DraftChanged extends Error { constructor() { super("Το προσχέδιο άλλαξε στο μεταξύ. Φόρτωσε ξανά τη σελίδα."); this.name = "DraftChanged"; } }

/**
 * Neon storage of the private drafts. The video id is the primary key, so a video has one job at most.
 * Every paid answer is written to subtitle_draft_calls before it is read, so an interruption never pays for it again.
 */
export function createDraftStore(sql: Sql) {
  let ensured: Promise<void> | null = null;
  const ensure = () => ensured ??= (async () => {
    await sql(`CREATE TABLE IF NOT EXISTS subtitle_drafts (video_id TEXT PRIMARY KEY, state TEXT NOT NULL, source TEXT NOT NULL,
      version INTEGER NOT NULL DEFAULT 1, lease_until TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
    await sql(`CREATE TABLE IF NOT EXISTS subtitle_draft_calls (video_id TEXT NOT NULL, call_key TEXT NOT NULL, role TEXT NOT NULL, status TEXT NOT NULL,
      answer TEXT, finish TEXT, cost_micro BIGINT NOT NULL DEFAULT 0, sends INTEGER NOT NULL DEFAULT 1, created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now(), PRIMARY KEY (video_id, call_key))`);
    await sql(`CREATE TABLE IF NOT EXISTS usage_budget (period TEXT NOT NULL, metric TEXT NOT NULL, used BIGINT NOT NULL DEFAULT 0, PRIMARY KEY (period, metric))`);
  })().catch(error => { ensured = null; throw error; });
  /** The monthly counter moves in the same statement as the call it belongs to. */
  const MONTH = `INSERT INTO usage_budget (period, metric, used) VALUES ($1, '${METRIC}', $2) ON CONFLICT (period, metric) DO UPDATE SET used = usage_budget.used + EXCLUDED.used`;

  return {
    async read(videoId: string) {
      await ensure();
      const rows = await sql("SELECT state, version FROM subtitle_drafts WHERE video_id = $1", [videoId]);
      return rows[0] ? { state: JSON.parse(String(rows[0].state)) as DraftState, version: Number(rows[0].version) } : null;
    },
    async source(videoId: string) {
      const rows = await sql("SELECT source FROM subtitle_drafts WHERE video_id = $1", [videoId]);
      return rows[0] ? JSON.parse(String(rows[0].source)) as YoutubeAsrCapture : null;
    },
    /** False when this video already has a job. */
    async create(state: DraftState, source: YoutubeAsrCapture) {
      await ensure();
      const rows = await sql("INSERT INTO subtitle_drafts (video_id, state, source) VALUES ($1, $2, $3) ON CONFLICT (video_id) DO NOTHING RETURNING version",
        [state.videoId, JSON.stringify(state), JSON.stringify(source)]);
      return rows.length === 1;
    },
    /** One worker at a time: null when another step holds the video. */
    async lease(videoId: string, seconds: number) {
      await ensure();
      const rows = await sql(`UPDATE subtitle_drafts SET lease_until = now() + make_interval(secs => $2), version = version + 1
        WHERE video_id = $1 AND (lease_until IS NULL OR lease_until < now()) RETURNING state, source, version`, [videoId, seconds]);
      return rows[0] ? { state: JSON.parse(String(rows[0].state)) as DraftState, source: JSON.parse(String(rows[0].source)) as YoutubeAsrCapture, version: Number(rows[0].version) } : null;
    },
    async save(state: DraftState, version: number, release = false) {
      state.updatedAt = new Date().toISOString();
      const rows = await sql(`UPDATE subtitle_drafts SET state = $2, version = version + 1, updated_at = now()${release ? ", lease_until = NULL" : ""}
        WHERE video_id = $1 AND version = $3 RETURNING version`, [state.videoId, JSON.stringify(state), version]);
      if (!rows[0]) throw new DraftChanged();
      return Number(rows[0].version);
    },
    /** Only the worker that holds the lease calls this, when it leaves without saving. */
    async release(videoId: string) { await sql("UPDATE subtitle_drafts SET lease_until = NULL WHERE video_id = $1", [videoId]); },
    async answer(videoId: string, key: string) {
      const rows = await sql("SELECT answer, finish FROM subtitle_draft_calls WHERE video_id = $1 AND call_key = $2 AND status = 'done'", [videoId, key]);
      return rows[0] ? { text: String(rows[0].answer ?? ""), finish: String(rows[0].finish ?? "") } : null;
    },
    /** Written before the call leaves, at its ceiling price: a crash can only overstate the spending. */
    async begin(videoId: string, key: string, role: string, ceilingUsd: number) {
      await sql(`WITH u AS (${MONTH}) INSERT INTO subtitle_draft_calls (video_id, call_key, role, status, cost_micro) VALUES ($3, $4, $5, 'sent', $2)
        ON CONFLICT (video_id, call_key) DO UPDATE SET status = 'sent', sends = subtitle_draft_calls.sends + 1, cost_micro = subtitle_draft_calls.cost_micro + EXCLUDED.cost_micro, updated_at = now()`,
        [month(), micro(ceilingUsd), videoId, key, role]);
    },
    async finish(videoId: string, key: string, ceilingUsd: number, costUsd: number, answer: { text: string; finish: string } | null) {
      await sql(`WITH u AS (${MONTH}) UPDATE subtitle_draft_calls SET status = $5, answer = $6, finish = $7, cost_micro = cost_micro + $2, updated_at = now() WHERE video_id = $3 AND call_key = $4`,
        [month(), micro(costUsd) - micro(ceilingUsd), videoId, key, answer ? "done" : "failed", answer?.text ?? null, answer?.finish ?? null]);
    },
    async spent(videoId: string) {
      await ensure();
      const rows = await sql(`SELECT (SELECT COALESCE(SUM(cost_micro), 0) FROM subtitle_draft_calls WHERE video_id = $1) AS video,
        (SELECT COALESCE(SUM(used), 0) FROM usage_budget WHERE period = $2 AND metric = '${METRIC}') AS month`, [videoId, month()]);
      return { videoUsd: Number(rows[0].video) / 1e6, monthUsd: Number(rows[0].month) / 1e6 };
    },
  };
}
export type DraftStore = ReturnType<typeof createDraftStore>;
