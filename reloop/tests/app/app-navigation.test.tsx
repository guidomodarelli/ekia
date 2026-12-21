/**
 * Moving between the pages already in the app goes through the router, without reloading: the library opens a video
 * (squares and list), the video goes back to the library (its logo) and to the new version Claude uploaded. A reload
 * would leave the router's history where it was (jsdom does not navigate a plain link), so the address the router is
 * at and the page on screen are what prove it.
 */
import { createMemoryHistory } from "@tanstack/react-router";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApiClient } from "../../web/src/app/api/api-client.ts";
import { ReloopApp } from "../../web/src/app/reloop-app.tsx";
import { createAppRouter } from "../../web/src/app/router.tsx";
import { startFakeReloop, type FakeReloop, type FakeRoutes } from "./fake-reloop.ts";

const VID = "a000000001";
const NEW_VERSION = "a000000009";
const CREATED = "2026-11-28T10:00:00Z";
// loose (no folder): the library's home lists it; its meta (below) has no folder either, so the video's logo goes back to the home
const VIDEOS = [{ vid: VID, title: "Reel del lunes", created: CREATED, status: "review" }];
const FOLDERS = [{ id: "reels", name: "Reels" }];
const SEEN_TIPS = ["tip_tools_seen", "tip_claude_seen", "tip_dictation_seen"];

let reloop: FakeReloop | null = null;

async function startNavigationReloop(extra: FakeRoutes = {}): Promise<FakeReloop> {
  reloop = await startFakeReloop({
    "GET /api/me": { status: 200, body: { email: "local", name: "Guido" } },
    "GET /api/videos": { status: 200, body: VIDEOS },
    "GET /api/folders": { status: 200, body: FOLDERS },
    "GET /api/storage": { status: 200, body: { bytes: 0, limit: 0 } },
    "GET /api/watch": { status: 200, body: { enabled: false, videos: {} } },
    "GET /api/skills": { status: 200, body: { skills: [] } },
    "POST /api/watch/reveal": { status: 200, body: {} },
    [`GET /api/meta/${VID}`]: {
      status: 200,
      body: { vid: VID, title: "Reel del lunes", type: "video/mp4", fps: 25, comments: [] },
    },
    [`GET /api/meta/${NEW_VERSION}`]: {
      status: 200,
      body: { vid: NEW_VERSION, title: "Reel del lunes v2", type: "video/mp4", fps: 25, comments: [] },
    },
    ...extra,
  });
  return reloop;
}

function mountAt(path: string, server: FakeReloop) {
  const router = createAppRouter({ history: createMemoryHistory({ initialEntries: [path] }) });
  render(<ReloopApp router={router} api={createApiClient({ baseUrl: server.baseUrl })} />);
  return router;
}

beforeEach(() => {
  localStorage.setItem("auth_token", "local");
  for (const tip of SEEN_TIPS) localStorage.setItem(tip, "1");
});

afterEach(async () => {
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
  await reloop?.stop();
  reloop = null;
});

describe("navigation inside the app", () => {
  it("the library opens a video and the video's logo goes back, both with the router", async () => {
    const server = await startNavigationReloop();
    const router = mountAt("/biblioteca", server);

    fireEvent.click(await screen.findByRole("link", { name: /Reel del lunes/ }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/v/${VID}`));
    expect(await screen.findByRole("heading", { level: 1, name: "Reel del lunes" })).toBeTruthy();

    fireEvent.click(screen.getByRole("link", { name: "Biblioteca" }));
    await waitFor(() =>
      expect(
        router.state.location.pathname,
        "ERROR: La navegación general perdió el destino Biblioteca. POR QUÉ: El inicio ahora muestra Hoy. CÓMO: Revisá la ruta de la biblioteca en router.tsx.",
      ).toBe("/biblioteca"),
    );
    expect(await screen.findByRole("heading", { level: 1, name: "Tus videos" })).toBeTruthy();
  });

  it("a row of the list view opens the video with the router", async () => {
    localStorage.setItem("library_view", "lista");
    const server = await startNavigationReloop();
    const router = mountAt("/biblioteca", server);

    const table = await screen.findByRole("grid");
    fireEvent.dblClick(within(table).getAllByRole("row")[1]!);
    await waitFor(() => expect(router.state.location.pathname).toBe(`/v/${VID}`));
    expect(await screen.findByRole("heading", { level: 1, name: "Reel del lunes" })).toBeTruthy();
  });

  it("the video's «Ver la versión nueva» opens Claude's version with the router", async () => {
    const server = await startNavigationReloop({
      "GET /api/watch": {
        status: 200,
        body: { enabled: true, listening: true, videos: { [VID]: { state: "done", newVersion: NEW_VERSION } } },
      },
    });
    const router = mountAt(`/v/${VID}`, server);

    fireEvent.click(await screen.findByRole("link", { name: "Ver la versión nueva" }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/v/${NEW_VERSION}`));
    expect(await screen.findByRole("heading", { level: 1, name: "Reel del lunes v2" })).toBeTruthy();
  });
});
