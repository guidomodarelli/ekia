/**
 * The React app with TanStack Router and TanStack Query, mounted for real in jsdom: it mounts on a route, navigates with
 * the router without reloading, shows Reloop's API errors to the person and has a page for unknown addresses.
 *
 * The API is a real HTTP server that answers like Reloop (fake-reloop.ts); the history is the router's memory one.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createMemoryHistory } from "@tanstack/react-router";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createApiClient } from "../../web/src/app/api/api-client.ts";
import { ReloopApp } from "../../web/src/app/reloop-app.tsx";
import { DOCK_ROOT_ID } from "../../web/src/attentive-dock/styles.ts";
import { createAppRouter } from "../../web/src/app/router.tsx";
import { closedReloopUrl, startFakeReloop, type FakeReloop } from "./fake-reloop.ts";

function mountAt(path: string, baseUrl: string) {
  const router = createAppRouter({ history: createMemoryHistory({ initialEntries: [path] }) });
  render(<ReloopApp router={router} api={createApiClient({ baseUrl })} />);
  return router;
}

describe("ReloopApp", () => {
  let reloop: FakeReloop;

  beforeAll(async () => {
    reloop = await startFakeReloop({
      "GET /api/me": { status: 200, body: { email: "local", name: "Guido" } },
      // the check page asks for a video that does not exist on purpose, and Reloop answers as it does
      "GET /api/meta/0000000000": { status: 404, body: { error: "no existe" } },
    });
  });

  afterEach(() => {
    cleanup();
  });

  afterAll(async () => {
    await reloop.stop();
  });

  it("mounts on the check route and shows what it read from the API", async () => {
    mountAt("/prueba-app", reloop.baseUrl);

    expect(await screen.findByRole("heading", { name: "La app de Reloop anda" })).toBeTruthy();
    expect(await screen.findByText("Reloop de Guido")).toBeTruthy();
  });

  it("navigates with the router, without reloading, and shows the API error to the person", async () => {
    const router = mountAt("/prueba-app", reloop.baseUrl);
    await screen.findByText("Reloop de Guido");
    const counter = screen.getByRole("button", { name: "Contar: 0" });
    fireEvent.click(counter);
    expect(await screen.findByRole("button", { name: "Contar: 1" })).toBeTruthy();

    fireEvent.click(screen.getByRole("link", { name: "Probar un error de la API" }));

    const notice = await screen.findByRole("alert");
    expect(router.state.location.pathname).toBe("/prueba-app/error");
    expect(notice.textContent).toContain("No se pudo cargar la prueba de error.");
    expect(notice.textContent).toContain("Reloop respondió: no existe (error 404).");
  });

  it("tells the person Reloop is off when the API does not answer", async () => {
    mountAt("/prueba-app", await closedReloopUrl());

    const notice = await screen.findByRole("alert");
    expect(notice.textContent).toContain("No se pudo leer quién usa Reloop.");
    expect(notice.textContent).toContain("No hay conexión con Reloop.");
  });

  it("puts the «Claude atento» button once, from the shared layout, and takes it out when the app leaves", async () => {
    mountAt("/prueba-app", reloop.baseUrl);
    await screen.findByText("Reloop de Guido");
    fireEvent.click(await screen.findByRole("link", { name: "Probar un error de la API" }));
    await screen.findByRole("alert");

    expect(document.querySelectorAll(`#${DOCK_ROOT_ID}`)).toHaveLength(1); // navigating does not mount another one

    cleanup();
    expect(document.getElementById(DOCK_ROOT_ID)).toBeNull();
  });

  it("asks Reloop for «Claude atento» through the app's own client, the same Reloop the pages talk to", async () => {
    localStorage.setItem("auth_token", "local");
    mountAt("/prueba-app", reloop.baseUrl);

    await vi.waitFor(() =>
      expect(reloop.requests).toContainEqual(
        expect.objectContaining({ method: "GET", path: "/api/watch", authorization: "Bearer local" }),
      ),
    );
  });

  it("shows the not-found page for an address the app does not have", async () => {
    mountAt("/prueba-app/no-hay-nada", reloop.baseUrl);

    expect(await screen.findByRole("heading", { name: "Esta página no existe" })).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "Ir a la biblioteca" }).getAttribute("href"),
      "ERROR: La página inexistente perdió el acceso a la biblioteca. POR QUÉ: Un enlace viejo debe ofrecer una salida útil. CÓMO: Revisá la ruta de recuperación en router.tsx.",
    ).toBe("/biblioteca");
  });
});
