/**
 * End-of-call proof: the 150 s warning (here scaled to 20 s), the clean end at
 * the limit (45 s), the ended panel, and "আবার কল করুন" starting a brand-new
 * session with the timer back at 00:00 and an empty transcript.
 *
 * The dev server is started with VOICE_MAX_SESSION_SECONDS=45 and
 * VOICE_WARN_SECONDS=20 so this runs in under two minutes; the code path is
 * identical to the production 150/180 pair.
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
  id: `proof-end-${Date.now()}`,
  email: `proof-end-${Date.now()}@test.local`,
  name: "End Proof",
  role: "patient",
});

const browser = await chromium.launch({
  executablePath: "C:/Users/Rafin/AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe",
  args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required"],
});
const ctx = await browser.newContext({ viewport: { width: 360, height: 780 }, deviceScaleFactor: 2, permissions: ["microphone"] });
await ctx.addCookies([{ name: SESSION_COOKIE_NAME, value: token, domain: "localhost", path: "/", httpOnly: true }]);
const page = await ctx.newPage();
page.on("console", (m) => {
  const t = m.text();
  if (t.includes("Oxpecker Voice")) console.log("   browser:", t.slice(0, 110));
});

const timer = () =>
  page.evaluate(() => {
    const els = Array.from(document.querySelectorAll('[aria-label="কত সময় ধরে কল চলছে"]'));
    return els.map((e) => (e.textContent || "").trim());
  });

await page.goto(`${BASE}/chat`, { waitUntil: "domcontentloaded", timeout: 180_000 });
await page.waitForTimeout(2500);
await page.getByRole("button", { name: "কল করুন" }).click({ timeout: 60_000 });

console.log("→ waiting for the warning threshold (20 s)…");
await page.waitForTimeout(23_000);
const warnedText = await page.locator("text=সময় প্রায় শেষ").count();
const t1 = await timer();
console.log(`   at ~23 s: timers=${JSON.stringify(t1)}  warning visible=${warnedText > 0}`);
await page.screenshot({ path: `${OUT}/end-1-warning.png` });

console.log("→ waiting for the hard limit (45 s), then for the closing line to finish…");
await page.waitForTimeout(26_000);
// The call ends only after the spoken closing line has played out, so poll.
let endedVisible = 0;
for (let i = 0; i < 15 && endedVisible === 0; i++) {
  endedVisible = await page.locator("text=কলটি শেষ হয়েছে").count();
  if (endedVisible === 0) await page.waitForTimeout(2000);
}
const restart = await page.getByRole("button", { name: /আবার কল করুন/ }).count();
console.log(`   ended panel visible=${endedVisible > 0}  restart button=${restart > 0}`);
await page.screenshot({ path: `${OUT}/end-2-ended.png` });

if (restart > 0) {
  console.log("→ pressing আবার কল করুন");
  await page.getByRole("button", { name: /আবার কল করুন/ }).click();
  await page.waitForTimeout(9000);
  const t2 = await timer();
  const transcriptLines = await page.evaluate(
    () => document.querySelectorAll(".overflow-y-auto p").length
  );
  const secs = (s) => (s ? Number(s.split(":")[0]) * 60 + Number(s.split(":")[1]) : -1);
  console.log(`   new call timers=${JSON.stringify(t2)}  (expect a fresh, small count)`);
  console.log(`   transcript nodes=${transcriptLines}`);
  console.log(
    `   RESULT: ${secs(t2[0]) >= 0 && secs(t2[0]) < 20 ? "PASS — timer restarted from zero on a new session" : "FAIL"}`
  );
  await page.screenshot({ path: `${OUT}/end-3-restarted.png` });
}

await browser.close();
