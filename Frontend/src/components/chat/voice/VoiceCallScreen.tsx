"use client";
/**
 * Voice call screen — a hands-free, fully automatic conversation.
 *
 * Opening the assistant does everything: asks for the microphone (once, in
 * context), starts the call, speaks a CONTEXT-AWARE greeting (never a fixed
 * line) and begins listening. The caller never presses start, speak or mic.
 * Voice activity detection ends each turn; the caller may talk straight over
 * the assistant (barge-in) and the first word is never lost, because the mic
 * is already recording while the assistant speaks.
 *
 * The ONLY control inside the call is CANCEL. Everything the assistant "says"
 * is actually SPOKEN — including "I could not hear you" and connection
 * problems. Captions are a convenience, never a substitute.
 *
 * Honest states (the UI never pretends the mic or the audio is working):
 *   - microphone permission denied / no microphone / unsupported browser
 *   - browser blocked autoplay (no gesture yet) → one tap enables sound
 *   - no audio path at all → visible text fallback
 *
 * Pipeline: mic → 16 kHz WAV (see useVoiceRecorder) → /api/ai/voice/transcribe
 * → /api/ai/voice/turn (reply + audio in ONE response) → speakers.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import Image from "next/image";
import { AnimatePresence, motion } from "framer-motion";
import { AlertTriangle, Loader2, Mic, MicOff, PhoneOff, Volume1, Volume2, VolumeX, WifiOff } from "lucide-react";
import { FaPhoneIcon } from "@/components/icons/FaPhoneIcon";
import { useAuth } from "@/context/AuthContext";
import { useVoiceRecorder } from "./useVoiceRecorder";
import { useVoiceAudio, b64ToBlob, type PlayOutcome } from "./useVoiceAudio";
import { useSpeechToText } from "../VoiceInput";
import { VoiceWaveform } from "./VoiceWaveform";
import { VoicePopup } from "./VoicePopup";
import {
  playCallJoinSound,
  playCallLeaveSound,
  preloadCallSounds,
} from "@/lib/audio/call-sounds";
import {
  VOICE_CLOSING,
  VOICE_LINES,
  VOICE_MUTED,
  VOICE_SAFETY_LINE,
  VOICE_TIME_UP,
  VOICE_TIME_WARNING,
  VOICE_WORKING,
  type Line,
} from "@/lib/voice/phrases";

export type VoicePhase = "connecting" | "listening" | "thinking" | "speaking" | "emergency" | "done" | "error";

export interface VoiceSlipData {
  appointmentId: string;
  reference: string;
  patientName: string;
  healthId: string | null;
  doctorName: string;
  speciality: string;
  hospital: string;
  location: string;
  fee: number;
  slotLabel: string;
  slotPublished: boolean;
}

type ErrorKind = "mic-denied" | "mic-unavailable" | "unsupported" | "service" | "network";
interface ErrorInfo {
  kind: ErrorKind;
  title: string;
  detail: string;
}

/** Where a spoken line's audio comes from: a stream URL, inline base64, or neither. */
type SpokenMedia = { audio?: string | null; url?: string | null; audioType?: string | null } | null;

/** Client-side memory of previous voice calls (survives server restarts). */
const SEEN_AT_KEY = "oxpecker_voice_seen_at";

function readSeenAt(): { seenBefore: boolean; lastAt: number | null } {
  try {
    const raw = window.localStorage.getItem(SEEN_AT_KEY);
    const n = raw ? Number(raw) : NaN;
    return Number.isFinite(n) && n > 0 ? { seenBefore: true, lastAt: n } : { seenBefore: false, lastAt: null };
  } catch {
    return { seenBefore: false, lastAt: null };
  }
}

function rememberOpened(): void {
  try {
    window.localStorage.setItem(SEEN_AT_KEY, String(Date.now()));
  } catch {}
}

/**
 * A short beat between the join cue and the first spoken word, so the cue's
 * attack is not masked by the greeting. Long enough to read as intentional,
 * short enough that it is not felt as connection latency.
 */
const JOIN_CUE_LEAD_IN_MS = 180;

/** Geolocation — never allowed to delay the greeting. */
function getPosition(): Promise<{ lat: number; lng: number } | null> {
  return new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(null);
    const t = setTimeout(() => resolve(null), 5000);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        clearTimeout(t);
        resolve({ lat: p.coords.latitude, lng: p.coords.longitude });
      },
      () => {
        clearTimeout(t);
        resolve(null);
      },
      { timeout: 5000, maximumAge: 600_000 }
    );
  });
}

const MIC_ERROR: Record<"denied" | "unavailable" | "unsupported", ErrorInfo> = {
  denied: {
    kind: "mic-denied",
    title: "মাইক্রোফোনের অনুমতি দেওয়া হয়নি।",
    detail:
      "আমি আপনার কথা শুনতে পারছি না। ব্রাউজারের ঠিকানা বারের পাশে থাকা ক্যামেরা/মাইক্রোফোন আইকনে ক্লিক করে মাইক্রোফোন “Allow” করুন, তারপর নিচের বোতামে আবার চেষ্টা করুন।",
  },
  unavailable: {
    kind: "mic-unavailable",
    title: "মাইক্রোফোন পাওয়া যাচ্ছে না।",
    detail:
      "অন্য কোনো অ্যাপ মাইক্রোফোন ব্যবহার করছে কি না দেখুন, অথবা এই ডিভাইসে মাইক্রোফোন আছে কি না নিশ্চিত করুন।",
  },
  unsupported: {
    kind: "unsupported",
    title: "এই ব্রাউজারে ভয়েস সমর্থিত নয়।",
    detail: "অনুগ্রহ করে গুগল ক্রোম, মাইক্রোসফট এজ বা সাফারির সর্বশেষ সংস্করণ ব্যবহার করুন।",
  },
};

const STATUS: Record<VoicePhase, { bn: string; en: string }> = {
  connecting: { bn: "সংযোগ হচ্ছে…", en: "connecting" },
  listening: { bn: "শুনছি…", en: "listening" },
  thinking: { bn: "ভাবছি…", en: "thinking" },
  speaking: { bn: "বলছি…", en: "speaking" },
  emergency: { bn: "জরুরি অবস্থা", en: "emergency" },
  done: { bn: "শেষ হচ্ছে…", en: "ending" },
  error: { bn: "সমস্যা হয়েছে", en: "error" },
};

const GREEN = "#25D366";

/** One round in-call control: 64px target, icon first, Bengali label under it. */
function ControlButton({
  onClick,
  icon,
  label,
  on = false,
  danger = false,
}: {
  onClick: () => void;
  icon: ReactNode;
  label: string;
  on?: boolean;
  danger?: boolean;
}) {
  const tone = danger
    ? "bg-red-600 hover:bg-red-700 text-white"
    : on
      ? "bg-slate-800 text-white"
      : "bg-white text-slate-700 border border-slate-200 hover:bg-slate-50";
  return (
    <div className="flex flex-col items-center gap-1.5">
      <button
        type="button"
        onClick={onClick}
        aria-pressed={on}
        aria-label={label}
        className={`w-16 h-16 rounded-full flex items-center justify-center focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-700 ${tone}`}
      >
        {icon}
      </button>
      <span className="text-[12px] font-bold text-slate-500">{label}</span>
    </div>
  );
}

