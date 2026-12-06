"use client";

/**
 * Continuous audio capture for the voice call.
 *
 * The microphone stays OPEN for the whole call (echoCancellation +
 * noiseSuppression + autoGainControl so the assistant's own voice does not
 * count as the caller's speech). Voice Activity Detection (RMS energy) detects
 * end-of-speech automatically: speech must start, then ~1.3s of silence ends
 * the utterance. There is no push-to-talk.
 *
 * WHAT IS UPLOADED — and why (MEASURED against Azure Speech):
 *   the short-audio REST endpoint returns HTTP 200 with EMPTY text for
 *   WebM/Opus, MP3 and MP4, i.e. for everything MediaRecorder produces by
 *   default. So the recording is converted on the device before upload:
 *     • browsers that can record OGG/Opus (Firefox) → sent as-is (tiny);
 *     • everything else → decoded and re-encoded as 16 kHz mono 16-bit WAV.
 *   Leading/trailing silence is trimmed: upload size and STT time both scale
 *   with audio length, and the recorder starts before the caller speaks.
 * If the conversion is not possible the ORIGINAL recording is returned and
 * the server answers 415 explicitly — never a silent "I did not hear you".
 *
 * An utterance in which no speech was ever detected is NEVER uploaded.
 * Raw audio is only sent for transcription and is never stored.
 *
 * Every utterance owns its state object, so one utterance's cleanup can never
 * touch another's (the previous shared refs caused a hang between turns).
 */
import { useCallback, useEffect, useRef, useState } from "react";

const MAX_UTTERANCE_MS = 15_000;
/** No speech at all for this long → the utterance is discarded (not uploaded). */
const NO_SPEECH_MS = 9_000;
const SPEECH_START_LEVEL = 0.045; // RMS to consider "user started talking"
const SPEECH_END_LEVEL = 0.03; // RMS considered silence
const SPEECH_START_FRAMES = 3; // ~3 frames above threshold = real speech
// Stricter bar while the assistant is talking, so speaker echo does not count
// as an interruption (the assistant would otherwise cut itself off).
const GUARD_START_LEVEL = 0.12;
const GUARD_START_FRAMES = 5;
const SILENCE_END_MS = 1_300; // end-of-speech after this much quiet
const LEVEL_INTERVAL_MS = 60; // level callback cadence (~16/s)

export type RecorderState = "idle" | "open" | "recording" | "denied" | "unavailable" | "unsupported";

export interface ListenOptions {
  /** True while the assistant is speaking: stricter speech threshold (echo guard). */
  guard?: boolean;
  onSpeechStart?: () => void;
  /** VAD decided the utterance ended — the blob follows via the returned promise. */
  onAutoStop?: () => void;
}

/** All state of ONE utterance. Replaced wholesale by the next utterance. */
interface Utterance {
  recorder: MediaRecorder;
  resolve: (blob: Blob | null) => void;
  opts: ListenOptions;
  chunks: Blob[];
  speechStarted: boolean;
  speechFrames: number;
  silenceSince: number;
  startedAt: number;
  stopped: boolean;
  cancelled: boolean;
}

const TARGET_RATE = 16_000;
const SILENCE_AMPLITUDE = 0.012; // |sample| below this is silence
const EDGE_PADDING_SECONDS = 0.15; // keep a little air around the speech
const MIN_SPEECH_SECONDS = 0.15;

/** Encode mono float samples as a 16-bit PCM WAV (RIFF header + data). */
export function encodeWav16(samples: Float32Array, sampleRate: number): ArrayBuffer {
  const buf = new ArrayBuffer(44 + samples.length * 2);
  const v = new DataView(buf);
  const write = (s: string, at: number) => {
    for (let i = 0; i < s.length; i++) v.setUint8(at + i, s.charCodeAt(i));
  };
  write("RIFF", 0);
  v.setUint32(36 + samples.length * 2, 4, true);
  write("WAVE", 8);
  write("fmt ", 12);
  v.setUint32(16, 16, true);
  v.setUint16(1, 20, true); // PCM
  v.setUint16(1, 22, true); // mono
  v.setUint32(sampleRate, 24, true);
  v.setUint32(sampleRate * 2, 28, true);
  v.setUint16(2, 32, true);
  v.setUint16(16, 34, true);
  write("data", 36);
  v.setUint32(samples.length * 2, 40, true);
  let o = 44;
  for (let i = 0; i < samples.length; i++, o += 2) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    v.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return buf;
}

