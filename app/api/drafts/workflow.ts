import { sleep } from "workflow";

/** Durable driver of one draft (Vercel Workflow). It stops at a question, a pause or a ready draft. It never publishes. */
export async function draftWorkflow(videoId: string) {
  "use workflow";
  for (let i = 0; i < 150; i++) {
    const result = await draftStep(videoId);
    if (result.next === "stop") return result.status;
    await sleep(result.next === "wait" ? "60s" : "2s");
  }
  return "step-limit";
}

async function draftStep(videoId: string) {
  "use step";
  const { step } = await import("./runner");
  return await step(videoId);
}
// The engine keeps its own record of paid calls and decides itself when to try again.
draftStep.maxRetries = 0;
