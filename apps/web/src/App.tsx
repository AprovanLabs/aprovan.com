/**
 * aprovan.com — single-page home for the Aprovan platform and products.
 *
 * Routing is a plain pathname switch (the CloudFront static rewrite serves
 * this shell at /, /work/, /privacy-policy/, and /auth/callback/): no router
 * needed for four routes on a landing page.
 *
 * Adding a route here means adding it to the shell-copy loop in
 * scripts/deploy-web.sh too, or the path 404s in production.
 *
 * There are no lazy routes left. /demo was the only one, and folding its
 * runtime into the homepage's Live panel moved the weight it was hiding behind
 * a route boundary onto dynamic `import()`s inside the panel, where the split
 * is by what the visitor actually did rather than by which URL they typed.
 */
import { AuthCallback } from "@aprovan/ui/auth";
import HomePage from "./pages/HomePage";
import PrivacyPolicyPage from "./pages/PrivacyPolicyPage";
import WorkPage from "./pages/WorkPage";

export default function App() {
  const path = window.location.pathname.replace(/\/+$/, "");

  if (path === "/auth/callback") {
    return <AuthCallback />;
  }
  if (path === "/privacy-policy") {
    return <PrivacyPolicyPage />;
  }
  if (path === "/work") {
    return <WorkPage />;
  }
  return <HomePage />;
}
