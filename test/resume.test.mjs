// Ends the "app" at every journal write of a task, restarts it, and checks that nothing is repeated or hidden.
import assert from "node:assert/strict";
import { test } from "node:test";
import { demoPortalAdapter, Engine, Journal, MemoryBackend, newRun, parseRequest, scriptedPlanner } from "@b-agent/core";
import { endRun, findInterrupted, keepResults } from "../src/resume.ts";

const O = "http://127.0.0.1:4173";
const never = new Promise(() => undefined);
const ctl = (o) => ({ ref: "c1", kind: "submit", enabled: true, reachable: true, filled: false, required: false, name: "", autocomplete: "", options: [], href: null, recordRef: null, form: null, ...o });
const form = (path, fieldNames) => ({ method: "post", action: O + path, fieldNames, valuesKey: "", scripted: false });

class Site {
  posts = 0; sent = 0;
  constructor(kind) { this.kind = kind; }
  /** What the server shows for a normal page load, as after a restart. */
  load() { this.page = this.kind === "course" ? "/courses" : "/admission/9"; this.view = (this.view ?? 0) + 1; this.armed = false; }
  submit() { this.posts++; this.page = this.kind === "course" ? "/my-courses" : "/sent"; this.view++; this.armed = false; }
  snapshot() {
    const base = { viewId: `v${this.view}`, url: O + (this.page === "/sent" ? "/admission/9" : this.page), title: "", headings: ["Demo"], controls: [], records: [], texts: [], hiddenTexts: [], signals: { login: false, otp: false, captcha: false, payment: false }, unsupported: [] };
    const rec = (status) => ({ ref: "r1", heading: "CS401", text: `CS401 Machine Learning Met ${status}`, cells: { Code: "CS401", Title: "Machine Learning", Seats: "5", Prerequisite: "Met", Status: status } });
    if (this.page === "/courses") return { ...base, records: [rec(this.posts ? "Registered" : "Open")], controls: this.posts ? [] : [ctl({ label: "Register", name: "course", recordRef: "r1", form: form("/register", ["course"]) })] };
    if (this.page === "/my-courses") return { ...base, records: [rec("Registered")] };
    if (this.page === "/sent") return { ...base, headings: ["Application submitted"], texts: ["Thank you. Your application was submitted."] };
    return { ...base, headings: ["Step 9 of 9: Review"], controls: [ctl({ label: "Submit application", form: form("/admission/9", []) })] };
  }
}

/** One life of the app. It stops for good at journal write number `end`, before or after the write is saved. */
function life(store, site, { end = Infinity, saved = false, adapter = true }) {
  let clock = store.clock, n = 0, dead = false, died;
  const death = new Promise((ok) => { died = () => { dead = true; ok("ended"); }; });
  const alive = (fn) => (...a) => (dead ? never : fn(...a));
  const now = () => (store.clock = clock += 1);
  const journal = new Journal({ tx: async (fn) => {
    if (dead) return never;
    if (++n < end) return store.db.tx(fn);
    if (saved) await store.db.tx(fn);
    died(); return never;
  } }, now);
  const driver = { requestInspectable: false, observe: alive(async () => site.snapshot()), disarm: alive(async () => { site.armed = false; }),
    perform: alive(async (v, _r, a) => { if (v !== site.snapshot().viewId) return "stale"; if (a === "click") site.submit(); return "done"; }),
    armPress: alive(async () => (site.armed = true)), pressState: alive(async () => (site.armed ? "waiting" : "none")) };
  const user = { status() {}, notices() {}, approve: alive(async () => true), release: alive(async () => true), details: alive(async () => ({})), takeOver: alive(async () => false), press: alive(async () => { site.submit(); return "continue"; }) };
  const engine = new Engine({ journal, driver, planner: scriptedPlanner(), user, profileValues: {}, profile: "general", privacyMode: "strict", exemptOrigins: [O], adapters: adapter ? [demoPortalAdapter(O)] : [], now,
    sleep: (ms) => { clock += ms; return dead ? never : new Promise((ok) => setImmediate(ok)); } });
  return { journal, engine, death, writes: () => n };
}

for (const [kind, request] of [["course", "Register for CS401"], ["form", "Submit the admission form"]]) for (const adapter of [true, false]) {
  test(`${kind}, ${adapter ? "approved in the app" : "pressed by the user"}: ending at every write`, async () => {
    const goals = parseRequest(request).goals;
    const fresh = async () => {
      const store = { db: new MemoryBackend(), clock: 1_000_000 }, site = new Site(kind); site.load();
      await new Journal(store.db).saveRun(newRun({ runId: "r", goals, startUrl: O + site.page, origins: [O], profile: "general", privacyMode: "strict", planner: "demo", now: 1 }));
      return { store, site };
    };
    const whole = await fresh(), l = life(whole.store, whole.site, { adapter });
    assert.equal((await l.engine.run("r", new AbortController().signal)).status, "DONE"); assert.equal(whole.site.posts, 1);
    assert.equal(await findInterrupted(l.journal), null);
    const seen = new Set();
    for (let end = 1; end <= l.writes(); end++) for (const saved of [false, true]) for (const choice of ["continue", "end"]) {
      const at = `write ${end} of ${l.writes()}, ${saved ? "saved" : "lost"}, ${choice}`;
      const { store, site } = await fresh(), first = life(store, site, { end, saved, adapter });
      await Promise.race([first.engine.run("r", new AbortController().signal), first.death]);
      const before = site.posts;
      site.load();
      const second = life(store, site, { adapter }), cut = await findInterrupted(second.journal);
      if (cut && choice === "continue") { await keepResults(second.journal, "r"); await second.engine.run("r", new AbortController().signal); }
      if (cut && choice === "end") { await endRun(second.journal, "r"); assert.equal(site.posts, before, at); }
      const { status } = await second.journal.getRun("r");
      assert.ok(site.posts <= 1, `repeated: ${at}`);
      assert.ok(["DONE", "NOT_DONE", "UNKNOWN"].includes(status), `left open: ${at}`);
      if (site.posts === 1) assert.notEqual(status, "NOT_DONE", `hidden: ${at}`);
      if (site.posts === 0) assert.notEqual(status, "DONE", `false success: ${at}`);
      seen.add(status);
    }
    assert.ok(seen.has("DONE") && seen.has("UNKNOWN"));
  });
}
