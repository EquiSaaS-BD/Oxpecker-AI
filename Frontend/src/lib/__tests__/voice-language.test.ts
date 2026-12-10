/**
 * Voice language + parsing unit tests (pure, no network, no DOM).
 *
 * These lock down the layer that decides what the caller hears and what their
 * words mean. The Bengali regression below was a live P0: a script filter whose
 * range `\u0900-\u10FF` swallowed Bengali (U+0980–U+09FF), so every Bengali
 * reply was reduced to punctuation before it was spoken.
 */
import assert from "node:assert/strict";
import {
  dominantEnglish,
  firstSentence,
  isNo,
  isStrongYes,
  isYes,
  normalizeDigits,
  pickIndex,
  sanitizeSpokenReply,
  wantsEndCall,
  wantsRepeat,
  detectDirectoryQuestion,
  scriptMatchesLang,
  looksBanglish,
} from "../voice/conversation";
import { buildGreeting, cleanFirstName } from "../voice/greeting";
import { pickTranscript, splitSentences, withNaturalPauses } from "../voice/azure-speech";
import { detectDialect, dialectPrompt, regionFromPlace } from "../voice/dialect";
import { splitForSpeech } from "../voice/speech-chunks";

function run() {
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

  // --- sanitizer ------------------------------------------------------------
  test("sanitize: Bengali survives intact (regression: script range ate it)", () => {
    const src = "আমার মাথা ব্যথা করছে, তিন দিন ধরে। আপনি কি কাছের ডাক্তার চান?";
    const out = sanitizeSpokenReply(src);
    assert.ok(/[\u0980-\u09FF]/.test(out), `Bengali was stripped: ${JSON.stringify(out)}`);
    assert.ok(out.includes("মাথা ব্যথা"));
    assert.ok(out.length > 30);
  });

  test("sanitize: Bengali danda is kept as a sentence pause", () => {
    const out = sanitizeSpokenReply("বুঝতে পারছি। আপনার মাথাব্যথা কতদিন ধরে?");
    assert.ok(out.includes("।"), `danda lost: ${JSON.stringify(out)}`);
    assert.equal(out, "বুঝতে পারছি। আপনার মাথাব্যথা কতদিন ধরে?");
  });

  test("sanitize: Devanagari is removed but the rest of the line stays", () => {
    const out = sanitizeSpokenReply("আপনার रिपोर्ट ঠিক আছে।");
    assert.ok(!/[\u0900-\u0963\u0970-\u097F]/.test(out), `Devanagari left: ${out}`);
    assert.ok(out.includes("আপনার") && out.includes("ঠিক আছে"));
  });

  test("sanitize: English is untouched", () => {
    const src = "I understand. How long have you had this headache?";
    assert.equal(sanitizeSpokenReply(src), src);
  });

  test("sanitize: markdown, emoji and bullets are removed", () => {
    const out = sanitizeSpokenReply("**Bold** and 😀 emoji\n- bullet one");
    assert.ok(!out.includes("**") && !out.includes("😀") && !out.includes("- "), out);
    assert.ok(out.includes("Bold"));
  });

  test("sanitize: never returns silence when the input had words", () => {
    // A hypothetical over-broad filter must not empty the line.
    const out = sanitizeSpokenReply("রোগী ভালো আছেন");
    assert.ok(/[\p{L}]/u.test(out), `empty result: ${JSON.stringify(out)}`);
  });

  // --- choice parsing -------------------------------------------------------
  test("pickIndex: natural Bengali ordinals with suffixes", () => {
    assert.equal(pickIndex("প্রথমটা"), 0);
    assert.equal(pickIndex("দ্বিতীয়টা"), 1);
    assert.equal(pickIndex("তৃতীয় জন"), 2);
    assert.equal(pickIndex("দুই নম্বর"), 1);
  });

  test("pickIndex: English ordinals and digits", () => {
    assert.equal(pickIndex("first"), 0);
    assert.equal(pickIndex("2nd"), 1);
    assert.equal(pickIndex("তিন"), 2);
  });

  test("pickIndex: does not hijack a symptom sentence", () => {
    assert.equal(pickIndex("onek din dhore matha betha"), null);
    assert.equal(pickIndex("আমার তিন দিন ধরে জ্বর"), null);
    assert.equal(pickIndex("2 days of fever"), null);
  });

  // --- yes / no -------------------------------------------------------------
  test("isStrongYes: a grunt is not a booking confirmation", () => {
    assert.equal(isYes("হুম"), true, "'হুম' is a general yes");
    assert.equal(isStrongYes("হুম"), false, "but it must not book an appointment");
    assert.equal(isStrongYes("আচ্ছা"), false);
    assert.equal(isStrongYes("ok"), false);
  });

  test("isStrongYes: explicit confirmations pass", () => {
    assert.equal(isStrongYes("হ্যাঁ"), true);
    assert.equal(isStrongYes("হ্যাঁ, বুক করে দিন"), true);
    assert.equal(isStrongYes("জি করুন"), true);
    assert.equal(isStrongYes("yes please"), true);
  });

  test("isNo: refusals", () => {
    assert.equal(isNo("না"), true);
    assert.equal(isNo("no thanks"), true);
    assert.equal(isNo("হ্যাঁ"), false);
  });

  // --- intent ---------------------------------------------------------------
  test("wantsEndCall: 'thanks' inside a symptom sentence does not hang up", () => {
    assert.equal(wantsEndCall("ধন্যবাদ, আমার মাথা ব্যথা করছে"), false);
    assert.equal(wantsEndCall("ধন্যবাদ"), true);
    assert.equal(wantsEndCall("কল শেষ করুন"), true);
  });

  test("wantsRepeat: asks to hear it again", () => {
    assert.equal(wantsRepeat("আবার বলুন"), true);
    assert.equal(wantsRepeat("say that again"), true);
  });

  test("detectDirectoryQuestion: fee / place / time / qualification", () => {
    assert.equal(detectDirectoryQuestion("কত টাকা লাগবে?"), "fee");
    assert.equal(detectDirectoryQuestion("কোথায়?"), "place");
    assert.equal(detectDirectoryQuestion("কখন দেখা করতে হবে?"), "when");
    assert.equal(detectDirectoryQuestion("আমার মাথা ব্যথা"), null);
  });

  // --- language -------------------------------------------------------------
  test("dominantEnglish: Banglish counts as English script", () => {
    assert.equal(dominantEnglish("Amar appointment book korte hobe"), true);
    assert.equal(dominantEnglish("আমার অ্যাপয়েন্টমেন্ট বুক করতে হবে"), false);
  });

  test("looksBanglish: romanised Bengali is not English", () => {
    assert.equal(looksBanglish("Amar matha betha korche, ki korbo?"), true);
    assert.equal(looksBanglish("amar appointment book korte hobe"), true);
    assert.equal(looksBanglish("doctor kokhon available?"), false);
    assert.equal(looksBanglish("I have had a headache since last night"), false);
    assert.equal(looksBanglish("I need a doctor"), false);
  });

  test("normalizeDigits: Bengali digits", () => {
    assert.equal(normalizeDigits("০১২৩৪৫৬৭৮৯"), "0123456789");
  });

  test("firstSentence: keeps one sentence", () => {
    assert.equal(firstSentence("বুঝলাম। এখন কী করব?"), "বুঝলাম।");
  });

  // --- STT language routing (values measured against the live resource) -----
  test("pickTranscript: English speech is not mistaken for Bengali gibberish", () => {
    // Measured: bn-BD returns Bengali-script phonetic gibberish at 0.65,
    // en-US returns the real sentence at 0.94.
    const r = pickTranscript(
      { text: "ই হ্যাভ হ্যাড এ হেডেক ফর ত্রি ডেস।", confidence: 0.654 },
      { text: "I have had a headache for three days.", confidence: 0.937 }
    );
    assert.equal(r.lang, "en");
    assert.equal(r.text, "I have had a headache for three days.");
  });

  test("pickTranscript: Bengali speech stays Bengali", () => {
    const r = pickTranscript(
      { text: "আমার তিন দিন ধরে মাথা ব্যথা করছে।", confidence: 0.804 },
      { text: "Amartine dim thore Mata beta korce.", confidence: 0.089 }
    );
    assert.equal(r.lang, "bn");
    assert.ok(r.text.startsWith("আমার"));
  });

  test("pickTranscript: a near-tie keeps Bengali when it is Bengali script", () => {
    const r = pickTranscript({ text: "আমি ঢাকায় থাকি", confidence: 0.60 }, { text: "Ami Dhakay thaki", confidence: 0.61 });
    assert.equal(r.lang, "bn");
  });

  test("pickTranscript: English-only result wins when Bengali is empty", () => {
    const r = pickTranscript({ text: "", confidence: 0 }, { text: "Hello", confidence: 0.4 });
    assert.equal(r.lang, "en");
    assert.equal(r.text, "Hello");
  });

  test("pickTranscript: nothing recognised stays empty (never invents)", () => {
    const r = pickTranscript({ text: "", confidence: 0 }, { text: "", confidence: 0 });
    assert.equal(r.text, "");
  });

  // --- speech chunking (streaming TTS) ---------------------------------------
  test("splitForSpeech: Bengali sentences split on the danda", () => {
    const parts = splitForSpeech("বুঝেছি। আপনার মাথা ব্যথা কতদিন ধরে? তিন দিন।");
    assert.deepEqual(parts, ["বুঝেছি।", "আপনার মাথা ব্যথা কতদিন ধরে?", "তিন দিন।"]);
  });

  test("splitForSpeech: keeps a long sentence whole when it fits", () => {
    const one = "আপনার জন্য তিনজন ডাক্তার পেয়েছি, প্রত্যেকের ফি পাঁচশো টাকা।";
    assert.equal(splitForSpeech(one).length, 1);
  });

  test("splitForSpeech: hard-splits an over-long sentence without breaking words", () => {
    const long = "ক".repeat(400);
    const parts = splitForSpeech(long, 100);
    assert.ok(parts.length >= 4, `got ${parts.length}`);
    assert.equal(parts.join("").replace(/\s/g, "").length, 400);
    assert.ok(parts.every((p) => p.length <= 110), parts.map((p) => p.length).join(","));
  });

  test("splitForSpeech: punctuation-only fragments are dropped", () => {
    assert.deepEqual(splitForSpeech("।। ?"), []);
    assert.deepEqual(splitForSpeech(""), []);
  });

  test("splitForSpeech: the first chunk is shortened so audio starts fast", () => {
    const long =
      "বুঝেছি — তিন দিন ধরে মাথার ডান পাশে ব্যথা হচ্ছে, আর বমি বা জ্বর নেই, তাই এখন বিশ্রাম ও পানি বেশি দরকার।";
    const parts = splitForSpeech(long);
    assert.ok(parts[0].length <= 75, `first chunk was ${parts[0].length} chars`);
    assert.ok(parts.length >= 2);
    assert.equal(parts.join(" ").replace(/\s+/g, " ").trim(), long.replace(/\s+/g, " ").trim());
  });

  test("splitForSpeech: English sentences", () => {
    assert.deepEqual(splitForSpeech("I understand. How long has it been?"), [
      "I understand.",
      "How long has it been?",
    ]);
  });

  // --- greeting -------------------------------------------------------------
  test("greeting: first-time caller hears the safety framing", () => {
    const g = buildGreeting({
      patientName: null,
      serverSessionsBefore: 0,
      clientSeenBefore: false,
      sincePreviousMs: null,
      previousLang: "bn",
      carryOverSummary: null,
      previousSpeciality: null,
      previousBooked: false,
      reopenWindowMs: 600_000,
    });
    assert.equal(g.kind, "first");
    assert.ok(g.text.includes("ডাক্তার নয়"), g.text);
  });

  test("greeting: a recent unfinished problem is offered for continuation", () => {
    const g = buildGreeting({
      patientName: "রহিম",
      serverSessionsBefore: 2,
      clientSeenBefore: true,
      sincePreviousMs: 30_000,
      previousLang: "bn",
      carryOverSummary: "তিন দিন ধরে মাথা ব্যথা",
      previousSpeciality: "Neurology",
      previousBooked: false,
      reopenWindowMs: 600_000,
    });
    assert.equal(g.kind, "continue");
    assert.equal(g.carriesOver, true);
    assert.ok(g.text.includes("মাথা ব্যথা"));
  });

  test("greeting: re-opened immediately does not repeat a full welcome", () => {
    const g = buildGreeting({
      patientName: "রহিম",
      serverSessionsBefore: 3,
      clientSeenBefore: true,
      sincePreviousMs: 5_000,
      previousLang: "bn",
      carryOverSummary: null,
      previousSpeciality: null,
      previousBooked: false,
      reopenWindowMs: 600_000,
    });
    assert.equal(g.kind, "reopened");
    assert.ok(g.text.length < 40, g.text);
  });

  test("scriptMatchesLang: a summary is only quoted in its own script", () => {
    assert.equal(scriptMatchesLang("তিন দিন ধরে মাথা ব্যথা", "bn"), true);
    assert.equal(scriptMatchesLang("Headache for three days", "bn"), false);
    assert.equal(scriptMatchesLang("Headache for three days", "en"), true);
    assert.equal(scriptMatchesLang("তিন দিন ধরে মাথা ব্যথা", "en"), false);
  });

  test("greeting: a mismatched-script summary is not spliced into the line", () => {
    const g = buildGreeting({
      patientName: null,
      serverSessionsBefore: 2,
      clientSeenBefore: true,
      sincePreviousMs: 30_000,
      previousLang: "bn",
      carryOverSummary: "Headache started last night",
      previousSpeciality: null,
      previousBooked: false,
      reopenWindowMs: 600_000,
    });
    assert.equal(g.carriesOver, false);
    assert.ok(!/Headache/.test(g.text), `mixed-script greeting: ${g.text}`);
    assert.ok(/[\u0980-\u09FF]/.test(g.text));
  });

  test("greeting: a junk display name is not spoken", () => {
    assert.equal(cleanFirstName("  "), null);
    assert.equal(cleanFirstName("https://evil.example"), null);
    assert.equal(cleanFirstName("রহিম"), "রহিম");
  });

  // --- natural phrasing (SSML) ---------------------------------------------
  test("sentences: Bengali danda splits into separate sentences", () => {
    const parts = splitSentences("বুঝতে পারছি। আপনার মাথাব্যথা কতদিন ধরে?");
    assert.deepEqual(parts, ["বুঝতে পারছি।", "আপনার মাথাব্যথা কতদিন ধরে?"]);
  });

  test("sentences: 'Dr. Rahman' is not split at the abbreviation", () => {
    const parts = splitSentences("You should see Dr. Rahman tomorrow. He is in Dhanmondi.");
    assert.equal(parts.length, 2, JSON.stringify(parts));
    assert.ok(parts[0].includes("Dr. Rahman"));
  });

  test("pauses: a break is placed between sentences, never inside a word", () => {
    const ssml = withNaturalPauses("বুঝতে পারছি। আপনার মাথাব্যথা কতদিন ধরে?");
    assert.ok(ssml.includes('<break time="180ms"/>'), ssml);
    assert.ok(ssml.indexOf("বুঝতে পারছি।") < ssml.indexOf("<break"));
    assert.ok(!/।\s*<break[^>]*\/>\s*$/.test(ssml), `trailing break: ${ssml}`);
  });

  test("pauses: a single short sentence gets no break at all", () => {
    const ssml = withNaturalPauses("একটু দেখছি।");
    assert.equal(ssml.includes("<break"), false, ssml);
  });

  test("pauses: a long clause gets a light pause after its comma", () => {
    const long =
      "আপনার তিন দিন ধরে জ্বর আছে, আর সাথে মাথাব্যথা আর গা ব্যথাও আছে, তাই আজই একজন ডাক্তার দেখানো দরকার।";
    const ssml = withNaturalPauses(long);
    assert.ok(ssml.includes('<break time="90ms"/>'), ssml);
  });

  test("pauses: XML metacharacters are escaped before any break is added", () => {
    const ssml = withNaturalPauses("Take 2 < 3 & rest. Then call us.");
    assert.ok(!/<(?!break)/.test(ssml), `raw tag left: ${ssml}`);
    assert.ok(ssml.includes("&lt;") && ssml.includes("&amp;"), ssml);
  });

  // --- dialect --------------------------------------------------------------
  test("dialect: a Sylheti sentence is detected from its own words", () => {
    assert.equal(detectDialect("আফনে কিতা করতাছেন, আমার টেহা নাই"), "sylhet");
  });

  test("dialect: a Chattogram sentence is detected", () => {
    assert.equal(detectDialect("আঁই ভালা নাই, ডাক্তার দেখনের ট্যাঁকা নাই"), "chattogram");
  });

  test("dialect: the Barishal '-মু' future is detected", () => {
    assert.equal(detectDialect("আইজ ডাক্তারের কাছে যাইমু"), "barishal");
  });

  test("dialect: Rangpur 'কন' is detected", () => {
    assert.equal(detectDialect("মুই কন করমু, হামার গা ব্যথা"), "rangpur");
  });

  test("dialect: Rajshahi 'হামি' is detected", () => {
    assert.equal(detectDialect("হামি ডাক্তার দেখতে চাই"), "rajshahi");
  });

  test("dialect: standard Bangla is NOT given a region", () => {
    assert.equal(detectDialect("আমার তিন দিন ধরে মাথা ব্যথা করছে"), null);
    assert.equal(detectDialect("আমি একজন ডাক্তার দেখতে চাই"), null);
  });

  test("dialect: one ambiguous word is not enough", () => {
    assert.equal(detectDialect("আজ আমার ভালো লাগছে না"), null);
  });

  test("dialect: a word inside another word does not trigger (হন in সহন)", () => {
    // "সহন" contains "হন"; whole-token matching must ignore it.
    assert.equal(detectDialect("এটা সহন করা যাচ্ছে না"), null);
  });

  test("dialect: a named area pins the region, including place-only ones", () => {
    assert.equal(regionFromPlace("নোয়াখালী, চৌমুহনী"), "noakhali");
    assert.equal(regionFromPlace("সিলেট সদর"), "sylhet");
    assert.equal(regionFromPlace("Mymensingh"), "mymensingh");
    assert.equal(regionFromPlace("ঢাকা, মিরপুর"), null);
  });

  test("dialect: the prompt block names the region and forbids mocking", () => {
    const block = dialectPrompt("sylhet");
    assert.ok(block.includes("সিলেটি"), block);
    assert.ok(/Never mock/.test(block), block);
    assert.equal(dialectPrompt(null), "");
  });

  test("dashes: no em/en dash ever survives into spoken text", () => {
    const out = sanitizeSpokenReply("ডাক্তার পাওয়া গেছে — ফি ৫০০ টাকা, সময় ৫–৬ টা");
    assert.ok(!/[—–]/.test(out), `a dash survived: ${out}`);
    assert.ok(out.includes(","), `a clause dash should become a comma: ${out}`);
  });

  test("dashes: an English clause dash becomes a comma, not a pause", () => {
    const out = sanitizeSpokenReply("I found a doctor — the fee is 500 taka");
    assert.ok(!/[—–]/.test(out), out);
    assert.ok(out.includes(", the fee"), out);
  });

  console.log(`\nVoice language tests: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

run();
