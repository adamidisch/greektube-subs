import { NextResponse } from "next/server";
import { verifyAdminSession } from "@/lib/admin-auth";
import { parseReviewEdits } from "../review-edits";
import { checkRun } from "../runner";

export const dynamic = "force-dynamic";

const json = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } });

/** Admin: runs the machine gates on the unfinished scopes of the latest full run, with saved or proposed texts
 *  ({ videoId, texts?: { S001: [...] }, numberFixes?: { S005: [{ heard, actual }] } }). No AI call, no write, nothing is published. */
export async function POST(request: Request) {
  if (request.headers.get("origin") && request.headers.get("origin") !== new URL(request.url).origin) return json({ error: "Μη έγκυρη προέλευση." }, 403);
  if (!await verifyAdminSession(request)) return json({ error: "Απαιτείται εξουσιοδότηση διαχειριστή." }, 401);
  const raw = await request.text();
  if (raw.length > 200_000) return json({ error: "Το αίτημα είναι πολύ μεγάλο." }, 413);
  let body: { videoId?: unknown; texts?: unknown; numberFixes?: unknown; edits?: unknown };
  try { body = JSON.parse(raw); } catch { return json({ error: "Μη έγκυρο αίτημα." }, 400); }
  if (typeof body?.videoId !== "string" || !/^[A-Za-z0-9_-]{11}$/u.test(body.videoId)) return json({ error: "Μη έγκυρο βίντεο." }, 400);
  const texts = body.texts && typeof body.texts === "object" ? body.texts as Record<string, unknown> : undefined;
  const parsedEdits = parseReviewEdits(body.edits);
  if ("error" in parsedEdits) return json({ error: parsedEdits.error }, 400);
  try {
    const result = await checkRun(body.videoId, { texts, numberFixes: body.numberFixes, edits: body.edits });
    return result ? json(result) : json({ error: "Δεν υπάρχει αυτόματη ροή για αυτό το βίντεο." }, 404);
  } catch { return json({ error: "Ο έλεγχος δεν ολοκληρώθηκε." }, 500); }
}
