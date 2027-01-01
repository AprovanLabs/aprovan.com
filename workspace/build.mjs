// Builds the landing page into dist/. Usage: node workspace/build.mjs [waitlist endpoint]
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
const src = join(here, "site");
export const config = JSON.parse(readFileSync(join(here, "config.json"), "utf8"));

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function https(name, value) {
  if (!value) return "";
  const u = URL.canParse(value) ? new URL(value) : null;
  if (u?.protocol !== "https:") throw new Error(`config.json: ${name} must be an https address`);
  return u.href;
}

/** Fills {{name}} and keeps {{#name}}…{{/name}} or {{^name}}…{{/name}} blocks. */
export function fill(html, values) {
  const get = (k) => {
    if (!(k in values)) throw new Error(`index.html: unknown value ${k}`);
    return values[k];
  };
  return html
    .replace(/\{\{([#^])(\w+)\}\}([\s\S]*?)\{\{\/\2\}\}/g, (_, kind, k, body) =>
      (kind === "#") === Boolean(get(k)) ? body : "",
    )
    .replace(/\{\{(\w+)\}\}/g, (_, k) => esc(get(k)));
}

export function build({ endpoint = "", out = join(here, "dist"), ...overrides } = {}) {
  const c = { ...config, ...overrides };
  const site = https("site", c.site);
  if (!site.endsWith("/")) throw new Error("config.json: site must end with /");
  const base = new URL(site).pathname;
  if (c.video && !existsSync(join(src, "media", c.video))) throw new Error(`config.json: no media/${c.video}`);

  // Assets go in a folder named for their content, so they can be cached forever.
  const files = readdirSync(src, { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile() && f.name !== "index.html")
    .map((f) => join(f.parentPath, f.name).slice(src.length + 1))
    .sort();
  const hash = createHash("sha256");
  for (const f of files) hash.update(f).update(readFileSync(join(src, f)));
  const dir = `assets/${hash.digest("hex").slice(0, 12)}`;

  const html = fill(readFileSync(join(src, "index.html"), "utf8"), {
    site,
    assets: `${base}${dir}/`,
    share: `${site}${dir}/media/share.jpg`,
    endpoint: endpoint && endpoint.replace(/\/?$/, "/"),
    selfHost: https("selfHostUrl", c.selfHostUrl),
    contact: c.contact,
    video: c.video,
    year: new Date().getFullYear(),
  });

  rmSync(out, { recursive: true, force: true });
  mkdirSync(join(out, dir), { recursive: true });
  for (const f of files) cpSync(join(src, f), join(out, dir, f));
  writeFileSync(join(out, "index.html"), html);
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) console.log(`Built ${build({ endpoint: process.argv[2] })}`);
