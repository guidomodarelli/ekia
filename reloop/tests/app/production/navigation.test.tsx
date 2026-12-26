import { EMPTY_RESOURCES } from "../../../web/src/server/storage/script-resources.ts";
import { createMemoryHistory } from "@tanstack/react-router";
import { afterEach, it, expect } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createApiClient } from "../../../web/src/app/api/api-client.ts";
import { ReloopApp } from "../../../web/src/app/reloop-app.tsx";
import { createAppRouter } from "../../../web/src/app/router.tsx";
import { startFakeReloop, type FakeReloop, type FakeRoutes } from "../fake-reloop.ts";

const todayError =
  "ERROR: Hoy perdió la acción recomendada o un destino principal. POR QUÉ: Hay que poder retomar el guion y seguir navegando después de reintentar. CÓMO: Revisá today.tsx y production-page.tsx.";
const bookmarkError =
  "ERROR: Se perdió la selección. POR QUÉ: la carpeta y el filtro corresponden a la biblioteca. CÓMO: revisá library-routes.tsx y production-routes.tsx.";
const shortcutError =
  "ERROR: El atajo perdió texto, buscó otro tema o escribió datos. POR QUÉ: Abrir el panel debe respetar la consulta sin generar pedidos. CÓMO: Revisá quick-request.tsx y la clave de búsqueda de production-page.tsx.";
const phoneError =
  "ERROR: Faltan accesos directos en Lite. POR QUÉ: Grabar y capturar deben quedar a un toque sin perder las rutas existentes. CÓMO: Revisá los enlaces del celular en production-page.tsx y links.tsx.";
const requestError =
  "ERROR: Se inició o bloqueó la edición sin tener material. POR QUÉ: Antes de crear variantes tiene que poder corregirse el pedido y elegir un video. CÓMO: Revisá la validación previa al envío en create.tsx.";
const oneBoxError =
  "ERROR: Crear volvió a pedir decisiones o mandó otra cosa. POR QUÉ: La persona escribe qué quiere y Claude decide el formato y dónde va. CÓMO: Revisá el armado del pedido en create.tsx.";
const cloudError =
  "ERROR: El modo remoto intentó abrir la producción local. POR QUÉ: La biblioteca compartida debe funcionar sin consultar datos de esta computadora. CÓMO: Revisá hasLocalWorkspace en device.ts y production-routes.tsx.";
const ideaError =
  "ERROR: Se perdió el acceso o el borrador de una idea. POR QUÉ: La persona tiene que poder continuar sin enviarla todavía. CÓMO: Revisá el tipo del pedido en create.tsx y la recuperación en draft.ts.";
const rangeError =
  "ERROR: Se alteró el intervalo de la corrección. POR QUÉ: Editar el texto debe preservar el inicio y el fin del comentario. CÓMO: Revisá la ubicación separada del texto en create.tsx.";
const takesError =
  "ERROR: Las tomas o los apoyos no quedaron preparados para editar. POR QUÉ: La selección del guion debe poder revisarse antes del envío. CÓMO: Revisá footage en project-model.ts y los adjuntos de create.tsx.";
const retryError =
  "ERROR: El reintento perdió la identidad de la idea. POR QUÉ: Repetir el mismo texto no debe duplicarlo y un texto nuevo necesita otra identidad. CÓMO: Revisá la captura en use-submission.ts.";

