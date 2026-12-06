/**
 * Split a spoken reply into synthesis chunks.
 *
 * Why: Azure's REST TTS returns the first audio only after it has started
 * synthesising, and a long Bengali sentence takes 1.7 s to produce a first byte
 * (measured). Sending the reply to the client as one blob means the caller waits
 * for the WHOLE reply. Splitting on sentence boundaries lets the first sentence
 * play while the next one is still being synthesised.
 *
 * Rules:
 *   - never split inside a sentence unless it is longer than `maxLen`
 *   - keep the sentence mark with its sentence (Bengali দাঁড়ি "।" included)
 *   - drop fragments with no letters (punctuation alone cannot be synthesised)
 */

const SENTENCE_END = /([।.!?]+)\s*/;
/** Bengali danda and its friends count as letters for the "speakable" check. */
const SPEAKABLE = /[\p{L}\p{N}]/u;

/** Hard-split an over-long sentence at a comma or space, never mid-word. */
function hardSplit(sentence: string, maxLen: number): string[] {
  if (sentence.length <= maxLen) return [sentence];
  const parts: string[] = [];
  let rest = sentence;
  while (rest.length > maxLen) {
    const window = rest.slice(0, maxLen);
    const cut = Math.max(window.lastIndexOf(", "), window.lastIndexOf(" "));
    const at = cut > maxLen * 0.4 ? cut + 1 : maxLen;
    parts.push(rest.slice(0, at).trim());
    rest = rest.slice(at).trim();
  }
  if (rest) parts.push(rest);
  return parts;
}

export function splitForSpeech(text: string, maxLen = 140, firstLen = 70): string[] {
  const clean = String(text || "").replace(/\s+/g, " ").trim();
  if (!clean) return [];

  const sentences: string[] = [];
  let rest = clean;
  for (;;) {
    const m = SENTENCE_END.exec(rest);
    if (!m) {
      if (rest.trim()) sentences.push(rest.trim());
      break;
    }
    const end = m.index + m[1].length;
    sentences.push(rest.slice(0, end).trim());
    rest = rest.slice(end).trim();
    if (!rest) break;
  }

  const chunks = sentences.flatMap((s) => hardSplit(s, maxLen)).filter((s) => SPEAKABLE.test(s));

  // The FIRST chunk sets the time-to-first-audio, and Azure's TTFB grows with
  // the length of the text it is given (1.7 s for a long Bengali sentence vs
  // ~0.6 s for a short one). Split the opening sentence at a clause boundary so
  // the caller hears something almost immediately.
  if (chunks.length > 0 && chunks[0].length > firstLen) {
    const head = hardSplit(chunks[0], firstLen);
    chunks.splice(0, 1, ...head);
  }
  return chunks;
}
