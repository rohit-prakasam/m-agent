// Drives the installed test build through adb. Needs one connected device or emulator.
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { startPortal } from "../node_modules/@b-agent/core/demo-portal/serve.mjs";

const PKG = "com.malwareandmasala.mnm";
const adb = (...a) => execFileSync("adb", a, { encoding: "utf8", maxBuffer: 5e7 });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
mkdirSync("test-results", { recursive: true });
// Screens with private values refuse screenshots, so a missing picture is not an error.
const shot = (n) => { try { writeFileSync(`test-results/${n}.png`, execFileSync("adb", ["exec-out", "screencap", "-p"], { maxBuffer: 5e7 })); } catch { console.log(`No picture: ${n}`); } };
function nodes() {
  let xml = "";
  try { adb("shell", "uiautomator", "dump", "/sdcard/ui.xml"); xml = adb("shell", "cat", "/sdcard/ui.xml"); } catch { return []; }
  return [...xml.matchAll(/<node [^>]*>/g)].map(([n]) => {
    const at = (k) => (new RegExp(` ${k}="([^"]*)"`).exec(n)?.[1] ?? "").replace(/&#10;/g, " ").replace(/&quot;/g, '"').replace(/&(apos|#39);/g, "'").replace(/&amp;/g, "&");
    const b = (at("bounds").match(/\d+/g) ?? []).map(Number);
    return { text: `${at("text")} | ${at("content-desc")}`, x: (b[0] + b[2]) / 2, y: (b[1] + b[3]) / 2, h: b[3] - b[1] };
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

const keyboardOpen = () => /mWindowVisible=true|mDecorViewVisible=true|mInputShown=true/.test(adb("shell", "dumpsys", "input_method"));
/** Escape closes the keyboard. Without a keyboard Android treats it as Back and leaves the screen, so check first. */
async function closeKeyboard() {
  for (let i = 0; i < 6; i++) if (keyboardOpen()) { adb("shell", "input", "keyevent", "111"); break; } else await sleep(400);
  await sleep(600);
}
const type = async (text) => { adb("shell", "input", "text", text.replaceAll(" ", "%s")); await closeKeyboard(); };
const [width, height] = adb("shell", "wm", "size").match(/(\d+)x(\d+)/).slice(1).map(Number);
/** Taps something in the assistant sheet, scrolling down to it if needed. The address bar above the sheet has similar names. */
async function sheetTap(re) {
  for (let i = 0; i < 16; i++) {
    const hit = nodes().filter((n) => re.test(n.text) && n.y > height * 0.4 && n.h > 60).at(-1);
    if (hit) { adb("shell", "input", "tap", String(Math.round(hit.x)), String(Math.round(hit.y))); await sleep(600); return; }
    adb("shell", "input", "swipe", String(width >> 1), String(Math.round(height * 0.8)), String(width >> 1), String(Math.round(height * 0.62)), "400");
    await sleep(700);
  }
  await find(re, 1);
}
/** Waits without scrolling, so that the next page of a form starts at its top. */
async function sheetFind(re) {
  for (const until = Date.now() + 60_000; Date.now() < until; await sleep(500)) if (nodes().some((n) => re.test(n.text) && n.y > height * 0.4)) return;
  await find(re, 1);
}
/** Opens the test page by asking for it. A fresh emulator can ignore taps for a while. */
async function openSite(path = "/courses", seen = /Machine Learning/) {
  for (let i = 0; ; i++) {
    await tap(/\| Request$/); await type(`Open http://127.0.0.1:4173${path}`); await tap(/\| Send$/);
    try { await find(seen, 20_000); return; } catch (e) { if (i === 2) throw e; }
  }
}
const ask = async (text) => { await tap(/\| Request$/); await type(text); await tap(/\| Send$/); await tap(/\| Start$/); };
const launch = () => adb("shell", "am", "start", "-W", "-n", `${PKG}/.MainActivity`);
const same = (what, got, want) => { if (JSON.stringify(got) !== JSON.stringify(want)) throw new Error(`${what}: ${JSON.stringify(got)}`); };

const FORM = [
  [["Full name", "Asha"], ["Email", "asha@example.com"]], [["Mobile number", "9876543210"], ["Date of birth", "2004-04-09"]], [["Address", "12 Lake Road"], ["City", "Chennai"], ["PIN code", "600001"]],
  [["Father's name", "Ravi"], ["Mother's name", "Devi"]], [["School name", "Lake School"], ["Marks percentage", "91"]], [["Programme", "Science", true]], [["Hostel needed", "Yes", true]],
  [["Emergency contact name", "Ravi"], ["Emergency phone", "9876501234"]],
];
const answer = async ([label, value, choice]) => { if (choice) await sheetTap(new RegExp(`\\| ${value}$`)); else { await sheetTap(new RegExp(`\\| ${label}$`)); await type(value); } };
const wantForm = [...FORM.map((f, i) => [`/admission/${i + 1}`, ...f.map(([, v]) => v)]), ["/admission/9"]];

const portal = await startPortal(4173);
const posts = () => portal.log.map((l) => [l.path, ...Object.values(l.fields)]);
try {
  console.log(adb("shell", "dumpsys", "webviewupdate").match(/Current WebView package.*/)?.[0]);
  adb("reverse", "tcp:4173", "tcp:4173");
  adb("logcat", "-c");
  launch();
  await find(/M&M/, 60_000);
  shot("start");
  // A saved detail survives a restart, so the encryption works on this device.
  // A fresh emulator can ignore taps for a while.
  for (let i = 0; ; i++) {
    await tap(/\| Details$/);
    try { await find(/\| Value$/, 10_000); break; } catch (e) { console.log(adb("shell", "dumpsys window | grep mCurrentFocus")); if (i === 9) throw e; }
  }
  // Escape can arrive just after the keyboard closed. Android then goes back to the first screen, so open Details again.
  for (let i = 0; ; i++) {
    try { await tap(/\| Name$/); await type("Nick name"); await find(/^Nick name \| Name$/, 5_000); await tap(/\| Value$/); await type("Asha Example"); await find(/\| Add$/, 5_000); break; }
    catch (e) { if (i === 2) throw e; if (!nodes().some((n) => /\| Value$/.test(n.text))) await tap(/\| Details$/); }
  }
  await tap(/\| Add$/); await find(/Delete Nick name/);
  adb("shell", "am", "force-stop", PKG); launch();
  await find(/M&M/, 60_000); await tap(/\| Details$/); await find(/Delete Nick name/); await find(/^A••••le/);
  await tap(/\| Back$/);
  await openSite();
  shot("portal");
  if (nodes().some((n) => /self-test failed/.test(n.text))) throw new Error("The self-test failed on this device");
  if (nodes().some((n) => /does not support safe agent mode/.test(n.text))) {
    console.log("RESULT browse-only: the self-test passed, but this WebView has no isolated script worlds.");
    if (process.env.REQUIRE_AGENT === "1") throw new Error("Agent mode was required");
  } else {
    await ask("Register for CS401");
    await find(/\| Approve$/);
    // Leaving the app must neither lose the question nor send anything.
    adb("shell", "input", "keyevent", "KEYCODE_HOME");
    await sleep(3000);
    if (portal.log.length > 0) throw new Error("A request was sent while the app was in the background");
    adb("shell", "am", "start", "-n", `${PKG}/.MainActivity`);
    await tap(/\| Approve$/);
    await find(/The site confirms it/);
    shot("done");
    same("Registration", posts(), [["/register", "CS401"]]);
    await tap(/\| History$/);
    await tap(/\| Clear website data$/);
    await tap(/\| Clear now$/);
    await find(/Cleared\./);
    await tap(/\| Back$/);

    // A question about the open page is answered from that page, starting at its first line.
    portal.log.length = 0;
    await openSite("/electives/oe162", /satellite images/);
    await ask("Show details of OE162");
    for (const line of [/^Credits: 2 /, /^Seats left: 11 /]) await find(line);
    same("Reading sends nothing", posts(), []);
    shot("answer");

    // A file of the site is saved without a question, and its name is shown.
    await openSite("/hall-ticket", /Your hall ticket is ready/);
    await ask("Download my hall ticket");
    await find(/^Saved file: hall-ticket/, 60_000);
    if (!/hall-ticket/.test(adb("shell", "ls", "/sdcard/Download"))) throw new Error("The file is not in Downloads");

    // First time: each page asks for its own fields.
    portal.log.length = 0;
    // The page before has a planted form on it.
    await openSite();
    await ask("fill the admission form");
    for (const [n, page] of FORM.entries()) {
      await sheetFind(new RegExp(page[0][2] ? `^${page[0][0]}` : `\\| ${page[0][0]}$`));
      for (const f of page) await answer(f);
      if (n === 0) shot("details");
      await sheetTap(/\| Continue$/);
    }
    await tap(/\| Approve$/); await find(/The site confirms it/, 60_000);
    same("First form", posts(), wantForm);
    // Second time: everything is asked once, before the first page.
    portal.log.length = 0;
    await ask("fill the admission form");
    await find(/Everything for all 8 pages/, 60_000);
    // The first run saved the answers, so they are filled in already.
    same("Sent before Continue", posts(), []);
    await sheetTap(/\| Continue$/);
    await tap(/\| Approve$/); await find(/The site confirms it/, 60_000);
    same("Second form", posts(), wantForm);
    shot("form-done");

    // Android ends the app while it waits for an approval: nothing was sent, and the task continues.
    portal.log.length = 0;
    await openSite();
    await ask("Register for CS401");
    await find(/\| Approve$/);
    adb("shell", "input", "keyevent", "KEYCODE_HOME"); await sleep(3000);
    adb("shell", "am", "kill", PKG); await sleep(1000);
    if (adb("shell", `pidof ${PKG} || true`).trim()) adb("shell", "am", "force-stop", PKG);
    launch();
    await find(/A task was cut off/, 60_000); shot("cut-off");
    same("Sent while ended", posts(), []);
    await tap(/\| Continue task$/);
    await tap(/\| Approve$/); await find(/The site confirms it/, 60_000);
    same("After the restart", posts(), [["/register", "CS401"]]);

    // The app ends right after the action was sent: it must be checked, not repeated.
    portal.log.length = 0;
    await openSite();
    await ask("Register for CS401L");
    await tap(/\| Approve$/);
    for (let i = 0; portal.log.length === 0 && i < 300; i++) await sleep(50);
    adb("shell", "am", "force-stop", PKG);
    launch();
    await find(/M&M/, 60_000);
    let cut = true;
    try { await find(/A task was cut off/, 15_000); } catch { cut = false; }
    if (cut) { await tap(/\| Continue task$/); await find(/The site confirms it/, 60_000); }
    else { await tap(/\| History$/); await find(/^Done \|/); }
    same("After the uncertain action", posts(), [["/register", "CS401L"]]);
    console.log(`Uncertain action: ${cut ? "continued and checked" : "already finished"}.`);
    console.log("RESULT agent: registration, background pause, clear data, a course question, a download, the nine-page form twice and two restarts passed.");
  }
} catch (e) {
  console.log(adb("logcat", "-d", "-s", "ReactNativeJS:*", "AndroidRuntime:E").split("\n").slice(-60).join("\n"));
  throw e;
} finally { await portal.close(); }