const updatedAt = "2026-12-19T08:30:00.000Z";
const script = {
  key: "script:20261219-123456",
  kind: "script",
  title: "El primer paso",
  parents: [],
  stage: "record",
  seconds: 30,
  updatedAt,
};
const video = {
  key: "video:abcdeabcde",
  kind: "video",
  title: "Un cierre nuevo",
  parents: [],
  stage: "approved",
  updatedAt,
};
const ok = (body: unknown) => ({ status: 200, body });
const workspace = { projects: [], preferences: [] };
let server: FakeReloop;
async function openPage(url: string, routes: FakeRoutes = {}) {
  server = await startFakeReloop({
    "GET /api/me": ok({ name: "Ana", email: "local" }),
    "GET /api/videos": ok([]),
    "GET /api/folders": ok([{ id: "reels", name: "Reels" }]),
    "GET /api/storage": ok({ bytes: 0, limit: 1000 }),
    "GET /api/watch": ok({ enabled: false, videos: {} }),
    "GET /api/production": ok(workspace),
    "GET /api/production/catalog": ok({ assets: [script, video], unavailable: [] }),
    "GET /api/production/jobs": ok({ jobs: [] }),
    ...routes,
  });
  const router = createAppRouter({ history: createMemoryHistory({ initialEntries: [url] }) });
  render(<ReloopApp router={router} api={createApiClient({ baseUrl: server.baseUrl })} />);
  return router;
}
afterEach(async () => {
  cleanup();
  sessionStorage.clear();
  localStorage.clear();
  await server?.stop();
});
it("presents one next step, keeps the everyday destinations and links straight to the script", async () => {
  await openPage("/");
  expect(await screen.findByRole("heading", { name: "El primer paso", level: 1 }), `${todayError}`).toBeTruthy();
  expect(screen.getByRole("link", { name: "Guía de grabación" }).getAttribute("href"), `${todayError}`).toBe(
    "/preproduction?record=1#/g/20261219-123456",
  );
  for (const section of ["Hoy", "Crear", "Biblioteca"])
    expect(screen.getAllByRole("link", { name: section })[0], `${todayError}`).toBeTruthy();
  for (const section of ["Proyectos", "Aprendizajes"])
    expect(
      screen.queryByRole("link", { name: section }),
      "ERROR: Volvió al menú una sección que se quitó. POR QUÉ: Lo relacionado se abre desde cada pieza y Claude guarda lo que hay que recordar. CÓMO: Sacala de app-sidebar.tsx y de today.tsx.",
    ).toBeNull();
  expect(
    screen.queryByRole("link", { name: "Ver lo relacionado" }),
    "ERROR: Hoy volvió a ofrecer dos caminos a la misma pieza. POR QUÉ: al lado de lo que toca ahora va una sola acción, y la Biblioteca ya lleva ahí. CÓMO: sacá el segundo botón de MainTask, en today.tsx.",
  ).toBeNull();
});
it("opens the saved comparison revision with both literal video identifiers", async () => {
  const endpoint = "/api/compare/1234e00006/12345e6789/revisions/2";
  const router = await openPage("/crear?comparison=1234e00006&revision=2&alternative=12345e6789", {
    [`GET ${endpoint}`]: { status: 404, body: { error: "No se encontró esa revisión." } },
  });
  await waitFor(() =>
    expect(
      server.requests.find((request) => request.path.startsWith("/api/compare/"))?.path,
      "ERROR: Crear consultó otro par de ediciones. POR QUÉ: el pedido pertenece a dos videos precisos. CÓMO: conservá comparison y alternative como texto en router.tsx.",
    ).toBe(endpoint),
  );
  expect(
    router.state.location.search,
    "ERROR: Cambiaron los tipos de la URL. POR QUÉ: la revisión es numérica y los códigos son texto. CÓMO: aplicá la excepción solo a los identificadores de video.",
  ).toMatchObject({ comparison: "1234e00006", revision: 2, alternative: "12345e6789" });
});

it("keeps the local home on Today even with unrelated query parameters", async () => {
  const router = await openPage("/?carpeta=reels&estado=approved");
  expect(await screen.findByRole("link", { name: "Hoy" }), `${bookmarkError}`).toBeTruthy();
  expect(router.state.location.pathname, `${bookmarkError}`).toBe("/");
});

