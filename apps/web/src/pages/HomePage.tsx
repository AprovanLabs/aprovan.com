/**
 * aprovan.com home — the Aprovan Registry launch page.
 *
 * Positioned as a developer tool, not an agency: the hero states what the
 * product does, the code sample proves it, and the first CTA is the playground.
 * Client work lives at /work.
 */
import { ArrowRight, Boxes, Github, KeyRound, Linkedin, Repeat } from "lucide-react";
import { CodeSample } from "../components/CodeSample";
import { CopyCommand } from "../components/CopyCommand";
import { GITHUB_URL, SiteLayout } from "../components/SiteLayout";
import Folderol from "../components/Folderol";
import logoText from "../resources/logo/logo-text.svg";

const INSTALL = "npx @aprovan/workspace start";

// ---------------------------------------------------------------------------
// How it works — the mechanism, for a reader deciding whether the claim is real
// ---------------------------------------------------------------------------

const MECHANICS = [
  {
    title: "Generated, not hand-written",
    body: "2,566 API specs in the catalog, 56 generated into typed TypeScript packages — named types, JSDoc, and links straight to the vendor's own docs.",
    icon: <Boxes className="size-5" />,
  },
  {
    title: "Credentials stay server-side",
    body: "The sandbox never holds a token. The model emits the call; the gateway resolves your workspace credential and injects it at dispatch. That's structural, not a policy.",
    icon: <KeyRound className="size-5" />,
  },
  {
    title: "Runs anywhere, same contract",
    body: "Browser sandbox, gateway isolate, or a conventional MCP server if that's what fits your setup. One command to self-host the lot.",
    icon: <Repeat className="size-5" />,
  },
];

// ---------------------------------------------------------------------------
// Get started — three paths, ascending commitment
// ---------------------------------------------------------------------------

const PATHS = [
  {
    label: "Try it now",
    command: null,
    href: "/registry/",
    body: "The playground, in your browser. Nothing to install.",
  },
  {
    label: "Run it yourself",
    command: INSTALL,
    href: GITHUB_URL,
    body: "The whole platform on your laptop — chat, apps, workflows, MCP, and the gateway in one process.",
  },
  {
    label: "Just the SDKs",
    command: "npm i @utdk/clients",
    href: "https://www.npmjs.com/package/@utdk/clients",
    body: "The generated provider clients on their own, for an agent you've already built.",
  },
];

export default function HomePage() {
  return (
    <SiteLayout current="home">
      {/* Wave banner — the original hero, kept as identity */}
      <section className="mx-auto mt-4 w-full max-w-6xl px-4">
        <div className="relative flex overflow-hidden rounded-sm bg-brand py-10">
          <img
            alt="Aprovan"
            className="relative z-10 mx-auto mb-8 h-14 sm:h-20"
            src={logoText}
          />
          <Folderol className="absolute bottom-0 left-0" />
        </div>
      </section>

      {/* Hero */}
      <section className="mx-auto w-full max-w-6xl px-4 pb-16 pt-10 sm:pt-14">
        {/* min-w-0 on both children: a grid item defaults to min-width:auto, so
            the long code lines in <CodeSample> would otherwise widen the track
            past the viewport and scroll the whole page sideways on mobile. */}
        <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,32rem)] lg:items-center">
          <div className="min-w-0">
            <h1 className="max-w-2xl text-4xl font-semibold tracking-tight sm:text-6xl">
              Every API is an SDK.
            </h1>
            <p className="mt-6 max-w-xl text-lg text-muted-foreground">
              Your agent writes code, not tool calls. 56 providers, 10,329
              operations, generated into typed TypeScript. Credentials never
              leave your gateway.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <a
                className="inline-flex h-10 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
                href="/registry/"
              >
                Try the playground
                <ArrowRight className="size-4" />
              </a>
              <CopyCommand command={INSTALL} />
            </div>
            <a
              className="mt-4 inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
              href={GITHUB_URL}
              rel="noreferrer"
              target="_blank"
            >
              <Github className="size-4" />
              View on GitHub
            </a>
          </div>

          <CodeSample className="min-w-0" />
        </div>
      </section>

      {/* How it works */}
      <section className="border-t bg-muted/30 py-20" id="how-it-works">
        <div className="mx-auto w-full max-w-6xl px-4">
          <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">
            How it works
          </h2>
          <p className="mt-2 max-w-xl text-muted-foreground">
            Give the model a typed SDK instead of a list of tools, and let it
            write code.
          </p>
          <div className="mt-10 grid gap-6 md:grid-cols-3">
            {MECHANICS.map((item) => (
              <div
                className="flex flex-col rounded-xl border bg-card p-6"
                key={item.title}
              >
                <span className="inline-flex size-10 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                  {item.icon}
                </span>
                <h3 className="mt-4 text-lg font-semibold">{item.title}</h3>
                <p className="mt-2 text-sm text-muted-foreground">{item.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Get started */}
      <section className="py-20" id="get-started">
        <div className="mx-auto w-full max-w-6xl px-4">
          <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">
            Get started
          </h2>
          <p className="mt-2 max-w-xl text-muted-foreground">
            Free and self-hosted. Source available under MIT.
          </p>
          <div className="mt-10 grid gap-6 md:grid-cols-3">
            {PATHS.map((path) => (
              <div
                className="flex flex-col rounded-xl border bg-card p-6"
                key={path.label}
              >
                <h3 className="text-base font-semibold">{path.label}</h3>
                <p className="mt-2 flex-1 text-sm text-muted-foreground">
                  {path.body}
                </p>
                <div className="mt-5">
                  {path.command ? (
                    <CopyCommand command={path.command} />
                  ) : (
                    <a
                      className="inline-flex h-10 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
                      href={path.href}
                    >
                      Open the playground
                      <ArrowRight className="size-4" />
                    </a>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Contact */}
      <section className="border-t bg-muted/30 py-16" id="contact">
        <div className="mx-auto flex w-full max-w-6xl flex-col items-start gap-6 px-4 sm:flex-row sm:items-center">
          <div>
            <h2 className="text-xl font-semibold tracking-tight">
              Questions, bugs, or want to add a provider?
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Open a discussion or an issue — both are read.
            </p>
          </div>
          <div className="flex flex-wrap gap-3 sm:ml-auto">
            <a
              className="inline-flex h-10 items-center gap-2 rounded-lg border px-4 text-sm font-medium transition-colors hover:bg-muted"
              href={`${GITHUB_URL}/discussions`}
              rel="noreferrer"
              target="_blank"
            >
              Discussions
            </a>
            <a
              className="inline-flex h-10 items-center gap-2 rounded-lg border px-4 text-sm font-medium transition-colors hover:bg-muted"
              href={`${GITHUB_URL}/issues`}
              rel="noreferrer"
              target="_blank"
            >
              Issues
            </a>
            <a
              aria-label="Aprovan on GitHub"
              className="inline-flex size-10 items-center justify-center rounded-lg border transition-colors hover:bg-muted"
              href="https://github.com/AprovanLabs"
              rel="noreferrer"
              target="_blank"
            >
              <Github className="size-4" />
            </a>
            <a
              aria-label="Aprovan on LinkedIn"
              className="inline-flex size-10 items-center justify-center rounded-lg border transition-colors hover:bg-muted"
              href="https://www.linkedin.com/company/aprovan"
              rel="noreferrer"
              target="_blank"
            >
              <Linkedin className="size-4" />
            </a>
          </div>
        </div>
      </section>
    </SiteLayout>
  );
}