/** Drop leading/trailing silence; keeps up to `pad` samples of air at each end. */
export function trimSilence(samples: Float32Array, pad = 0): Float32Array {
  let first = -1;
  let last = -1;
  for (let i = 0; i < samples.length; i++) {
    if (Math.abs(samples[i]) >= SILENCE_AMPLITUDE) {
      if (first < 0) first = i;
      last = i;
    }
  }
  if (first < 0) return new Float32Array(0);
  const a = Math.max(0, first - pad);
  const b = Math.min(samples.length, last + 1 + pad);
  return samples.slice(a, b);
}

/**
 * Convert a browser recording (WebM/Opus, MP4…) to trimmed 16 kHz mono WAV.
 * Returns null when it cannot be decoded or contains no real speech.
 */
export async function toWav16k(blob: Blob, ctx: BaseAudioContext): Promise<Blob | null> {
  try {
    const bytes = await blob.arrayBuffer();
    const decoded = await ctx.decodeAudioData(bytes as ArrayBuffer);
    const frames = Math.max(1, Math.ceil(decoded.duration * TARGET_RATE));
    const offline = new OfflineAudioContext(1, frames, TARGET_RATE);
    const src = offline.createBufferSource();
    src.buffer = decoded;
    src.connect(offline.destination);
    src.start();
    const rendered = await offline.startRendering();
    const pcm = trimSilence(rendered.getChannelData(0), Math.floor(EDGE_PADDING_SECONDS * TARGET_RATE));
    if (pcm.length < Math.floor(MIN_SPEECH_SECONDS * TARGET_RATE)) return null;
    return new Blob([encodeWav16(pcm, TARGET_RATE)], { type: "audio/wav" });
  } catch {
    return null;
  }
}