it("applies the folder and status filters on the library route", async () => {
  const router = await openPage("/biblioteca?carpeta=reels&estado=approved");
  await waitFor(() => expect(router.state.location.pathname, `${bookmarkError}`).toBe("/biblioteca"));
  expect(router.state.location.search, `${bookmarkError}`).toMatchObject({ carpeta: "reels", estado: "approved" });
  expect(await screen.findByRole("heading", { name: "Reels" }), `${bookmarkError}`).toBeTruthy();
});
it("opens a contextual request from another page and keeps it when the dialog is reopened", async () => {
  await openPage("/biblioteca");
  await screen.findByRole("heading", { name: "Tus videos" });
  fireEvent.keyDown(window, { key: "k", ctrlKey: true });
  const request = await screen.findByRole("textbox", { name: "Tu pedido" });
  fireEvent.change(request, { target: { value: "Tengo diez minutos para grabar" } });
  fireEvent.click(screen.getByRole("button", { name: "Cerrar" }));
  fireEvent.keyDown(window, { key: "k", metaKey: true });
  expect(await screen.findByDisplayValue("Tengo diez minutos para grabar"), `${shortcutError}`).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Ver guiones" }));
  expect(await screen.findByRole("link", { name: "Guía de grabación" }), `${shortcutError}`).toBeTruthy();
  expect(
    server.requests.some((call) => call.method !== "GET"),
    `${shortcutError}`,
  ).toBe(false);
});
it("recovers a failed catalog without presenting an empty account", async () => {
  await openPage("/", { "GET /api/production/catalog": { status: 500, body: { error: "Falló la lectura" } } });
  const alert = await screen.findByRole("alert");
  server.routes["GET /api/production/catalog"] = ok({ assets: [script], unavailable: [] });
  fireEvent.click(within(alert).getByRole("button", { name: /Probar de nuevo|Reintentar/ }));
  expect(await screen.findByRole("heading", { name: script.title, level: 1 }), `${todayError}`).toBeTruthy();
});
it("keeps Lite one tap from capture and recording with direct links", async () => {
  localStorage.setItem("auth_token", "local");
  await openPage("/lite/hoy");
  expect((await screen.findByRole("link", { name: "Guía de grabación" })).getAttribute("href"), `${phoneError}`).toBe(
    "/lite/g/20261219-123456?record=1",
  );
  expect(
    within(screen.getByRole("navigation", { name: "Secciones" }))
      .getAllByRole("link")
      .map((link) => link.textContent),
    `${phoneError}`,
  ).toEqual(["Revisar", "Guiones", "Crear"]);
  for (const name of ["Crear", "Revisar", "Guiones"])
    expect(screen.getAllByRole("link", { name })[0], `${phoneError}`).toBeTruthy();
});
it("asks for a video before an edit that was opened without one", async () => {
  await openPage("/crear?kind=edit");
  const request = await screen.findByRole("textbox", { name: "Tu pedido" });
  fireEvent.change(request, { target: { value: "Dejá solo la mejor toma" } });
  expect(screen.getByText(/Elegí o subí un video/), `${requestError}`).toBeTruthy();
  expect(request.hasAttribute("disabled"), `${requestError}`).toBe(false);
  expect(screen.queryByText("Guardando…"), `${requestError}`).toBeNull();
  expect(
    server.requests.some((call) => call.method !== "GET"),
    `${requestError}`,
  ).toBe(false);
});
it("distingue la sesión pendiente de ChatGPT de Faro apagado", async () => {
  const issue =
    "ERROR: Crear indica que Faro está apagado. POR QUÉ: La cuenta de ChatGPT está pendiente. CÓMO: Usá la descripción del motor elegido en Crear.";
  await openPage("/crear", {
    "GET /api/watch": ok({ enabled: true, provider: "codex", listening: true, codex: "needs_authorization" }),
  });
  const content = within(await screen.findByRole("main"));
  expect(await content.findByText(/codex login/), `${issue}`).toBeTruthy();
  expect(content.queryByText(/Faro está apagado/), `${issue}`).toBeNull();
});
it("sends what the person wrote without asking for a format, a project or an assistant", async () => {
  await openPage("/crear");
  const request = await screen.findByRole("textbox", { name: "Tu pedido" });
  fireEvent.change(request, { target: { value: "Quiero contar cómo sacar un turno" } });
  expect(within(screen.getByRole("main")).queryAllByRole("combobox"), `${oneBoxError}`).toHaveLength(0);
  expect(screen.getByText(/Faro está apagado/), `${oneBoxError}`).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Enviar pedido" }));
  await waitFor(() =>
    expect(server.requests.find((call) => call.method === "PUT")?.json, `${oneBoxError}`).toMatchObject({
      request: "Quiero contar cómo sacar un turno",
      kind: "freeform",
      mode: "auto",
      resources: [],
      projectId: expect.stringMatching(/^project:[a-f0-9]{24}$/),
    }),
  );
});
it.each([
  ["Buscá tres temas y armá un guion", "Buscar"],
  ["Guardá una idea y escribila como guion", "Guardar idea"],
])("lets the person send «%s» to Claude when the shortcut guessed wrong", async (text, guessed) => {
  await openPage("/crear");
  fireEvent.change(await screen.findByRole("textbox", { name: "Tu pedido" }), { target: { value: text } });
  expect(screen.getByRole("button", { name: guessed }), `${oneBoxError}`).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Pedírselo a Faro" }));
  fireEvent.click(screen.getByRole("button", { name: "Enviar pedido" }));
  await waitFor(() =>
    expect(server.requests.find((call) => call.method === "PUT")?.json, `${oneBoxError}`).toMatchObject({
      request: text,
      kind: "freeform",
    }),
  );
});
it("opens what goes with a script from its own page", async () => {
  localStorage.setItem("auth_token", "local");
  await openPage("/lite/g/20261219-123456", {
    "GET /api/preproduction": ok({ guiones: [], ritmo: { valor: 2.6 }, estilos: [] }),
    "GET /api/preproduction/scripts/20261219-123456": ok({
      id: "20261219-123456",
      titulo: script.title,
      recursos: EMPTY_RESOURCES,
      descripcion: "",
      ganchos: [{ dice: "Un ejemplo de apertura." }],
      partes: [],
      estado: "por grabar",
    }),
    "GET /api/production/catalog": ok({ assets: [{ ...script, takes: [video.key] }, video], unavailable: [] }),
  });
  fireEvent.click(await screen.findByRole("button", { name: "Lo relacionado" }));
  const sheet = within(await screen.findByRole("dialog", { name: "Lo relacionado" }));
  expect(
    (await sheet.findByRole("link", { name: /Un cierre nuevo/ })).getAttribute("href"),
    "ERROR: El guion no abre lo que va con él. POR QUÉ: Proyectos ya no está en el menú. CÓMO: Revisá el botón «Lo relacionado» de lite/script-page.tsx.",
  ).toBe("/lite/v/abcdeabcde");
});
it("opens the library when nothing is pending", async () => {
  await openPage("/", {
    "GET /api/production/catalog": ok({
      assets: [{ ...video, stage: "published", result: { views: 100 } }],
      unavailable: [],
    }),
  });
  await screen.findByRole("heading", { name: "Ya revisaste lo pendiente" });
  expect(
    within(screen.getByRole("navigation", { name: "Reloop" }))
      .getByRole("link", { name: "Biblioteca" })
      .getAttribute("href"),
    "ERROR: sin pendientes se pierde el acceso a las piezas. POR QUÉ: el menú de escritorio es la entrada al listado. CÓMO: mantené «Biblioteca» en app-sidebar.tsx.",
  ).toBe("/biblioteca");
});
it("sends the linked material when an idea about it is written", async () => {
  await openPage("/crear?resource=" + script.key);
  const text = "Guardá esta idea: una continuación del guion adjunto";
  fireEvent.change(await screen.findByRole("textbox", { name: "Tu pedido" }), { target: { value: text } });
  expect(screen.getByRole("button", { name: "Desvincular " + script.title }), `${oneBoxError}`).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: /Guardar idea|Enviar pedido/ }));
  await waitFor(() =>
    expect(
      server.requests.some((call) => call.method !== "GET"),
      `${oneBoxError}`,
    ).toBe(true),
  );
  expect(
    server.requests.find((call) => call.method !== "GET")?.json,
    "ERROR: Se perdió el material vinculado a la idea. POR QUÉ: La página lo muestra adjunto, y Ideas solo guarda texto. CÓMO: Revisá `idea` en create.tsx.",
  ).toMatchObject({ request: text, resources: [script.key] });
});
it("shows every eligible script when the person asks for the recording list", async () => {
  const scripts = Array.from({ length: 8 }, (_, index) => ({
    ...script,
    key: "script:20261219-12345" + index,
    title: "Guion de prueba " + index,
  }));
  await openPage("/?record=all", { "GET /api/production/catalog": ok({ assets: scripts, unavailable: [] }) });
  expect(
    await screen.findByText("Guion de prueba 7"),
    "ERROR: Se omitió un guion de la lista. POR QUÉ: Cada guion pendiente tiene que quedar disponible para grabar. CÓMO: Revisá el filtro de tiempo en today.tsx.",
  ).toBeTruthy();
});
it("keeps the cloud library usable without any request to the local workspace", async () => {
  const mode = window as { RELOOP_LOCAL?: number };
  mode.RELOOP_LOCAL = 0;
  try {
    await openPage("/");
    expect(await screen.findByRole("heading", { name: "Tus videos" }), `${cloudError}`).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Hoy" }), `${cloudError}`).toBeNull();
    expect(
      server.requests.some((call) => call.path.startsWith("/api/production")),
      `${cloudError}`,
    ).toBe(false);
  } finally {
    delete mode.RELOOP_LOCAL;
  }
});
it("keeps local destinations out of shared Lite sessions", async () => {
  const mode = window as { RELOOP_LOCAL?: number };
  mode.RELOOP_LOCAL = 0;
  localStorage.setItem("auth_token", "compartido");
  try {
    await openPage("/lite");
    await screen.findByRole("heading", { name: "Revisar" });
    expect(screen.queryByRole("button", { name: "Abrir el menú" }), `${cloudError}`).toBeNull();
    expect(screen.queryByRole("link", { name: "Hoy" }), `${cloudError}`).toBeNull();
    expect(
      server.requests.some((call) => call.path.startsWith("/api/production")),
      `${cloudError}`,
    ).toBe(false);
  } finally {
    delete mode.RELOOP_LOCAL;
  }
});
it("opens a dedicated idea box from Today and remembers the typed text on return", async () => {
  await openPage("/");
  fireEvent.click(await screen.findByText("Dictar una idea"));
  expect(await screen.findByRole("button", { name: "Guardar idea" }), `${ideaError}`).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Tu pedido"), { target: { value: "Cómo preparar el rodaje" } });
  fireEvent.click(screen.getByRole("link", { name: "Hoy" }));
  fireEvent.click(await screen.findByText("Dictar una idea"));
  expect(await screen.findByDisplayValue("Cómo preparar el rodaje"), `${ideaError}`).toBeTruthy();
});
it("updates the search when a shortcut opens a different query on the same page", async () => {
  await openPage("/proyectos?find=primer");
  await screen.findByDisplayValue("primer");
  fireEvent.keyDown(window, { key: "k", ctrlKey: true });
  fireEvent.change(await screen.findByRole("textbox", { name: "Tu pedido" }), { target: { value: "Buscá cierre" } });
  fireEvent.click(screen.getByRole("button", { name: "Buscar" }));
  expect(await screen.findByDisplayValue("cierre"), `${shortcutError}`).toBeTruthy();
});
it("prepares the saved voice and support material for an edit without submitting it", async () => {
  localStorage.setItem("auth_token", "local");
  const support = { ...video, key: "video:0123456789", title: "La pantalla" };
  const done = { ...script, stage: "edit", takes: [video.key], supports: [support.key] };
  await openPage("/lite/crear?resource=" + script.key + "&kind=edit", {
    "GET /api/production/catalog": ok({ assets: [done, video, support], unavailable: [] }),
  });
  const request = await screen.findByRole<HTMLTextAreaElement>("textbox", { name: "Tu pedido" });
  expect(request.value, `${takesError}`).toMatch(/Editá.*tomas.*guion/);
  for (const asset of [script, video, support])
    expect(screen.getByRole("button", { name: "Desvincular " + asset.title }), `${takesError}`).toBeTruthy();
  expect(
    server.requests.every((call) => call.method === "GET"),
    `${takesError}`,
  ).toBe(true);
});

