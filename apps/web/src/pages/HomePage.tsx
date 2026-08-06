/**
 * aprovan.com home — the Aprovan Registry launch page.
 *
 * Positioned as a developer tool, not an agency: the hero states what the
 * product does, the code sample proves it, and the first CTA is the playground.
 * Client work lives at /work.
 */
import { ArrowRight, Boxes, Github, KeyRound, Linkedin, Repeat } from "lucide-react";
import { CopyCommand } from "../components/CopyCommand";
import { LivePanel } from "../components/live/LivePanel";
import { DISCUSSIONS_URL, GITHUB_URL, SiteLayout } from "../components/SiteLayout";
import Folderol from "../components/Folderol";
import logoText from "../resources/logo/logo-text.svg";

const INSTALL = "npx @aprovan/workspace start";

// ---------------------------------------------------------------------------
// How it works — the mechanism, for a reader deciding whether the claim is real
// ---------------------------------------------------------------------------

interface Mechanic {
  title: string;
  body: string;
  footnote?: string;
  icon: React.ReactNode;
}

const MECHANICS: Mechanic[] = [
  {
    title: "Generated, not hand-written",
    body: "2,566 API specs in the catalog, 56 generated into typed TypeScript packages — named types, JSDoc, and links straight to the vendor's own docs.",
    icon: <Boxes className="size-5" />,
  },
  {
    title: "Credentials stay server-side",
    body: "The sandbox never holds a token. The model emits the call; the gateway resolves your workspace credential and injects it at dispatch. That's structural, not a policy.",
    footnote:
      "And you choose where they rest: AWS KMS envelope encryption, a local AES-256-GCM key, or plaintext for dev.",
    icon: <KeyRound className="size-5" />,
  },
  {
    title: "Runs anywhere, same contract",
    body: "Browser sandbox, gateway isolate, or a conventional MCP server if that's what fits your setup. One command to self-host the lot.",
    icon: <Repeat className="size-5" />,
  },
];

// ---------------------------------------------------------------------------
// Install channels. Every command here is real and verified — do not add one
// that has not been run from a clean machine.
// ---------------------------------------------------------------------------

interface Channel {
  label: string;
  body: string;
  command?: string;
  cta?: { label: string; href: string };
  note?: string;
}

const CHANNELS: Channel[] = [
  {
    label: "Local CLI",
    body: "The whole platform in one process — chat, apps, workflows, MCP, and the credential gateway. Persists to ~/.aprovan.",
    command: INSTALL,
    note: "Node 20+",
  },
  {
    label: "Docker",
    body: "The same image we run in production, on your machine. Nothing to build.",
    command: "docker run -p 4000:4000 ghcr.io/aprovanlabs/workspace",
    note: "Public on GHCR — no login",
  },
  {
    label: "Hosted",
    body: "Our instance, nothing to install. Sign in and connect a provider.",
    cta: { label: "Open the app", href: "/chat/" },
    note: "Free while in preview",
  },
  {
    label: "Just the SDKs",
    body: "The generated provider clients on their own, for an agent you have already built.",
    command: "npm i @utdk/clients",
    cta: { label: "Browse all 56 providers", href: "/registry/" },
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

      {/* Hero — headline, subhead and CTAs as one block. The Live panel used to
          sit in a 32rem column beside it, which read as an illustration pinned
          to the headline and left the panel cramped. It now gets the full
          measure below, where it is the thing on the page rather than a margin
          note next to it. */}
      <section className="mx-auto w-full max-w-6xl px-4 pt-10 sm:pt-14">
        <div className="min-w-0 max-w-3xl">
          <h1 className="text-4xl font-semibold tracking-tight sm:text-6xl">
            Every API is an SDK.
          </h1>
          <p className="mt-6 max-w-xl text-lg text-muted-foreground">
            Your agent writes code, not tool calls. 56 providers, 10,329
            operations, generated into typed TypeScript. Credentials never leave
            your gateway.
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-3">
            <a
              className="inline-flex h-10 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
              href="/registry/"
            >
              Try the playground
              <ArrowRight className="size-4" />
            </a>
            <CopyCommand className="w-auto" command={INSTALL} />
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
      </section>

      {/* The Live panel, full measure. `min-w-0` is load-bearing: the long code
          lines inside it would otherwise widen the container past the viewport
          and scroll the whole document sideways on a phone. */}
      <section className="mx-auto w-full max-w-6xl px-4 pb-16 pt-10 sm:pt-12">
        <LivePanel className="min-w-0" />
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
                {item.footnote ? (
                  <p className="mt-3 border-t pt-3 text-xs text-muted-foreground">
                    {item.footnote}
                  </p>
                ) : null}
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Install channels */}
      <section className="py-20" id="get-started">
        <div className="mx-auto w-full max-w-6xl px-4">
          <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">
            Run it your way
          </h2>
          <p className="mt-2 max-w-xl text-muted-foreground">
            Same code on all four. Self-hosting is free and MIT — nothing is
            held back for the hosted version.
          </p>
          <div className="mt-10 grid gap-6 sm:grid-cols-2">
            {CHANNELS.map((channel) => (
              <div
                className="flex min-w-0 flex-col rounded-xl border bg-card p-6"
                key={channel.label}
              >
                <div className="flex items-center gap-2">
                  <h3 className="text-base font-semibold">{channel.label}</h3>
                  {channel.note ? (
                    <span className="rounded-full border px-2 py-0.5 text-[0.6875rem] text-muted-foreground">
                      {channel.note}
                    </span>
                  ) : null}
                </div>
                <p className="mt-2 flex-1 text-sm text-muted-foreground">
                  {channel.body}
                </p>
                <div className="mt-5 flex min-w-0 flex-col items-start gap-3">
                  {channel.command ? (
                    <CopyCommand className="sm:text-xs" command={channel.command} />
                  ) : null}
                  {channel.cta ? (
                    <a
                      className="inline-flex items-center gap-1.5 text-sm font-medium transition-colors hover:text-brand"
                      href={channel.cta.href}
                    >
                      {channel.cta.label}
                      <ArrowRight className="size-4" />
                    </a>
                  ) : null}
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
              href={DISCUSSIONS_URL}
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
