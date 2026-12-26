import { createHmac } from "node:crypto";
import { FOUNDATION_AI_URL } from "../captions/word-authoring-provider.ts";
import type { Role } from "./prompts.ts";

export type TaskAnswer = { text: string; finish: string; costUsd: number; model: string };
export type TaskCall = (role: Role, prompt: string, budgetUsd: number) => Promise<TaskAnswer>;

/** chargedUsd: null when nobody knows whether the call was charged (the connection was lost on the way). */
export class TaskError extends Error {
  readonly code: string; readonly chargedUsd: number | null; readonly temporary: boolean;
  constructor(code: string, chargedUsd: number | null, temporary: boolean) { super(`Subtitle task failed (${code})`); this.name = "TaskError"; this.code = code; this.chargedUsd = chargedUsd; this.temporary = temporary; }
}

const TEMPORARY = new Set(["PROVIDER_RATE_LIMIT", "PROVIDER_TIMEOUT", "PROVIDER_BILLING_REQUIRED", "UPSTREAM_ERROR", "QUOTA_DB_UNAVAILABLE", "PROVIDER_NOT_CONFIGURED"]);
/** Longer than the 165 s that Platform Foundation gives the provider. */
export const TASK_TIMEOUT_MS = 175_000;

/** One signed request to Platform Foundation, which fixes the model of each role and zero data retention. No retry here. */
export const foundationTask: TaskCall = async (role, prompt, budgetUsd) => {
  const secret = process.env.FOUNDATION_SEARCHAI_HMAC_SECRET;
  if (!secret || secret.length < 32) throw new TaskError("NOT_CONFIGURED", 0, false);
  const now = Math.floor(Date.now() / 1000);
  const body = Buffer.from(JSON.stringify({ v: 1, issued_at: now, expires_at: now + 90, app: { id: "greektube" },
    request: { mode: "subtitle_task", role, prompt, budget_usd: budgetUsd, user_id: "greektube-admin" } })).toString("base64");
  const signature = createHmac("sha256", secret).update(body).digest("hex");
  let response: Response, payload: Record<string, unknown>;
  try {
    response = await fetch(process.env.FOUNDATION_SEARCHAI_URL ?? FOUNDATION_AI_URL, { method: "POST", signal: AbortSignal.timeout(TASK_TIMEOUT_MS),
      headers: { "Content-Type": "application/json" }, body: JSON.stringify({ body, signature }) });
    payload = await response.json() as Record<string, unknown>;
  } catch { throw new TaskError("CONNECTION", null, true); }
  if (!response.ok || payload.ok !== true) {
    const code = String(payload.code ?? `HTTP_${response.status}`);
    console.error(`[drafts] role=${role} status=${response.status} code=${code}`);
    throw new TaskError(code, typeof payload.charged_usd === "number" ? payload.charged_usd : 0, TEMPORARY.has(code) || response.status >= 500);
  }
  return { text: String(payload.text ?? ""), finish: String(payload.finish ?? ""), costUsd: Number(payload.cost_usd) || 0, model: String(payload.model ?? "") };
};