export function useVoiceRecorder() {
  const [state, setState] = useState<RecorderState>("idle");
  const uttRef = useRef<Utterance | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const genRef = useRef(0); // bumped by close(): invalidates in-flight opens
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const dataRef = useRef<Float32Array | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastLevelAtRef = useRef(0);
  // Persistent listener: level updates for the whole call (waveform), independent
  // of whether an utterance is being recorded right now.
  const levelListenerRef = useRef<((level: number) => void) | null>(null);
  /**
   * Real mute. `track.enabled = false` stops the browser from putting ANY audio
   * into the stream — the analyser reads silence, the recorder records silence,
   * and nothing can reach transcription. Unmuting re-enables the same track
   * (no permission prompt, no re-open, instantly live).
   */
  const mutedRef = useRef(false);

  const setLevelListener = useCallback((cb: ((level: number) => void) | null) => {
    levelListenerRef.current = cb;
  }, []);

  const supported =
    typeof window !== "undefined" &&
    Boolean(navigator.mediaDevices?.getUserMedia) &&
    typeof MediaRecorder !== "undefined";

  const classifyMicError = (err: unknown): RecorderState => {
    const name = (err as { name?: string } | null)?.name;
    if (name === "NotAllowedError" || name === "SecurityError") return "denied";
    // NotFoundError (no microphone), NotReadableError (in use by another app),
    // OverconstrainedError, AbortError — all mean: there is no usable mic.
    return "unavailable";
  };

  /**
   * True when speech can actually be DETECTED: an analyser exists and its
   * AudioContext is running. Without a user gesture browsers start the context
   * "suspended" and the analyser only ever reports silence — the caller would
   * speak and nothing would happen, so the UI must ask for a tap first.
   */
  const vadReady = useCallback((): boolean => {
    const ctx = audioCtxRef.current;
    return Boolean(analyserRef.current && ctx && ctx.state === "running");
  }, []);

  /** Resume the audio context from inside a user gesture (see vadReady). */
  const unlock = useCallback(async (): Promise<boolean> => {
    const ctx = audioCtxRef.current;
    if (!ctx) return false;
    try {
      if (ctx.state !== "running") await ctx.resume();
    } catch {}
    return ctx.state === "running";
  }, []);

  /** Open (once per call) the mic + analyser. Returns the resulting state. */
  const open = useCallback(async (): Promise<RecorderState> => {
    if (!supported) {
      setState("unsupported");
      return "unsupported";
    }
    const gen = genRef.current;
    if (streamRef.current) {
      setState("open");
      return "open";
    }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: { ideal: 1 } },
      });
    } catch (err) {
      if (gen !== genRef.current) return "idle"; // the call ended while prompting
      const s = classifyMicError(err);
      setState(s);
      return s;
    }
    if (gen !== genRef.current) {
      // The call ended while the permission prompt was open: release at once.
      stream.getTracks().forEach((t) => t.stop());
      return "idle";
    }
    streamRef.current = stream;
    try {
      const Ctx = (window.AudioContext || (window as any).webkitAudioContext) as typeof AudioContext;
      const ctx = new Ctx();
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      src.connect(analyser);
      audioCtxRef.current = ctx;
      analyserRef.current = analyser;
      dataRef.current = new Float32Array(analyser.fftSize);
      // Needs a user gesture; when refused the UI asks for a tap (vadReady=false).
      if (ctx.state !== "running") void ctx.resume().catch(() => {});
    } catch {
      // Analyser is an enhancement only as far as the waveform goes; without it
      // there is no speech detection, which vadReady() reports honestly.
    }
    setState("open");
    return "open";
  }, [supported]);

  const computeLevel = useCallback((): number => {
    const analyser = analyserRef.current;
    const data = dataRef.current;
    if (!analyser || !data) return 0;
    analyser.getFloatTimeDomainData(data as any);
    let sum = 0;
    for (let i = 0; i < data.length; i++) sum += data[i] * data[i];
    return Math.sqrt(sum / data.length) * 4; // scale to a usable 0..~1 range
  }, []);

  /** Settle ONE utterance. Only ever touches the object it was started with. */
  const finishUtterance = useCallback((u: Utterance) => {
    if (uttRef.current === u) uttRef.current = null;
    setState((s) => (s === "denied" || s === "unsupported" || s === "unavailable" ? s : "open"));
    const raw = new Blob(u.chunks, { type: u.recorder.mimeType || u.chunks[0]?.type || "audio/webm" });
    if (u.cancelled || !u.speechStarted || raw.size === 0) {
      u.resolve(null); // cancelled, or nobody spoke: nothing to upload
      return;
    }
    const ogg = raw.type.includes("ogg");
    void (async () => {
      // OGG/Opus is accepted as-is; anything else is converted to 16 kHz WAV.
      const fallbackCtx = new OfflineAudioContext(1, 1, TARGET_RATE);
      const out = ogg ? raw : (await toWav16k(raw, audioCtxRef.current ?? fallbackCtx)) ?? raw;
      u.resolve(out);
    })();
  }, []);

  const autoStop = useCallback(() => {
    const u = uttRef.current;
    if (!u || u.stopped) return;
    u.stopped = true;
    u.opts.onAutoStop?.();
    try {
      u.recorder.stop();
    } catch {
      finishUtterance(u);
    }
  }, [finishUtterance]);

  // One RAF loop: voice activity detection while recording + a throttled live
  // level for the waveform at all other times.
  useEffect(() => {
    const loop = () => {
      rafRef.current = requestAnimationFrame(loop);
      const u = uttRef.current;
      const live = Boolean(u && u.recorder.state === "recording" && !u.stopped);
      const now = performance.now();
      const due = now - lastLevelAtRef.current >= LEVEL_INTERVAL_MS;
      const pushLevel = (level: number) => {
        if (due && levelListenerRef.current) {
          lastLevelAtRef.current = now;
          levelListenerRef.current(level);
        }
      };

      if (!live) {
        if (due) pushLevel(computeLevel());
        return;
      }
      const utt = u!;
      const level = computeLevel(); // every frame: the VAD needs it
      pushLevel(level);

      if (!utt.speechStarted) {
        const guard = Boolean(utt.opts.guard);
        if (level > (guard ? GUARD_START_LEVEL : SPEECH_START_LEVEL)) {
          utt.speechFrames += 1;
          if (utt.speechFrames >= (guard ? GUARD_START_FRAMES : SPEECH_START_FRAMES)) {
            utt.speechStarted = true;
            utt.silenceSince = 0;
            utt.startedAt = now; // the 15s cap is measured from the first word
            utt.opts.onSpeechStart?.();
          }
        } else {
          utt.speechFrames = 0;
        }
        // Nobody said anything: hand control back to the UI, upload nothing.
        if (!utt.speechStarted && now - utt.startedAt >= NO_SPEECH_MS) autoStop();
        return;
      }

      if (level < SPEECH_END_LEVEL) {
        if (!utt.silenceSince) utt.silenceSince = now;
        else if (now - utt.silenceSince >= SILENCE_END_MS) autoStop();
      } else {
        utt.silenceSince = 0;
      }
      if (now - utt.startedAt >= MAX_UTTERANCE_MS) autoStop();
    };
    rafRef.current = requestAnimationFrame(loop);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [computeLevel, autoStop]);

  /**
   * Record one utterance. VAD auto-stops it. Resolves with the audio to
   * transcribe (WAV or OGG/Opus), or null when nobody spoke / it was cancelled.
   */
  const startListening = useCallback(
    (opts: ListenOptions = {}): Promise<Blob | null> => {
      return new Promise<Blob | null>((resolve) => {
        void (async () => {
          const gen = genRef.current;
          if (!streamRef.current) {
            const ok = await open();
            // `open` may itself have bumped nothing; a close() during the
            // permission prompt bumps gen and we must not start recording.
            if (ok !== "open" || gen !== genRef.current) return resolve(null);
          }
          // Replace any pending utterance (discarded).
          const prev = uttRef.current;
          if (prev) {
            prev.cancelled = true;
            prev.stopped = true;
            try {
              if (prev.recorder.state === "recording") prev.recorder.stop();
              else finishUtterance(prev);
            } catch {
              finishUtterance(prev);
            }
          }
          const candidates = ["audio/ogg;codecs=opus", "audio/webm;codecs=opus", "audio/webm", "audio/mp4"];
          const mimeType = candidates.find((m) => MediaRecorder.isTypeSupported(m));
          let recorder: MediaRecorder;
          try {
            recorder = new MediaRecorder(streamRef.current!, {
              ...(mimeType ? { mimeType } : {}),
              audioBitsPerSecond: 16_000,
            });
          } catch {
            recorder = new MediaRecorder(streamRef.current!);
          }
          const u: Utterance = {
            recorder,
            resolve,
            opts,
            chunks: [],
            speechStarted: false,
            speechFrames: 0,
            silenceSince: 0,
            startedAt: performance.now(),
            stopped: false,
            cancelled: false,
          };
          recorder.ondataavailable = (e) => {
            if (e.data.size > 0) u.chunks.push(e.data);
          };
          recorder.onstop = () => finishUtterance(u);
          uttRef.current = u;
          recorder.start(250);
          setState("recording");
        })();
      });
    },
    [open, finishUtterance]
  );

  /** Stop the current utterance early (what was said so far is kept). */
  const stopListening = useCallback(() => autoStop(), [autoStop]);

  /** Cancel the current utterance and discard it. Resolves its promise with null. */
  const cancel = useCallback(() => {
    const u = uttRef.current;
    if (!u) return;
    u.cancelled = true;
    u.stopped = true;
    try {
      if (u.recorder.state === "recording") u.recorder.stop();
      else finishUtterance(u);
    } catch {
      finishUtterance(u);
    }
  }, [finishUtterance]);

  /** True when the mic is picking up speech right now. */
  const isSpeechNow = useCallback((): boolean => computeLevel() > SPEECH_START_LEVEL, [computeLevel]);

  /**
   * Mute / unmute the microphone for real. While muted the track carries no
   * audio, so nothing is captured, transcribed or uploaded — the current
   * utterance is discarded rather than sent late.
   */
  const setMuted = useCallback(
    (on: boolean): void => {
      mutedRef.current = on;
      streamRef.current?.getAudioTracks().forEach((t) => {
        t.enabled = !on;
      });
      if (on) cancel();
    },
    [cancel]
  );

  const isMuted = useCallback((): boolean => mutedRef.current, []);

  /** Close mic + audio context entirely (end of call — no mic leaks). */
  const close = useCallback(() => {
    genRef.current += 1; // invalidates any in-flight open()/startListening()
    mutedRef.current = false;
    cancel();
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    try {
      void audioCtxRef.current?.close();
    } catch {}
    audioCtxRef.current = null;
    analyserRef.current = null;
    setState("idle");
  }, [cancel]);

  // Never leak the mic if the component unmounts mid-call.
  useEffect(() => close, [close]);

  return {
    state,
    open,
    startListening,
    stopListening,
    cancel,
    close,
    setLevelListener,
    setMuted,
    isMuted,
    isSpeechNow,
    vadReady,
    unlock,
    supported,
  };
}
