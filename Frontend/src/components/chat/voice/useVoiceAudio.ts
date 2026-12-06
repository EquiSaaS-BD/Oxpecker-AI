"use client";

/**
 * Spoken-output manager for the voice call.
 *
 * Plays the assistant's audio and reports what actually happened, so the UI
 * never assumes sound was heard when it was not:
 *   "ended"    → played to the end
 *   "stopped"  → interrupted (the caller started talking) or cancelled
 *   "blocked"  → the browser refused autoplay (no user gesture yet)
 *   "error"    → the audio could not be played
 *
 * BUG FIXED HERE: the element is routed through an AnalyserNode to drive the
 * waveform from the REAL output, and that analyser is connected on to
 * ctx.destination. The previous implementation never connected it to the
 * destination, so once a media element is routed into a Web Audio graph its
 * sound goes only into that graph — i.e. the assistant's voice was muted
 * whenever the waveform was active.
 */
import { useCallback, useEffect, useRef } from "react";

export type PlayOutcome = "ended" | "stopped" | "blocked" | "error";

/** Decode base64 audio returned with a response into a playable Blob. */
export function b64ToBlob(b64: string, type = "audio/mpeg"): Blob {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type });
}

export function useVoiceAudio({
  onLevel,
  onBlocked,
}: {
  onLevel: (level: number) => void;
  onBlocked: () => void;
}) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const stopRef = useRef<(() => void) | null>(null);
  const outCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const dataRef = useRef<Float32Array | null>(null);
  const browserTtsRef = useRef<SpeechSynthesisUtterance | null>(null);
  const browserResolveRef = useRef<((ok: boolean) => void) | null>(null);
  const onLevelRef = useRef(onLevel);
  const onBlockedRef = useRef(onBlocked);
  onLevelRef.current = onLevel;
  onBlockedRef.current = onBlocked;
  /**
   * Playback volume. HONEST LIMIT: a web page cannot switch the phone's audio
   * ROUTE (loudspeaker vs earpiece) — no browser API exposes that. So the
   * Speaker button changes real playback GAIN between full and a quieter,
   * earpiece-like level, and it is labelled that way in the UI. It is never
   * shown as a route switch it cannot perform.
   */
  const volumeRef = useRef(1);

  const stopWaveform = useCallback(() => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    onLevelRef.current(0);
  }, []);

  const closeOutputContext = useCallback(() => {
    stopWaveform();
    try {
      void outCtxRef.current?.close();
    } catch {}
    outCtxRef.current = null;
  }, [stopWaveform]);

  /**
   * Wire the element's REAL output into an analyser → speakers (for the
   * waveform). Only when the output context is actually RUNNING: a suspended
   * context (no user gesture yet) would make anything routed into it silent,
   * so in that case the element is left on its normal, audible path.
   */
  const attachAnalyser = useCallback(
    async (el: HTMLAudioElement): Promise<() => void> => {
      try {
        if (!outCtxRef.current) {
          const Ctx = (window.AudioContext || (window as any).webkitAudioContext) as typeof AudioContext;
          outCtxRef.current = new Ctx();
        }
        const ctx = outCtxRef.current;
        if (ctx.state !== "running") await ctx.resume().catch(() => {});
        if (ctx.state !== "running") return () => {};
        const src = ctx.createMediaElementSource(el);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        src.connect(analyser);
        analyser.connect(ctx.destination); // ← without this the call is SILENT
        const data = new Float32Array(analyser.fftSize);
        const tick = () => {
          rafRef.current = requestAnimationFrame(tick);
          analyser.getFloatTimeDomainData(data as any);
          let sum = 0;
          for (let i = 0; i < data.length; i++) sum += data[i] * data[i];
          onLevelRef.current(Math.sqrt(sum / data.length) * 4);
        };
        tick();
        return () => {
          try {
            src.disconnect();
            analyser.disconnect();
          } catch {}
        };
      } catch {
        return () => {};
      }
    },
    []
  );

  /**
   * Play one source (a blob URL or a server stream) to the end, unless stopped.
   * A streamed source starts playing as soon as the first MP3 frames arrive, so
   * the caller hears the first sentence while the rest is still being made.
   */
  const playSource = useCallback((src: string, revoke?: string): Promise<PlayOutcome> => {
    return new Promise<PlayOutcome>((resolve) => {
      stopRef.current?.();
      stopRef.current = null;
      const el = new Audio();
      el.preload = "auto";
      el.src = src;
      el.volume = volumeRef.current;
      audioRef.current = el;
      let settled = false;
      let detach: (() => void) | null = null;
      const settle = (outcome: PlayOutcome) => {
        if (settled) return;
        settled = true;
        stopRef.current = null;
        stopWaveform();
        detach?.();
        audioRef.current = null;
        try {
          el.pause();
          el.removeAttribute("src");
        } catch {}
        if (revoke) setTimeout(() => URL.revokeObjectURL(revoke), 1000);
        resolve(outcome);
      };
      el.onended = () => settle("ended");
      el.onerror = () => settle("error");
      stopRef.current = () => settle("stopped");
      void (async () => {
        // Attach the analyser first (it decides the audible path), then play.
        detach = await attachAnalyser(el);
        try {
          await el.play();
        } catch (err: unknown) {
          if (settled) return; // stopped while attaching
          if ((err as { name?: string } | null)?.name === "NotAllowedError") {
            // The browser refused autoplay: no user gesture in this page yet.
            onBlockedRef.current();
            settle("blocked");
          } else {
            settle("error");
          }
        }
      })();
    });
  }, [attachAnalyser, stopWaveform]);

  /** Play an in-memory audio blob. */
  const play = useCallback(
    (blob: Blob): Promise<PlayOutcome> => {
      const url = URL.createObjectURL(blob);
      return playSource(url, url);
    },
    [playSource]
  );

  /** Play a server-streamed reply (chunked MP3). */
  const playUrl = useCallback((url: string): Promise<PlayOutcome> => playSource(url), [playSource]);

  /** Interrupt / cancel whatever is playing right now. */
  const stop = useCallback(() => {
    stopRef.current?.();
    stopRef.current = null;
    try {
      window.speechSynthesis?.cancel();
    } catch {}
    browserResolveRef.current?.(false);
    browserResolveRef.current = null;
  }, []);

  /**
   * Last-resort speech: the browser's own speechSynthesis. Returns true only
   * if it really spoke (an utterance that ends at once means no voice is
   * installed for the language — that is NOT reported as success).
   */
  const speakBrowser = useCallback((text: string, lang: string): Promise<boolean> => {
    return new Promise<boolean>((resolve) => {
      const synth = window.speechSynthesis;
      if (!synth || !text.trim()) return resolve(false);
      try {
        synth.cancel();
        const u = new SpeechSynthesisUtterance(text);
        u.lang = lang === "en" ? "en-US" : "bn-BD";
        u.rate = 1;
        const t0 = performance.now();
        browserTtsRef.current = u;
        browserResolveRef.current = resolve;
        u.onend = () => {
          browserResolveRef.current = null;
          browserTtsRef.current = null;
          // Real speech of a sentence takes time; an instant "end" = no voice.
          resolve(performance.now() - t0 > Math.min(400, text.length * 8));
        };
        u.onerror = () => {
          browserResolveRef.current = null;
          browserTtsRef.current = null;
          resolve(false);
        };
        synth.speak(u);
      } catch {
        resolve(false);
      }
    });
  }, []);

  /** Speaker / earpiece-style gain. Takes effect on the CURRENT line too. */
  const setLoud = useCallback((on: boolean): void => {
    volumeRef.current = on ? 1 : 0.55;
    if (audioRef.current) audioRef.current.volume = volumeRef.current;
  }, []);

  /** Full teardown at the end of a call. */
  const stopAll = useCallback(() => {
    stop();
    closeOutputContext();
    browserTtsRef.current = null;
  }, [stop, closeOutputContext]);

  // The element→analyser link lives on the element, not the context, so close
  // the context only when the component goes away.
  useEffect(() => closeOutputContext, [closeOutputContext]);

  return { play, playUrl, stop, stopAll, speakBrowser, setLoud };
}
