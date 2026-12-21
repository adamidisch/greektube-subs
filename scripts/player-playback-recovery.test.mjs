import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createPlaybackRecovery, PLAYBACK_TIMEOUT_MS } from "../app/player-playback-recovery.ts";

function fixture() {
  let id = 0, now = 0;
  const timers = new Map(), phases = [];
  const schedule = (fn, delay) => { timers.set(++id, { fn, at: now+delay }); return id; };
  const cancel = timer => timers.delete(timer);
  const tick = elapsed => {
    now += elapsed;
    for (const [key, timer] of [...timers]) {
      if (timer.at <= now && timers.delete(key)) timer.fn();
    }
  };
  return { recovery: createPlaybackRecovery(phase => phases.push(phase), schedule, cancel), tick, timers, phases };
}

{
  const { recovery, tick, timers, phases } = fixture();
  recovery.request();
  recovery.observe(-1);
  recovery.observe(5);
  recovery.observe(3);
  assert.equal(recovery.phase(), "waiting");
  tick(PLAYBACK_TIMEOUT_MS - 1);
  recovery.request();
  recovery.observe(3);
  assert.equal(timers.size, 1, "duplicate events never extend the wait");
  tick(1);
  assert.equal(recovery.phase(), "failed");
  recovery.observe(3);
  assert.equal(timers.size, 0, "late buffer does not restart a failed attempt");
  assert.deepEqual(phases, ["waiting", "failed"]);
  recovery.observe(1);
  assert.equal(recovery.phase(), "idle", "late actual playback recovers");
}
{
  const { recovery, tick, timers } = fixture();
  recovery.observe(3);
  tick(1000);
  recovery.observe(1);
  assert.equal(timers.size, 0);
  tick(PLAYBACK_TIMEOUT_MS);
  assert.equal(recovery.phase(), "idle");
  recovery.observe(3);
  recovery.observe(2);
  tick(PLAYBACK_TIMEOUT_MS);
  assert.equal(recovery.phase(), "idle", "pause cancels buffering");
}
{
  const { recovery, tick, timers } = fixture();
  recovery.request();
  recovery.blocked();
  tick(PLAYBACK_TIMEOUT_MS);
  assert.equal(recovery.phase(), "blocked");
  assert.equal(timers.size, 0);
  recovery.observe(3); // native iframe playback
  recovery.observe(1);
  assert.equal(recovery.phase(), "idle");
}
{
  const { recovery, tick, timers } = fixture();
  recovery.request();
  recovery.fail();
  assert.equal(recovery.phase(), "failed");
  recovery.observe(2);
  assert.equal(recovery.phase(), "failed");
  recovery.reset(); // new generation or explicit retry
  recovery.request();
  recovery.observe(1);
  tick(PLAYBACK_TIMEOUT_MS);
  assert.equal(recovery.phase(), "idle");
  assert.equal(timers.size, 0);
}
{
  const { recovery, tick, timers } = fixture();
  recovery.request();
  recovery.reset(); // switch video
  recovery.request();
  recovery.dispose(); // unmount
  tick(PLAYBACK_TIMEOUT_MS);
  assert.equal(timers.size, 0);
  assert.equal(recovery.phase(), "idle");
}
const jsx = readFileSync(new URL("../app/GreekTubePlayer.tsx", import.meta.url), "utf8");
const styles = readFileSync(new URL("../app/player-playback-recovery.css", import.meta.url), "utf8");
assert.match(jsx, /if\(isAlignmentProofRequest\(location\.search\)\)\{[\s\S]*?videos:SEED\.filter\(video=>video\.id===ALIGNMENT_PROOF_VIDEO_ID\)/);
assert.match(jsx, /recovery\.observe\(data\)/);
assert.match(jsx, /onAutoplayBlocked:.*recovery\.blocked\(\)/);
assert.match(jsx, /onError:.*fail\(\)/);
assert.match(jsx, /function retryPlayback\(\)[\s\S]*?pendingSeek\.current\?\.target\?\?lastKnownTime\.current[\s\S]*?playWhenReady\.current=true;initPlayer\(selectedId,start\)/);
assert.match(jsx, /recovery\.request\(\);target\.playVideo\(\)/);
assert.ok(jsx.includes('playerReady&&playbackPhase==="waiting"&&<div className="gtp-stream-status"'), "show loading feedback only for a pending start");
assert.doesNotMatch(jsx, /Πάτησε για αναπαραγωγή|Tap to play/i, "leave the YouTube play button unobstructed when autoplay is blocked");
assert.match(jsx, /className="gtp-stream-retry"/);
assert.match(styles, /\.gtp-stream-status\s*\{[^}]*pointer-events: none/);
assert.match(styles, /prefers-reduced-motion: reduce/);
console.log("Playback recovery: startup timeout, duplicate buffering, real playback, pause, autoplay block, explicit retry, switching and unmount checks passed");