it("reuses a capture id for the same idea after an uncertain response and changes it for different words", async () => {
  await openPage("/crear?action=idea", {
    "POST /api/ideas": { status: 503, body: { error: "No se confirmó el guardado." } },
  });
  const field = await screen.findByRole("textbox", { name: "Tu pedido" });
  const buttonName = "Guardar idea";
  const requests = server.requests;
  const send = () => fireEvent.click(screen.getByRole("button", { name: buttonName }));
  const attempts = () =>
    requests
      .filter((request) => request.method === "POST")
      .map((request) => request.json as { raw: string; captureId: string });
  fireEvent.change(field, { target: { value: "La primera clase" } });
  send();
  await screen.findByText(/No se confirmó el guardado/);
  send();
  await waitFor(() => expect(attempts(), `${retryError}`).toHaveLength(2));
  await screen.findByText(/No se confirmó el guardado/);
  fireEvent.change(field, { target: { value: "La segunda clase" } });
  send();
  await waitFor(() => expect(attempts(), `${retryError}`).toHaveLength(3));
  const [first, retry, other] = attempts();
  expect(first, `${retryError}`).toEqual({
    raw: "La primera clase",
    captureId: expect.stringMatching(/^[a-f0-9]{12}$/),
  });
  expect(retry, `${retryError}`).toStrictEqual(first);
  expect(other?.captureId, `${retryError}`).not.toBe(first?.captureId);
});

