import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig(async () => {
  // Populates VITE_COGNITO_* from the shared SSM env (skip with APROVAN_ENV=off).
  await import("./scripts/load-env.js");

  return {
    base: "/",
    plugins: [tailwindcss(), react()],
    resolve: { alias: { "@": path.resolve(__dirname, "./src") } },
    server: { port: 4200 },
    optimizeDeps: {
      // The interpreter resolves its own binary with
      // `new URL("./bashkit_wasm_bg.wasm", import.meta.url)`. Dep pre-bundling
      // would rewrite that module into node_modules/.vite/deps/ without copying
      // the 6 MB binary next to it, so the Live panel would 404 on the wasm in
      // dev and work in prod — the worst possible split. Excluded so the package is
      // served from its own directory and the relative URL stays true.
      exclude: ["@everruns/bashkit-wasm", "@aprovan/native"],
    },
  };
});
