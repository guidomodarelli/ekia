import { QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
  useLocation,
} from "@tanstack/react-router";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { createApiClient } from "../../../web/src/app/api/api-client.ts";
import { ApiProvider } from "../../../web/src/app/api/api-context.tsx";
import { createAppQueryClient } from "../../../web/src/app/api/query-client.ts";
import { ClaudeAttentiveProvider } from "../../../web/src/app/components/claude-attentive-dock.tsx";
import Create from "../../../web/src/app/routes/production/create.tsx";
import { useProduction } from "../../../web/src/app/routes/production/data.ts";
import { QuickRequest } from "../../../web/src/app/routes/production/quick-request.tsx";
import { ConfirmProvider } from "../../../web/src/ui/confirm-dialog.tsx";
import { TooltipProvider } from "../../../web/src/ui/tooltip.tsx";
import { startFakeReloop, type FakeReloop, type FakeRoutes } from "../fake-reloop.ts";

let server: FakeReloop;
const ok = (body: unknown) => ({ status: 200, body });
function CreationPage() {
  const data = useProduction();
  const params = useLocation({ select: (location) => location.searchStr });
  return data.loading ? null : <Create data={data} lite={false} params={new URLSearchParams(params)} />;
}

async function openPage(url: string, routes: FakeRoutes = {}) {
  server = await startFakeReloop({
    "GET /api/watch": ok({ enabled: false, videos: {} }),
    "GET /api/production": ok({ projects: [], preferences: [] }),
    "GET /api/production/catalog": ok({ assets: [], unavailable: [] }),
    "GET /api/production/jobs": ok({ jobs: [] }),
    ...routes,
  });
  const query = createAppQueryClient();
  const root = createRootRoute({
    component: () => (
      <>
        <QuickRequest />
        <Outlet />
      </>
    ),
  });
  const create = createRoute({ getParentRoute: () => root, path: "/crear", component: CreationPage });
  const video = createRoute({ getParentRoute: () => root, path: "/v/$video", component: () => <h1>Video</h1> });
  const projects = createRoute({ getParentRoute: () => root, path: "/proyectos", component: () => <h1>Proyectos</h1> });
  const router = createRouter({
    routeTree: root.addChildren([create, video, projects]),
    history: createMemoryHistory({ initialEntries: [url] }),
  });
  render(
    <QueryClientProvider client={query}>
      <ApiProvider client={createApiClient({ baseUrl: server.baseUrl })}>
        <TooltipProvider>
          <ConfirmProvider>
            <ClaudeAttentiveProvider>
              <RouterProvider router={router} />
            </ClaudeAttentiveProvider>
          </ConfirmProvider>
        </TooltipProvider>
      </ApiProvider>
    </QueryClientProvider>,
  );
  return { router, query };
}
afterEach(async () => {
  cleanup();
  sessionStorage.clear();
  await server?.stop();
});

const field = () => screen.findByRole<HTMLTextAreaElement>("textbox", { name: "Tu pedido" });
const change = (input: HTMLElement, value: string) => fireEvent.change(input, { target: { value } });
async function dialog() {
  fireEvent.keyDown(window, { key: "k", ctrlKey: true });
  return within(await screen.findByRole("dialog", { name: "Pedir o buscar" }));
}
async function leaveDraft(text: string) {
  const panel = await dialog();
  change(panel.getByRole("textbox", { name: "Tu pedido" }), text);
  fireEvent.click(panel.getByRole("button", { name: "Cerrar" }));
}

