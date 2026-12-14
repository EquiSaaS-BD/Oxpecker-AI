"use client";

/**
 * Voice call screen (UI Build Prompt §4 — confirmed design).
 * Full-screen on mobile, centred panel on desktop. Everything essential is
 * spoken; the screen works for a caller who cannot read: big icons, colour,
 * one large red end-call button. The assistant speaks first.
 *
 * Speech pipeline: MediaRecorder utterance → /api/ai/voice/transcribe
 * (Azure Speech STT bn-BD) → /api/ai/voice/turn (state machine) →
 * /api/ai/voice/speak (Azure Neural TTS bn-BD). If the server speech path
 * fails, it degrades to the browser Web Speech / speechSynthesis already
 * used by the text chat — never a raw error, never a dead end.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import { motion, AnimatePresence } from "framer-motion";
import { Mic, MicOff, PhoneOff, Volume2, VolumeX, AlertTriangle, Phone, Loader2 } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { useVoiceRecorder } from "./useVoiceRecorder";
import { useSpeechToText } from "../VoiceInput";

type Phase = "connecting" | "speaking" | "idle" | "recording" | "thinking" | "emergency" | "done" | "error";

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

export function VoiceCallScreen({
  open,
  onClose,
  onBookingComplete,
}: {
  open: boolean;
  onClose: () => void;
  onBookingComplete: (slip: VoiceSlipData) => void;
}) {
  const { user } = useAuth();
  const recorder = useVoiceRecorder();
  const webSpeech = useSpeechToText();
  const [phase, setPhase] = useState<Phase>("connecting");
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [speakerOn, setSpeakerOn] = useState(true);
  const [lastLine, setLastLine] = useState("");
  const [userLine, setUserLine] = useState("");
  const [errorText, setErrorText] = useState("");
  const [emergency, setEmergency] = useState<{ condition: string; callNumber: string } | null>(null);
  const [useWebSpeech, setUseWebSpeech] = useState(false);
  const speakerOnRef = useRef(true);
  const sessionIdRef = useRef<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const startedRef = useRef(false);

  speakerOnRef.current = speakerOn;
  sessionIdRef.current = sessionId;

  const playAudio = useCallback((url: string) => {
    return new Promise<void>((resolve) => {
      const audio = new Audio(url);
      audioRef.current = audio;
      audio.onended = () => resolve();
      audio.onerror = () => resolve();
      audio.play().catch(() => resolve());
    });
  }, []);

  const speakBrowser = useCallback((text: string) => {
    return new Promise<void>((resolve) => {
      try {
        const synth = window.speechSynthesis;
        if (!synth) return resolve();
        synth.cancel();
        const u = new SpeechSynthesisUtterance(text);
        u.lang = "bn-BD";
        u.onend = () => resolve();
        u.onerror = () => resolve();
        synth.speak(u);
      } catch {
        resolve();
      }
    });
  }, []);

  const speak = useCallback(
    async (text: string) => {
      if (!speakerOnRef.current) return;
      setPhase("speaking");
      try {
        const res = await fetch("/api/ai/voice/speak", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sessionId: sessionIdRef.current, text }),
        });
        if (!res.ok) throw new Error("tts");
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        await playAudio(url);
        URL.revokeObjectURL(url);
      } catch {
        await speakBrowser(text);
      }
    },
    [playAudio, speakBrowser]
  );

  const endCall = useCallback(() => {
    try {
      window.speechSynthesis?.cancel();
    } catch {}
    audioRef.current?.pause();
    onClose();
  }, [onClose]);

  // ---- session start: assistant speaks first -------------------------------
  useEffect(() => {
    if (!open || startedRef.current) return;
    startedRef.current = true;
    (async () => {
      setPhase("connecting");
      let lat: number | null = null;
      let lng: number | null = null;
      try {
        const pos = await new Promise<GeolocationPosition | null>((resolve) => {
          if (!navigator.geolocation) return resolve(null);
          const t = setTimeout(() => resolve(null), 2500);
          navigator.geolocation.getCurrentPosition(
            (p) => { clearTimeout(t); resolve(p); },
            () => { clearTimeout(t); resolve(null); },
            { timeout: 2500 }
          );
        });
        if (pos) { lat = pos.coords.latitude; lng = pos.coords.longitude; }
      } catch {}
      try {
        const res = await fetch("/api/ai/voice/session", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            patientName: user?.name,
            phone: (user as any)?.phone,
            consentToStoreTranscript: false,
            lat,
            lng,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.sessionId) {
          setErrorText(data.error || "দুঃখিত, ভয়েস সেবা এখন চালু করা যাচ্ছে না। নিচে লিখে কথা বলুন।");
          setPhase("error");
          return;
        }
        setSessionId(data.sessionId);
        sessionIdRef.current = data.sessionId;
        setLastLine(data.greeting);
        await speak(data.greeting);
        setPhase("idle");
      } catch {
        setErrorText("সংযোগে সমস্যা হয়েছে। নিচে লিখে কথা বলুন, আমি সাহায্য করছি।");
        setPhase("error");
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open ]);

  // ---- call timer: warn at 150s, close at 180s (server enforces too) ------
  useEffect(() => {
    if (!open || !sessionId) return;
    const started = Date.now();
    const iv = setInterval(() => {
      const s = Math.floor((Date.now() - started) / 1000);
      setElapsed(s);
      if (s >= 180) {
        clearInterval(iv);
        speak("সময় শেষ হয়ে এসেছে, তাই আজ এখানেই শেষ করছি। ধন্যবাদ।").finally(() => endCall());
      }
    }, 1000);
    return () => clearInterval(iv);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, sessionId]);

  // ---- one conversation turn ----------------------------------------------
  const sendTurn = useCallback(
    async (text: string) => {
      if (!sessionIdRef.current) return;
      setUserLine(text);
      setPhase("thinking");
      try {
        const res = await fetch("/api/ai/voice/turn", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sessionId: sessionIdRef.current, text }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setLastLine("দুঃখিত, সংযোগে সমস্যা হয়েছে। আবার চেষ্টা করুন, অথবা লিখে কথা বলুন।");
          setPhase("idle");
          return;
        }
        setLastLine(data.reply || "");
        if (data.emergency) {
          setEmergency({ condition: data.emergency.condition, callNumber: data.emergency.callNumber || "999" });
          setPhase("emergency");
          await speak(data.reply);
          return;
        }
        await speak(data.reply || "");
        if (data.slip) {
          onBookingComplete(data.slip as VoiceSlipData);
          setPhase("done");
          setTimeout(() => endCall(), 1200);
          return;
        }
        if (data.sessionEnded) {
          setTimeout(() => endCall(), 800);
          return;
        }
        setPhase("idle");
      } catch {
        setLastLine("দুঃখিত, সংযোগে সমস্যা হয়েছে। আবার চেষ্টা করুন, অথবা লিখে কথা বলুন।");
        setPhase("idle");
      }
    },
    [speak, endCall, onBookingComplete]
  );

  // Web Speech fallback: when listening stops with a transcript, send it.
  const lastTranscriptRef = useRef("");
  useEffect(() => {
    if (!useWebSpeech) return;
    if (!webSpeech.isListening && webSpeech.transcript && webSpeech.transcript !== lastTranscriptRef.current) {
      lastTranscriptRef.current = webSpeech.transcript;
      const text = webSpeech.transcript;
      webSpeech.setTranscript("");
      sendTurn(text);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [useWebSpeech, webSpeech.isListening, webSpeech.transcript]);

  const handleMicTap = useCallback(async () => {
    if (phase === "recording") {
      recorder.stop();
      return;
    }
    if (phase !== "idle") return;
    if (useWebSpeech) {
      webSpeech.toggleListening();
      setPhase("recording");
      return;
    }
    const blobPromise = recorder.start();
    setPhase("recording");
    const blob = await blobPromise;
    if (!blob) {
      setPhase(recorder.state === "denied" ? "error" : "idle");
      if (recorder.state === "denied") {
        setErrorText("মাইক্রোফোনের অনুমতি লাগবে। ব্রাউজারে মাইক চালু করে আবার চেষ্টা করুন।");
      }
      return;
    }
    setPhase("thinking");
    try {
      const form = new FormData();
      form.append("file", blob, "utterance.webm");
      form.append("sessionId", sessionIdRef.current || "");
      const res = await fetch("/api/ai/voice/transcribe", { method: "POST", body: form });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (data.fallback === "web-speech" && webSpeech.isSupported) {
          setUseWebSpeech(true);
          setPhase("idle");
          setLastLine("এবার থেকে ফোনের নিজের ভয়েস ব্যবহার করছি। মাইক চেপে কথা বলুন।");
          return;
        }
        throw new Error("stt");
      }
      if (!data.text) {
        setLastLine("ঠিকমতো শুনতে পাইনি। মাইক চেপে আরেকবার আস্তে বলুন।");
        setPhase("idle");
        return;
      }
      await sendTurn(data.text);
    } catch {
      setLastLine("শুনতে সমস্যা হয়েছে। আরেকবার বলুন, অথবা লিখে কথা বলুন।");
      setPhase("idle");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, recorder, useWebSpeech, sendTurn]);

  useEffect(() => {
    if (useWebSpeech && phase === "recording" && !webSpeech.isListening && webSpeech.transcript) {
      setPhase("thinking");
    }
  }, [useWebSpeech, phase, webSpeech.isListening, webSpeech.transcript]);

  if (!open) return null;

  const mm = String(Math.floor(elapsed / 60)).padStart(2, "0");
  const ss = String(elapsed % 60).padStart(2, "0");
  const micDenied = phase === "error" && recorder.state === "denied";

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 z-[100] bg-slate-900/60 backdrop-blur-sm flex items-stretch sm:items-center justify-center"
        role="dialog"
        aria-label="Oxpecker AI ভয়েস কল"
      >
        <div className="w-full sm:max-w-[430px] sm:rounded-[28px] bg-white flex flex-col overflow-hidden shadow-2xl">
          {/* Header: avatar + name + timer */}
          <div className="flex flex-col items-center pt-8 pb-2 px-6">
            <div className="relative w-20 h-20 rounded-full bg-sky-50 ring-2 ring-sky-100 overflow-hidden">
              <Image src="/images/Oxpecker_icon.png" alt="Oxpecker AI" fill sizes="80px" className="object-contain p-3" />
            </div>
            <h2 className="mt-3 text-xl font-black text-slate-800">Oxpecker AI</h2>
            <p className="text-sm font-semibold text-slate-500 tabular-nums" aria-live="off">
              {mm}:{ss}
              {elapsed >= 150 && <span className="text-red-500"> · সময় প্রায় শেষ</span>}
            </p>
            <button
              type="button"
              onClick={() => setSpeakerOn((v) => !v)}
              aria-label={speakerOn ? "স্পিকার বন্ধ করুন" : "স্পিকার চালু করুন"}
              className="mt-2 w-11 h-11 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-600 transition-colors"
            >
              {speakerOn ? <Volume2 size={20} /> : <VolumeX size={20} />}
            </button>
          </div>

          {/* Live transcript in large type */}
          <div className="flex-1 px-6 py-4 overflow-y-auto">
            {phase === "emergency" && emergency ? (
              <div className="bg-red-600 text-white rounded-2xl p-5 text-center">
                <AlertTriangle size={36} className="mx-auto mb-2" />
                <p className="text-xl font-black">{emergency.condition}</p>
                <p className="mt-2 text-base">{lastLine}</p>
                <a
                  href={`tel:${emergency.callNumber}`}
                  className="mt-4 flex items-center justify-center gap-2 bg-white text-red-600 font-black px-6 py-3 rounded-xl text-lg"
                >
                  <Phone size={20} /> কল করুন {emergency.callNumber}
                </a>
              </div>
            ) : phase === "error" ? (
              <div className="text-center px-2">
                <div className="w-16 h-16 mx-auto rounded-full bg-amber-50 flex items-center justify-center text-amber-500">
                  {micDenied ? <MicOff size={30} /> : <AlertTriangle size={30} />}
                </div>
                <p className="mt-4 text-lg font-bold text-slate-700 leading-relaxed">{errorText}</p>
                {micDenied && (
                  <button
                    type="button"
                    onClick={() => { setPhase("idle"); setErrorText(""); }}
                    className="mt-4 px-6 py-3 rounded-full bg-green-500 text-white font-bold text-base hover:bg-green-600 active:scale-95 transition-all"
                  >
                    আবার চেষ্টা করুন
                  </button>
                )}
              </div>
            ) : (
              <>
                {userLine && (
                  <p className="text-base text-slate-400 font-medium mb-2 text-right">আপনি: {userLine}</p>
                )}
                <p className="text-[22px] leading-relaxed font-bold text-slate-800" aria-live="polite">
                  {lastLine}
                </p>
                <p className="mt-4 text-[13px] text-slate-400 font-medium">
                  এই সহকারী ডাক্তার নয় — জরুরি অবস্থায় সরাসরি হাসপাতালে যান বা ৯৯৯-এ কল করুন।
                </p>
              </>
            )}
          </div>

          {/* Controls: big mic + big red end call */}
          <div className="px-6 pb-8 pt-2 flex flex-col items-center gap-4">
            {phase !== "error" && phase !== "emergency" && (
              <button
                type="button"
                onClick={handleMicTap}
                disabled={phase === "thinking" || phase === "speaking" || phase === "connecting"}
                aria-label={phase === "recording" ? "শোনা বন্ধ করুন" : "কথা বলুন"}
                className={`w-[72px] h-[72px] rounded-full flex items-center justify-center text-white shadow-lg transition-all active:scale-95 ${
                  phase === "recording"
                    ? "bg-red-500 animate-pulse"
                    : "bg-green-500 hover:bg-green-600 disabled:bg-slate-300"
                }`}
              >
                {phase === "thinking" || phase === "connecting" ? (
                  <Loader2 size={30} className="animate-spin" />
                ) : phase === "recording" ? (
                  <MicOff size={30} />
                ) : (
                  <Mic size={30} />
                )}
              </button>
            )}
            <p className="text-sm font-semibold text-slate-500">
              {phase === "recording"
                ? "শুনছি… বলা শেষ হলে আবার চাপ দিন"
                : phase === "thinking"
                  ? "ভাবছি…"
                  : phase === "speaking"
                    ? "বলছি…"
                    : phase === "connecting"
                      ? "সংযোগ হচ্ছে…"
                      : "মাইক চেপে কথা বলুন"}
            </p>
            <button
              type="button"
              onClick={endCall}
              aria-label="কল শেষ করুন"
              className="w-[72px] h-[72px] rounded-full bg-red-600 hover:bg-red-700 text-white flex items-center justify-center shadow-lg active:scale-95 transition-all"
            >
              <PhoneOff size={30} />
            </button>
          </div>
        </div>
      </motion.div>
    </AnimatePresence>
  );
}
