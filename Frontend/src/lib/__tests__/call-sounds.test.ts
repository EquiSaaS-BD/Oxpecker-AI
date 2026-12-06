/**
 * Call-cue sound behaviour tests.
 *
 * These cover the rules that actually broke in practice — double cues on
 * re-render / Strict Mode / repeated end events — without needing a browser:
 * the "play at most once" gate is pure and clock-injected.
 */
import assert from "node:assert/strict";
import { createPlayOnceGuard, CALL_SOUND_SOURCES } from "../audio/call-sounds";

function runCallSoundTests() {
  let passed = 0;
  let failed = 0;

  function test(name: string, fn: () => void) {
    try {
      fn();
      passed++;
      console.log(`✅ PASS: ${name}`);
    } catch (err: any) {
      failed++;
      console.error(`❌ FAIL: ${name} -> ${err?.message || err}`);
    }
  }

  test("each session plays the join cue exactly once", () => {
    const g = createPlayOnceGuard(1200);
    assert.equal(g.claim("session-a", 10_000), true);
    assert.equal(g.claim("session-a", 10_001), false, "same session must not chime twice");
    assert.equal(g.claim("session-a", 60_000), false, "a late duplicate is still a duplicate");
  });

  test("a new session is allowed its own cue", () => {
    const g = createPlayOnceGuard(1200);
    assert.equal(g.claim("session-a", 10_000), true);
    assert.equal(g.claim("session-b", 20_000), true);
    assert.equal(g.claim("session-c", 30_000), true);
  });

  test("re-opening the assistant immediately starts a new cue, not a swallowed one", () => {
    const g = createPlayOnceGuard(1200);
    assert.equal(g.claim("session-a", 10_000), true);
    assert.equal(g.claim("session-b", 10_050), true, "a genuinely new session is not throttled");
  });

  test("Strict Mode double-effect within the window is absorbed", () => {
    const g = createPlayOnceGuard(1200);
    assert.equal(g.claim(null, 5_000), true);
    assert.equal(g.claim(null, 5_000), false, "immediate repeat (same tick) is swallowed");
    assert.equal(g.claim(null, 5_400), false, "repeat inside the window is swallowed");
  });

  test("cancel + timeout + server-end fire one leave cue", () => {
    const leave = createPlayOnceGuard(1200);
    const key = "session-x";
    const results = [leave.claim(key, 1_000), leave.claim(key, 1_010), leave.claim(key, 1_020)];
    assert.deepEqual(results, [true, false, false]);
  });

  test("join and leave are independent cues", () => {
    const join = createPlayOnceGuard(1200);
    const leave = createPlayOnceGuard(1200);
    assert.equal(join.claim("s1", 1_000), true);
    assert.equal(leave.claim("s1", 1_050), true, "leave must not be blocked by the join cue");
  });

  test("reset allows a fresh call after teardown", () => {
    const g = createPlayOnceGuard(1200);
    assert.equal(g.claim("s1", 1_000), true);
    g.reset();
    assert.equal(g.claim("s1", 1_100), true);
  });

  test("cue assets point at the shipped, original files", () => {
    assert.equal(CALL_SOUND_SOURCES.join, "/sounds/oxpecker-call-join.mp3");
    assert.equal(CALL_SOUND_SOURCES.leave, "/sounds/oxpecker-call-leave.mp3");
    assert.notEqual(CALL_SOUND_SOURCES.join, CALL_SOUND_SOURCES.leave);
  });

  console.log(`\nCall sound tests: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

runCallSoundTests();