const currentRequest = () =>
  within(screen.getByRole("main")).getByRole<HTMLTextAreaElement>("textbox", { name: "Tu pedido" });

it.each(["/crear", "/lite/crear"])(
  "keeps each request and its edits when moving through history on %s",
  async (url) => {
    localStorage.setItem("auth_token", "local");
    const router = await openPage(url);
    const original = "Una guía de las estaciones";
    const incoming = "Armá un guion sobre la primavera";
    const revised = "Armá un guion sobre los parques en primavera";
    const first = await screen.findByRole("textbox", { name: "Tu pedido" });
    fireEvent.change(first, { target: { value: original } });
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    const dialog = within(await screen.findByRole("dialog", { name: "Pedir o buscar" }));
    fireEvent.change(dialog.getByRole("textbox", { name: "Tu pedido" }), { target: { value: incoming } });
    fireEvent.click(dialog.getByRole("button", { name: "Preparar pedido" }));

    const guide =
      "POR QUÉ: la dirección puede ser la misma para pedidos distintos. CÓMO: revisá el historial en production-page.tsx y la clave de cada pedido en draft.ts.";
    await waitFor(() => expect(currentRequest().value, `ERROR: No se abrió el nuevo pedido. ${guide}`).toBe(incoming));
    fireEvent.change(currentRequest(), { target: { value: revised } });
    router.history.back();
    await waitFor(() =>
      expect(currentRequest().value, `ERROR: Se perdió el borrador inicial. ${guide}`).toBe(original),
    );
    router.history.forward();
    await waitFor(() => expect(currentRequest().value, `ERROR: Se perdió la corrección. ${guide}`).toBe(revised));
    expect(router.state.location.href, `ERROR: El pedido cambió el enlace. ${guide}`).toBe(url);
    expect(
      server.requests.every((request) => request.method === "GET"),
      `ERROR: Se envió sin confirmar. ${guide}`,
    ).toBe(true);
  },
);

