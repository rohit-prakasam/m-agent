// Maestro operates the app's own screens. Playwright looks at the website inside the app's WebView.
// Both work from the computer on the test build only. They are not part of the app.
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { _android } from "playwright-core";
import { startPortal } from "../node_modules/@b-agent/core/demo-portal/serve.mjs";

const PKG = "com.malwareandmasala.mnm";
const OUT = "test-results/tools";
mkdirSync(OUT, { recursive: true });
const adb = (...a) => execFileSync("adb", a, { encoding: "utf8", maxBuffer: 5e7 });
const same = (what, got, want) => { if (JSON.stringify(got) !== JSON.stringify(want)) throw new Error(`${what}: ${JSON.stringify(got)}`); console.log(`ok  ${what}`); };

const portal = await startPortal(4173);
const posts = () => portal.log.map((l) => [l.path, ...Object.values(l.fields)]);
// Not a blocking call: the portal runs in this process.
const flow = (name) => new Promise((ok, no) => {
  portal.log.length = 0;
  const p = spawn(process.env.MAESTRO ?? "maestro", ["--platform=android", "test", `--test-output-dir=${OUT}/${name}`, `maestro/${name}.yaml`], {
    stdio: "inherit", env: { ...process.env, MAESTRO_CLI_NO_ANALYTICS: "true", MAESTRO_DISABLE_UPDATE_CHECK: "true", MAESTRO_DRIVER_STARTUP_TIMEOUT: "120000" },
  });
  p.on("error", no);
  p.on("close", (code) => (code === 0 ? ok() : no(new Error(`Maestro flow failed: ${name}`))));
});
/** Runs `look` on the page in the app's WebView. */
async function inWebView(look) {
  // Playwright's own helper app is not needed for web pages, and would compete with Maestro for the screen.
  const [device] = await _android.devices({ omitDriverInstall: true });
  if (!device) throw new Error("No device");
  try {
    const page = await (await device.webView({ pkg: PKG }, { timeout: 60_000 })).page();
    await look(page);
  } finally { await device.close(); }
}
/** The page must not see the reader, or it could answer in its place. */
const hidden = async (page) => same("The page cannot see the reader", await page.evaluate(() => ["__r", "mnmPort"].map((k) => typeof globalThis[k])), ["undefined", "undefined"]);

const failed = [];
const step = async (name, fn) => { try { await fn(); console.log(`PASS ${name}`); } catch (e) { failed.push(name); console.error(`FAIL ${name}:`, e); } };
try {
  adb("reverse", "tcp:4173", "tcp:4173");
  await step("saved details", () => flow("details"));
  if (process.env.REQUIRE_AGENT === "1") {
    await step("registration", async () => {
      await flow("register");
      same("Registered once", posts(), [["/register", "CS401"]]);
      await inWebView(async (page) => {
        same("Page after the task", new URL(page.url()).pathname, "/my-courses");
        same("The site shows the course", (await page.locator("tbody tr").allInnerTexts()).map((t) => t.replace(/\s+/g, " ").trim()), ["CS401 Registered"]);
        await hidden(page);
      });
    });
    await step("restart", async () => { await flow("restart"); same("Registered once after the restart", posts(), [["/register", "CS401"]]); });
    await step("form", async () => {
      await flow("form");
      same("Values of page 1", posts(), [["/admission/1", "Asha", "asha@example.com"]]);
      await inWebView(async (page) => {
        same("Page 2 is open and empty", [new URL(page.url()).pathname, ...await page.locator("form input").evaluateAll((all) => all.map((i) => i.value))], ["/admission/2", "", ""]);
        await hidden(page);
      });
    });
  } else {
    await step("browsing", async () => {
      await flow("browse");
      await inWebView(async (page) => { same("Page in the WebView", new URL(page.url()).pathname, "/courses"); same("Rows", await page.locator("tbody tr").count(), 5); await hidden(page); });
    });
  }
} finally { await portal.close(); }
if (failed.length > 0) { console.error(`RESULT tools: failed: ${failed.join(", ")}`); process.exit(1); }
console.log("RESULT tools: Maestro and Playwright passed.");
process.exit(0);
