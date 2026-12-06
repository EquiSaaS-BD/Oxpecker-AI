"use client";

/**
 * Live voice waveform — driven by ACTUAL audio level (mic input while
 * listening, the TTS output analyser while speaking), never a decorative loop.
 *
 * The only thing that moves without sound is the idle "breathing": a slow
 * scale on the whole group, so the screen never looks frozen while the
 * assistant thinks. It is deliberately subtle and carries no information.
 */
import { motion } from "framer-motion";

const BARS = [0.35, 0.55, 0.8, 1, 0.8, 0.55, 0.35];

export function VoiceWaveform({
  level,
  active,
  color = "bg-sky-500",
}: {
  level: number;
  active: boolean;
  color?: string;
}) {
  // Normalise: mic RMS is ~0..0.3 in speech, output analyser is scaled 0..1.
  const amount = Math.max(0, Math.min(1, level * 2.4));
  return (
    <motion.div
      className="flex items-center justify-center gap-1.5 h-10"
      aria-hidden="true"
      animate={active ? { scaleY: 1 } : { scaleY: [0.82, 1, 0.82] }}
      transition={active ? { duration: 0.15 } : { duration: 2.6, repeat: Infinity, ease: "easeInOut" }}
    >
      {BARS.map((base, i) => {
        // Per-bar phase so the shape ripples instead of pulsing as one block.
        const wobble = 0.55 + 0.45 * Math.abs(Math.sin(i * 1.7 + amount * 7));
        const h = active ? Math.max(0.12, Math.min(1, amount * base * wobble * 1.6)) : 0.16;
        return (
          <span
            key={i}
            className={`w-[5px] rounded-full transition-[height,background-color] duration-100 ease-out ${
              active ? color : "bg-slate-300"
            }`}
            style={{ height: `${Math.round(h * 100)}%` }}
          />
        );
      })}
    </motion.div>
  );
}
