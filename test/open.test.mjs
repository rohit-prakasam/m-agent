import assert from "node:assert/strict";
import { test } from "node:test";
import { openRequest } from "../src/open.ts";

test("opens addresses, with or without a task", () => {
  for (const [text, address, rest] of [
    ["Open cag.gov.in", "cag.gov.in", ""], ["open the website cag.gov.in.", "cag.gov.in", ""], ["Go to https://www.irctc.co.in/nget/train-search", "https://www.irctc.co.in/nget/train-search", ""],
    ["cag.gov.in", "cag.gov.in", ""], ["Please visit example.com site", "example.com", ""],
    ["Open cag.gov.in and find the latest audit report", "cag.gov.in", "find the latest audit report"], ["Open amazon.in, then buy a USB cable under 500", "amazon.in", "buy a USB cable under 500"],
    ["Open http://127.0.0.1:4173/courses", "http://127.0.0.1:4173/courses", ""],
  ]) assert.deepEqual(openRequest(text), { address, rest }, text);
});
test("asks for the address when only a name is given", () => assert.deepEqual(openRequest("Open Amazon"), { address: null, rest: "" }));
test("leaves everything else alone", () => {
  for (const t of ["Hello", "Register for CS401", "Buy a USB cable", "open report.pdf", "open asha@example.com", "Open the admission form and fill it", "Send notes to a.b"]) assert.equal(openRequest(t), null, t);
});
