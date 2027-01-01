import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import "../site/proof.js";
import { handle, network, LIMITS } from "./handler.cjs";
import { memory } from "./memory.mjs";

const origin = "https://example.com";
const limits = { ...LIMITS, bits: 8, perAddress: 3, perDay: 5 };

function setup() {
  const env = { key: "k".repeat(64), origin, store: memory(), now: Date.UTC(2027, 0, 1), limits };
  const call = async (method, rawPath, body, { ip = "203.0.113.1", from = origin } = {}) => {
    const r = await handle(
      { rawPath, headers: { origin: from }, requestContext: { http: { method, sourceIp: ip } }, body },
      env,
    );
    return { status: r.statusCode, ...JSON.parse(r.body) };
  };
  const ticket = async () => {
    const { challenge, bits } = await call("GET", "/challenge");
    return { challenge, nonce: globalThis.proof.solve(challenge, bits) };
  };
  const join = (m, o) => call("POST", "/join", JSON.stringify(m), o);
  const signup = async (email, o) => join({ email, ...(await ticket()) }, o);
  return { env, call, ticket, join, signup, saved: () => [...env.store.signups.keys()] };
}

test("the browser hash matches SHA-256", () => {
  for (const s of ["", "abc", "x".repeat(55), "x".repeat(56), "y".repeat(80), "z".repeat(200)])
    assert.equal(globalThis.proof.head(s), createHash("sha256").update(s).digest().readUInt32BE(0));
});

test("saves an address once and answers repeats the same way", async () => {
  const w = setup();
  const first = await w.signup("  Ada.L+news@Example.COM ");
  assert.deepEqual(first, { status: 200, ok: true });
  w.env.now += 1000;
  assert.deepEqual(await w.signup("ada.l+news@example.com"), first);
  assert.deepEqual([...w.env.store.signups], [["ada.l+news@example.com", "2027-01-01T00:00:00.000Z"]]);
});

test("refuses other sites, paths, and malformed input", async () => {
  const w = setup();
  assert.equal((await w.signup("a@example.com", { from: "https://evil.test" })).status, 403);
  assert.equal((await w.call("GET", "/join")).status, 404);
  assert.equal((await w.call("POST", "/join", "{")).status, 400);
  assert.equal((await w.call("POST", "/join", "null")).status, 400);
  assert.equal((await w.call("POST", "/join", "x".repeat(2000))).status, 413);
  for (const email of ["", "ada", "a@b", "=cmd@example.com", "a,b@example.com", "a@-b.com", `${"a".repeat(65)}@example.com`, 7])
    assert.equal((await w.join({ email })).error, "email", String(email));
  assert.deepEqual(w.saved(), []);
});

test("quietly drops bots that fill the hidden field", async () => {
  const w = setup();
  assert.equal((await w.join({ email: "bot@example.com", website: "x" })).status, 200);
  assert.deepEqual(w.saved(), []);
});

test("needs a fresh, genuine, solved challenge for each signup", async () => {
  const w = setup();
  const email = "ada@example.com";
  const t = await w.ticket();
  let wrong = 0;
  while (globalThis.proof.head(`${t.challenge}:${wrong}`) >>> 24 === 0) wrong++;
  const forged = t.challenge.replace(/.$/, (c) => (c === "0" ? "1" : "0"));
  for (const bad of [{}, { ...t, nonce: String(wrong) }, { challenge: forged, nonce: globalThis.proof.solve(forged, 8) }])
    assert.equal((await w.join({ email, ...bad })).error, "challenge");
  assert.equal((await w.join({ email, ...t })).status, 200);
  assert.equal((await w.join({ email: "b@example.com", ...t })).error, "challenge");
  const old = await w.ticket();
  w.env.now += (limits.life + 1) * 1000;
  assert.equal((await w.join({ email, ...old })).error, "challenge");
  assert.deepEqual(w.saved(), [email]);
});

test("limits each visitor per hour and everyone per day", async () => {
  const w = setup();
  for (let i = 0; i < 3; i++) assert.equal((await w.signup(`a${i}@example.com`)).status, 200);
  assert.equal((await w.signup("a9@example.com")).status, 429);
  assert.ok(![...w.env.store.counts.keys()].some((k) => k.includes("203.0.113")));
  w.env.now += 3600_000;
  assert.equal((await w.signup("a9@example.com")).status, 200);
  assert.equal((await w.signup("b@example.com", { ip: "198.51.100.2" })).status, 200);
  assert.equal((await w.signup("c@example.com", { ip: "198.51.100.3" })).error, "full");
  assert.equal(w.saved().length, 5);
});

test("counts an IPv6 /64 as one visitor", () => {
  assert.equal(network("2001:db8:0:1::5"), network("2001:0db8::1:aaaa:bbbb:cccc:dddd"));
  assert.equal(network("2001:db8::1"), "2001:db8:0:0");
  assert.equal(network("203.0.113.1"), "203.0.113.1");
});
