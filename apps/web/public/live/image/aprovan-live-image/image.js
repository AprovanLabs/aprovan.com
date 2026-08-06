/**
 * Setup half of the Live panel's patchwork image.
 *
 * Patchwork imports this file from `main` and calls `setup(container)` before a
 * widget mounts. All it does is install the stylesheet the scenario widgets are
 * written against — the real shadcn image does the same thing with Tailwind and
 * a theme block, an order of magnitude larger.
 *
 * Served verbatim out of `public/`, so it is plain ES2022 with no build step and
 * no imports. The colours are the host page's own custom properties, which is
 * why a mounted widget follows the site's light/dark theme for free.
 */

const STYLE_ID = "aprovan-live-image-theme";

const CSS = `
.patchwork-widget {
  font: inherit;
  color: var(--foreground);
  display: grid;
  gap: 0.75rem;
}
.patchwork-widget * { box-sizing: border-box; min-width: 0; }
.pw-row { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem; }
.pw-muted { color: var(--muted-foreground); font-size: 0.8125rem; }
.pw-label {
  display: grid;
  gap: 0.25rem;
  font-size: 0.75rem;
  color: var(--muted-foreground);
}
.pw-input, .pw-textarea {
  width: 100%;
  font: inherit;
  color: var(--foreground);
  background: var(--background);
  border: 1px solid var(--border);
  border-radius: calc(var(--radius) - 2px);
  padding: 0.4rem 0.6rem;
}
.pw-textarea { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 0.8125rem; }
.pw-input:focus-visible, .pw-textarea:focus-visible { outline: 2px solid var(--ring); outline-offset: 1px; }
.pw-button {
  font: inherit;
  font-size: 0.8125rem;
  font-weight: 500;
  cursor: pointer;
  border: 1px solid var(--border);
  border-radius: calc(var(--radius) - 2px);
  background: var(--secondary);
  color: var(--secondary-foreground);
  padding: 0.35rem 0.75rem;
}
.pw-button:hover { border-color: var(--brand); }
.pw-button:disabled { opacity: 0.5; cursor: default; }
.pw-button[data-variant="primary"] { background: var(--brand); border-color: var(--brand); color: white; }
.pw-list { display: grid; gap: 0.125rem; }
.pw-file {
  display: flex;
  gap: 0.5rem;
  align-items: baseline;
  justify-content: space-between;
  width: 100%;
  font: inherit;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 0.8125rem;
  text-align: left;
  cursor: pointer;
  border: 1px solid transparent;
  border-radius: calc(var(--radius) - 4px);
  background: transparent;
  color: inherit;
  padding: 0.25rem 0.5rem;
}
.pw-file:hover { background: var(--muted); }
.pw-file[aria-current="true"] { background: var(--muted); border-color: var(--border); }
.pw-pre {
  margin: 0;
  overflow-x: auto;
  max-height: 11rem;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 0.75rem;
  line-height: 1.5;
  border: 1px solid var(--border);
  border-radius: calc(var(--radius) - 2px);
  background: var(--muted);
  padding: 0.6rem 0.75rem;
}
.pw-bar { display: grid; grid-template-columns: 5rem 1fr auto; gap: 0.5rem; align-items: center; font-size: 0.8125rem; }
/* Both are spans so the widget markup stays inline-friendly; the track is a
   grid item and blockified for free, but the fill has to be told, or its
   percentage width is silently dropped and every bar renders empty. */
.pw-bar-track { display: block; height: 0.5rem; border-radius: 999px; background: var(--muted); overflow: hidden; }
.pw-bar-fill { display: block; height: 100%; background: var(--brand); border-radius: 999px; }
.pw-note { font-size: 0.75rem; color: var(--muted-foreground); }
.pw-error { font-size: 0.8125rem; color: var(--destructive); }
`;

export function setup() {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = CSS;
  document.head.appendChild(style);
}
