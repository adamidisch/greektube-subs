import { NextResponse } from "next/server";
import { recordServerEvent } from "@/lib/analytics-server";
import { ADMIN_SESSION_COOKIE, adminPassword, adminSessionToken, safeEqual } from "@/lib/admin-auth";
import { normalizeEmail } from "@/lib/login-auth";
import { getAuth } from "@/lib/pro-auth/server";

/** Owner accounts (ADMIN_EMAILS, comma separated). Empty means password only. */
async function signedInOwner() {
  const owners = String(process.env.ADMIN_EMAILS || "").split(",").map(value => value.trim().toLowerCase()).filter(Boolean);
  const auth = owners.length ? getAuth() : null;
  if (!auth) return false;
  try {
    const user = (await auth.getSession()).data?.user;
    const email = normalizeEmail(user?.email);
    return Boolean(user?.emailVerified === true && email && owners.includes(email.toLowerCase()));
  } catch { return false; }
}

async function withAdminCookie(password: string, maxAge: number) {
  const response = NextResponse.json({ authorized: true }, { headers: { "Cache-Control": "private, no-store" } });
  response.cookies.set(ADMIN_SESSION_COOKIE, await adminSessionToken(password), { httpOnly: true, sameSite: "strict", secure: true, maxAge, path: "/" });
  return response;
}

export async function GET(request: Request) {
  const password = adminPassword();
  if (!password) return NextResponse.json({ authorized: false }, { status: 503 });
  const cookie = request.headers.get("cookie")?.split(";").map(value => value.trim())
    .find(value => value.startsWith(`${ADMIN_SESSION_COOKIE}=`))?.slice(ADMIN_SESSION_COOKIE.length + 1) || "";
  if (safeEqual(cookie, await adminSessionToken(password))) return NextResponse.json({ authorized: true });
  // A signed-in owner account gets a short admin session, so no password is needed.
  if (await signedInOwner()) return withAdminCookie(password, 60 * 60 * 12);
  return NextResponse.json({ authorized: false });
}

export async function POST(request: Request) {
  const configuredPassword = adminPassword();
  if (!configuredPassword) return NextResponse.json({ error: "Η προστασία επεξεργασίας δεν έχει ρυθμιστεί." }, { status: 503 });
  const suppliedPassword = String((await request.json() as { password?: string }).password || "");
  if (!safeEqual(suppliedPassword, configuredPassword)) {
    await recordServerEvent(request, "login_failed");
    return NextResponse.json({ error: "Ο κωδικός δεν είναι σωστός." }, { status: 401 });
  }
  await recordServerEvent(request, "login");
  return withAdminCookie(configuredPassword, 60 * 60 * 24 * 30);
}
