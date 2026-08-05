/**
 * Deterministic traces for developing and verifying the viewer.
 *
 * These are built through the real {@link TraceRecorder} with an injected
 * clock, not hand-written JSON — so if the recorder's output shape drifts, the
 * fixtures drift with it and the scratch page shows the drift immediately.
 * Three shapes are covered because they are the three the viewer must never
 * get wrong: a clean run, a compile failure, and a failing tool call.
 */

import { TraceRecorder, type RuntimeEventLike } from "./recorder";
import type { RunTrace } from "./types";

const BASE = Date.UTC(2026, 7, 4, 12, 0, 0);

/** A clock that advances by a fixed script, so durations are reproducible. */
function scriptedClock(steps: readonly number[]): () => number {
  let index = 0;
  return () => {
    const step = steps[Math.min(index, steps.length - 1)] ?? 0;
    index += 1;
    return BASE + step;
  };
}

const REQUEST = "Show my six most recently updated GitHub repos as a bar chart of stars.";

const SOURCE_V1 = `export default function RepoStars() {
  const [repos, setRepos] = useState<Repo[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    tools.github.repos
      .listForUser({ username: "octocat", per_page: 6, sort: "updated" })
      .then(setRepos)
      .catch((e) => setError(String(e)));
  }, []);

  if (error) return <p className="text-sm text-red-600">{error}</p>;

  return (
    <ul className="space-y-1">
      {repos.map((repo) => (
        <li key={repo.name} className="flex items-center gap-2">
          <span className="w-32 truncate text-xs">{repo.name}</span>
          <span className="h-2 bg-neutral-800" style={{ width: repo.stargazers_count }} />
        </li>
      ))}
    </ul>
  );
}
`;

const SOURCE_V2 = `export default function RepoStars() {
  const [repos, setRepos] = useState<Repo[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    tools.github.repos
      .listForUser({ username: "octocat", per_page: 6, sort: "updated" })
      .then(setRepos)
      .catch((e) => setError(String(e)))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <p className="text-sm text-neutral-500">Loading…</p>;
  if (error) return <p className="text-sm text-red-600">{error}</p>;

  const max = Math.max(1, ...repos.map((r) => r.stargazers_count));

  return (
    <ul className="space-y-1">
      {repos.map((repo) => (
        <li key={repo.name} className="flex items-center gap-2">
          <span className="w-32 truncate text-xs">{repo.name}</span>
          <span
            className="h-2 rounded bg-neutral-800"
            style={{ width: \`\${(repo.stargazers_count / max) * 100}%\` }}
          />
        </li>
      ))}
    </ul>
  );
}
`;

const PROMPT_MESSAGES = [
  { role: "system" as const, content: "You write single-file React widgets.\nEmit one module, no prose." },
  { role: "user" as const, content: REQUEST },
];

/** The previous run — its source is what the successful run is diffed against. */
export function previousRunTrace(): RunTrace {
  const recorder = new TraceRecorder({
    request: REQUEST,
    runId: "run-demo-previous",
    now: scriptedClock([0, 10, 2_410, 2_420, 2_690, 2_700, 2_760, 2_770]),
  });
  const generation = recorder.beginGeneration({
    credentialMode: "gateway",
    provider: "anthropic",
    model: "claude-opus-5",
    messages: PROMPT_MESSAGES,
    temperature: 1,
  });
  generation.end({
    usage: { promptTokens: 412, completionTokens: 288, totalTokens: 700 },
    stopReason: "stop",
    rawCompletion: SOURCE_V1,
    source: SOURCE_V1,
  });
  const compile = recorder.beginCompile({
    compiler: "esbuild-wasm@0.27.2",
    inputBytes: SOURCE_V1.length,
  });
  compile.end({ outputBytes: 812 });
  recorder.beginRender({ target: "iframe" }).end();
  return recorder.finish("ok");
}

/** A clean run: generate → compile → two tool calls → render. */
export function successRunTrace(): RunTrace {
  const recorder = new TraceRecorder({
    request: REQUEST,
    runId: "run-demo-success",
    previousRunId: "run-demo-previous",
    now: scriptedClock([0, 12, 3_140, 3_150, 3_402, 3_410, 3_690, 3_700]),
    meta: { surface: "demo" },
  });

  const generation = recorder.beginGeneration({
    credentialMode: "byok",
    provider: "anthropic",
    model: "claude-opus-5",
    messages: PROMPT_MESSAGES,
    temperature: 1,
  });
  generation.end({
    usage: { promptTokens: 412, completionTokens: 344, totalTokens: 756 },
    stopReason: "stop",
    resolvedModel: "claude-opus-5",
    rawCompletion: "```tsx\n" + SOURCE_V2 + "```",
    source: SOURCE_V2,
  });

  const compile = recorder.beginCompile({
    compiler: "esbuild-wasm@0.27.2",
    inputBytes: SOURCE_V2.length,
  });
  compile.end({ outputBytes: 1_044 });

  for (const event of githubCallEvents(BASE + 3_420)) recorder.ingest(event);
  recorder.log("info", "octocat has 8 public repos");

  recorder.beginRender({ target: "iframe" }).end();
  return recorder.finish("ok");
}