function ErrorPanel({ info, onRetry }: { info: ErrorInfo; onRetry: () => void }) {
  const micProblem = info.kind === "mic-denied" || info.kind === "mic-unavailable";
  const icon = micProblem ? <MicOff size={28} /> : info.kind === "network" ? <WifiOff size={28} /> : <AlertTriangle size={28} />;
  const retryable = info.kind !== "unsupported";
  return (
    <div className="text-center px-3 py-4">
      <div className="w-16 h-16 mx-auto rounded-2xl bg-amber-50 border border-amber-100 flex items-center justify-center text-amber-500">
        {icon}
      </div>
      <p className="mt-5 text-[17px] font-bold text-slate-700 leading-relaxed">{info.title}</p>
      <p className="mt-2 text-[14px] font-medium text-slate-500 leading-relaxed">{info.detail}</p>
      <p className="mt-2 text-[13px] font-medium text-slate-400">নিচে চ্যাটে লিখে কথা বলতে পারেন।</p>
      {retryable && (
        <button
          type="button"
          onClick={onRetry}
          className="mt-5 inline-flex items-center gap-2 px-6 py-3 rounded-full text-white font-bold text-base hover:brightness-95 active:scale-95 transition-all shadow-sm"
          style={{ backgroundColor: GREEN }}
        >
          আবার চেষ্টা করুন
        </button>
      )}
    </div>
  );
}

