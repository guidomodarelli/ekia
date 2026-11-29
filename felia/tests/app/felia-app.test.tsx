/**
 * The Solid app with TanStack Router and TanStack Query, mounted for real in jsdom: it mounts on a route, navigates with
 * the router without reloading, shows Felia's API errors to the person and has a page for unknown addresses.
 *
 * The API is a real HTTP server that answers like Felia (fake-felia.ts); the history is the router's memory one.
 */
import { cleanup, fireEvent, render, screen } from "@solidjs/testing-library";
import { createMemoryHistory } from "@tanstack/solid-router";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createApiClient } from "../../web/src/app/api/api-client.ts";
import { FeliaApp } from "../../web/src/app/felia-app.tsx";
import { DOCK_ROOT_ID } from "../../web/src/attentive-dock/styles.ts";
import { createAppRouter } from "../../web/src/app/router.tsx";
import { closedFeliaUrl, startFakeFelia, type FakeFelia } from "./fake-felia.ts";

function mountAt(path: string, baseUrl: string) {
  const router = createAppRouter({ history: createMemoryHistory({ initialEntries: [path] }) });
  render(() => <FeliaApp router={router} api={createApiClient({ baseUrl })} />);
  return router;
}

describe("FeliaApp", () => {
  let felia: FakeFelia;

  beforeAll(async () => {
    felia = await startFakeFelia({
      "GET /api/me": { status: 200, body: { email: "local", name: "Guido" } },
      // the check page asks for a video that does not exist on purpose, and Felia answers as it does
      "GET /api/meta/0000000000": { status: 404, body: { error: "no existe" } },
    });
  });

  afterEach(() => {
    cleanup();
  });

  afterAll(async () => {
    await felia.stop();
  });

  it("mounts on the check route and shows what it read from the API", async () => {
    mountAt("/prueba-app", felia.baseUrl);

    expect(await screen.findByRole("heading", { name: "La app de Felia anda" })).toBeTruthy();
    expect(await screen.findByText("Felia de Guido")).toBeTruthy();
  });

  it("navigates with the router, without reloading, and shows the API error to the person", async () => {
    const router = mountAt("/prueba-app", felia.baseUrl);
    await screen.findByText("Felia de Guido");
    const counter = screen.getByRole("button", { name: "Contar: 0" });
    fireEvent.click(counter);
    expect(await screen.findByRole("button", { name: "Contar: 1" })).toBeTruthy(); // Solid 2 updates the DOM in a batch

    fireEvent.click(screen.getByRole("link", { name: "Probar un error de la API" }));

    const notice = await screen.findByRole("alert");
    expect(router.state.location.pathname).toBe("/prueba-app/error");
    expect(notice.textContent).toContain("No se pudo cargar la prueba de error.");
    expect(notice.textContent).toContain("Felia respondió: no existe (error 404).");
  });

  it("tells the person Felia is off when the API does not answer", async () => {
    mountAt("/prueba-app", await closedFeliaUrl());

    const notice = await screen.findByRole("alert");
    expect(notice.textContent).toContain("No se pudo leer quién usa Felia.");
    expect(notice.textContent).toContain("No hay conexión con Felia.");
  });

  it("puts the «Claude atento» button once, from the shared layout, and takes it out when the app leaves", async () => {
    mountAt("/prueba-app", felia.baseUrl);
    await screen.findByText("Felia de Guido");
    fireEvent.click(await screen.findByRole("link", { name: "Probar un error de la API" }));
    await screen.findByRole("alert");

    expect(document.querySelectorAll(`#${DOCK_ROOT_ID}`)).toHaveLength(1); // navigating does not mount another one

    cleanup();
    expect(document.getElementById(DOCK_ROOT_ID)).toBeNull();
  });

  it("asks Felia for «Claude atento» through the app's own client, the same Felia the pages talk to", async () => {
    localStorage.setItem("auth_token", "local");
    mountAt("/prueba-app", felia.baseUrl);

    await vi.waitFor(() =>
      expect(felia.requests).toContainEqual(
        expect.objectContaining({ method: "GET", path: "/api/watch", authorization: "Bearer local" }),
      ),
    );
  });

  it("shows the not-found page for an address the app does not have", async () => {
    mountAt("/prueba-app/no-hay-nada", felia.baseUrl);

    expect(await screen.findByRole("heading", { name: "Esta página no existe" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Ir a la biblioteca" }).getAttribute("href")).toBe("/");
  });
});
