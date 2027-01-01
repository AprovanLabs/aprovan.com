import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { build, config, fill } from "./build.mjs";

const base = new URL(config.site).pathname;
function page(options) {
  const out = build({ out: mkdtempSync(join(tmpdir(), "ws-")), endpoint: "https://api.example.com", ...options });
  return { out, html: readFileSync(join(out, "index.html"), "utf8") };
}

test("every file the page uses is built", () => {
  const { out, html } = page();
  const refs = [...html.matchAll(/(?:src|href|content)="([^"]*assets\/[^"]+)"/g)].map((m) => m[1]);
  assert.ok(refs.length > 8);
  for (const ref of refs) {
    const path = new URL(ref, config.site).pathname.slice(base.length);
    assert.ok(existsSync(join(out, path)), ref);
  }
  for (const [, id] of html.matchAll(/href="#([^"]+)"/g)) assert.ok(html.includes(`id="${id}"`), id);
  assert.match(html, /data-endpoint="https:\/\/api\.example\.com\/"/);
  assert.doesNotMatch(html, /\{\{/);
});

test("the self-hosting link appears once it is set", () => {
  assert.match(page({ selfHostUrl: "" }).html, /class="soon"/);
  const { html } = page({ selfHostUrl: "https://github.com/example/workspace" });
  assert.match(html, /href="https:\/\/github\.com\/example\/workspace"/);
  assert.doesNotMatch(html, /class="soon"/);
  assert.throws(() => page({ selfHostUrl: "javascript:alert(1)" }), /https/);
});

test("the video section appears once a video is set", () => {
  assert.doesNotMatch(page({ video: "" }).html, /<video/);
  assert.match(page({ video: "share.jpg" }).html, /<video/);
  assert.throws(() => page({ video: "missing.mp4" }), /missing/);
});

test("values are escaped", () => {
  assert.equal(fill("{{a}}", { a: '"><' }), "&#34;&#62;&#60;");
  assert.throws(() => fill("{{b}}", {}), /unknown/);
});

test("the page scripts parse", async () => {
  const { Script } = await import("node:vm");
  for (const f of ["app.js", "proof.js"]) new Script(readFileSync(new URL(`site/${f}`, import.meta.url), "utf8"));
});

test("Grok Bot is the only provider named", () => {
  assert.doesNotMatch(page().html, /claude|chatgpt|gemini|antigravity|avian|grok build/i);
});
