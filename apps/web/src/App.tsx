/**
 * aprovan.com — single-page home for the Aprovan platform and products.
 *
 * Routing is a plain pathname switch (the CloudFront static rewrite serves
 * this shell at /, /work/, /demo/, /privacy-policy/, and /auth/callback/): no
 * router needed for five routes on a landing page.
 *
 * Adding a route here means adding it to the shell-copy loop in
 * scripts/deploy-web.sh too, or the path 404s in production.
 */
import { AuthCallback } from "@aprovan/ui/auth";
import { lazy, Suspense } from "react";
import HomePage from "./pages/HomePage";
import PrivacyPolicyPage from "./pages/PrivacyPolicyPage";
import WorkPage from "./pages/WorkPage";

// The only lazy route. /demo pulls in the patchwork compiler and the sandbox
// driver, and every other page would otherwise carry that weight to render a
// paragraph of marketing copy.
const DemoPage = lazy(() => import("./pages/DemoPage"));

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
  if (path === "/demo") {
    return (
      <Suspense fallback={null}>
        <DemoPage />
      </Suspense>
    );
  }
  return <HomePage />;
}
