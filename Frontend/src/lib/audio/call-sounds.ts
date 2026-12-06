"use client";

/**
 * Call cue sounds for the voice assistant — one soft join cue, one soft leave cue.
 *
 * This module is the ONLY place that plays call cues. Components must not
 * create their own `Audio` objects for this: duplication is what causes the
 * classic "double ding" (two listeners, Strict Mode, a re-render, a retried
 * connection) and what makes a cue outlive the screen that started it.
 *
 * Guarantees:
 *   - one join cue per successful session, one leave cue per ended session
 *   - repeated calls with the same session key are ignored (idempotent)
 *   - a short repeat window absorbs Strict Mode double-effects and remounts
 *   - playback never throws, never blocks the call, never delays the mic
 *   - a failed/blocked cue is silent, not an error in the conversation
 *   - elements live at module scope, so the leave cue survives unmount
 */

export type CallSoundName = "join" | "leave";

export const CALL_SOUND_SOURCES: Record<CallSoundName, string> = {
  join: "/sounds/oxpecker-call-join.mp3",
  leave: "/sounds/oxpecker-call-leave.mp3",
};

const STORAGE_KEY = "oxpecker_call_sounds_enabled";
/** Subtle by default: cues sit under speech, never over it. */
const DEFAULT_VOLUME = 0.5;
/** Absorbs Strict Mode double-effects, remounts and re-fired listeners. */
const REPEAT_WINDOW_MS = 1200;

/**
 * "Play at most once per key" gate. Pure and clock-injected so it can be
 * unit-tested without a DOM.
 *
 * A keyed call is idempotent for its whole lifetime: the same session can
 * never chime twice, however many re-renders or end events fire. Keyless
 * calls fall back to a short repeat window, which is what absorbs Strict Mode
 * double-effects and rapid remounts when there is no session id to key on.
 */
export function createPlayOnceGuard(windowMs: number = REPEAT_WINDOW_MS) {
  let lastKey: string | null = null;
  let lastAt = Number.NEGATIVE_INFINITY;
  return {
    /** True the first time a key is seen (and outside the repeat window). */
    claim(key: string | null, now: number): boolean {
      if (key !== null) {
        if (key === lastKey) return false;
        lastKey = key;
        lastAt = now;
        return true;
      }
      if (now - lastAt < windowMs) return false;
      lastKey = null;
      lastAt = now;
      return true;
    },
    reset(): void {
      lastKey = null;
      lastAt = Number.NEGATIVE_INFINITY;
    },
  };
}

const guards: Record<CallSoundName, ReturnType<typeof createPlayOnceGuard>> = {
  join: createPlayOnceGuard(),
  leave: createPlayOnceGuard(),
};

const elements = new Map<CallSoundName, HTMLAudioElement>();
const unavailable = new Set<CallSoundName>();
let enabledCache: boolean | null = null;

function hasDom(): boolean {
  return typeof window !== "undefined" && typeof Audio !== "undefined";
}

/** Read the persisted preference. Defaults to on when storage is unavailable. */
export function isCallSoundEnabled(): boolean {
  if (enabledCache !== null) return enabledCache;
  if (!hasDom()) {
    enabledCache = true;
    return enabledCache;
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    enabledCache = raw === null ? true : raw !== "0" && raw !== "false";
  } catch {
    enabledCache = true; // private mode / storage disabled
  }
  return enabledCache;
}

/** Persist the preference. When switched off, anything ringing stops at once. */
export function setCallSoundEnabled(enabled: boolean): void {
  enabledCache = enabled;
  if (hasDom()) {
    try {
      window.localStorage.setItem(STORAGE_KEY, enabled ? "1" : "0");
    } catch {}
  }
  if (!enabled) stopCallSounds();
}

/** Stop whichever cue is currently ringing. */
export function stopCallSounds(): void {
  elements.forEach((el) => {
    try {
      el.pause();
      el.currentTime = 0;
    } catch {}
  });
}

function getElement(name: CallSoundName): HTMLAudioElement | null {
  if (!hasDom() || unavailable.has(name)) return null;
  const existing = elements.get(name);
  if (existing) return existing;
  try {
    const el = new Audio(CALL_SOUND_SOURCES[name]);
    el.preload = "auto";
    el.volume = DEFAULT_VOLUME;
    el.addEventListener(
      "error",
      () => {
        // Missing or undecodable asset: stay silent, never surface it to the call.
        unavailable.add(name);
      },
      { once: true }
    );
    elements.set(name, el);
    try {
      el.load(); // start buffering now, not at the moment of the cue
    } catch {}
    return el;
  } catch {
    unavailable.add(name);
    return null;
  }
}

/**
 * Warm both assets so the first cue is instant. Safe to call repeatedly and
 * safe to call during render-free mount effects; does nothing on the server.
 */
export function preloadCallSounds(): void {
  (Object.keys(CALL_SOUND_SOURCES) as CallSoundName[]).forEach(getElement);
}

function play(name: CallSoundName, key: string | null): boolean {
  if (!isCallSoundEnabled()) return false;
  if (!guards[name].claim(key, Date.now())) return false;
  const el = getElement(name);
  if (!el) return false;
  // One cue at a time: cancelling 200 ms into the join cue supersedes it rather
  // than layering a leave cue on top of it.
  elements.forEach((other, otherName) => {
    if (otherName === name) return;
    try {
      other.pause();
      other.currentTime = 0;
    } catch {}
  });
  try {
    el.pause(); // restart cleanly if this cue is somehow still ringing
    el.currentTime = 0;
    el.volume = DEFAULT_VOLUME;
  } catch {}
  try {
    const started = el.play();
    if (started && typeof started.catch === "function") {
      started.catch(() => {
        /* autoplay policy or decode failure — the call goes on regardless */
      });
    }
  } catch {
    return false;
  }
  return true;
}

/**
 * The assistant is genuinely ready (mic open, session created, greeting in hand).
 * `sessionKey` makes this idempotent: the same session can never chime twice.
 */
export function playCallJoinSound(sessionKey: string | null = null): boolean {
  return play("join", sessionKey);
}

/**
 * The session has actually been terminated. `sessionKey` makes this idempotent:
 * cancel + timeout + server-end can all fire, only the first one is heard.
 */
export function playCallLeaveSound(sessionKey: string | null = null): boolean {
  return play("leave", sessionKey);
}

/** Test / dev helper: forget what has been played and release the elements. */
export function resetCallSoundState(): void {
  guards.join.reset();
  guards.leave.reset();
  stopCallSounds();
  elements.clear();
  unavailable.clear();
  enabledCache = null;
}
