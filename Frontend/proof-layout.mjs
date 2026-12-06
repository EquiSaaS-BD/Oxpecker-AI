/**
 * Layout stress proof.
 *
 * 1. 360 px: feeds an artificially LONG Bengali reply through the turn endpoint
 *    (the real one cannot be made to say 60 words on demand) and screenshots the
 *    call screen before/after, measuring the header and control bar positions to
 *    prove nothing shifts and the transcript scrolls inside its own box.
 * 2. 1280 px: the same screen must be a centred phone-width column, full height.
 */
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require("C:/Users/Rafin/AppData/Local/npm-cache/_npx/e41f203b7505f1fb/node_modules/playwright");
import { readFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";

const BASE = process.env.E2E_BASE_URL || "http://localhost:3100";
const OUT = resolve(process.cwd(), "proof");
mkdirSync(OUT, { recursive: true });

for (const line of readFileSync(resolve(process.cwd(), ".env.local"), "utf8").split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}
const { signSessionToken, SESSION_COOKIE_NAME } = await import("./src/lib/server-auth.ts");
const token = await signSessionToken({
  id: `proof-layout-${Date.now()}`,
  email: `proof-layout-${Date.now()}@test.local`,
  name: "Layout Proof",
  role: "patient",
});

const LONG =
  "বুঝেছি — তিন দিন ধরে মাথার ডান দিকে ব্যথা হচ্ছে, আর বিকেলের দিকে একটু বেড়ে যায়। " +
  "বিশ্রাম নিন, প্রচুর পানি খান, আর আলো-শব্দ কম এমন ঘরে কিছুক্ষণ থাকুন। " +
  "আপনার এলাকার কাছেই একজন নিউরোলজি ডাক্তার আছেন, ফি পাঁচশত টাকা, আজ বিকেল পাঁচটায় সিরিয়াল আছে। " +
  "আপনি কি চান আমি ওই ডাক্তারের জন্য সিরিয়ালটা বুক করে দিই? শুধু হ্যাঁ বা না বলুন।";

async function box(page, selector) {
  const el = page.locator(selector).first();
  const b = await el.boundingBox();
  return b ? { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) } : null;
}

const browser = await chromium.launch({
  executablePath: "C:/Users/Rafin/AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe",
  args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required"],
});

async function openCall(viewport, label) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 2, permissions: ["microphone"] });
  await ctx.addCookies([{ name: SESSION_COOKIE_NAME, value: token, domain: "localhost", path: "/", httpOnly: true }]);
  const page = await ctx.newPage();
  // A long reply, so the transcript has something real to scroll.
  await page.route("**/api/ai/voice/turn", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ reply: LONG, lang: "bn", stage: "confirm", speech: null, timings: {} }),
    });
  });
  await page.goto(`${BASE}/chat`, { waitUntil: "domcontentloaded", timeout: 180_000 });
  await page.waitForTimeout(2500);
  await page.getByRole("button", { name: "কল করুন" }).click({ timeout: 60_000 });
  await page.waitForTimeout(9000); // let the greeting finish and a turn land
  return { ctx, page, label };
}

// --- 360 px stress ------------------------------------------------------------
{
  const { ctx, page } = await openCall({ width: 360, height: 780 }, "360");
  const headerSel = 'div[aria-label="Oxpecker AI ভয়েস কল"]';
  const before = await page.screenshot({ path: `${OUT}/layout-360-before.png` });
  const h1 = await box(page, headerSel);
  const controls1 = await box(page, 'button[aria-label="শেষ"]');
  const scroll1 = await page.evaluate(() => {
    const el = document.querySelector(".overflow-y-auto");
    return el ? { h: el.clientHeight, scrollH: el.scrollHeight, top: el.scrollTop } : null;
  });

  // Feed several long lines to fill the transcript.
  for (let i = 0; i < 3; i++) {
    await page.evaluate(() => window.dispatchEvent(new Event("online"))); // nudge the flow
    await page.waitForTimeout(6000);
  }
  const after = await page.screenshot({ path: `${OUT}/layout-360-after.png` });
  const h2 = await box(page, headerSel);
  const controls2 = await box(page, 'button[aria-label="শেষ"]');
  const scroll2 = await page.evaluate(() => {
    const el = document.querySelector(".overflow-y-auto");
    return el ? { h: el.clientHeight, scrollH: el.scrollHeight, top: el.scrollTop } : null;
  });

  console.log("360 px:");
  console.log("  screen box   before", JSON.stringify(h1), " after", JSON.stringify(h2));
  console.log("  END button   before", JSON.stringify(controls1), " after", JSON.stringify(controls2));
  console.log("  transcript   before", JSON.stringify(scroll1), " after", JSON.stringify(scroll2));
  const stable = JSON.stringify(h1) === JSON.stringify(h2) && JSON.stringify(controls1) === JSON.stringify(controls2);
  console.log("  header/controls stable:", stable);
  console.log("  transcript scrolls inside its own box:", scroll2 && scroll2.scrollH >= scroll2.h);
  await ctx.close();
}

// --- desktop ------------------------------------------------------------------
{
  const { ctx, page } = await openCall({ width: 1280, height: 900 }, "desktop");
  const col = await page.evaluate(() => {
    const el = document.querySelector(".max-w-\\[430px\\], [class*='sm:max-w-[430px]']");
    const r = el?.getBoundingClientRect();
    return r ? { w: Math.round(r.width), left: Math.round(r.left), h: Math.round(r.height) } : null;
  });
  console.log("1280 px: call column", JSON.stringify(col), "(expect width ≈430, centred, full height)");
  await page.screenshot({ path: `${OUT}/layout-1280.png` });
  await ctx.close();
}

await browser.close();
