#!/usr/bin/env python3
"""
Original call-cue synthesis for Oxpecker AI.

Generates two short, fully original audio cues — no third-party recordings,
no sampled material, no copied assets:

  oxpecker-call-join.mp3   F4 -> A4 -> C5  (rising, "ready")
  oxpecker-call-leave.mp3  C5 -> A4 -> F4  (falling, "ended")

They are a mirrored pair built on one motif in F major, so entering and
leaving feel like the same instrument. The timbre is a soft struck tone
(harmonic partials with faster-decaying upper partials, i.e. a celesta /
marimba character) rather than a square-wave beep: no harsh odd harmonics,
no flat sustained envelope, no clipped peaks.

Design constraints:
  - peak normalised to ~-9.5 dBFS, generous headroom, never clips
  - smooth 8 ms attack, exponential decay, guaranteed fade to digital silence
  - one-pole low-pass at 6.5 kHz so nothing sounds shrill on phone speakers
  - light Schroeder reverb for depth; stereo spread from note panning

Usage:
  python scripts/generate-call-sounds.py
  (then encode with ffmpeg, see encode step at the bottom of main())
"""

from __future__ import annotations

import math
import os
import struct
import subprocess
import sys

SR = 44_100
TWO_PI = 2.0 * math.pi

# ---------------------------------------------------------------- motif ----
F4 = 349.23
A4 = 440.00
C5 = 523.25
F3 = 174.61
C4 = 261.63

JOIN_NOTES = [(0.000, F4, 0.86, -0.30), (0.105, A4, 0.93, 0.00), (0.210, C5, 1.00, 0.30)]
LEAVE_NOTES = [(0.000, C5, 1.00, 0.26), (0.135, A4, 0.94, 0.00), (0.275, F4, 0.86, -0.26)]


def bell(freq: float, dur: float, tau: float, gain: float) -> list[float]:
    """One soft struck tone: harmonic partials, upper ones decaying faster."""
    n = int(dur * SR)
    partials = ((1.0, 1.00), (2.0, 0.18), (3.0, 0.055), (4.0, 0.022))
    out = [0.0] * n
    for k, (ratio, amp) in enumerate(partials):
        f = freq * ratio
        if f >= SR / 2:
            continue
        ptau = tau / (1.0 + 0.62 * k)
        w = TWO_PI * f / SR
        for i in range(n):
            t = i / SR
            out[i] += amp * math.sin(w * i) * math.exp(-t / ptau)
    # 8 ms raised-cosine attack: no click at onset.
    atk = int(0.008 * SR)
    for i in range(min(atk, n)):
        out[i] *= 0.5 - 0.5 * math.cos(math.pi * i / atk)
    return [v * gain for v in out]


def pad(freqs: tuple[float, ...], dur: float, gain: float) -> list[float]:
    """Soft sustained sine bed under the struck notes — warmth, not a melody."""
    n = int(dur * SR)
    atk = int(0.13 * SR)
    rel = int(0.30 * SR)
    out = [0.0] * n
    for f in freqs:
        w = TWO_PI * f / SR
        for i in range(n):
            t = i / SR
            env = 1.0
            if i < atk:
                env = 0.5 - 0.5 * math.cos(math.pi * i / atk)
            if i > n - rel:
                env *= 0.5 + 0.5 * math.cos(math.pi * (i - (n - rel)) / rel)
            env *= math.exp(-t / 0.62)
            out[i] += math.sin(w * i) * env
    return [v * gain / len(freqs) for v in out]


def pan(x: float, p: float) -> tuple[float, float]:
    """Constant-power pan, p in [-1, 1]."""
    a = (p + 1.0) * 0.25 * math.pi
    return x * math.cos(a), x * math.sin(a)


def mix_notes(notes, dur, tau, pad_freqs, pad_gain):
    n = int(dur * SR)
    left = [0.0] * n
    right = [0.0] * n
    for start, freq, gain, p in notes:
        tone = bell(freq, dur - start, tau, gain)
        off = int(start * SR)
        for i, v in enumerate(tone):
            j = off + i
            if j >= n:
                break
            l, r = pan(v, p)
            left[j] += l
            right[j] += r
    bed = pad(pad_freqs, dur, pad_gain)
    for i, v in enumerate(bed):
        left[i] += v * 0.5
        right[i] += v * 0.5
    return left, right