const memoryError =
  "ERROR: La lista de lo que Claude recuerda no muestra, borra o recupera lo que corresponde. POR QUÉ: Es el único lugar para revisar y corregir lo que se aplica solo. CÓMO: Revisá memory.tsx.";
const remembered = {
  id: "45ab7890ab123456",
  text: "No usar zooms",
  source: "Lo pediste en «Sacá los zooms»",
  createdAt: updatedAt,
};

it("shows what Claude remembers, forgets it in one click and can undo it", async () => {
  let preferences = [remembered];
  const url = "/api/production/preferences/" + remembered.id;
  await openPage("/memoria", {
    "GET /api/production": () => ok({ projects: [], preferences }),
    ["DELETE " + url]: () => {
      preferences = [];
      return ok({ id: remembered.id });
    },
    ["PUT " + url]: () => {
      preferences = [remembered];
      return ok(remembered);
    },
  });
  expect(await screen.findByText(remembered.source), `${memoryError}`).toBeTruthy();
  expect(screen.queryAllByRole("combobox"), `${memoryError}`).toHaveLength(0);
  fireEvent.click(screen.getByRole("button", { name: "Olvidar «No usar zooms»" }));
  expect(await screen.findByText(/Todavía no hay nada para recordar/), `${memoryError}`).toBeTruthy();
  fireEvent.click(await screen.findByRole("button", { name: "Deshacer" }));
  expect(await screen.findByText(remembered.text), `${memoryError}`).toBeTruthy();
  expect(server.requests.find((call) => call.method === "PUT")?.json, `${memoryError}`).toStrictEqual({
    text: remembered.text,
    source: remembered.source,
  });
});
it("says when undoing could not bring it back, even though its row is gone", async () => {
  let preferences = [remembered];
  const url = "/api/production/preferences/" + remembered.id;
  await openPage("/memoria", {
    "GET /api/production": () => ok({ projects: [], preferences }),
    ["DELETE " + url]: () => {
      preferences = [];
      return ok({ id: remembered.id });
    },
    ["PUT " + url]: { status: 500, body: { error: "No se guardó" } },
  });
  fireEvent.click(await screen.findByRole("button", { name: "Olvidar «No usar zooms»" }));
  await screen.findByText(/Todavía no hay nada para recordar/);
  fireEvent.click(await screen.findByRole("button", { name: "Deshacer" }));
  expect(await screen.findByText(/No pude recuperarlo/), `${memoryError}`).toBeTruthy();
});
it("keeps something in the list when forgetting it fails", async () => {
  await openPage("/memoria", {
    "GET /api/production": ok({ projects: [], preferences: [remembered] }),
    ["DELETE /api/production/preferences/" + remembered.id]: { status: 500, body: { error: "No se guardó" } },
  });
  fireEvent.click(await screen.findByRole("button", { name: "Olvidar «No usar zooms»" }));
  expect(await screen.findByRole("alert"), `${memoryError}`).toBeTruthy();
  expect(screen.getByText(remembered.text), `${memoryError}`).toBeTruthy();
});
it("shows what Claude understood of a piece without a form to complete", async () => {
  const plan = { id: script.key, audience: "Docentes", goal: "", action: "Pedir el ejemplo", updatedAt };
  await openPage("/proyectos?project=" + script.key, {
    "GET /api/production": ok({ projects: [plan], preferences: [] }),
  });
  const guide =
    "ERROR: La pieza no muestra lo que entendió Claude o volvió a pedir datos. POR QUÉ: La persona solo corrige lo que esté mal, con sus palabras. CÓMO: Revisá ProjectDetail en projects.tsx.";
  expect(await screen.findByText("Docentes"), `${guide}`).toBeTruthy();
  expect(screen.getByText("Pedir el ejemplo"), `${guide}`).toBeTruthy();
  expect(within(screen.getByRole("main")).queryAllByRole("textbox"), `${guide}`).toHaveLength(0);
});
it("shows what Claude understood as soon as the request finishes, without leaving the page", async () => {
  const job = {
    id: "abcd1234abcd1234",
    projectId: script.key,
    kind: "freeform",
    mode: "auto",
    title: "Un pedido",
    state: "running",
    revision: 1,
    createdAt: updatedAt,
    updatedAt,
    resources: [script.key],
    outputs: [],
    attempt: 1,
  };
  let finished = false;
  const plan = { id: script.key, audience: "Docentes", goal: "", action: "", updatedAt };
  await openPage("/proyectos?project=" + script.key, {
    "GET /api/production": () => ok({ projects: finished ? [plan] : [], preferences: [] }),
    "GET /api/production/jobs": () => ok({ jobs: [finished ? { ...job, state: "completed", revision: 2 } : job] }),
  });
  await screen.findByRole("heading", { name: script.title });
  expect(screen.queryByText("Docentes")).toBeNull();
  finished = true;
  expect(
    await screen.findByText("Docentes", {}, { timeout: 9000 }),
    "ERROR: La página sigue mostrando el contexto viejo. POR QUÉ: Lo que entendió Faro se guarda al terminar el pedido. CÓMO: Invalidá keys.workspace cuando cambia un pedido, en useProduction (data.ts).",
  ).toBeTruthy();
}, 15000);
it("turns a comment into a request with its exact range, without saving anything until it is sent", async () => {
  const comments = [
    { id: "marked", name: "Ana", t: 7.125, out: 15.5, text: "Dejá aire." },
    { id: "last", name: "Ana", t: 20, text: "Ajustá el final." },
  ];
  localStorage.setItem("auth_token", "local");
  const router = await openPage("/v/abcdeabcde", {
    "GET /api/meta/abcdeabcde": ok({ vid: "abcdeabcde", title: "Un cierre nuevo", isOwner: true, comments }),
  });
  const buttons = await screen.findAllByRole("button", { name: "Pedirle este cambio a Faro" });
  fireEvent.click(buttons[0]!);
  const field = await screen.findByRole<HTMLTextAreaElement>("textbox", { name: "Tu pedido" });
  expect(field.value, `${rangeError}`).toBe("Dejá aire.");
  expect(router.state.location.href, `${rangeError}`).not.toContain("aire");
  expect(
    server.requests.some((call) => call.path.startsWith("/api/production") && call.method !== "GET"),
    `${rangeError}`,
  ).toBe(false);
  fireEvent.change(field, { target: { value: "Dale un poco más de aire." } });
  fireEvent.click(screen.getByRole("button", { name: "Enviar pedido" }));
  await waitFor(() =>
    expect(
      server.requests.find((call) => call.method === "PUT" && call.path.startsWith("/api/production"))?.json,
      `${rangeError}`,
    ).toMatchObject({
      request: "De 7,125 s a 15,5 s · Un cierre nuevo\nDale un poco más de aire.",
      resources: ["video:abcdeabcde"],
      kind: "edit",
    }),
  );
});

