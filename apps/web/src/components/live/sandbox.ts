/**
 * One bashkit sandbox, shared by every scenario for the life of the page.
 *
 * This is the /demo runtime, moved: `@aprovan/native/bashkit` is the driver the
 * gateway runs for its credentialless sandbox default, and it is browser-safe
 * because its only `node:*` imports sit behind a `process.versions.node` check,
 * so in a tab it takes the `initBashkit()` branch and fetches the WebAssembly
 * binary over HTTP. Nothing here is stubbed: `awk` on this page runs through the
 * same interpreter that answers a workflow's `sandbox.exec`.
 *
 * Import discipline matters more than usual. Only `@aprovan/native/bashkit` is
 * ever imported — never the bare package or `/host`, whose `dist/host/executor.js`
 * has top-level `node:child_process` and `node:fs` imports that a Vite browser
 * build cannot resolve.
 *
 * Two lifetimes, deliberately separate:
 *
 *   - **The client** (and with it the 6 MB WASM binary) is fetched at most once
 *     per page and never released; there is no way to un-download it and a
 *     reset that re-paid for it would be a lie about what reset costs.
 *   - **The sandbox instance** is what reset destroys and recreates. That is
 *     the thing the panel's shared-state claim rests on: a file written by
 *     scenario 2 is still there for scenario 4, and gone after reset.
 *
 * One packaging note lives here because there is nowhere better for it: the
 * root `pnpm.overrides` pin of `@everruns/bashkit-wasm` to 0.15.0 is
 * load-bearing. `@aprovan/native@0.1.0` depends on `^0.14.4`, which cannot
 * resolve to 0.15.0, so without the override the tree holds two interpreters
 * and the page ships whichever one the driver happened to link — 6 MB of
 * WebAssembly decided by hoisting order. Drop the override only when native
 * publishes a release that widens the range.
 */

/** Working directory of the shared sandbox. */
export const WORKDIR = "/work";

type Client = Awaited<
  ReturnType<typeof import("@aprovan/native/bashkit").createBashkitClient>
>;

/** One entry of the Files tab's listing. */
export interface FileEntry {
  path: string;
  size: number;
  hash: string;
}

export interface ExecOutput {
  exitCode: number;
  stdout: string;
  stderr: string;
  durationMs: number;
}

export interface LiveSandbox {
  /** The live sandbox id — shown in the UI so the visitor can see it is real. */
  id: string;
  /** Bumped on every reset, so callers can tell one sandbox from the next. */
  generation: number;
  /** Dispatch one `namespace.procedure` into the interpreter. */
  call(
    namespace: string,
    procedure: string,
    args: Record<string, unknown>,
  ): Promise<unknown>;
  listFiles(): Promise<FileEntry[]>;
  /** Fires after any call that could have changed the filesystem. */
  subscribe(listener: () => void): () => void;
  destroy(): Promise<void>;
}

/** Procedures after which a files listing must be re-read. */
const MUTATIONS = new Set([
  "sandbox.exec",
  "sandbox.writeFile",
  "sandbox.deleteFile",
  "vfs.write",
  "vfs.delete",
]);

