/**
 * Emergency detector tests — the highest-stakes logic in the voice assistant.
 *
 * A missed red flag can cost a life; a false alarm destroys trust. Both
 * directions are tested, in Bengali, English and Banglish (romanised), because
 * callers switch between them mid-sentence.
 */
import assert from "node:assert/strict";
import { detectEmergency } from "../ai/emergency-detector";

let passed = 0;
let failed = 0;
function test(name: string, fn: () => void) {
  try {
    fn();
    passed++;
    console.log(`✅ PASS: ${name}`);
  } catch (err: any) {
    failed++;
    console.error(`❌ FAIL: ${name} -> ${err?.message || err}`);
  }
}

const expectEmergency = (text: string, condition: string) => () => {
  const r = detectEmergency(text);
  assert.ok(r, `expected an emergency for: ${text}`);
  assert.equal(r!.condition, condition, `got "${r!.condition}" for: ${text}`);
};
const expectNone = (text: string) => () => {
  const r = detectEmergency(text);
  assert.equal(r, null, `expected NO emergency for: ${text} (got ${r?.condition})`);
};

const CHEST = "Suspected Heart Attack / Chest Pain";
const BREATH = "Breathing Difficulty / Choking";
const BLEED = "Severe Bleeding";
const LOC = "Loss of Consciousness";

// --- Bengali -----------------------------------------------------------------
test("bn: 'বুকে খুব ব্যথা' (intensifier between words)", expectEmergency("আমার বুকে খুব ব্যথা হচ্ছে", CHEST));
test("bn: plain 'বুকে ব্যথা'", expectEmergency("বুকে ব্যথা", CHEST));
test("bn: variant spelling 'ব্যাথা'", expectEmergency("আমার বুকে ব্যাথা করছে", CHEST));
test("bn: 'শ্বাস নিতে কষ্ট'", expectEmergency("আমার শ্বাস নিতে কষ্ট হচ্ছে", BREATH));
test("bn: 'রক্ত বন্ধ হচ্ছে না'", expectEmergency("আমার রক্ত বন্ধ হচ্ছে না", BLEED));
test("bn: 'অজ্ঞান হয়ে গেছে'", expectEmergency("আমার বাবা অজ্ঞান হয়ে গেছে", LOC));

// --- English -----------------------------------------------------------------
test("en: 'severe chest pain'", expectEmergency("I have severe chest pain", CHEST));
test("en: \"can't breathe\"", expectEmergency("I can't breathe properly", BREATH));

// --- Banglish ----------------------------------------------------------------
test("banglish: 'amar buke betha'", expectEmergency("amar buke betha korche onek", CHEST));
test("banglish: 'shash nite kosto'", expectEmergency("amar shash nite kosto hocche", BREATH));
test("banglish: 'onek rokto jacche'", expectEmergency("onek rokto jacche, bondh korte parchi na", BLEED));
test("banglish: 'gyan hariye feleche'", expectEmergency("amar baba gyan hariye feleche", LOC));

// --- Negation: must NOT fire ------------------------------------------------
test("negation bn: 'বুকে ব্যথা নেই'", expectNone("আমার বুকে ব্যথা নেই, শুধু কাশি আছে"));
test("negation en: 'no chest pain'", expectNone("I have no chest pain"));
test("not an emergency: ordinary headache", expectNone("আমার মাথা ব্যথা করছে"));
test("not an emergency: stomach ache", expectNone("আমার পেটে ব্যথা করছে"));
test("not an emergency: mild cold", expectNone("I have a mild cold and a runny nose"));
test("not an emergency: booking request", expectNone("Amar appointment book korte hobe"));

// --- Mixed: negation then a real red flag still fires ------------------------
test(
  "mixed: 'বুকে ব্যথা নেই কিন্তু শ্বাস নিতে কষ্ট' still escalates",
  expectEmergency("বুকে ব্যথা নেই কিন্তু শ্বাস নিতে কষ্ট হচ্ছে", BREATH)
);

console.log(`\nEmergency detector tests: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
