import { NextResponse } from "next/server";
import { start } from "workflow/api";
import { verifyAdminSession } from "@/lib/admin-auth";
import { validateCapture } from "../auto-subtitles/youtube-words";
import { ownerAction, startDraft, viewDraft } from "./owner";
import { ownerDeps, store } from "./runner";
import { draftWorkflow } from "./workflow";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const json = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
const validVideoId = (value: unknown) => typeof value === "string" && /^[A-Za-z0-9_-]{11}$/u.test(value) ? value : "";
/** Only messages written for a person reach the screen. */
const message = (error: unknown) => error instanceof Error && /[Ͱ-Ͽ]/u.test(error.message) ? error.message : "Η ενέργεια δεν ολοκληρώθηκε. Δοκίμασε ξανά.";

/** Admin: the private draft of a video. */
export async function GET(request: Request) {
  if (!await verifyAdminSession(request)) return json({ error: "Απαιτείται εξουσιοδότηση διαχειριστή." }, 401);
  const videoId = validVideoId(new URL(request.url).searchParams.get("videoId"));
  if (!videoId) return json({ error: "Μη έγκυρο βίντεο." }, 400);
  const row = await store.read(videoId);
  return json(row ? viewDraft(row.state) : { status: "none" });
}

/** Admin: { action: "start" (with capture) | "answer" | "stop" | "resume" | "edit" | "accept" | "approve" }. Only "approve" publishes. */
export async function POST(request: Request) {
  if (request.headers.get("origin") !== new URL(request.url).origin) return json({ error: "Μη έγκυρη προέλευση." }, 403);
  if (!await verifyAdminSession(request)) return json({ error: "Απαιτείται εξουσιοδότηση διαχειριστή." }, 401);
  if (process.env.VERCEL_ENV === "preview") return json({ error: "Τα προσχέδια είναι απενεργοποιημένα στο preview." }, 409);
  const raw = await request.text();
  if (raw.length > 4_000_000) return json({ error: "Η λήψη λέξεων είναι πολύ μεγάλη." }, 413);
  let body: Record<string, unknown>;
  try { body = JSON.parse(raw); } catch { return json({ error: "Μη έγκυρο αίτημα." }, 400); }
  const videoId = validVideoId(body?.videoId);
  if (!videoId) return json({ error: "Μη έγκυρο βίντεο." }, 400);
  try {
    if (body.action === "start") {
      const { state, created } = await startDraft(store, validateCapture(body.capture, videoId));
      if (created) await start(draftWorkflow, [videoId]);
      return json(viewDraft(state), created ? 202 : 200);
    }
    const { state, work } = await ownerAction(ownerDeps, videoId, body);
    if (work) await start(draftWorkflow, [videoId]);
    return json(viewDraft(state));
  } catch (error) {
    console.error("[drafts]", videoId, String(body.action), error instanceof Error ? error.message : error);
    return json({ error: message(error) }, 409);
  }
}