export function VoiceCallScreen({
  open,
  onClose,
  onBookingComplete,
  // "modal": the legacy in-page overlay (chat page). "page": the v3 full-page
  // call experience rendered by /voice-call — header timer + transcript zone
  // in the page, and the glassy draggable popup holding the live waveform.
  variant = "modal",
}: {
  open: boolean;
  onClose: () => void;
  onBookingComplete: (slip: VoiceSlipData) => void;
  variant?: "modal" | "page";
}) {
  const { user } = useAuth();
  // Only these two values are ever sent: keeping them as primitives means the
  // start callback depends on stable values, not on the auth object's identity.
  const userName = user?.name ?? null;
  const userPhone = (user as { phone?: string } | null)?.phone ?? null;
  const recorder = useVoiceRecorder();
  // Two separate levels: the caller's microphone and the assistant's own
  // playback. The waveform shows whichever one is actually the active voice.
  const [micLevel, setMicLevel] = useState(0);
  const [outLevel, setOutLevel] = useState(0);
  const [needsTap, setNeedsTap] = useState(false);
  const audio = useVoiceAudio({
    onLevel: (level) => setOutLevel(level),
    onBlocked: () => setNeedsTap(true),
  });
  const webSpeech = useSpeechToText();

  const [phase, setPhaseState] = useState<VoicePhase>("connecting");
  const [assistantLine, setAssistantLine] = useState("");
  /** The conversation as a scrolling record. Text is secondary — audio leads. */
  const [timeline, setTimeline] = useState<{ role: "user" | "assistant"; text: string; at: number }[]>([]);
  const [muted, setMutedState] = useState(false);
  const [loud, setLoudState] = useState(true);
  const [errorInfo, setErrorInfo] = useState<ErrorInfo | null>(null);
  const [emergency, setEmergency] = useState<{ condition: string; callNumber: string } | null>(null);
  const [audioFailed, setAudioFailed] = useState(false);
  const [webSpeechMode, setWebSpeechMode] = useState(false);
  const [inCall, setInCall] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  /** Set only when the call ended WITHOUT the caller pressing END (time up,
   *  server-side close): a short summary with the same clock as the header. */
  const [ended, setEnded] = useState<{ seconds: number } | null>(null);

  const phaseRef = useRef<VoicePhase>("connecting");
  const activeRef = useRef(false);
  const callRef = useRef(0); // call generation: stale async work is ignored
  const abortRef = useRef<AbortController | null>(null);
  const sessionIdRef = useRef<string | null>(null);
  /** Session that owns the join/leave cues — the cue key, so each call is once. */
  const soundKeyRef = useRef<string | null>(null);
  const langRef = useRef<"bn" | "en">("bn");
  const limitsRef = useRef({ maxSessionSeconds: 180, warnAtSeconds: 150 });
  /** The 150-second warning is spoken exactly ONCE per call. */
  const warnedRef = useRef(false);
  const [warned, setWarned] = useState(false);
  const geoRef = useRef<{ lat: number; lng: number } | null>(null);
  const stillHereGivenRef = useRef(false);
  const failuresRef = useRef(0);
  const lastSpokenRef = useRef<{ text: string; media: SpokenMedia } | null>(null);
  const startedAtRef = useRef(0);
  const mutedRef = useRef(false);
  const loudRef = useRef(true);
  /** Identifies the current turn, so a late filler never plays over the reply. */
  const turnTokenRef = useRef(0);
  const fillerTimerRef = useRef<number | null>(null);
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);
  const timelineEndRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  const onBookingCompleteRef = useRef(onBookingComplete);
  const webSpeechRef = useRef(webSpeech);
  onCloseRef.current = onClose;
  onBookingCompleteRef.current = onBookingComplete;
  webSpeechRef.current = webSpeech;

  const setP = useCallback((p: VoicePhase) => {
    phaseRef.current = p;
    setPhaseState(p);
  }, []);

  const isLive = (id: number) => activeRef.current && callRef.current === id;
  /** A fixed line in the caller's current language. */
  const inLang = (line: Line) => (langRef.current === "en" ? line.en : line.bn);
  const isAbort = (err: unknown) => (err as { name?: string } | null)?.name === "AbortError";
  const isOffline = () => typeof navigator !== "undefined" && navigator.onLine === false;

  /** Append to the on-screen record, skipping an immediate repeat of the same line. */
  const pushLine = useCallback((role: "user" | "assistant", text: string): void => {
    const clean = text.trim();
    if (!clean) return;
    setTimeline((prev) => {
      const last = prev[prev.length - 1];
      if (last && last.role === role && last.text === clean) return prev;
      return [...prev, { role, text: clean, at: Date.now() }].slice(-40);
    });
  }, []);

  /** Keep system errors visible and try the configured server TTS once. */
  const speakErrorLine = useCallback(
    (text: string): void => {
      pushLine("assistant", text);
      void fetch("/api/ai/voice/speak", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId: sessionIdRef.current, text }),
      }).then(async (res) => {
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          console.error(`[Oxpecker Voice] code=SYSTEM_NOTICE_TTS_FAILED status=${res.status} providerCode=${data.code || "unknown"}`);
          return;
        }
        const outcome = await audio.play(await res.blob());
        if (outcome !== "ended") console.warn(`[Oxpecker Voice] code=SYSTEM_NOTICE_AUDIO_${outcome.toUpperCase()}`);
      }).catch((error) => {
        console.error(`[Oxpecker Voice] code=SYSTEM_NOTICE_TTS_NETWORK_FAILED reason=${error instanceof Error ? error.message : String(error)}`);
      });
    },
    [audio, pushLine]
  );

  // Latest flow functions, reachable from stable callbacks (no stale closures).
  const flow = useRef<Record<string, (...a: any[]) => any>>({});

  // ---- spoken output ---------------------------------------------------------

  /** Speak one line through the best available path. Reports what really happened. */
  const speakNow = useCallback(
    async (id: number, text: string, media: SpokenMedia): Promise<PlayOutcome> => {
      if (!text) return "ended";
      lastSpokenRef.current = { text, media };
      setAssistantLine(text);
      pushLine("assistant", text);
      // A pending "let me check" must never talk over the real answer.
      turnTokenRef.current += 1;
      if (fillerTimerRef.current) {
        window.clearTimeout(fillerTimerRef.current);
        fillerTimerRef.current = null;
      }
      // 1) The streamed reply: playback starts on the first sentence, while the
      //    rest of the answer is still being synthesised on the server.
      if (media?.url) {
        const o = await audio.playUrl(media.url);
        if (o !== "error" || !isLive(id)) return o;
      }
      // 2) Audio that came WITH the response (the greeting). The server tells
      //    us the MIME type: Gemini returns a WAV, Azure an MP3, and a blob
      //    labelled with the wrong type is silently refused by the browser.
      if (media?.audio) {
        const o = await audio.play(b64ToBlob(media.audio, media.audioType || "audio/mpeg"));
        if (o !== "error" || !isLive(id)) return o;
      }
      if (!isLive(id)) return "stopped";
      // 3) Ask the server to synthesise it. ONE retry: a single network blip
      //    must not cost the caller a sentence.
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const res = await fetch("/api/ai/voice/speak", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ sessionId: sessionIdRef.current, text }),
            signal: abortRef.current?.signal,
          });
          if (res.ok) {
            const o = await audio.play(await res.blob());
            if (o !== "error") return o;
            console.error(`[Oxpecker Voice] code=TTS_AUDIO_PLAYBACK_FAILED provider=${res.headers.get("X-Tts-Provider") || "unknown"} voice=${res.headers.get("X-Tts-Voice") || "unknown"}`);
          } else {
            const data = await res.json().catch(() => ({}));
            console.error(`[Oxpecker Voice] code=TTS_REQUEST_FAILED status=${res.status} providerCode=${data.code || "unknown"} attempt=${attempt + 1}`);
          }
        } catch (err) {
          if (isAbort(err)) return "stopped";
          console.warn(`[Oxpecker Voice] /speak threw (attempt ${attempt + 1}): ${String(err)}`);
        }
        if (!isLive(id)) return "stopped";
      }
      // No server voice succeeded. Keep the reply visible and never switch to
      // the browser's robotic voice.
      setAudioFailed(true);
      pushLine("assistant", inLang(VOICE_LINES.audioUnavailable));
      console.error("[Oxpecker Voice] code=CLIENT_TTS_FAILED; assistant text was shown without audio");
      return "error";
    },
    [audio, pushLine]
  );

  /**
   * Say a line. While it plays the mic is ALREADY recording with a strict
   * threshold, so if the caller talks over the assistant not a word is lost:
   * playback stops and that recording becomes the next utterance.
   */
  const say = useCallback(
    async (id: number, text: string, media: SpokenMedia, interruptible = true): Promise<boolean> => {
      if (!isLive(id)) return false;
      setP("speaking");
      webSpeechRef.current.stopListening();
      let interrupted = false;
      let guard: Promise<Blob | null> | null = null;
      // No echo guard while muted: the track carries silence, so recording
      // would only spin until the no-speech timeout.
      if (interruptible && !webSpeechMode && !mutedRef.current) {
        guard = recorder.startListening({
          guard: true,
          onSpeechStart: () => {
            interrupted = true;
            audio.stop(); // barge-in: the assistant yields immediately
          },
        });
      }
      const outcome = await speakNow(id, text, media);
      if (!isLive(id)) return false;
      if (guard) {
        if (interrupted) {
          setP("listening");
          const blob = await guard; // resolves when the caller finishes
          if (!isLive(id)) return false;
          if (blob) await flow.current.processUtterance(id, blob);
          else flow.current.listen(id);
          return false;
        }
        recorder.cancel(); // nobody interrupted: discard the guard recording
        await guard;
      }
      return outcome === "ended";
    },
    [audio, recorder, setP, speakNow, webSpeechMode]
  );

  /** Short cached line so a slow search never becomes dead air. */
  const playFiller = useCallback(
    async (id: number, token: number): Promise<void> => {
      const text = langRef.current === "en" ? VOICE_WORKING.en : VOICE_WORKING.bn;
      try {
        const res = await fetch("/api/ai/voice/speak", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sessionId: sessionIdRef.current, text }),
          signal: abortRef.current?.signal,
        });
        if (!res.ok) return;
        const blob = await res.blob();
        // The real reply may have landed while this was in flight.
        if (!isLive(id) || turnTokenRef.current !== token || phaseRef.current !== "thinking") return;
        setAssistantLine(text);
        await audio.play(blob);
      } catch {
        /* a filler is never worth an error path */
      }
    },
    [audio]
  );

  // ---- one utterance → transcript → reply ------------------------------------

  const processUtterance = useCallback(
    async (id: number, blob: Blob): Promise<void> => {
      if (!isLive(id)) return;
      setP("thinking");
      const speechEndAt = performance.now(); // the caller stopped speaking
      let text = "";
      let lang: "bn" | "en" | undefined;
      try {
        const form = new FormData();
        form.append("file", blob, blob.type.includes("ogg") ? "utterance.ogg" : "utterance.wav");
        form.append("sessionId", sessionIdRef.current || "");
        const res = await fetch("/api/ai/voice/transcribe", {
          method: "POST",
          body: form,
          signal: abortRef.current?.signal,
        });
        const data = await res.json().catch(() => ({}));
        if (res.status === 410) return void flow.current.endFromServer(id);
        if (res.status === 415) {
          // The device could not convert this browser's audio. Honest and
          // specific — NOT reported as a connection problem or as silence.
          audio.stopAll();
          recorder.cancel();
          const info: ErrorInfo = {
            kind: "unsupported",
            title: inLang(VOICE_LINES.audioFormatUnsupported),
            detail: "এই ব্রাউজারে অডিও রূপান্তর করা যায়নি। অন্য ব্রাউজারে (ক্রোম বা এজ) আবার চেষ্টা করুন, অথবা নিচে চ্যাটে লিখে কথা বলুন।",
          };
          setErrorInfo(info);
          setP("error");
          speakErrorLine(info.title);
          return;
        }
        if (!res.ok) throw Object.assign(new Error("stt"), { status: res.status });
        text = String(data.text || "").trim();
        lang = data.lang === "en" ? "en" : data.lang === "bn" ? "bn" : undefined;
        console.info(`[Oxpecker Voice] sttMs=${data.sttMs} bytes=${data.bytes}`);
      } catch (err) {
        if (isAbort(err) || !isLive(id)) return;
        return void flow.current.recover(id, "stt");
      }
      if (!isLive(id)) return;
      failuresRef.current = 0;
      if (text) {
        pushLine("user", text);
        if (lang) langRef.current = lang;
      }
      await flow.current.sendTurn(id, text, lang, speechEndAt);
    },
    [audio, recorder, setP, pushLine, speakErrorLine]
  );

  const sendTurn = useCallback(
    async (id: number, text: string, lang?: "bn" | "en", speechEndAt?: number): Promise<void> => {
      if (!isLive(id) || !sessionIdRef.current) return;
      setP("thinking");
      // No dead air: if the answer takes longer than a beat, say something short
      // (the line is pre-warmed in the server's TTS cache) rather than go silent.
      const token = ++turnTokenRef.current;
      if (fillerTimerRef.current) window.clearTimeout(fillerTimerRef.current);
      fillerTimerRef.current = window.setTimeout(() => {
        fillerTimerRef.current = null;
        if (!isLive(id) || turnTokenRef.current !== token || phaseRef.current !== "thinking") return;
        void flow.current.playFiller(id, token);
      }, 2500);
      try {
        const res = await fetch("/api/ai/voice/turn", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            sessionId: sessionIdRef.current,
            text,
            lang,
            // The browser already spoke the time warning at 150 s; tell the
            // server so it does not say it a second time in this reply.
            ...(warnedRef.current ? { clientWarned150: true } : {}),
            ...(geoRef.current || {}),
          }),
          signal: abortRef.current?.signal,
        });
        const data = await res.json().catch(() => ({}));
        if (res.status === 410) return void flow.current.endFromServer(id);
        if (!res.ok) throw Object.assign(new Error("turn"), { status: res.status });
        if (!isLive(id)) return;
        failuresRef.current = 0;
        if (data.lang) langRef.current = data.lang;

        if (data.bookingPending === true && typeof data.bookingDoctorId === "string") {
          let bookingResponse: Response | null = null;
          for (let attempt = 1; attempt <= 2 && !bookingResponse; attempt++) {
            try {
              bookingResponse = await fetch("/api/ai/voice/booking", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  sessionId: sessionIdRef.current,
                  doctorId: data.bookingDoctorId,
                  confirmed: true,
                }),
                signal: abortRef.current?.signal,
              });
            } catch (error) {
              if (isAbort(error)) return;
              console.error(`[Oxpecker Voice] code=VOICE_BOOKING_REQUEST_FAILED attempt=${attempt} reason=${error instanceof Error ? error.message : String(error)}`);
            }
          }
          if (bookingResponse) {
            const bookingData = await bookingResponse.json().catch(() => ({}));
            data.reply = String(bookingData.reply || bookingData.error || "বুকিংয়ের অবস্থা নিশ্চিত করা যায়নি।");
            data.speech = null;
            data.slip = bookingData.success === true ? bookingData.slip : null;
            if (!bookingResponse.ok) {
              console.error(`[Oxpecker Voice] code=${bookingData.code || "VOICE_BOOKING_FAILED"} status=${bookingResponse.status}`);
            }
          } else {
            data.reply = "সংযোগে সমস্যা হয়েছে, বুকিংয়ের অবস্থা নিশ্চিত করা যাচ্ছে না। একটু পরে আবার যাচাই করুন।";
            data.speech = null;
            data.slip = null;
            console.error("[Oxpecker Voice] code=VOICE_BOOKING_STATUS_UNKNOWN");
          }
        }

        const replyAt = performance.now();
        await say(
          id,
          String(data.reply || ""),
          { audio: data.audio ?? null, url: data.speech?.url ?? null, audioType: data.audioType ?? null },
          !data.emergency
        );
        if (speechEndAt) {
          // Real end-to-end latency: caller stops speaking → reply ready to play.
          console.info(
            `[Oxpecker Voice] e2e speechEnd→reply=${Math.round(replyAt - speechEndAt)}ms  brain=${data.timings?.brainMs}ms llm=${data.timings?.llmMs}ms tts=${data.timings?.ttsMs}ms`
          );
        }
        if (!isLive(id)) return;
        if (data.emergency) {
          setEmergency({ condition: data.emergency.condition, callNumber: data.emergency.callNumber || "999" });
          setP("emergency");
          return;
        }
        if (data.slip) {
          onBookingCompleteRef.current(data.slip as VoiceSlipData);
          setP("done");
          window.setTimeout(() => void (isLive(id) && flow.current.endCall()), 1500);
          return;
        }
        if (data.sessionEnded) {
          window.setTimeout(() => void (isLive(id) && flow.current.endCall()), 600);
          return;
        }
        flow.current.listen(id);
      } catch (err) {
        if (fillerTimerRef.current) {
          window.clearTimeout(fillerTimerRef.current);
          fillerTimerRef.current = null;
        }
        if (isAbort(err) || !isLive(id)) return;
        flow.current.recover(id, "turn");
      }
    },
    [say, setP]
  );

  // ---- listening --------------------------------------------------------------

  const listen = useCallback(
    async (id: number): Promise<void> => {
      if (!isLive(id)) return;
      // Muted: capture nothing. The status line says so; unmuting resumes.
      if (mutedRef.current) {
        setP("listening");
        return;
      }
      setP("listening");
      if (webSpeechMode) {
        webSpeechRef.current.startListening(); // fallback ears
        return;
      }
      let blob: Blob | null = null;
      try {
        blob = await recorder.startListening();
      } catch {
        blob = null;
      }
      // Another step may have taken over meanwhile (time-up, barge-in, cancel).
      if (!isLive(id) || phaseRef.current !== "listening") return;
      if (blob) {
        await flow.current.processUtterance(id, blob);
        return;
      }
      // Muted while waiting: the null blob is the mute, not silence from the caller.
      if (mutedRef.current) return;
      // Nothing was said: no upload and no "I can't hear you" nagging. Stay
      // quiet, but tell the caller ONCE that we are still here.
      if (!stillHereGivenRef.current) {
        stillHereGivenRef.current = true;
        await say(id, inLang(VOICE_LINES.stillHere), null);
        if (!isLive(id)) return;
      }
      flow.current.listen(id);
    },
    [recorder, say, setP, webSpeechMode]
  );

  // ---- recovery ---------------------------------------------------------------

  /** Something failed. SAY so, then keep listening — never a greeting, never silence. */
  const recover = useCallback(
    async (id: number, where: "stt" | "turn"): Promise<void> => {
      if (!isLive(id)) return;
      failuresRef.current += 1;
      const offline = isOffline();
      if (failuresRef.current >= 4) {
        audio.stopAll();
        recorder.cancel();
        setErrorInfo({
          kind: offline ? "network" : "service",
          title: inLang(offline ? VOICE_LINES.offline : VOICE_LINES.connectionProblem),
          detail:
            "কয়েকবার চেষ্টা করেও সংযোগ হয়নি। ইন্টারনেট সংযোগ দেখে আবার চেষ্টা করুন, অথবা নিচে চ্যাটে লিখে কথা বলুন।",
        });
        setP("error");
        return;
      }
      await speakNow(id, inLang(offline ? VOICE_LINES.offline : VOICE_LINES.connectionProblem), null);
      if (!isLive(id)) return;
      // Server hearing keeps failing: fall back to the browser's recogniser.
      if (where === "stt" && failuresRef.current >= 2 && webSpeechRef.current.isSupported) {
        setWebSpeechMode(true);
      }
      flow.current.listen(id);
    },
    [audio, recorder, setP, speakNow]
  );

  const endFromServer = useCallback(
    async (id: number): Promise<void> => {
      sessionIdRef.current = null; // already ended on the server
      await speakNow(id, inLang(VOICE_LINES.sessionEnded), null);
      if (isLive(id)) flow.current.endCall();
    },
    [speakNow]
  );

  // ---- teardown ---------------------------------------------------------------

  /** Tell the server the call is over (usage log). Best effort. */
  const notifyEnd = useCallback((sid: string) => {
    fetch("/api/ai/voice/end", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId: sid }),
      keepalive: true,
    }).catch(() => {});
  }, []);

  const teardown = useCallback((): void => {
    const sid = sessionIdRef.current;
    sessionIdRef.current = null;
    activeRef.current = false;
    setInCall(false);
    callRef.current += 1; // every pending async step now sees isLive() === false
    turnTokenRef.current += 1; // cancels any pending filler
    if (fillerTimerRef.current) {
      window.clearTimeout(fillerTimerRef.current);
      fillerTimerRef.current = null;
    }
    abortRef.current?.abort();
    audio.stopAll();
    recorder.close(); // releases the mic — it is never left open
    webSpeechRef.current.stopListening();
    setNeedsTap(false);
    setMutedState(false);
    mutedRef.current = false;
    // Release the screen lock; a held lock would keep the display awake after
    // the call is over.
    void wakeLockRef.current?.release().catch(() => {});
    wakeLockRef.current = null;
    if (sid) notifyEnd(sid);
  }, [audio, recorder, notifyEnd]);

  const endCall = useCallback((from: "user" | "auto" = "auto"): void => {
    const wasActive = activeRef.current;
    // Captured before teardown clears the session: the cue is keyed to it, so
    // cancel + timeout + server-end can all fire and only one is heard.
    const sessionKey = soundKeyRef.current;
    // Same anchor as the header: one clock, so the two can never disagree.
    const seconds = Math.max(0, Math.floor((Date.now() - startedAtRef.current) / 1000));
    // Freeze the header on the same second the panel reports, and stop claiming
    // to be speaking once the call is over.
    setElapsed(seconds);
    setP("done");
    teardown();
    if (wasActive && sessionKey) playCallLeaveSound(sessionKey);
    // The caller's own END means "get me out" — close at once. An automatic end
    // (time up, server close) leaves a short summary so the call is not a mystery.
    if (wasActive && from === "auto") {
      setEnded({ seconds });
      return;
    }
    onCloseRef.current();
  }, [teardown, setP]);

  // ---- start ------------------------------------------------------------------

  const start = useCallback(async (): Promise<void> => {
    // A retry must not orphan the previous server session.
    const previous = sessionIdRef.current;
    if (previous) {
      sessionIdRef.current = null;
      notifyEnd(previous);
    }
    const id = ++callRef.current;
    activeRef.current = true;
    startedAtRef.current = Date.now();
    abortRef.current = new AbortController();
    // No session owns a cue until one is actually established: a failed
    // connection must never produce a join or a leave sound.
    soundKeyRef.current = null;
    // Fresh state for EVERY call (the old screen only ever started once).
    stillHereGivenRef.current = false;
    warnedRef.current = false;
    setWarned(false);
    failuresRef.current = 0;
    geoRef.current = null;
    setWebSpeechMode(false);
    setAssistantLine("");
    setTimeline([]);
    setMutedState(false);
    mutedRef.current = false;
    setErrorInfo(null);
    setEmergency(null);
    setNeedsTap(false);
    setAudioFailed(false);
    setElapsed(0);
    setEnded(null);
    setP("connecting");

    // 1) Microphone — asked once, in context.
    const mic = await recorder.open();
    if (!isLive(id)) return;
    if (mic !== "open" && (mic === "denied" || mic === "unavailable" || mic === "unsupported")) {
      const info = MIC_ERROR[mic];
      setErrorInfo(info);
      setP("error");
      // Spoken only under the debug flag: the panel already explains it.
      speakErrorLine(info.title);
      return;
    }
    if (mic !== "open") {
      // The call was torn down while prompting: nothing to recover.
      if (isLive(id)) endCall("user");
      return;
    }

    // Location resolves in the background: it must never delay the greeting.
    void getPosition().then((pos) => {
      if (pos && isLive(id)) geoRef.current = pos;
    });

    // 2) Start the call; the greeting and its audio come back in ONE response.
    const seen = readSeenAt();
    let data: Record<string, any> = {};
    let failedStatus: number | null = null;
    try {
      const res = await fetch("/api/ai/voice/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          patientName: userName,
          phone: userPhone,
          consentToStoreTranscript: false,
          voiceSeenBefore: seen.seenBefore,
          lastVoiceOpenedAt: seen.lastAt,
        }),
        signal: abortRef.current.signal,
      });
      data = await res.json().catch(() => ({}));
      if (!res.ok || !data.sessionId) failedStatus = res.status;
    } catch {
      if (!isLive(id)) return;
      failedStatus = 0; // network failure
    }
    if (!isLive(id)) return;
    if (failedStatus !== null) {
      const offline = isOffline() || failedStatus === 0;
      const info: ErrorInfo = {
        kind: offline ? "network" : "service",
        // Keep the server's own explanation (e.g. a daily-cap message) when given.
        title: offline ? inLang(VOICE_LINES.offline) : String(data.error || inLang(VOICE_LINES.connectionProblem)),
        detail: "কল শুরু করা যায়নি। ইন্টারনেট সংযোগ দেখে আবার চেষ্টা করুন, অথবা নিচে চ্যাটে লিখে কথা বলুন।",
      };
      setErrorInfo(info);
      setP("error");
      recorder.close(); // no call → do not hold the mic
      speakErrorLine(info.title);
      return;
    }

    sessionIdRef.current = data.sessionId;
    soundKeyRef.current = String(data.sessionId);
    // Anchor the timer ONCE, to the server's session clock. Counting from the
    // button press would overstate the call by the mic prompt and the network
    // round trip; counting from here matches what the server enforces.
    startedAtRef.current = Number(data.startedAt) || Date.now();
    setElapsed(Math.max(0, Math.floor((Date.now() - startedAtRef.current) / 1000)));
    if (data.limits) limitsRef.current = data.limits;
    setInCall(true);
    rememberOpened();
    // Keep the screen awake for the call where the platform allows it.
    void (async () => {
      try {
        // A retry must not leave the previous call's lock held.
        await wakeLockRef.current?.release().catch(() => {});
        wakeLockRef.current = null;
        const wl = (navigator as unknown as { wakeLock?: { request: (t: string) => Promise<any> } }).wakeLock;
        if (wl?.request) wakeLockRef.current = await wl.request("screen");
      } catch {
        /* not supported / denied — the call still works */
      }
    })();
    console.info(`[Oxpecker Voice] session greeting=${data.greetingKind} "${String(data.greeting).slice(0, 40)}…"`);

    // The call is genuinely live (mic open, session created, greeting in hand):
    // this is the one moment a join cue is allowed. Keyed to the session, so a
    // re-render, a Strict Mode double-effect or a retry cannot chime twice.
    playCallJoinSound(soundKeyRef.current);
    await new Promise((resolve) => window.setTimeout(resolve, JOIN_CUE_LEAD_IN_MS));
    if (!isLive(id)) return;

    // 3) The assistant speaks first; the caller may talk straight over it.
    await say(id, String(data.greeting), { audio: data.audio ?? null, url: null, audioType: data.audioType ?? null }, true);
    if (!isLive(id)) return;
    flow.current.listen(id);
  }, [audio, endCall, notifyEnd, recorder, say, setP, speakErrorLine, userName, userPhone]);

  /** One tap — shown ONLY when the browser itself blocked audio (autoplay policy). */
  const handleTap = useCallback(async (): Promise<void> => {
    const id = callRef.current;
    setNeedsTap(false);
    await recorder.unlock();
    if (!isLive(id)) return;
    const last = lastSpokenRef.current;
    if (last?.text) await say(id, last.text, last.media, true);
    if (isLive(id) && phaseRef.current === "speaking") flow.current.listen(id);
  }, [recorder, say]);

  /**
   * Real mute. The microphone track is disabled, so nothing is captured,
   * transcribed or uploaded; the current utterance is discarded rather than
   * sent late. Unmuting re-enables the same track and resumes listening at once.
   */
  const toggleMute = useCallback((): void => {
    const next = !mutedRef.current;
    mutedRef.current = next;
    setMutedState(next);
    recorder.setMuted(next);
    const id = callRef.current;
    if (!isLive(id)) return;
    if (next) {
      recorder.cancel();
      setMicLevel(0);
    } else if (phaseRef.current === "listening") {
      flow.current.listen(id);
    }
  }, [recorder]);

  /**
   * Speaker / earpiece-style gain. HONEST: no browser API can switch the
   * phone's audio route, so this changes playback volume, not the route.
   */
  const toggleSpeaker = useCallback((): void => {
    const next = !loudRef.current;
    loudRef.current = next;
    setLoudState(next);
    audio.setLoud(next);
  }, [audio]);

  // ---- wiring -----------------------------------------------------------------

  flow.current = { listen, say, speakNow, processUtterance, sendTurn, recover, endFromServer, endCall, playFiller };

  // Warm both cues once, off the critical path: the mic and the session request
  // are never made to wait for audio decoding.
  useEffect(() => {
    preloadCallSounds();
  }, []);

  // The waveform follows the CALLER's voice while listening. (The assistant's
  // own playback level comes from the audio hook, into `outLevel`.)
  // Destructured because the hook's returned object is new on every render,
  // while this function is stable — depending on the object would re-subscribe
  // the listener on every state change.
  const { setLevelListener } = recorder;
  useEffect(() => {
    setLevelListener((level) => setMicLevel(level));
    return () => setLevelListener(null);
  }, [setLevelListener]);

  // Keep the newest turn in view as the conversation grows.
  useEffect(() => {
    timelineEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [timeline]);

  // Opening = automatic start. Closing (the parent navigates away) = clean teardown.
  useEffect(() => {
    if (open) {
      void start();
    } else if (activeRef.current) {
      teardown();
    }
    return () => {};
    // Runs on `open` only: the flow owns everything else.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Unmount mid-call: release everything.
  //
  // NOTE: `teardown` is recreated on every render (the recorder/audio hooks
  // return fresh objects), so it must NOT be the dependency of an effect whose
  // cleanup is teardown — React would run that cleanup on the first state
  // update and end the call. The ref keeps the latest teardown while the
  // effect itself is mounted exactly once.
  const teardownRef = useRef(teardown);
  teardownRef.current = teardown;
  useEffect(() => {
    return () => {
      if (activeRef.current) teardownRef.current();
    };
  }, []);

  // Tab closed / navigated away mid-call: tell the server, release the mic.
  useEffect(() => {
    const onHide = () => {
      if (activeRef.current) teardownRef.current();
    };
    window.addEventListener("pagehide", onHide);
    return () => window.removeEventListener("pagehide", onHide);
  }, []);

  // Network dropped / came back: say so once; NO greeting on reconnect.
  useEffect(() => {
    const onOffline = () => {
      const id = callRef.current;
      if (!isLive(id)) return;
      audio.stopAll();
      recorder.cancel();
      void speakNow(id, langRef.current === "en" ? VOICE_LINES.offline.en : VOICE_LINES.offline.bn, null);
    };
    const onOnline = () => {
      const id = callRef.current;
      if (!isLive(id) || !inCall || phaseRef.current === "error" || phaseRef.current === "emergency") return;
      // The connection is back: simply resume listening. No greeting, no
      // announcement — a reconnect is not a new call.
      audio.stopAll();
      recorder.cancel();
      flow.current.listen(id);
    };
    window.addEventListener("offline", onOffline);
    window.addEventListener("online", onOnline);
    return () => {
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("online", onOnline);
    };
  }, [audio, recorder, speakNow, inCall]);

  // Browser Web Speech fallback (server hearing failed twice).
  useEffect(() => {
    if (!webSpeechMode || !activeRef.current) return;
    const t = webSpeechRef.current;
    if (!t.isListening && t.transcript.trim()) {
      const text = t.transcript.trim();
      t.setTranscript("");
      void sendTurn(callRef.current, text);
    } else if (!t.isListening && phaseRef.current === "listening") {
      const timer = window.setTimeout(() => {
        if (phaseRef.current === "listening" && !webSpeechRef.current.isListening) {
          webSpeechRef.current.startListening();
        }
      }, 500);
      return () => clearTimeout(timer);
    }
  }, [webSpeechMode, webSpeech.isListening, webSpeech.transcript, sendTurn]);

  // ---- one clock ---------------------------------------------------------------
  //
  // Three separate bugs kept this counter from moving, and all three are fixed
  // by the shape of the effect rather than by a bigger number:
  //   1. the old effect re-ran on every phase change and re-stamped its own
  //      start time, so the seconds reset;
  //   2. it depended on `recorder`/`say`/`endCall` — objects the hooks rebuild
  //      on EVERY render. The waveform updates state at animation rate, so the
  //      interval was cleared and recreated many times a second and never got
  //      to fire. The counter looked frozen at 00:01.
  //   3. a stale `id` captured once at effect start stopped it after a retry.
  //
  // Now: ONE anchor (`startedAtRef`, stamped from the server's session clock),
  // one interval, dependencies = [inCall] only, and everything it needs is read
  // through refs at tick time. Re-renders, turns, phase changes and the
  // waveform cannot touch it.
  const recorderRef = useRef(recorder);
  recorderRef.current = recorder;
  useEffect(() => {
    if (!inCall) return;
    const iv = window.setInterval(() => {
      const id = callRef.current;
      if (!isLive(id)) return;
      const s = Math.max(0, Math.floor((Date.now() - startedAtRef.current) / 1000));
      setElapsed(s);

      // 150 s — say it once. If the caller is mid-sentence, wait: talking over
      // them is exactly what this screen must not do. The next tick retries.
      if (s >= limitsRef.current.warnAtSeconds && !warnedRef.current) {
        if (recorderRef.current.isSpeechNow()) return;
        warnedRef.current = true;
        setWarned(true);
        if (phaseRef.current === "listening") {
          void (async () => {
            await flow.current.say(id, inLang(VOICE_TIME_WARNING), null, false);
            if (isLive(id)) flow.current.listen(id);
          })();
        }
        return;
      }

      // 180 s — closing line, then a clean end. The server enforces the same
      // number, so the two can never disagree.
      if (s >= limitsRef.current.maxSessionSeconds) {
        window.clearInterval(iv);
        recorderRef.current.cancel();
        void (async () => {
          await flow.current.say(id, `${inLang(VOICE_TIME_UP)} ${inLang(VOICE_CLOSING)}`, null, false);
          if (isLive(id)) flow.current.endCall();
        })();
      }
    }, 250);
    return () => window.clearInterval(iv);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inCall]);

  // ---- render -----------------------------------------------------------------

  if (!open) return null;

  const status = STATUS[phase];
  const mutedNow = muted && (phase === "listening" || phase === "thinking");
  const statusText = mutedNow ? inLang(VOICE_MUTED) : status.bn;
  const nearEnd = inCall && elapsed >= limitsRef.current.warnAtSeconds && phase !== "error";
  const mm = Math.floor(elapsed / 60).toString().padStart(2, "0");
  const ss = String(elapsed % 60).padStart(2, "0");
  // While the assistant speaks, the wave must show ITS voice; otherwise the caller's.
  const waveformLevel = muted ? 0 : phase === "speaking" ? outLevel : micLevel;
  const waveActive = !muted && (phase === "listening" || phase === "speaking") && waveformLevel > 0.02;
  const avatarDot =
    phase === "listening" ? GREEN : phase === "thinking" ? "#fbbf24" : phase === "error" || phase === "emergency" ? "#ef4444" : "#0ea5e9";

  let body: ReactNode;
  // The call ended on its own (time up, server close). Without this panel the
  // screen simply froze: teardown had already run, so there was no mic, no
  // audio and no way forward except the END button. It also carries the
  // "call again" action, which starts a genuinely NEW session.
  if (ended && !inCall) {
    const em = Math.floor(ended.seconds / 60).toString().padStart(2, "0");
    const es = String(ended.seconds % 60).padStart(2, "0");
    body = (
      <div className="text-center px-2 py-4">
        <div className="w-16 h-16 mx-auto rounded-2xl bg-emerald-50 border border-emerald-100 flex items-center justify-center text-emerald-600">
          <PhoneOff size={28} />
        </div>
        <p className="mt-5 text-[17px] font-bold text-slate-700 leading-relaxed">কলটি শেষ হয়েছে</p>
        <p className="mt-1 text-[14px] font-semibold text-slate-400 tabular-nums">
          সময়: {em}:{es}
        </p>
        <button
          type="button"
          onClick={() => void start()}
          className="mt-6 inline-flex items-center gap-2 px-6 py-3 rounded-full text-white font-bold text-base hover:brightness-95 active:scale-95 transition-all shadow-sm"
          style={{ backgroundColor: GREEN }}
        >
          <FaPhoneIcon size={16} /> আবার কল করুন
        </button>
        <button
          type="button"
          onClick={() => onCloseRef.current()}
          className="mt-3 block mx-auto text-[14px] font-bold text-slate-400 hover:text-slate-600"
        >
          বন্ধ করুন
        </button>
      </div>
    );
  } else if (phase === "emergency" && emergency) {
    body = (
      <div className="bg-red-600 text-white rounded-2xl p-5 text-center">
        <AlertTriangle size={36} className="mx-auto mb-2" />
        <p className="text-xl font-black">{emergency.condition}</p>
        <p className="mt-2 text-base">{assistantLine}</p>
        <a
          href={`tel:${emergency.callNumber}`}
          className="mt-4 flex items-center justify-center gap-2 bg-white text-red-600 font-black px-6 py-3 rounded-xl text-lg"
        >
          <FaPhoneIcon size={16} /> কল করুন {emergency.callNumber}
        </a>
      </div>
    );
  } else if (phase === "error" && errorInfo) {
    body = <ErrorPanel info={errorInfo} onRetry={() => void start()} />;
  } else {
    body = (
      <>
        {timeline.length === 0 ? (
          <p className="mt-6 text-center text-[15px] font-medium text-slate-400">
            {phase === "connecting" ? "সংযোগ হচ্ছে…" : "বলুন, আমি শুনছি…"}
          </p>
        ) : (
          timeline.map((m, i) => (
            <div key={`${m.at}-${i}`} className={`mb-2.5 flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
              <p
                className={
                  m.role === "user"
                    ? "max-w-[85%] rounded-2xl rounded-br-md bg-slate-100 px-4 py-2.5 text-[15px] font-medium text-slate-500"
                    : "max-w-[92%] rounded-2xl rounded-bl-md bg-sky-50 px-4 py-2.5 text-[17px] font-bold leading-relaxed text-slate-800"
                }
              >
                {m.text}
              </p>
            </div>
          ))
        )}
        <div ref={timelineEndRef} />
        {audioFailed && (
          <p className="mt-4 text-[15px] font-semibold text-amber-700 bg-amber-50 border border-amber-100 rounded-xl px-4 py-3">
            {inLang(VOICE_LINES.audioUnavailable)}
          </p>
        )}
        <p className="mt-4 text-[12px] text-slate-400 font-medium border-t border-slate-100 pt-3">{inLang(VOICE_SAFETY_LINE)}</p>
      </>
    );
  }

  // ---- v3 page variant (the /voice-call route) --------------------------------
  //
  // Full-page call: identity + header timer at the top, transcript zone in the
  // page, controls at the bottom — and the glassy VoicePopup holding the live
  // waveform, its own copy of the SAME timer and the call icons. All text
  // stays in the page; the popup never contains text.
  if (variant === "page") {
    return (
      <div className="fixed inset-0 z-[100] flex min-h-[100dvh] flex-col bg-white">
        <div
          className="mx-auto flex w-full max-w-2xl flex-1 flex-col px-4 sm:px-6"
          style={{ paddingTop: "max(1.25rem, env(safe-area-inset-top))" }}
        >
          {/* PAGE HEADER — identity + header timer (one shared clock, shown
              here and in the popup). */}
          <div className="flex items-center gap-3 border-b border-slate-200/70 pb-3">
            <div className="relative w-11 h-11 shrink-0 rounded-full bg-white ring-2 ring-sky-100 overflow-hidden">
              <Image src="/images/Oxpecker_icon.png" alt="Oxpecker AI" fill sizes="44px" className="object-contain p-1.5" />
              <span
                className="absolute bottom-0 right-0 w-3 h-3 rounded-full ring-2 ring-white"
                style={{ backgroundColor: avatarDot }}
                aria-hidden="true"
              />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-[16px] font-black text-slate-800 leading-tight">Oxpecker AI</p>
              <p className="text-[11.5px] font-semibold leading-tight text-slate-400">
                {inCall ? "কল চলছে" : "ভয়েস কল"}
              </p>
            </div>
            <div className="text-right">
              <p className="text-[26px] font-black text-slate-800 tabular-nums leading-none" aria-label="কত সময় ধরে কল চলছে">
                {mm}:{ss}
              </p>
              {nearEnd && <p className="mt-1 text-[11px] font-bold text-red-500">সময় প্রায় শেষ</p>}
            </div>
          </div>

          {/* STATUS — listening/speaking indicator for the transcript zone. */}
          <p className="mt-4 text-center text-[20px] font-black text-slate-800" aria-live="polite">
            {statusText}
          </p>
          {phase === "connecting" && (
            <p className="mt-1 flex items-center justify-center gap-2 text-[13px] font-semibold text-slate-400">
              <Loader2 size={15} className="animate-spin" /> মাইক্রোফোন চালু হচ্ছে…
            </p>
          )}

          {/* TRANSCRIPT ZONE — all text lives here, never in the popup. */}
          <div className="mt-3 flex-1 min-h-0 overflow-y-auto px-1 pb-4 flex flex-col">
            <div className="mt-auto w-full">{body}</div>
          </div>

          {/* CONTROLS — same three actions as the popup icons. */}
          {!(ended && !inCall) && (
            <div
              className="border-t border-slate-200/70 pt-3"
              style={{ paddingBottom: "max(1.25rem, env(safe-area-inset-bottom))" }}
            >
              <div className="flex items-start justify-center gap-9">
                <ControlButton
                  onClick={toggleMute}
                  on={muted}
                  label={muted ? "আনমিউট" : "মিউট"}
                  icon={muted ? <MicOff size={24} /> : <Mic size={24} />}
                />
                <ControlButton
                  onClick={toggleSpeaker}
                  on={!loud}
                  label={loud ? "স্পিকার" : "ইয়ারপিস"}
                  icon={loud ? <Volume2 size={24} /> : <Volume1 size={24} />}
                />
                <ControlButton onClick={() => endCall("user")} danger label="শেষ" icon={<PhoneOff size={26} />} />
              </div>
            </div>
          )}
        </div>

        {/* GLASSY POPUP — waveform + popup timer + icons only, draggable and
            resizable; the call and the shared clock are unaffected by moves. */}
        <VoicePopup
          level={waveformLevel}
          waveActive={waveActive}
          waveColor={phase === "speaking" ? "bg-sky-500" : "bg-[#25D366]"}
          mmss={`${mm}:${ss}`}
          warned={nearEnd}
          muted={muted}
          loud={loud}
          onToggleMute={toggleMute}
          onToggleSpeaker={toggleSpeaker}
          onEnd={() => endCall("user")}
        />

        {needsTap && (
          <div className="fixed inset-0 z-[130] flex items-center justify-center bg-white/85 backdrop-blur-[2px]">
            <button
              type="button"
              onClick={() => void handleTap()}
              className="flex flex-col items-center gap-3 px-8 py-6 rounded-3xl bg-sky-600 text-white font-bold text-lg shadow-xl active:scale-95 transition-all"
            >
              <VolumeX size={30} />
              শব্দ শুনতে এখানে একবার ট্যাপ করুন
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <AnimatePresence>
      <motion.div
        key="voice-call"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 z-[100] bg-slate-900/60 backdrop-blur-sm flex items-stretch sm:items-center justify-center"
        role="dialog"
        aria-modal="true"
        aria-label="Oxpecker AI ভয়েস কল"
      >
        {/* 100dvh, not 100vh: mobile browser chrome must never hide the controls.
            On desktop the same screen is a centred phone-width column that runs
            the full height — not a short card that grows as people talk. */}
        <div className="relative w-full h-[100dvh] max-h-[100dvh] sm:h-[92dvh] sm:max-h-[92dvh] sm:max-w-[430px] sm:rounded-[28px] bg-white flex flex-col overflow-hidden shadow-2xl">
          {/* TOP — identity and the live call timer, always visible */}
          <div
            className="flex items-center gap-3 px-5 pb-3 border-b border-slate-100 shrink-0"
            style={{ paddingTop: "max(1.5rem, env(safe-area-inset-top))" }}
          >
            <div className="relative w-11 h-11 shrink-0 rounded-full bg-white ring-2 ring-sky-100 overflow-hidden">
              <Image src="/images/Oxpecker_icon.png" alt="Oxpecker AI" fill sizes="44px" className="object-contain p-1.5" />
              <span
                className="absolute bottom-0 right-0 w-3 h-3 rounded-full ring-2 ring-white"
                style={{ backgroundColor: avatarDot }}
                aria-hidden="true"
              />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-[15px] font-black text-slate-800 leading-tight">Oxpecker AI</p>
              <p className="text-[11.5px] font-semibold leading-tight text-slate-400">
                {inCall ? "কল চলছে" : "ভয়েস কল"}
              </p>
            </div>
            <div className="text-right">
              <p className="text-[22px] font-black text-slate-800 tabular-nums leading-none" aria-label="কত সময় ধরে কল চলছে">
                {mm}:{ss}
              </p>
              {nearEnd && <p className="mt-1 text-[11px] font-bold text-red-500">সময় প্রায় শেষ</p>}
            </div>
          </div>

          {/* CENTRE — the popup zone: status, the live waveform and the same
              mm:ss clock as the header (one clock, shown twice: the owner asked
              for the seconds to be visible in the popup too). Fixed height, so
              a long Bengali line can never push it around. */}
          <div className="px-5 pt-4 pb-1 shrink-0">
            <p className="text-center text-[20px] font-black text-slate-800" aria-live="polite">
              {statusText}
            </p>
            <div className="mt-1">
              <VoiceWaveform
                level={waveformLevel}
                active={waveActive}
                color={phase === "speaking" ? "bg-sky-500" : "bg-[#25D366]"}
              />
            </div>
            <p
              className="mt-1 text-center text-[13px] font-bold tabular-nums text-slate-400"
              aria-label="কত সময় ধরে কল চলছে"
            >
              {mm}:{ss}
              {warned && <span className="ml-2 text-red-500">সময় প্রায় শেষ</span>}
            </p>
            {phase === "connecting" && (
              <p className="mt-1 flex items-center justify-center gap-2 text-[13px] font-semibold text-slate-400">
                <Loader2 size={15} className="animate-spin" /> মাইক্রোফোন চালু হচ্ছে…
              </p>
            )}
          </div>

          {/* TIMELINE — a record for helpers; audio is what leads.
              The newest line sits just above the controls (mt-auto), so the
              caller's eye never has to chase a growing list downwards. */}
          <div className="flex-1 min-h-0 overflow-y-auto px-5 py-3 flex flex-col">
            <div className="mt-auto w-full">{body}</div>
          </div>

          {/* BOTTOM — exactly three controls while the call is live. Once it has
              ended the panel above owns the actions, so the mic/speaker/end row
              is removed rather than left there doing nothing. */}
          {!(ended && !inCall) && (
            <div
              className="px-5 pt-3 border-t border-slate-100 bg-slate-50 shrink-0"
              style={{ paddingBottom: "max(1.5rem, env(safe-area-inset-bottom))" }}
            >
              <div className="flex items-start justify-center gap-7 sm:gap-9">
                <ControlButton
                  onClick={toggleMute}
                  on={muted}
                  label={muted ? "আনমিউট" : "মিউট"}
                  icon={muted ? <MicOff size={24} /> : <Mic size={24} />}
                />
                <ControlButton
                  onClick={toggleSpeaker}
                  on={!loud}
                  label={loud ? "স্পিকার" : "ইয়ারপিস"}
                  icon={loud ? <Volume2 size={24} /> : <Volume1 size={24} />}
                />
                <ControlButton onClick={() => endCall("user")} danger label="শেষ" icon={<PhoneOff size={26} />} />
              </div>
            </div>
          )}

          {/* Shown ONLY if the browser itself blocked audio (autoplay policy). */}
          {needsTap && (
            <div className="absolute inset-0 z-10 flex items-center justify-center bg-white/85 backdrop-blur-[2px] sm:rounded-[28px]">
              <button
                type="button"
                onClick={() => void handleTap()}
                className="flex flex-col items-center gap-3 px-8 py-6 rounded-3xl bg-sky-600 text-white font-bold text-lg shadow-xl active:scale-95 transition-all"
              >
                <VolumeX size={30} />
                শব্দ শুনতে এখানে একবার ট্যাপ করুন
              </button>
            </div>
          )}
        </div>
      </motion.div>
    </AnimatePresence>
  );
}
