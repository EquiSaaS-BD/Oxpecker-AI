"use client";

/**
 * Utterance-at-a-time audio capture for the voice call (MediaRecorder,
 * Opus/WebM at ≤16 kbps mono where the browser supports it — Limits Prompt §2).
 * One short utterance per recording; raw audio is uploaded for transcription
 * and never stored on the device or the server.
 */
import { useCallback, useEffect, useRef, useState } from "react";

const MAX_UTTERANCE_MS = 15_000;

export type RecorderState = "idle" | "recording" | "denied" | "unsupported";

export function useVoiceRecorder() {
  const [state, setState] = useState<RecorderState>("idle");
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const resolveRef = useRef<((blob: Blob | null) => void) | null>(null);

  const cleanup = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    recorderRef.current = null;
  }, []);

  useEffect(() => cleanup, [cleanup]);

  const start = useCallback((): Promise<Blob | null> => {
    return new Promise(async (resolve) => {
      if (typeof window === "undefined" || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
        setState("unsupported");
        resolve(null);
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        streamRef.current = stream;
      } catch {
        setState("denied");
        resolve(null);
        return;
      }
      const mimeType = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
        ? "audio/webm;codecs=opus"
        : undefined;
      let recorder: MediaRecorder;
      try {
        recorder = new MediaRecorder(streamRef.current!, {
          ...(mimeType ? { mimeType } : {}),
          audioBitsPerSecond: 16_000,
        });
      } catch {
        recorder = new MediaRecorder(streamRef.current!);
      }
      chunksRef.current = [];
      resolveRef.current = resolve;
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || "audio/webm" });
        cleanup();
        setState("idle");
        resolveRef.current?.(blob.size > 0 ? blob : null);
        resolveRef.current = null;
      };
      recorderRef.current = recorder;
      recorder.start();
      setState("recording");
      timerRef.current = setTimeout(() => {
        if (recorder.state === "recording") recorder.stop();
      }, MAX_UTTERANCE_MS);
    });
  }, [cleanup]);

  const stop = useCallback(() => {
    if (recorderRef.current?.state === "recording") recorderRef.current.stop();
  }, []);

  return { state, start, stop };
}
