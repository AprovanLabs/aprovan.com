/**
 * Bring-your-own-key storage for the anonymous demo path.
 *
 * sessionStorage, NOT localStorage, and that is the entire design:
 *
 *   - The key must survive a re-render and a route change, or the demo is
 *     unusable — hence storage rather than React state alone.
 *   - It must NOT survive the tab closing. A visitor who pastes a key into a
 *     marketing page has not agreed to leave it on the machine, and a key we
 *     persisted is a key we are responsible for. sessionStorage is scoped to
 *     the tab and cleared when it closes.
 *   - It never leaves the browser except in the `Authorization` header of a
 *     request to the provider the visitor chose. Nothing here writes it to a
 *     trace, a log, or an analytics payload; see lib/trace/redact.ts.
 *
 * Every access is wrapped: Safari private mode and hardened-privacy settings
 * throw on `sessionStorage` access rather than returning null, and a marketing
 * page must not white-screen because a visitor locked down their browser.
 */

import type { ProviderId } from "./providers";

const PREFIX = "aprovan.demo.byok.";

function storage(): Storage | null {
  try {
    if (typeof globalThis === "undefined") return null;
    const store = (globalThis as { sessionStorage?: Storage }).sessionStorage;
    if (!store) return null;
    // Touch it: some browsers only throw on first use.
    const probe = `${PREFIX}__probe__`;
    store.setItem(probe, "1");
    store.removeItem(probe);
    return store;
  } catch {
    return null;
  }
}

/** True when the visitor's browser will let us hold a key for this tab. */
export function isByokStorageAvailable(): boolean {
  return storage() !== null;
}

export function readByokKey(provider: ProviderId): string | null {
  const store = storage();
  if (!store) return null;
  try {
    const value = store.getItem(PREFIX + provider);
    return value && value.trim() ? value : null;
  } catch {
    return null;
  }
}

/** Store a key for this tab only. Empty/blank input forgets it instead. */
export function saveByokKey(provider: ProviderId, key: string): void {
  const store = storage();
  if (!store) return;
  const trimmed = key.trim();
  try {
    if (!trimmed) store.removeItem(PREFIX + provider);
    else store.setItem(PREFIX + provider, trimmed);
  } catch {
    /* storage unavailable — the key simply won't persist */
  }
}

/** The "forget key" control. */
export function forgetByokKey(provider: ProviderId): void {
  const store = storage();
  if (!store) return;
  try {
    store.removeItem(PREFIX + provider);
  } catch {
    /* nothing to do */
  }
}

/** Forget every stored key — used by a global "clear my key" affordance. */
export function forgetAllByokKeys(): void {
  const store = storage();
  if (!store) return;
  try {
    const keys: string[] = [];
    for (let index = 0; index < store.length; index += 1) {
      const name = store.key(index);
      if (name && name.startsWith(PREFIX)) keys.push(name);
    }
    for (const name of keys) store.removeItem(name);
  } catch {
    /* nothing to do */
  }
}

/** Which providers currently have a key in this tab. */
export function storedByokProviders(): ProviderId[] {
  const store = storage();
  if (!store) return [];
  const found: ProviderId[] = [];
  try {
    for (let index = 0; index < store.length; index += 1) {
      const name = store.key(index);
      if (name?.startsWith(PREFIX)) found.push(name.slice(PREFIX.length) as ProviderId);
    }
  } catch {
    return [];
  }
  return found;
}

/**
 * A display-safe fingerprint of a key: enough to confirm which key is loaded,
 * not enough to reconstruct it. Use this anywhere a key would otherwise be
 * rendered.
 */
export function maskKey(key: string): string {
  const trimmed = key.trim();
  if (trimmed.length <= 8) return "••••";
  return `${trimmed.slice(0, 3)}…${trimmed.slice(-4)}`;
}
