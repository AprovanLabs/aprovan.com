/** SCRATCH entry — dev only, see TraceScratch.tsx. Not an input to the build. */
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "../index.css";
import TraceScratch from "./TraceScratch";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <TraceScratch />
  </StrictMode>,
);
