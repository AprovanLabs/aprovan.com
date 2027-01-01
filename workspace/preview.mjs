// Serves the page locally with a waitlist kept in memory.
// Usage: node workspace/preview.mjs   (PORT, SELF_HOST_URL optional)
import { randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { extname, join, normalize } from "node:path";
import { build, config } from "./build.mjs";
import { handle } from "./waitlist/handler.cjs";
import { memory } from "./waitlist/memory.mjs";

const port = Number(process.env.PORT ?? 4400);
const base = new URL(config.site).pathname;
const dir = build({
  endpoint: "/api/",
  out: mkdtempSync(join(tmpdir(), "workspace-site-")),
  ...(process.env.SELF_HOST_URL && { selfHostUrl: process.env.SELF_HOST_URL }),
});
const env = { key: randomBytes(32).toString("hex"), store: memory() };
const types = {
  ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript",
  ".svg": "image/svg+xml", ".webp": "image/webp", ".jpg": "image/jpeg", ".png": "image/png",
  ".woff2": "font/woff2", ".mp4": "video/mp4", ".webm": "video/webm",
};

createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname));
  if (path.startsWith("/api/")) {
    let body = "";
    for await (const chunk of req) body += chunk;
    const r = await handle(
      { rawPath: path.slice(4), headers: req.headers, body, requestContext: { http: { method: req.method, sourceIp: "127.0.0.1" } } },
      { ...env, origin: `http://${req.headers.host}` },
    );
    if (path === "/api/join") console.log(r.statusCode, [...env.store.signups.keys()]);
    res.writeHead(r.statusCode, r.headers).end(r.body);
    return;
  }
  if (path === "/" || path === base.slice(0, -1)) return res.writeHead(302, { location: base }).end();
  try {
    if (!path.startsWith(base)) throw new Error();
    const file = join(dir, path.slice(base.length) || "index.html");
    const data = readFileSync(file);
    res.writeHead(200, { "content-type": types[extname(file)] ?? "text/plain" }).end(data);
  } catch {
    res.writeHead(404).end("Not found");
  }
}).listen(port, "127.0.0.1", () => console.log(`http://localhost:${port}${base}`));
