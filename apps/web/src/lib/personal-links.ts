/**
 * Workspace and Laurelin are private apps. Their links are shown only to the
 * accounts they admit, so other signed-in users never land on a "No access"
 * page. This only decides visibility; each app enforces access itself.
 */
import { useAuth } from "@aprovan/ui/auth";

const PERSONAL_LINKS = [
  { label: "Workspace", href: "https://workspace.aprovan.com/" },
  {
    label: "Laurelin",
    href: "https://aprovan.com/lab/experiments/laurelin/#/console",
  },
];

/** Cognito user ids, kept in step with Workspace's allowlist. */
const PERSONAL_LINK_USERS = new Set(["512b45b0-d021-70e1-8b35-b8cb80a2a84b"]);

/** The private app links for the current visitor, if they may use them. */
export function usePersonalLinks(): typeof PERSONAL_LINKS {
  const { status, user } = useAuth();
  return status === "authenticated" && user && PERSONAL_LINK_USERS.has(user.sub)
    ? PERSONAL_LINKS
    : [];
}