/** jsdom has no matchMedia: a computer has a mouse that hovers, a phone does not. */
function standInFor(device: "computer" | "phone"): void {
  window.matchMedia = (media: string) =>
    Object.assign(new EventTarget(), {
      matches: device === "computer" && media === "(hover: hover)",
      media,
    }) as MediaQueryList;
}

it("Crear opens ready to write on the computer, and does not raise the keyboard on a phone", async () => {
  const original = window.matchMedia;
  standInFor("computer");
  await openPage("/crear");
  const request = await screen.findByRole("textbox", { name: "Tu pedido" });
  await waitFor(() => expect(document.activeElement).toBe(request));
  cleanup();
  standInFor("phone");
  localStorage.setItem("auth_token", "local");
  await openPage("/lite/crear");
  await screen.findByRole("textbox", { name: "Tu pedido" });
  expect(document.activeElement).toBe(document.body);
  window.matchMedia = original;
});

it("vuelve a medir el almacenamiento al terminar la carga aunque el pedido siga pendiente", async () => {
  const issue =
    "ERROR: El espacio quedó desactualizado. POR QUÉ: El archivo ya se guardó aunque el pedido siga en curso. CÓMO: Actualizá el espacio al completar las subidas.";
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  let reads = 0;
  let sending = false;
  await openPage("/crear?kind=edit", {
    "GET /api/storage": () => ok({ bytes: ++reads * 2 * 1024 ** 2, limit: 10 * 1024 ** 3 }),
    "POST /api/upload/start": ok({ vid: "a000000001" }),
    "POST /api/upload/open": ok({ uploadId: "subida" }),
    "PUT /api/upload/part": ok({ partNumber: 1, etag: "etag" }),
    "POST /api/upload/finish": ok({ url: "http://reloop/v/x" }),
    "PUT /api/production/jobs/*": async () => {
      sending = true;
      await pending;
      return { status: 503, body: { error: "No se pudo crear el pedido." } };
    },
  });
  try {
    const request = await screen.findByRole("textbox", { name: "Tu pedido" });
    await waitFor(() => expect(reads, `${issue}`).toBe(1));
    fireEvent.change(request, { target: { value: "Dejá solo la mejor toma" } });
    const input = screen.getByRole("main").querySelector<HTMLInputElement>('input[type="file"]')!;
    fireEvent.change(input, { target: { files: [new File(["video"], "toma.mp4", { type: "video/mp4" })] } });
    fireEvent.click(screen.getByRole("button", { name: "Enviar pedido" }));
    await waitFor(() => expect(sending, `${issue}`).toBe(true));
    await waitFor(() => expect(reads, `${issue}`).toBe(2));
  } finally {
    release();
  }
});