/** The model emitted source esbuild refuses. The diagnostic must survive. */
export function compileFailureTrace(): RunTrace {
  const broken = SOURCE_V2.replace("const max = Math.max(1,", "const max = Math.max(1;");
  const recorder = new TraceRecorder({
    request: REQUEST,
    runId: "run-demo-compile-error",
    previousRunId: "run-demo-previous",
    now: scriptedClock([0, 8, 2_980, 2_990, 3_071]),
  });

  const generation = recorder.beginGeneration({
    credentialMode: "gateway",
    provider: "openai",
    model: "gpt-5.1",
    messages: PROMPT_MESSAGES,
  });
  generation.end({
    usage: { promptTokens: 412, completionTokens: 351 },
    stopReason: "stop",
    rawCompletion: broken,
    source: broken,
  });

  const compile = recorder.beginCompile({
    compiler: "esbuild-wasm@0.27.2",
    inputBytes: broken.length,
  });
  compile.fail(new Error("Build failed with 1 error"), {
    diagnostics: [
      {
        severity: "error",
        text: 'Expected ")" but found ";"',
        file: "widget.tsx",
        line: 17,
        column: 28,
        length: 1,
        lineText: "  const max = Math.max(1; ...repos.map((r) => r.stargazers_count));",
      },
    ],
  });

  return recorder.finish("error");
}

/** The widget compiled and mounted, but a tool call 500s after two retries. */
export function toolFailureTrace(): RunTrace {
  const recorder = new TraceRecorder({
    request: REQUEST,
    runId: "run-demo-tool-error",
    previousRunId: "run-demo-previous",
    now: scriptedClock([0, 9, 2_610, 2_620, 2_870, 2_880, 4_600, 4_610]),
  });

  const generation = recorder.beginGeneration({
    credentialMode: "gateway",
    provider: "anthropic",
    model: "claude-opus-5",
    messages: PROMPT_MESSAGES,
  });
  generation.end({
    usage: { promptTokens: 412, completionTokens: 344, totalTokens: 756 },
    stopReason: "stop",
    rawCompletion: SOURCE_V2,
    source: SOURCE_V2,
  });

  recorder
    .beginCompile({ compiler: "esbuild-wasm@0.27.2", inputBytes: SOURCE_V2.length })
    .end({ outputBytes: 1_044 });

  const start = BASE + 2_890;
  recorder.ingest({
    type: "call:start",
    callId: "call-1",
    provider: "github",
    operation: "repos.listForUser",
    args: { username: "octocat", per_page: 6, sort: "updated", api_key: "sk-should-never-appear" },
    ts: start,
  });
  recorder.setCallStatus("call-1", 503);
  recorder.ingest({
    type: "call:retry",
    callId: "call-1",
    provider: "github",
    operation: "repos.listForUser",
    attempt: 1,
    delayMs: 250,
    reason: "Gateway request failed (503)",
    ts: start + 260,
  });
  recorder.ingest({
    type: "call:retry",
    callId: "call-1",
    provider: "github",
    operation: "repos.listForUser",
    attempt: 2,
    delayMs: 500,
    reason: "Gateway request failed (503)",
    ts: start + 790,
  });
  recorder.ingest({
    type: "call:end",
    callId: "call-1",
    provider: "github",
    operation: "repos.listForUser",
    ok: false,
    durationMs: 1_640,
    error: "Gateway request failed (503)",
    ts: start + 1_640,
  });
  recorder.log("error", "repos.listForUser failed after 2 retries");

  recorder
    .beginRender({ target: "iframe" })
    .fail(new Error("Cannot read properties of undefined (reading 'map')"));

  return recorder.finish("error");
}

/** Two successful tool calls, as the runtime would emit them. */
function githubCallEvents(start: number): RuntimeEventLike[] {
  return [
    {
      type: "call:start",
      callId: "call-1",
      provider: "github",
      operation: "users.getByUsername",
      args: { username: "octocat" },
      ts: start,
    },
    {
      type: "call:end",
      callId: "call-1",
      provider: "github",
      operation: "users.getByUsername",
      ok: true,
      durationMs: 118,
      result: { login: "octocat", public_repos: 8 },
      ts: start + 118,
    },
    {
      type: "call:start",
      callId: "call-2",
      provider: "github",
      operation: "repos.listForUser",
      args: { username: "octocat", per_page: 6, sort: "updated" },
      ts: start + 124,
    },
    {
      type: "call:end",
      callId: "call-2",
      provider: "github",
      operation: "repos.listForUser",
      ok: true,
      durationMs: 141,
      result: [{ name: "hello-world", stargazers_count: 2_411 }],
      ts: start + 265,
    },
  ];
}
