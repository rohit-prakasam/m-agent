import assert from "node:assert/strict";
import { test } from "node:test";
import { pageCall } from "../src/page-call.ts";

const fail = (code) => Promise.reject(Object.assign(new Error(code), { code }));
const steps = (...s) => { const f = () => { f.runs++; return s.shift()(); }; f.runs = 0; return f; };

test("reads again when the page changed or never answered", async () => {
  const run = steps(() => fail("NOT_READY"), () => fail("PAGE_LEFT"), () => new Promise(() => {}), () => Promise.resolve(JSON.stringify(JSON.stringify({ page: 5 }))));
  assert.deepEqual(await pageCall(run, { waitMs: 5000, again: true, answerMs: 50 }), { page: 5 });
  assert.equal(run.runs, 4);
});
test("never runs an action twice", async () => {
  for (const [first, code] of [[() => fail("PAGE_LEFT"), "PAGE_LEFT"], [() => new Promise(() => {}), "NO_ANSWER"]]) {
    const run = steps(first, () => Promise.resolve('"done"'));
    await assert.rejects(pageCall(run, { waitMs: 5000, again: false, answerMs: 50 }), { code });
    assert.equal(run.runs, 1);
  }
});
test("gives up on a page that stays silent, and on a script error at once", async () => {
  await assert.rejects(pageCall(() => new Promise(() => {}), { waitMs: 100, again: true, answerMs: 50 }), { code: "NO_ANSWER" });
  const run = steps(() => fail("SCRIPT_FAILED"));
  await assert.rejects(pageCall(run, { waitMs: 5000, again: true }), { code: "SCRIPT_FAILED" });
  assert.equal(run.runs, 1);
});
