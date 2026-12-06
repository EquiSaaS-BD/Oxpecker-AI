/**
 * Timer + layout proof for the voice call screen.
 *
 * Opens the real /chat page in Chromium at a 360 px-wide mobile viewport,
 * presses the call button, and screenshots the call screen at 0 s, 10 s and
 * 30 s — then reads the timer text out of BOTH places it is displayed (header
 * and popup) to prove the seconds actually increment and never reset.
 *
 * Chromium is given a fake microphone so getUserMedia succeeds headlessly.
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
  id: `proof-timer-${Date.now()}`,
  email: `proof-${Date.now()}@test.local`,
  name: "Timer Proof",
  role: "patient",
});

const browser = await chromium.launch({
  // The cached Playwright build expects a newer browser revision than the one
  // installed on this machine; point it at the Chromium that is actually here.
  executablePath:
    "C:/Users/Rafin/AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe",
  args: [
    "--use-fake-ui-for-media-stream",
    "--use-fake-device-for-media-stream",
    "--autoplay-policy=no-user-gesture-required",
  ],
});
const ctx = await browser.newContext({
  viewport: { width: 360, height: 780 },
  deviceScaleFactor: 2,
  permissions: ["microphone"],
});
await ctx.addCookies([
  { name: SESSION_COOKIE_NAME, value: token, domain: "localhost", path: "/", httpOnly: true },
]);

const page = await ctx.newPage();
page.on("console", (m) => {
  const t = m.text();
  if (t.includes("Oxpecker Voice")) console.log("   browser:", t.slice(0, 120));
});

console.log("→ opening /chat");
await page.goto(`${BASE}/chat`, { waitUntil: "domcontentloaded", timeout: 180_000 });
await page.waitForTimeout(3000);

console.log("→ pressing the call button");
await page.getByRole("button", { name: "কল করুন" }).click({ timeout: 60_000 });

/** Read the timer from the header and from the popup zone separately. */
async function readTimers() {
  return page.evaluate(() => {
    const header = document.querySelector('[aria-label="কত সময় ধরে কল চলছে"]');
    const all = Array.from(document.querySelectorAll('[aria-label="কত সময় ধরে কল চলছে"]'));
    const texts = all.map((el) => (el.textContent || "").trim());
    return { count: all.length, header: texts[0] || null, popup: texts[1] || null };
  });
}

// The clock is anchored to the SERVER's session creation, not to the click, so
// the first second only appears once the session exists (on a cold dev server
// that includes compiling the route). Wait for the call to be genuinely live.
console.log("→ waiting for the session to be created (first tick)…");
let live = false;
for (let i = 0; i < 40 && !live; i++) {
  const t = await readTimers();
  live = t.header && t.header !== "00:00";
  if (!live) await page.waitForTimeout(1000);
}
console.log(`   call is live; timer started at ${JSON.stringify((await readTimers()).header)}`);

const marks = [0, 10, 30];
let prev = -1;
let ok = live;
for (const at of marks) {
  if (at > 0) await page.waitForTimeout(at === 10 ? 10_000 : 20_000);
  const t = await readTimers();
  const secs = (s) => (s ? Number(s.split(":")[0]) * 60 + Number(s.split(":")[1]) : -1);
  const h = secs(t.header);
  const p = secs(t.popup);
  const incremented = h > prev;
  prev = h;
  console.log(
    `   t≈${String(at).padStart(2)}s  header=${t.header}  popup=${t.popup}  displays=${t.count}  ${incremented && p === h ? "OK" : "MISMATCH"}`
  );
  if (!incremented || p !== h || t.count < 2) ok = false;
  await page.screenshot({ path: `${OUT}/call-360-${String(at).padStart(2, "0")}s.png` });
}

// A few turns later the counter must still be monotonic (never resets).
await page.waitForTimeout(15_000);
const later = await readTimers();
const secs = (s) => (s ? Number(s.split(":")[0]) * 60 + Number(s.split(":")[1]) : -1);
console.log(`   t≈45s  header=${later.header}  popup=${later.popup}`);
if (!(secs(later.header) >= prev)) ok = false;
await page.screenshot({ path: `${OUT}/call-360-45s.png` });

console.log(ok ? "RESULT: PASS — both timers count and agree" : "RESULT: FAIL");
await browser.close();
process.exit(ok ? 0 : 1);
