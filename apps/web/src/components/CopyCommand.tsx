/**
 * Click-to-copy install command. Used as a secondary CTA on the home page —
 * for a dev tool, "copy the command" converts better than "read more".
 */
import { Check, Copy } from "lucide-react";
import { useEffect, useState } from "react";

/**
 * Copy `text`, preferring the async Clipboard API and falling back to a
 * throwaway <textarea> + execCommand. The fallback matters: the Clipboard API
 * needs a secure context and a permission the browser can refuse, and a
 * primary CTA that silently does nothing is worse than an old API.
 */
async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // fall through
  }
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.cssText = "position:fixed;top:0;left:-9999px;opacity:0";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

export function CopyCommand({
  command,
  className = "",
}: {
  command: string;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const id = setTimeout(() => setCopied(false), 1600);
    return () => clearTimeout(id);
  }, [copied]);

  return (
    <button
      aria-label={`Copy "${command}" to clipboard`}
      className={`group flex h-10 w-full max-w-full items-center gap-2 rounded-lg border bg-card px-3 text-left font-mono text-xs transition-colors hover:bg-muted sm:text-sm ${className}`}
      onClick={() => {
        void copyText(command).then((ok) => ok && setCopied(true));
      }}
      type="button"
    >
      <span aria-hidden className="shrink-0 text-muted-foreground">
        $
      </span>
      {/* The command scrolls inside its own track; the icon stays pinned so a
          long command never pushes the affordance out of the card. */}
      <span className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {command}
      </span>
      {copied ? (
        <Check aria-hidden className="size-3.5 shrink-0 text-brand" />
      ) : (
        <Copy
          aria-hidden
          className="size-3.5 shrink-0 text-muted-foreground transition-colors group-hover:text-foreground"
        />
      )}
      <span aria-live="polite" className="sr-only">
        {copied ? "Copied" : ""}
      </span>
    </button>
  );
}
