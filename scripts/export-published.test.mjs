import assert from "node:assert/strict";
import { publishedOnlyRows } from "../lib/export/published-only.ts";
import { publicationHeld } from "../app/api/publication-hold.ts";
import { canonicalSpeakerForVideo } from "../app/speaker-catalog.ts";

const at = "2026-12-15T10:00:00.000Z";
const row = (video_id, content_hash = "a".repeat(64)) => ({ video_id, transcript_version: 12, content_hash, published_at: new Date(at) });
const meta = title => ({ category: "Medical", speaker: "", title, channel: "C", duration: 1505 });
const library = new Map([["baZ-UewCqlw", meta("Lustig")], ["NDeaXZ5KpM4", meta("Ready")], ["BbGv7GTbRN8", meta("Held")]]);

const rows = publishedOnlyRows(
  [row("baZ-UewCqlw"), row("NDeaXZ5KpM4"), row("AAAAAAAAAAA"), row("BbGv7GTbRN8", "2a43efd3d7a1bf101b6204a9a7a0c22d4cd8f7adedcd046973c6836134f85ffd")],
  new Set(["NDeaXZ5KpM4"]), library, publicationHeld);
// Owner-delivered video is exported once; ready, unlisted and held ones are not added.
assert.deepEqual(rows, [{ video_id: "baZ-UewCqlw", title: "Lustig", channel: "C", duration: 1505, transcript_version: 12, updated_at: at }]);
// A new, checked revision of the held video is allowed.
assert.equal(publishedOnlyRows([row("BbGv7GTbRN8")], new Set(), library, publicationHeld).length, 1);
assert.equal(canonicalSpeakerForVideo("baZ-UewCqlw")?.name, "Dr. Robert Lustig");
assert.equal(canonicalSpeakerForVideo("unknownvideo", "Robert Lustig")?.name, "Dr. Robert Lustig");
console.log("export published-only: ok");