it("keeps text and intentional erasures on returning to a request from a shortcut", async () => {
  const { router } = await openPage("/proyectos");
  await screen.findByRole("heading", { name: "Proyectos" });
  const panel = await dialog();
  change(panel.getByRole("textbox", { name: "Tu pedido" }), "Armá un guion sobre parques");
  fireEvent.click(panel.getByRole("button", { name: "Preparar pedido" }));
  await screen.findByDisplayValue("Armá un guion sobre parques");

  for (const revision of ["Armá un guion sobre parques nacionales", ""]) {
    change(await field(), revision);
    await act(() => router.navigate({ href: "/proyectos" }));
    await screen.findByRole("heading", { name: "Proyectos" });
    router.history.back();
    expect(
      (await field()).value,
      "ERROR: Volvió el texto del atajo. POR QUÉ: Atrás debe recuperar la última edición, incluso vacía. CÓMO: revisá la prioridad del borrador en draft.ts.",
    ).toBe(revision);
  }
});

it("preserves unfinished quick requests on two different videos", async () => {
  const { router } = await openPage("/v/abcdeabcde");
  await screen.findByRole("heading", { name: "Video" });
  await leaveDraft("Dejá la apertura");
  await act(() => router.navigate({ href: "/v/1234512345" }));
  await leaveDraft("Cambiá el final");
  await act(() => router.navigate({ href: "/v/abcdeabcde" }));
  const panel = await dialog();
  expect(
    panel.getByRole<HTMLTextAreaElement>("textbox", { name: "Tu pedido" }).value,
    "ERROR: Se perdió el pedido del primer video. POR QUÉ: Cada video tiene un borrador propio. CÓMO: revisá el contexto del panel en quick-request.tsx.",
  ).toBe("Dejá la apertura");
});

async function openSlowIdea() {
  let finish!: () => void;
  const response = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const { router, query } = await openPage("/crear", {
    "POST /api/ideas": async () => {
      await response;
      return ok({ id: "abcdeabcde" });
    },
  });
  return { router, query, finish };
}

it("keeps the new destination after confirming a request from a page that was left", async () => {
  const { router, query, finish } = await openSlowIdea();
  change(await field(), "Guardá una idea sobre los parques");
  fireEvent.click(screen.getByRole("button", { name: "Guardar idea" }));
  const guide =
    "POR QUÉ: El envío sigue aunque la persona cambie de pantalla. CÓMO: revisá la confirmación en use-submission.ts.";
  try {
    await waitFor(() =>
      expect(
        server.requests.filter((request) => request.method === "POST"),
        `ERROR: No se envió una única idea. ${guide}`,
      ).toHaveLength(1),
    );
    await act(() => router.navigate({ href: "/v/abcdeabcde" }));
    await screen.findByRole("heading", { name: "Video" });
  } finally {
    finish();
  }
  await waitFor(() => expect(query.isMutating(), `ERROR: No terminó el envío. ${guide}`).toBe(0));
  expect(router.state.location.pathname, `ERROR: La respuesta cambió de pantalla. ${guide}`).toBe("/v/abcdeabcde");
  expect(query.getMutationCache().getAll()[0]?.state.status, `ERROR: La idea no se guardó. ${guide}`).toBe("success");
});

it("does not erase a newer draft when an older idea succeeds after returning to Crear", async () => {
  const { router, query, finish } = await openSlowIdea();
  const newer = "Prepará otro guion sobre arroyos";
  const guide = "POR QUÉ: Un pedido anterior no debe vaciar el borrador siguiente. CÓMO: revisá clear en draft.ts.";
  change(await field(), "Guardá una idea sobre los parques");
  fireEvent.click(screen.getByRole("button", { name: "Guardar idea" }));
  try {
    await waitFor(() =>
      expect(
        server.requests.filter((request) => request.method === "POST"),
        `ERROR: No llegó el pedido anterior. ${guide}`,
      ).toHaveLength(1),
    );
    await act(() => router.navigate({ href: "/proyectos" }));
    await act(() => router.navigate({ href: "/crear" }));
    change(await field(), newer);
  } finally {
    finish();
  }
  await waitFor(() => expect(query.isMutating(), `ERROR: No terminó la primera idea. ${guide}`).toBe(0));
  await act(() => router.navigate({ href: "/proyectos" }));
  router.history.back();
  expect((await field()).value, `ERROR: Se borró el nuevo pedido. ${guide}`).toBe(newer);
});