it("muestra cinco destinos, el almacenamiento y las piezas dentro de la biblioteca", async () => {
  await openPage("/");
  await screen.findByRole("heading", { name: script.title });
  const menu = within(screen.getByRole("navigation", { name: "Reloop" }));
  const links = menu.getAllByRole("link").map((item) => item.textContent);
  expect(
    links.filter((name) => name && name !== "Reels"),
    `${todayError}`,
  ).toEqual(["Hoy", "Crear", "Ideas", "Guiones", "Biblioteca"]);
  expect(menu.queryByRole("button", { name: "Configuración" }), `${todayError}`).toBeNull();
  expect(menu.getByRole("region", { name: "Almacenamiento" }), `${todayError}`).toBeTruthy();
  await waitFor(() =>
    expect(
      server.requests.filter((request) => request.path === "/api/storage"),
      `${todayError}`,
    ).toHaveLength(1),
  );
  fireEvent.click(menu.getByRole("link", { name: "Biblioteca" }));
  expect(
    (await screen.findByRole("link", { name: "Tus piezas" })).querySelector("svg[aria-hidden=true]"),
    "ERROR: falta el icono de Tus piezas. POR QUÉ: identifica el acceso. CÓMO: revisá library-page.tsx.",
  ).toBeTruthy();
  fireEvent.click(await screen.findByRole("link", { name: "Tus piezas" }));
  expect(await screen.findByRole("searchbox", { name: "Buscar piezas" }), `${todayError}`).toBeTruthy();
});
it("keeps archived categories out of today's suggestions", async () => {
  await openPage("/", {
    "GET /api/production/catalog": ok({
      assets: [{ ...video, kind: "story", key: "story:abc", stage: "approved" }],
      unavailable: [],
    }),
  });
  expect(await screen.findByRole("heading", { name: "Ya revisaste lo pendiente" }), `${todayError}`).toBeTruthy();
  expect(screen.queryByText(/1 para publicar/), `${todayError}`).toBeNull();
});
