/**
 * The /demo runtime: one real bashkit sandbox and the tool namespaces that
 * dispatch into it — all inside the visitor's tab.
 *
 * Everything here is the shipped product's own code. `@aprovan/native/bashkit`
 * is the driver the gateway runs for its credentialless sandbox default; it is
 * browser-safe because its only `node:*` imports sit behind a runtime check for
 * `process.versions.node`, so in a tab it takes the `initBashkit()` branch and
 * fetches the WebAssembly binary over HTTP. Nothing is stubbed: `ls -la` on this
 * page runs through the same interpreter that answers a workflow's
 * `sandbox.exec`.
 *
 * The one host-side liberty is the `id` default. Every driver operation is keyed
 * by a sandbox id, which in production the workspace binds on the caller's
 * behalf; here the page owns exactly one sandbox, so the dispatcher fills the id
 * in when a call omits it. That is what lets the demo script read
 * `tools.sandbox.exec({ command })` instead of threading an opaque id through
 * every example.
 *
 * The module is deliberately import-light at the top: the 6 MB interpreter is
 * behind the dynamic import in {@link loadRuntime}, so it never lands in the
 * initial bundle.
 *
 * One packaging note lives here because there is nowhere better for it: the
 * root `pnpm.overrides` pin of `@everruns/bashkit-wasm` to 0.15.0 is
 * load-bearing. `@aprovan/native@0.1.0` depends on `^0.14.4`, which cannot
 * resolve to 0.15.0, so without the override the tree holds two interpreters
 * and the page ships whichever one the driver happened to link — 6 MB of
 * WebAssembly decided by hoisting order. Drop the override only when native
 * publishes a release that widens the range.
 */

/** Working directory of the demo sandbox — also the terminal's prompt. */
export const WORKDIR = "/work";

type Client = Awaited<
  ReturnType<typeof import("@aprovan/native/bashkit").createBashkitClient>
>;

/** One entry of the filesystem pane's listing. */
export interface FileEntry {
  path: string;
  size: number;
  hash: string;
}

/** What the terminal shows for one command. */
export interface ExecOutput {
  exitCode: number;
  stdout: string;
  stderr: string;
  durationMs: number;
}

/**
 * A tool call, flattened to the shape the proxy layers agree on: a namespace,
 * a dotted procedure, and one arguments object.
 */
export type ToolDispatch = (
  namespace: string,
  procedure: string,
  args: Record<string, unknown>,
) => Promise<unknown>;

export interface DemoRuntime {
  /** The live sandbox id — shown in the UI so the visitor can see it is real. */
  sandboxId: string;
  /** Which bashkit build actually answered, for the "is this real" question. */
  provider: string;
  call: ToolDispatch;
  exec(command: string): Promise<ExecOutput>;
  listFiles(): Promise<FileEntry[]>;
  /** Fires after any call that could have changed the filesystem. */
  subscribe(listener: () => void): () => void;
}

/** Procedures after which the filesystem pane must re-read. */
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

let runtime: Promise<DemoRuntime> | undefined;

/**
 * Boot the interpreter and open the demo's sandbox. Idempotent, and reset on
 * failure so a flaky first load (a WASM fetch that lost the network, say) can
 * be retried by the error pane's button rather than poisoning the page.
 */
export function loadRuntime(): Promise<DemoRuntime> {
  if (!runtime) {
    runtime = boot().catch((error: unknown) => {
      runtime = undefined;
      throw error;
    });
  }
  return runtime;
}

async function boot(): Promise<DemoRuntime> {
  const { createBashkitClient } = await import("@aprovan/native/bashkit");
  const client = await createBashkitClient();
  const instance = await client.create({
    workdir: WORKDIR,
    // The driver evicts on a lazy TTL sweep; a day is longer than any tab.
    ttlSeconds: 86_400,
  });

  const listeners = new Set<() => void>();
  const notify = (): void => {
    for (const listener of listeners) listener();
  };

  const call: ToolDispatch = async (namespace, procedure, args) => {
    const handler = namespaces[namespace]?.[procedure];
    if (!handler) {
      throw new Error(`No such tool: ${namespace}.${procedure}`);
    }
    try {
      return await handler(client, instance.id, args);
    } finally {
      if (MUTATIONS.has(`${namespace}.${procedure}`)) notify();
    }
  };

  return {
    sandboxId: instance.id,
    provider: `bashkit (${client.capabilities.hashes ? "sha256 manifests" : "no hashes"})`,
    call,
    async exec(command) {
      const result = await client.exec({ id: instance.id, command });
      notify();
      return result;
    },
    async listFiles() {
      return client.listFiles({ id: instance.id });
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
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
 * `sandbox` is the `@utdk/sandbox` driver verbatim — the demo adds nothing but
 * the bound id. `vfs` is a real adapter written against the `@utdk/vfs` client
 * contract (read/write/delete/list/stat) over the same interpreter filesystem,
 * so a widget can hold a plain file API without knowing a sandbox exists.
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