def lowpass(buf: list[float], cutoff: float) -> list[float]:
    a = math.exp(-TWO_PI * cutoff / SR)
    y = 0.0
    out = [0.0] * len(buf)
    for i, x in enumerate(buf):
        y = (1.0 - a) * x + a * y
        out[i] = y
    return out


def reverb(buf: list[float], combs, feedback: float, damping: float) -> list[float]:
    """Schroeder: parallel damped comb filters into two series all-passes."""
    n = len(buf)
    acc = [0.0] * n
    for d in combs:
        line = [0.0] * d
        lp = 0.0
        idx = 0
        for i in range(n):
            y = line[idx]
            lp = y * (1.0 - damping) + lp * damping
            line[idx] = buf[i] + lp * feedback
            idx = (idx + 1) % d
            acc[i] += y
    acc = [v / len(combs) for v in acc]
    for d, g in ((347, 0.5), (113, 0.5)):
        out = [0.0] * n
        line = [0.0] * d
        idx = 0
        for i in range(n):
            bufout = line[idx]
            out[i] = -g * acc[i] + bufout
            line[idx] = acc[i] + g * bufout
            idx = (idx + 1) % d
        acc = out
    return acc


def finish(left, right, wet=0.30):
    """Reverb, tail fade, peak normalisation. Guarantees digital silence at end."""
    rl = reverb(left, (1687, 1601, 2053, 2251), 0.79, 0.35)
    rr = reverb(right, (1723, 1637, 2089, 2287), 0.79, 0.35)
    n = len(left)
    fade = int(0.22 * SR)
    out_l = [0.0] * n
    out_r = [0.0] * n
    for i in range(n):
        g = 1.0
        if i > n - fade:
            g = 0.5 + 0.5 * math.cos(math.pi * (i - (n - fade)) / fade)
        out_l[i] = (left[i] + wet * rl[i]) * g
        out_r[i] = (right[i] + wet * rr[i]) * g
    out_l = lowpass(out_l, 6500.0)
    out_r = lowpass(out_r, 6500.0)
    peak = max(max(abs(v) for v in out_l), max(abs(v) for v in out_r), 1e-9)
    scale = 0.42 / peak  # ~-7.5 dBFS peak: subtle but audible on phone speakers
    return [v * scale for v in out_l], [v * scale for v in out_r]


def write_wav(path: str, left, right) -> None:
    n = len(left)
    frames = bytearray()
    for i in range(n):
        frames += struct.pack("<hh", int(left[i] * 32767), int(right[i] * 32767))
    with open(path, "wb") as f:
        f.write(b"RIFF")
        f.write(struct.pack("<I", 36 + len(frames)))
        f.write(b"WAVEfmt ")
        f.write(struct.pack("<IHHIIHH", 16, 1, 2, SR, SR * 4, 4, 16))
        f.write(b"data")
        f.write(struct.pack("<I", len(frames)))
        f.write(frames)


def encode(wav: str, mp3: str) -> None:
    subprocess.run(
        ["ffmpeg", "-y", "-loglevel", "error", "-i", wav,
         "-codec:a", "libmp3lame", "-b:a", "160k", "-ar", str(SR), mp3],
        check=True,
    )


def main() -> int:
    here = os.path.dirname(os.path.abspath(__file__))
    out_dir = os.path.join(here, "..", "public", "sounds")
    os.makedirs(out_dir, exist_ok=True)
    tmp_dir = os.path.join(here, "..", ".sound-tmp")
    os.makedirs(tmp_dir, exist_ok=True)

    specs = (
        ("oxpecker-call-join", JOIN_NOTES, 1.06, 0.200, (F3, C4), 0.085),
        ("oxpecker-call-leave", LEAVE_NOTES, 1.15, 0.265, (F3, C4), 0.075),
    )
    for name, notes, dur, tau, pad_freqs, pad_gain in specs:
        left, right = mix_notes(notes, dur, tau, pad_freqs, pad_gain)
        left, right = finish(left, right)
        wav = os.path.join(tmp_dir, name + ".wav")
        mp3 = os.path.join(out_dir, name + ".mp3")
        write_wav(wav, left, right)
        encode(wav, mp3)
        print(f"{name}: {dur:.2f}s -> {mp3} ({os.path.getsize(mp3)} bytes)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
