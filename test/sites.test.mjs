import assert from "node:assert/strict";
import { test } from "node:test";
import { readAddress } from "../src/sites.ts";

test("public https opens directly", () => {
  for (const [a, url] of [["example.com", "https://example.com/"], ["https://example.com/a", "https://example.com/a"]]) assert.deepEqual(readAddress(a, []), { url, ask: null });
});
test("http, private addresses and other ports ask for that exact site", () => {
  for (const [a, ask] of [["http://example.com/a", "http://example.com"], ["192.168.1.20:8000/x", "http://192.168.1.20:8000"], ["https://192.168.1.20", "https://192.168.1.20"], ["example.com:8443", "https://example.com:8443"]]) assert.equal(readAddress(a, [])?.ask, ask, a);
});
test("permission covers one scheme, host and port only", () => {
  const ok = ["http://192.168.1.20:8000"];
  assert.deepEqual(readAddress("http://192.168.1.20:8000/a", ok), { url: "http://192.168.1.20:8000/a", ask: null });
  for (const a of ["http://192.168.1.20", "http://192.168.1.21:8000", "https://192.168.1.20:8000"]) assert.notEqual(readAddress(a, ok)?.ask, null, a);
});
test("other schemes and hidden sign-in names never open", () => {
  for (const a of ["", "javascript:alert(1)", "file:///sdcard/a", "http://good.com@192.168.1.20/"]) assert.equal(readAddress(a, []), null, a);
});
