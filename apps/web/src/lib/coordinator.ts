/**
 * The coordinator is a private app. Its link is shown only to the accounts
 * it admits, so other signed-in users never land on its "No access" page.
 * This only decides visibility; the coordinator enforces access itself.
 */
import { useAuth } from "@aprovan/ui/auth";

const COORDINATOR_LINK = {
  label: "Coordinator",
  href: "https://coordinator.aprovan.com/",
};

/** Cognito user ids, kept in step with the coordinator's allowlist. */
const COORDINATOR_USERS = new Set(["512b45b0-d021-70e1-8b35-b8cb80a2a84b"]);

/** The coordinator link for the current visitor, if they may use it. */
export function useCoordinatorLinks(): (typeof COORDINATOR_LINK)[] {
  const { status, user } = useAuth();
  return status === "authenticated" && user && COORDINATOR_USERS.has(user.sub)
    ? [COORDINATOR_LINK]
    : [];
}
