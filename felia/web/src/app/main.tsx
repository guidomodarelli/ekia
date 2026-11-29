/** The Solid app's entry (felia-app.html): mounts {@link FeliaApp} with the browser's history and the real API. */
import { render } from "@solidjs/web";
import { createBrowserHistory } from "@tanstack/solid-router";
import { createApiClient } from "./api/api-client.ts";
import { FeliaApp } from "./felia-app.tsx";
import { createAppRouter } from "./router.tsx";

const MOUNT_POINT_ID = "app";

const mountPoint = document.getElementById(MOUNT_POINT_ID);
if (!mountPoint) {
  throw new Error(`felia-app main: falta <div id="${MOUNT_POINT_ID}"> en web/felia-app.html, donde se monta la app`);
}
render(
  () => <FeliaApp router={createAppRouter({ history: createBrowserHistory() })} api={createApiClient()} />,
  mountPoint,
);
