import assert from "node:assert/strict";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { test } from "node:test";
import { Vault } from "../src/vault.ts";

function phone() {
  const secrets = new Map(), rows = new Map();
  return { secrets, rows, fail: false,
    async secret(n) { if (this.fail) throw new Error("busy"); return secrets.get(n) ?? null; }, async setSecret(n, v) { secrets.set(n, v); }, async deleteSecret(n) { secrets.delete(n); },
    async row(n) { return rows.get(n) ?? null; }, async setRow(n, v) { rows.set(n, v); }, async deleteRows() { rows.clear(); },
    async newKey() { return randomBytes(32).toString("base64"); },
    async seal(k, n, t) { const iv = randomBytes(12), c = createCipheriv("aes-256-gcm", Buffer.from(k, "base64"), iv).setAAD(Buffer.from(n)); const b = Buffer.concat([c.update(t, "utf8"), c.final()]); return Buffer.concat([iv, b, c.getAuthTag()]).toString("base64"); },
    async open(k, n, s) { const b = Buffer.from(s, "base64"), d = createDecipheriv("aes-256-gcm", Buffer.from(k, "base64"), b.subarray(0, 12)).setAAD(Buffer.from(n)).setAuthTag(b.subarray(-16)); return Buffer.concat([d.update(b.subarray(12, -16)), d.final()]).toString("utf8"); } };
}
const model = { provider: "groq", model: "m", apiKey: "example-key" };

test("500 details survive a restart and are not stored in plain text", async () => {
  const p = phone(), v = new Vault(p); await v.load();
  const details = Object.fromEntries(Array.from({ length: 500 }, (_, i) => [`field${i}`, `Asha ${i}`]));
  await v.save({ model, details, privacyMode: "standard", sites: ["http://192.168.1.20:8000"] });
  assert.deepEqual((await new Vault(p).load()).settings, { model, details, privacyMode: "standard", sites: ["http://192.168.1.20:8000"] });
  assert.doesNotMatch(JSON.stringify([...p.rows, ...p.secrets]), /Asha|field1/);
});
test("details of version 0.1.0 move over, also when the app ends in between", async () => {
  const old = JSON.stringify({ model, details: { fullName: "Asha", email: "a@example.com" }, privacyMode: "strict" });
  for (const stop of ["newKey", "setSecret", "setRow", null]) {
    const p = phone(); p.secrets.set("mnm.settings.v1", old);
    if (stop) { const real = p[stop]; let n = 0; p[stop] = async (...a) => { if (n++ === (stop === "setSecret" ? 1 : 0)) throw new Error("ended"); return real(...a); }; await assert.rejects(new Vault(p).load()); p[stop] = real; }
    const { settings, lost } = await new Vault(p).load();
    assert.deepEqual(settings.details, { fullName: "Asha", email: "a@example.com" }); assert.equal(lost, false); assert.deepEqual(settings.model, model);
    assert.doesNotMatch(p.secrets.get("mnm.settings.v1"), /Asha/);
  }
});
test("a temporary failure deletes nothing, a lost key is reported", async () => {
  const p = phone(), v = new Vault(p); await v.load(); await v.save({ model, details: { city: "Goa" }, privacyMode: "strict", sites: [] });
  p.fail = true; await assert.rejects(new Vault(p).load()); p.fail = false;
  assert.equal((await new Vault(p).load()).settings.details.city, "Goa");
  p.secrets.clear();
  assert.deepEqual(await new Vault(p).load(), { settings: { model: null, details: {}, privacyMode: "strict", sites: [] }, lost: true });
});
test("the page address is encrypted and belongs to one task", async () => {
  const p = phone(), v = new Vault(p); await v.load(); await v.setPlace("r1", "https://a.example/x?t=secret");
  const w = new Vault(p); await w.load();
  assert.equal(await w.place("r1"), "https://a.example/x?t=secret"); assert.equal(await w.place("r2"), null); assert.doesNotMatch([...p.rows.values()].join(), /secret/);
  p.rows.set("details", p.rows.get("place")); await assert.rejects(new Vault(p).load());
});
