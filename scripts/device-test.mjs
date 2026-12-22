// Drives the installed test build through adb. Needs one connected device or emulator.
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { startPortal } from "../node_modules/@b-agent/core/demo-portal/serve.mjs";

const PKG = "com.malwareandmasala.mnm";
const adb = (...a) => execFileSync("adb", a, { encoding: "utf8", maxBuffer: 5e7 });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
mkdirSync("test-results", { recursive: true });
const shot = (n) => writeFileSync(`test-results/${n}.png`, execFileSync("adb", ["exec-out", "screencap", "-p"], { maxBuffer: 5e7 }));
function nodes() {
  let xml = "";
  try { adb("shell", "uiautomator", "dump", "/sdcard/ui.xml"); xml = adb("shell", "cat", "/sdcard/ui.xml"); } catch { return []; }
  return [...xml.matchAll(/<node [^>]*>/g)].map(([n]) => {
    const at = (k) => (new RegExp(` ${k}="([^"]*)"`).exec(n)?.[1] ?? "").replace(/&#10;/g, " ").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
    const b = (at("bounds").match(/\d+/g) ?? []).map(Number);
    return { text: `${at("text")} | ${at("content-desc")}`, x: (b[0] + b[2]) / 2, y: (b[1] + b[3]) / 2 };
  });
}
async function find(re, ms = 30_000) {
  const until = Date.now() + ms;
  for (;;) {
    const list = nodes();
    const hit = list.filter((n) => re.test(n.text)).at(-1);
    if (hit) return hit;
    if (Date.now() > until) { shot("failure"); throw new Error(`Not on screen: ${re}\n${list.map((n) => n.text).filter((t) => t.length > 3).join("\n")}`); }
    await sleep(700);
  }
}
const tap = async (re) => { const n = await find(re); adb("shell", "input", "tap", String(Math.round(n.x)), String(Math.round(n.y))); await sleep(600); };

const portal = await startPortal(4173);
try {
  console.log(adb("shell", "dumpsys", "webviewupdate").match(/Current WebView package.*/)?.[0]);
  adb("reverse", "tcp:4173", "tcp:4173");
  adb("logcat", "-c");
  adb("shell", "am", "start", "-W", "-n", `${PKG}/.MainActivity`);
  await find(/M&M/, 60_000);
  shot("start");
  // The first tap can land before a slow emulator has settled.
  for (let i = 0; ; i++) {
    await tap(/\| Demo( on)?$/);
    try { await find(/Machine Learning/, 15_000); break; } catch (e) { if (i === 2) throw e; }
  }
  shot("portal");
  if (nodes().some((n) => /self-test failed/.test(n.text))) throw new Error("The self-test failed on this device");
  if (nodes().some((n) => /does not support safe agent mode/.test(n.text))) {
    console.log("RESULT browse-only: the self-test passed, but this WebView has no isolated script worlds.");
    if (process.env.REQUIRE_AGENT === "1") throw new Error("Agent mode was required");
  } else {
    await tap(/\| Request$/);
    adb("shell", "input", "text", "Register%sfor%sCS401");
    adb("shell", "input", "keyevent", "111");
    await tap(/\| Send$/);
    await tap(/\| Start$/);
    await find(/\| Approve$/);
    // Leaving the app must neither lose the question nor send anything.
    adb("shell", "input", "keyevent", "KEYCODE_HOME");
    await sleep(3000);
    if (portal.log.length > 0) throw new Error("A request was sent while the app was in the background");
    adb("shell", "am", "start", "-n", `${PKG}/.MainActivity`);
    await tap(/\| Approve$/);
    await find(/The site confirms it/);
    shot("done");
    const posts = portal.log.map((l) => `${l.path}:${l.fields.course}`).join();
    if (posts !== "/register:CS401") throw new Error(`Unexpected requests: ${posts}`);
    await tap(/\| History$/);
    await tap(/\| Clear website data$/);
    await tap(/\| Clear now$/);
    await find(/Cleared\./);
    // A form with several pages asks for the fields of the page it is on, then moves on.
    portal.log.length = 0;
    await tap(/\| Back$/);
    await tap(/\| Request$/);
    adb("shell", "input", "text", "fill%sthe%sadmission%sform");
    adb("shell", "input", "keyevent", "111");
    await tap(/\| Send$/);
    await tap(/\| Start$/);
    for (const [label, value] of [["Full name", "Asha"], ["Email", "asha@example.com"]]) {
      await tap(new RegExp(`\\| ${label}$`));
      adb("shell", "input", "text", value);
      adb("shell", "input", "keyevent", "111");
      await sleep(600);
    }
    shot("details");
    await tap(/\| Continue$/);
    await find(/\| Mobile number$/);
    if (portal.log.map((l) => `${l.path}:${l.fields.f0},${l.fields.f1}`).join() !== "/admission/1:Asha,asha@example.com") throw new Error("The first form page was not sent as entered");
    console.log("RESULT agent: registration, background pause, clear data and form details passed.");
  }
} catch (e) {
  console.log(adb("logcat", "-d", "-s", "ReactNativeJS:*", "AndroidRuntime:E").split("\n").slice(-60).join("\n"));
  throw e;
} finally { await portal.close(); }