/** Single-quote a value for the interpreter. */
function quote(value: string): string {
  return `'${value.replace(/'/gu, `'\\''`)}'`;
}

let client: Promise<Client> | undefined;
let sandbox: Promise<LiveSandbox> | undefined;
let generation = 0;

/** True once the interpreter binary has actually been fetched and started. */
export function isInterpreterLoaded(): boolean {
  return client !== undefined;
}

const ready = new Set<(live: LiveSandbox) => void>();

/**
 * Fires whenever a sandbox finishes booting — the first time the interpreter
 * loads, and again after every {@link resetSandbox}.
 *
 * The panel's file view needs this because it is always on screen but must
 * never be the thing that pays for the 6 MB interpreter. It renders "not
 * started yet" until something else boots the sandbox, and this is how it finds
 * out that that has happened without polling.
 */
export function onSandboxReady(listener: (live: LiveSandbox) => void): () => void {
  ready.add(listener);
  return () => ready.delete(listener);
}

/**
 * The shared sandbox, created on first use and reused after that.
 *
 * Idempotent, and reset on failure so a flaky first load (a WASM fetch that
 * lost the network) can be retried rather than poisoning the page.
 */
export function loadSandbox(): Promise<LiveSandbox> {
  if (!sandbox) {
    sandbox = boot().then(
      (live) => {
        for (const listener of ready) listener(live);
        return live;
      },
      (error: unknown) => {
        sandbox = undefined;
        throw error;
      },
    );
  }
  return sandbox;
}

/**
 * Destroy the current sandbox so the next {@link loadSandbox} opens an empty
 * one. The interpreter stays resident — see the lifetimes note above.
 */
export async function resetSandbox(): Promise<void> {
  const pending = sandbox;
  sandbox = undefined;
  if (!pending) return;
  // A boot that failed already cleared itself; swallowing here keeps reset
  // from re-throwing a failure the panel has shown once.
  await pending.then((live) => live.destroy()).catch(() => undefined);
}

async function boot(): Promise<LiveSandbox> {
  if (!client) {
    client = import("@aprovan/native/bashkit")
      .then(({ createBashkitClient }) => createBashkitClient())
      .catch((error: unknown) => {
        client = undefined;
        throw error;
      });
  }
  const live = await client;
  const instance = await live.create({
    workdir: WORKDIR,
    // The driver evicts on a lazy TTL sweep; a day is longer than any tab.
    ttlSeconds: 86_400,
  });

  generation += 1;
  const listeners = new Set<() => void>();
  const notify = (): void => {
    for (const listener of listeners) listener();
  };

  return {
    id: instance.id,
    generation,
    async call(namespace, procedure, args) {
      const handler = namespaces[namespace]?.[procedure];
      if (!handler) throw new Error(`No such tool: ${namespace}.${procedure}`);
      try {
        return await handler(live, instance.id, args);
      } finally {
        if (MUTATIONS.has(`${namespace}.${procedure}`)) notify();
      }
    },
    listFiles() {
      return live.listFiles({ id: instance.id });
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async destroy() {
      listeners.clear();
      await live.destroy({ id: instance.id });
    },
  };
}

// ---------------------------------------------------------------------------
// Namespaces
// ---------------------------------------------------------------------------

type Handler = (
  client: Client,
  id: string,
  args: Record<string, unknown>,
) => Promise<unknown>;

/**
 * `sandbox` is the `@utdk/sandbox` driver verbatim — the panel adds nothing but
 * the bound id, which in production the workspace binds on the caller's behalf.
 * `vfs` is a real adapter written against the `@utdk/vfs` client contract
 * (read/write/delete/list/stat) over the same interpreter filesystem, so a
 * widget can hold a plain file API without knowing a sandbox exists.
 */
const namespaces: Record<string, Record<string, Handler>> = {
  sandbox: {
    exec: (client, id, args) =>
      client.exec({ id, command: String(args["command"] ?? "") }),
    readFile: (client, id, args) =>
      client.readFile({ id, path: String(args["path"] ?? "") }),
    writeFile: (client, id, args) =>
      client.writeFile({
        id,
        path: String(args["path"] ?? ""),
        content: String(args["content"] ?? ""),
      }),
    deleteFile: (client, id, args) =>
      client.deleteFile({
        id,
        path: String(args["path"] ?? ""),
        recursive: args["recursive"] === true,
      }),
    listFiles: (client, id, args) =>
      client.listFiles({
        id,
        ...(args["path"] ? { path: String(args["path"]) } : {}),
      }),
    get: (client, id) => client.get({ id }),
  },

  vfs: {
    async read(client, id, args) {
      const file = await client.readFile({ id, path: String(args["path"] ?? "") });
      return {
        path: file.path,
        encoding: file.encoding,
        content: file.content,
        size: file.size,
        etag: file.hash,
      };
    },

    async write(client, id, args) {
      const entry = await client.writeFile({
        id,
        path: String(args["path"] ?? ""),
        content: String(args["content"] ?? ""),
      });
      return { path: entry.path, kind: "file", size: entry.size, etag: entry.hash };
    },

    async delete(client, id, args) {
      const path = String(args["path"] ?? "");
      const result = await client.deleteFile({ id, path });
      return { path, deleted: result.deleted };
    },

    /**
     * Delimiter listing by default, matching the contract: immediate children
     * only, with subtrees collapsed to one `directory` entry. The driver's
     * `listFiles` is always a full recursive walk, so the collapse happens here
     * — cheap, because the "filesystem" is a data structure in this tab.
     */
    async list(client, id, args) {
      const prefix = String(args["prefix"] ?? "").replace(/^\/+|\/+$/gu, "");
      const files = await client.listFiles({
        id,
        ...(prefix ? { path: prefix } : {}),
      });
      if (args["recursive"] === true) {
        return {
          entries: files.map((file) => ({
            path: file.path,
            kind: "file" as const,
            size: file.size,
            etag: file.hash,
          })),
        };
      }

      const head = prefix ? `${prefix}/` : "";
      const directories = new Set<string>();
      const entries: Array<Record<string, unknown>> = [];
      for (const file of files) {
        const rest = file.path.startsWith(head) ? file.path.slice(head.length) : file.path;
        const cut = rest.indexOf("/");
        if (cut === -1) {
          entries.push({
            path: file.path,
            kind: "file",
            size: file.size,
            etag: file.hash,
          });
        } else {
          directories.add(`${head}${rest.slice(0, cut)}`);
        }
      }
      for (const path of directories) entries.push({ path, kind: "directory" });
      entries.sort((a, b) => String(a["path"]).localeCompare(String(b["path"])));
      return { entries };
    },

    /**
     * There is no `stat` on the sandbox contract, so this asks the interpreter
     * the same way a shell script would. It is the one place the adapter is
     * visibly bash underneath.
     */
    async stat(client, id, args) {
      const path = String(args["path"] ?? "");
      const probe = await client.exec({
        id,
        command: `if [ -d ${quote(path)} ]; then echo directory; elif [ -f ${quote(path)} ]; then echo file; else echo missing; fi`,
      });
      const kind = probe.stdout.trim();
      if (kind === "missing") throw new Error(`No such path: ${path}`);
      if (kind === "directory") return { path, kind: "directory" };
      const file = await client.readFile({ id, path });
      return { path, kind: "file", size: file.size, etag: file.hash };
    },
  },
};
