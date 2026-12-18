import { NextResponse } from "next/server";
import { verifyAdminSession } from "@/lib/admin-auth";
import { TRANSCRIPT_VERSION } from "../../shared-cache";
import { restorePublishedFromMirror } from "../../published-subtitles";

export const dynamic = "force-dynamic";

/** Owner-only: publishes an archived, hash-proven version from the private GitHub archive. No AI calls. */
export async function POST(request: Request) {
  if (request.headers.get("origin") && request.headers.get("origin") !== new URL(request.url).origin) return NextResponse.json({ error: "Μη έγκυρη προέλευση." }, { status: 403 });
  if (!await verifyAdminSession(request)) return NextResponse.json({ error: "Απαιτείται εξουσιοδότηση διαχειριστή." }, { status: 401 });
  if (process.env.VERCEL_ENV === "preview") return NextResponse.json({ error: "Η επαναφορά είναι απενεργοποιημένη στο preview." }, { status: 409 });
  try {
    const body = await request.json() as { videoId?: unknown; contentHash?: unknown };
    const videoId = typeof body.videoId === "string" && /^[\w-]{11}$/u.test(body.videoId) ? body.videoId : "";
    const contentHash = typeof body.contentHash === "string" && /^[0-9a-f]{64}$/u.test(body.contentHash) ? body.contentHash : "";
    if (!videoId || !contentHash) return NextResponse.json({ error: "Μη έγκυρο βίντεο ή αποτύπωμα." }, { status: 400 });
    const published = await restorePublishedFromMirror(videoId, TRANSCRIPT_VERSION, contentHash);
    return NextResponse.json({ ok: true, videoId, contentHash: published }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Η επαναφορά απέτυχε." }, { status: 422 });
  }
}
