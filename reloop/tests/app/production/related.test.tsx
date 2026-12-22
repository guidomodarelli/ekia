import { createMemoryHistory } from "@tanstack/react-router";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { createApiClient } from "../../../web/src/app/api/api-client.ts";
import { ApiProvider } from "../../../web/src/app/api/api-context.tsx";
import { RelatedPieces } from "../../../web/src/app/routes/production/related-pieces.tsx";
import { createAppQueryClient } from "../../../web/src/app/api/query-client.ts";
import { QueryClientProvider } from "@tanstack/react-query";
import { createRootRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { TooltipProvider } from "../../../web/src/ui/tooltip.tsx";
import { startFakeReloop, type FakeReloop, type FakeRoutes } from "../fake-reloop.ts";

const guide =
  "ERROR: Lo relacionado no muestra las piezas que van juntas. POR QUÉ: Es la forma de encontrarlas desde que Proyectos no está en el menú. CÓMO: Revisá related-pieces.tsx y projectsOf en project-model.ts.";
const updatedAt = "2026-12-19T08:30:00.000Z";
const script = {
  key: "script:20261219-123456",
  kind: "script",
  title: "El primer paso",
  parents: [],
  stage: "edit",
  takes: ["video:abcdeabcde"],
  updatedAt,
};
const take = { key: "video:abcdeabcde", kind: "video", title: "La toma", parents: [], stage: "review", updatedAt };
const other = { ...take, key: "video:0123456789", title: "Otro tema" };
const ok = (body: unknown) => ({ status: 200, body });
let server: FakeReloop;

async function openSheet(resource: string, lite = false, routes: FakeRoutes = {}) {
  server = await startFakeReloop({
    "GET /api/production": ok({ projects: [], preferences: [] }),
    "GET /api/production/catalog": ok({ assets: [script, take, other], unavailable: [] }),
    "GET /api/production/jobs": ok({ jobs: [] }),
    ...routes,
  });
  const root = createRootRoute({ component: () => <RelatedPieces resource={resource} lite={lite} close={() => {}} /> });
  const router = createRouter({ routeTree: root, history: createMemoryHistory({ initialEntries: ["/"] }) });
  render(
    <QueryClientProvider client={createAppQueryClient()}>
      <ApiProvider client={createApiClient({ baseUrl: server.baseUrl })}>
        <TooltipProvider>
          <RouterProvider router={router as never} />
        </TooltipProvider>
      </ApiProvider>
    </QueryClientProvider>,
  );
  return within(await screen.findByRole("dialog", { name: "Lo relacionado" }));
}
afterEach(async () => {
  cleanup();
  await server?.stop();
});

it("lists the pieces that go with the open one, without repeating it or mixing another topic", async () => {
  const sheet = await openSheet(take.key);
  expect((await sheet.findByRole("link", { name: /El primer paso/ })).getAttribute("href"), `${guide}`).toBe(
    "/preproduction#/g/20261219-123456",
  );
  expect(sheet.queryByText("La toma"), `${guide}`).toBeNull();
  expect(sheet.queryByText("Otro tema"), `${guide}`).toBeNull();
});
it("stays inside Lite on the phone", async () => {
  const sheet = await openSheet(script.key, true);
  expect((await sheet.findByRole("link", { name: /La toma/ })).getAttribute("href"), `${guide}`).toBe(
    "/lite/v/abcdeabcde",
  );
});
it("offers a request about the piece when nothing goes with it yet", async () => {
  const sheet = await openSheet(other.key);
  expect(await sheet.findByText(/Todavía no hay nada relacionado/), `${guide}`).toBeTruthy();
  expect(sheet.getByRole("link", { name: "Pedir algo con esto" }).getAttribute("href"), `${guide}`).toBe(
    "/crear?resource=video%3A0123456789",
  );
});
it("explains a failed reading and recovers with a retry", async () => {
  const sheet = await openSheet(take.key, false, {
    "GET /api/production/catalog": { status: 500, body: { error: "Falló la lectura" } },
  });
  const alert = await sheet.findByRole("alert");
  server.routes["GET /api/production/catalog"] = ok({ assets: [script, take], unavailable: [] });
  fireEvent.click(within(alert).getByRole("button", { name: /Probar de nuevo|Reintentar/ }));
  expect(await sheet.findByRole("link", { name: /El primer paso/ }), `${guide}`).toBeTruthy();
});
it("says when part of the catalog could not be read instead of claiming nothing goes with the piece", async () => {
  const partialGuide =
    "ERROR: Lo relacionado presenta un catálogo incompleto como definitivo. POR QUÉ: Una pieza que no se pudo leer parece no existir. CÓMO: Mostrá PartialCatalogNotice cuando useProduction devuelve partial.";
  const sheet = await openSheet(take.key, false, {
    "GET /api/production/catalog": ok({ assets: [take], unavailable: [script.key] }),
  });
  const alert = await sheet.findByRole("alert");
  expect(alert.textContent, `${partialGuide}`).toContain("Faltan algunas piezas por leer");
  expect(sheet.queryByText(/Todavía no hay nada relacionado/), `${partialGuide}`).toBeNull();
  server.routes["GET /api/production/catalog"] = ok({ assets: [script, take], unavailable: [] });
  fireEvent.click(within(alert).getByRole("button", { name: "Reintentar" }));
  expect(await sheet.findByRole("link", { name: /El primer paso/ }), `${partialGuide}`).toBeTruthy();
  expect(sheet.queryByRole("alert"), `${partialGuide}`).toBeNull();
});
