export type PlaybackPhase = "idle" | "waiting" | "blocked" | "failed";

export const PLAYBACK_TIMEOUT_MS = 12000;

type Schedule = (callback: () => void, delay: number) => ReturnType<typeof setTimeout>;
type Cancel = (timer: ReturnType<typeof setTimeout>) => void;

/** Track media startup/buffering separately from YouTube iframe API readiness. */
export function createPlaybackRecovery(
  onChange: (phase: PlaybackPhase) => void,
  schedule: Schedule = setTimeout,
  cancel: Cancel = clearTimeout,
) {
  let phase: PlaybackPhase = "idle";
  let timer: ReturnType<typeof setTimeout> | null = null;
  let generation = 0;

  function clear() {
    generation++;
    if (timer !== null) cancel(timer);
    timer = null;
  }
  function change(next: PlaybackPhase) {
    if (phase === next) return;
    phase = next;
    onChange(next);
  }
  function finish(next: PlaybackPhase) {
    clear();
    change(next);
  }
  function request() {
    // Repeated buffer/play events must not extend the deadline or retry a failed stream.
    if (phase === "waiting" || phase === "failed") return;
    clear();
    change("waiting");
    const current = generation;
    timer = schedule(() => {
      if (current !== generation || phase !== "waiting") return;
      timer = null;
      finish("failed");
    }, PLAYBACK_TIMEOUT_MS);
  }
  function observe(state: number) {
    if (state === 1) finish("idle");            // Playing: real recovery, including a late start.
    else if (state === 3) request();            // Buffering: bounded wait (including native iframe taps).
    else if ((state === 2 || state === 0) && phase !== "failed") finish("idle"); // Paused or ended.
    // Unstarted (-1) and cued (5) may occur during a pending play request.
  }
  return {
    request,
    observe,
    phase: () => phase,
    blocked: () => { if (phase !== "failed") finish("blocked"); },
    fail: () => finish("failed"),
    reset: () => finish("idle"),
    dispose: () => { clear(); phase = "idle"; },
  };
}
