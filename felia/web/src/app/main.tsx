/** The React app's entry (felia-app.html, 404.html): mounts {@link FeliaApp} with the browser's history and the real API. */
import { createBrowserHistory } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "../ui/theme.css";
import { createApiClient } from "./api/api-client.ts";
import { FeliaApp } from "./felia-app.tsx";
import { createAppRouter } from "./router.tsx";

const MOUNT_POINT_ID = "app";

const mountPoint = document.getElementById(MOUNT_POINT_ID);
if (!mountPoint) {
  throw new Error(
    `felia-app main: falta <div id="${MOUNT_POINT_ID}"> en la página (web/felia-app.html), donde se monta la app`,
  );
}
createRoot(mountPoint).render(
  <StrictMode>
    <FeliaApp router={createAppRouter({ history: createBrowserHistory() })} api={createApiClient()} />
  </StrictMode>,
);
