/**
 * Shared chrome for the marketing pages (home, work, demo): the app header and
 * the footer. Extracted when /work split out of the home page so the two cannot
 * drift apart.
 */
import { AppHeader, type AppNavLink } from "@aprovan/ui/shell";
import { HeaderSession } from "./HeaderSession";

/** Source for the registry/UTDK packages — what the launch points at. */
export const GITHUB_URL = "https://github.com/AprovanLabs/registry";

/**
 * Discussions live on the product-host repo, not the registry repo — one
 * inbox for the whole platform rather than one per package boundary.
 */
export const DISCUSSIONS_URL = "https://github.com/AprovanLabs/aprovan/discussions";

function nav(current: string): AppNavLink[] {
  return [
    { label: "Home", href: "/", current: current === "home" },
    { label: "Demo", href: "/demo/", current: current === "demo" },
    { label: "Chat", href: "/chat/" },
    { label: "Registry", href: "/registry/" },
    { label: "Work", href: "/work/", current: current === "work" },
  ];
}

export function SiteLayout({
  current,
  children,
}: {
  current: "home" | "work" | "demo";
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-h-dvh flex-col">
      <AppHeader
        homeHref="/"
        links={nav(current)}
        logo={<img alt="" className="size-7" src="/logo-bw.png" />}
      >
        <HeaderSession />
      </AppHeader>

      {children}

      <footer className="mt-auto border-t py-8">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-4 text-sm text-muted-foreground">
          <span className="flex items-center gap-2">
            <img alt="" className="size-5" src="/logo-bw.png" />
            Aprovan &copy; {new Date().getFullYear()}
          </span>
          <a className="hover:text-foreground" href="/demo/">
            Demo
          </a>
          <a className="hover:text-foreground" href="/registry/">
            Registry
          </a>
          <a className="hover:text-foreground" href="/chat/">
            Chat
          </a>
          <a className="hover:text-foreground" href="/work/">
            Work
          </a>
          <a
            className="hover:text-foreground"
            href={GITHUB_URL}
            rel="noreferrer"
            target="_blank"
          >
            GitHub
          </a>
          <a className="ml-auto hover:text-foreground" href="/privacy-policy/">
            Privacy Policy
          </a>
        </div>
      </footer>
    </div>
  );
}
