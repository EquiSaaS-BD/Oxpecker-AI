"use client";

/**
 * Glassmorphism voice popup (v3 UI spec).
 *
 * Shows ONLY the live waveform, the popup timer (same shared clock as the
 * page header) and call icons — NO text inside the popup; all transcript
 * text lives in the page's transcript zone.
 *
 * Draggable (mouse + touch via Pointer Events, clamped to the viewport) and
 * resizable (corner handle, min/max bounds). Position and size persist for
 * the browser session; dragging never interrupts the call, the waveform or
 * the timers because they are driven by props/state above this component.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { Mic, MicOff, PhoneOff, Volume1, Volume2 } from "lucide-react";
import { VoiceWaveform } from "./VoiceWaveform";

const MIN_W = 260;
const MIN_H = 180;
const MAX_W_RATIO = 0.9;
const MAX_H_RATIO = 0.8;

interface PopupRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const STORE_KEY = "oxpecker_voice_popup_rect";

function loadRect(): PopupRect {
  try {
    const raw = sessionStorage.getItem(STORE_KEY);
    if (raw) {
      const r = JSON.parse(raw) as PopupRect;
      if (r && r.w >= MIN_W && r.h >= MIN_H) return r;
    }
  } catch {}
  // Default: bottom-right with a comfortable margin.
  const w = 260;
  const h = 150;
  return {
    x: Math.max(12, window.innerWidth - w - 24),
    y: Math.max(12, window.innerHeight - h - 24),
    w,
    h,
  };
}

function clampRect(r: PopupRect): PopupRect {
  const maxW = Math.round(window.innerWidth * MAX_W_RATIO);
  const maxH = Math.round(window.innerHeight * MAX_H_RATIO);
  const w = Math.max(MIN_W, Math.min(r.w, maxW));
  const h = Math.max(MIN_H, Math.min(r.h, maxH));
  return {
    w,
    h,
    x: Math.max(8, Math.min(r.x, window.innerWidth - w - 8)),
    y: Math.max(8, Math.min(r.y, window.innerHeight - h - 8)),
  };
}

export function VoicePopup({
  level,
  waveActive,
  waveColor,
  mmss,
  warned,
  muted,
  loud,
  onToggleMute,
  onToggleSpeaker,
  onEnd,
}: {
  level: number;
  waveActive: boolean;
  waveColor: string;
  mmss: string;
  warned: boolean;
  muted: boolean;
  loud: boolean;
  onToggleMute: () => void;
  onToggleSpeaker: () => void;
  onEnd: () => void;
}) {
  const [rect, setRect] = useState<PopupRect | null>(null);
  const dragRef = useRef<{
    mode: "move" | "resize";
    startX: number;
    startY: number;
    rect: PopupRect;
  } | null>(null);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    setRect(clampRect(loadRect()));
  }, []);

  const persist = useCallback((r: PopupRect) => {
    try {
      sessionStorage.setItem(STORE_KEY, JSON.stringify(r));
    } catch {}
  }, []);

  const onPointerDown = useCallback(
    (mode: "move" | "resize") => (e: React.PointerEvent) => {
      if (!rect) return;
      (e.target as HTMLElement).setPointerCapture(e.pointerId);
      dragRef.current = { mode, startX: e.clientX, startY: e.clientY, rect };
      setDragging(true);
    },
    [rect]
  );

  const onPointerMove = useCallback(
    (e: React.PointerEvent) => {
      const d = dragRef.current;
      if (!d || !rect) return;
      const dx = e.clientX - d.startX;
      const dy = e.clientY - d.startY;
      const next =
        d.mode === "move"
          ? { ...d.rect, x: d.rect.x + dx, y: d.rect.y + dy }
          : { ...d.rect, w: d.rect.w + dx, h: d.rect.h + dy };
      setRect(clampRect(next));
    },
    [rect]
  );

  const onPointerUp = useCallback(() => {
    if (dragRef.current && rect) persist(rect);
    dragRef.current = null;
    setDragging(false);
  }, [rect, persist]);

  // Keep the popup inside the viewport when the window resizes.
  useEffect(() => {
    const onResize = () => setRect((r) => (r ? clampRect(r) : r));
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  if (!rect) return null;

  return (
    <div
      role="region"
      aria-label="ভয়েস কল পপআপ"
      className={`fixed z-[120] select-none rounded-[26px] border border-white/40 shadow-2xl backdrop-blur-xl ${
        dragging ? "cursor-grabbing" : "cursor-grab"
      }`}
      style={{
        left: rect.x,
        top: rect.y,
        width: rect.w,
        height: rect.h,
        background: "rgba(255,255,255,0.76)",
        WebkitBackdropFilter: "blur(18px)",
        backdropFilter: "blur(18px)",
        boxShadow: "0 10px 28px rgba(15,23,42,0.16)",
      }}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    >
      <div
        aria-label="Move call window"
        role="presentation"
        className="absolute inset-x-0 top-0 z-10 h-6 cursor-grab rounded-t-[25px]"
        style={{ touchAction: "none" }}
        onPointerDown={onPointerDown("move")}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      />
      {/* Popup timer (same shared clock as the page header) — centre top */}
      <div className="flex h-full w-full flex-col items-center justify-center gap-2.5 px-3 pt-5 max-[768px]:hidden">
        <p
          className={`text-[26px] font-black leading-none tabular-nums ${
            warned ? "text-red-500" : "text-slate-800"
          }`}
          aria-label="কত সময় ধরে কল চলছে"
        >
          {mmss}
        </p>

        <VoiceWaveform level={level} active={waveActive} color={waveColor} />

        {/* Call icons only — no text in the popup */}
        <div
          className="flex items-center gap-4"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={onToggleMute}
            aria-label={muted ? "আনমিউট" : "মিউট"}
            className={`flex h-11 w-11 items-center justify-center rounded-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-700 ${
              muted ? "bg-slate-800 text-white" : "bg-white/80 text-slate-700 hover:bg-white"
            }`}
          >
            {muted ? <MicOff size={19} /> : <Mic size={19} />}
          </button>
          <button
            type="button"
            onClick={onToggleSpeaker}
            aria-label={loud ? "স্পিকার" : "ইয়ারপিস"}
            className="flex h-11 w-11 items-center justify-center rounded-full bg-white/80 text-slate-700 hover:bg-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-700"
          >
            {loud ? <Volume2 size={19} /> : <Volume1 size={19} />}
          </button>
          <button
            type="button"
            onClick={onEnd}
            aria-label="কল শেষ করুন"
            className="flex h-12 w-12 items-center justify-center rounded-full bg-red-600 text-white hover:bg-red-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-800"
          >
            <PhoneOff size={21} />
          </button>
        </div>
      </div>

      {/* Resize handle (bottom-right corner) */}
      <div
        role="separator"
        aria-label="পপআপের আকার বদলান"
        onPointerDown={onPointerDown("resize")}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        className="absolute bottom-1.5 right-1.5 z-20 h-6 w-6 cursor-nwse-resize rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-700"
        style={{ touchAction: "none" }}
      >
        <svg viewBox="0 0 20 20" className="h-full w-full text-slate-500">
          <path d="M19 7 7 19M19 13l-6 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" fill="none" />
        </svg>
      </div>
    </div>
  );
}
