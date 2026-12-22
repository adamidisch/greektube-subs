import { createHash } from "node:crypto";
import type { Sql } from "./published-store.ts";

// Only subtitle artifacts may be addressed here; never turn a pointer into an arbitrary database key.
const keyPattern = /^(?:transcripts\/v[1-9]\d*\/checkpoints\/[A-Za-z0-9_-]{11}\.json|owner-translations\/v[1-9]\d*\/[A-Za-z0-9_-]{11}\/r[1-9]\d*\/(?:source|draft)-[0-9a-f]{64}\.json|subtitle-review\/v1\/[A-Za-z0-9_-]{11}\/(?:pending\.json|[0-9a-f]{64}\/[0-9a-f]{64}(?:\.approved)?\.json))$/u;
export function isSubtitleArtifactPath(path: string) { return keyPattern.test(path); }
const digest = (body: string) => createHash("sha256").update(body).digest("hex");

export function createSubtitleArtifactStore(sql: Sql, canWrite: () => boolean = () => true) {
  function checkPath(path: string) {
    if (!isSubtitleArtifactPath(path)) throw Error("Invalid subtitle artifact path");
  }
  return {
    async read(path: string, legacyRead?: (path: string) => Promise<unknown>) {
      checkPath(path);
      const rows = await sql("SELECT body, body_hash FROM public.subtitle_artifacts WHERE path=$1", [path]);
      // Only a genuinely absent row permits a legacy read. Database outages and corrupt
      // payloads fail closed, never falling back to an older version.
      if (rows.length === 0) return legacyRead ? await legacyRead(path) : null;
      if (rows.length !== 1 || typeof rows[0].body !== "string" ||
          digest(rows[0].body) !== rows[0].body_hash) throw Error("Subtitle artifact integrity check failed");
      return JSON.parse(rows[0].body) as unknown;
    },
    async write(path: string, payload: unknown) {
      checkPath(path);
      if (!canWrite()) throw Error("Subtitle artifact writes disabled in preview");
      if (!payload || typeof payload !== "object" || Array.isArray(payload)) throw Error("Invalid subtitle artifact");
      const body = JSON.stringify(payload);
      const hash = digest(body);
      const rows = await sql(`INSERT INTO public.subtitle_artifacts(path,body,body_hash)
        VALUES ($1,$2,$3) ON CONFLICT(path) DO UPDATE SET
          body=EXCLUDED.body, body_hash=EXCLUDED.body_hash, updated_at=now()
        RETURNING body_hash`, [path, body, hash]);
      if (rows.length !== 1 || rows[0].body_hash !== hash) throw Error("Subtitle artifact write not confirmed");
    },
  };
}

