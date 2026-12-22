import { createMemoryHistory } from "@tanstack/react-router";
import { afterEach, it, expect } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createApiClient } from "../../../web/src/app/api/api-client.ts";
import { ReloopApp } from "../../../web/src/app/reloop-app.tsx";
import { createAppRouter } from "../../../web/src/app/router.tsx";
import { startFakeReloop, type FakeReloop, type FakeRoutes } from "../fake-reloop.ts";
import { emptyBrief } from "../../../web/src/comun/production/constants/brief.ts";

const todayError =
  "ERROR: Hoy perdió la acción recomendada o un destino principal. POR QUÉ: Hay que poder retomar el guion y seguir navegando después de reintentar. CÓMO: Revisá today.tsx y production-page.tsx.";
const bookmarkError =
  "ERROR: El enlace anterior perdió su carpeta o su filtro. POR QUÉ: Los favoritos guardados antes del cambio deben abrir la misma selección. CÓMO: Revisá la redirección a Biblioteca en production-routes.tsx.";
const shortcutError =
  "ERROR: El atajo perdió texto, buscó otro tema o escribió datos. POR QUÉ: Abrir el panel debe respetar la consulta sin generar pedidos. CÓMO: Revisá quick-request.tsx y la clave de búsqueda de production-page.tsx.";
const phoneError =
  "ERROR: Faltan accesos directos en Lite. POR QUÉ: Grabar y capturar deben quedar a un toque sin perder las rutas existentes. CÓMO: Revisá los enlaces del celular en production-page.tsx y links.tsx.";
const briefError =
  "ERROR: El formulario de proyecto perdió el filtro o lo escrito al plegarse. POR QUÉ: Cerrar un panel no debe borrar el trabajo ni dejar campos ocultos en el teclado. CÓMO: Revisá projects.tsx y brief-editor.tsx.";
const consentError =
  "ERROR: La corrección no quedó como propuesta puntual. POR QUÉ: Recordar una preferencia necesita una decisión explícita. CÓMO: Revisá el paso a Crear y la confirmación en preferences.tsx.";
const requestError =
  "ERROR: Se inició o bloqueó la edición sin tener material. POR QUÉ: Antes de crear variantes tiene que poder corregirse el pedido y elegir un video. CÓMO: Revisá la validación previa al envío en create.tsx.";
const oneBoxError =
  "ERROR: Crear volvió a pedir decisiones o mandó otra cosa. POR QUÉ: La persona escribe qué quiere y Claude decide el formato y dónde va. CÓMO: Revisá el armado del pedido en create.tsx.";
const cloudError =
  "ERROR: El modo remoto intentó abrir la producción local. POR QUÉ: La biblioteca compartida debe funcionar sin consultar datos de esta computadora. CÓMO: Revisá hasLocalWorkspace en device.ts y production-routes.tsx.";
const ideaError =
  "ERROR: Se perdió el acceso o el borrador de una idea. POR QUÉ: La persona tiene que poder continuar sin enviarla todavía. CÓMO: Revisá el tipo del pedido en create.tsx y la recuperación en draft.ts.";
const ownerError =
  "ERROR: La corrección eligió un proyecto ambiguo o perdió el comentario. POR QUÉ: Un video puede aparecer en proyectos de personas diferentes. CÓMO: Revisá la selección de origen en preferences.tsx.";
const rangeError =
  "ERROR: Se alteró el intervalo de la corrección. POR QUÉ: Editar el texto debe preservar el inicio y el fin del comentario. CÓMO: Revisá la ubicación separada del texto en create.tsx.";
const takesError =
  "ERROR: Las tomas o los apoyos no quedaron preparados para editar. POR QUÉ: La selección del guion debe poder revisarse antes del envío. CÓMO: Revisá footage en project-model.ts y los adjuntos de create.tsx.";
const audienceError =
  "ERROR: Se propuso una prueba entre perfiles distintos. POR QUÉ: Comparar producciones de personas distintas puede mezclar sus preferencias. CÓMO: Revisá la compatibilidad de experimentos en experiments.ts.";
const measurementError =
  "ERROR: La versión o la medición se confundió con otra. POR QUÉ: Un título largo no debe ocultar la versión ni perder resultados iguales a cero. CÓMO: Revisá las etiquetas y filas de experiments-view.tsx.";
const retryError =
  "ERROR: El reintento perdió la identidad de la idea. POR QUÉ: Repetir el mismo texto no debe duplicarlo y un texto nuevo necesita otra identidad. CÓMO: Revisá la captura en use-submission.ts.";
const conflictError =
  "ERROR: El conflicto sobrescribió una edición o guardó antes de elegir. POR QUÉ: La otra pestaña puede haber cambiado campos distintos. CÓMO: Revisá la conciliación de revisiones en brief-changes.ts y brief-editor.tsx.";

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
  expect(screen.getByRole("link", { name: "Grabar ahora" }).getAttribute("href"), `${todayError}`).toBe(
    "/preproduction?record=1#/g/20261219-123456",
  );
  for (const section of ["Hoy", "Crear", "Biblioteca"])
    expect(screen.getAllByRole("link", { name: section })[0], `${todayError}`).toBeTruthy();
  for (const section of ["Proyectos", "Aprendizajes"])
    expect(
      screen.queryByRole("link", { name: section }),
      "ERROR: Volvió al menú una sección que se quitó. POR QUÉ: Lo relacionado se abre desde cada pieza y Claude guarda lo que hay que recordar. CÓMO: Sacala de app-sidebar.tsx y de today.tsx.",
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

it("keeps the source video in a lesson bookmark", async () => {
  const url = "/aprendizajes?video=1234e00006&comment=c1";
  const router = await openPage(url);
  await screen.findByRole("heading", { name: "Aprendizajes" });
  expect(
    router.state.location.href,
    "ERROR: Aprendizajes perdió el video. POR QUÉ: la corrección pertenece al comentario original. CÓMO: respetá el código hexadecimal del enlace.",
  ).toBe(url);
});

it("preserves old folder bookmarks and makes the active library reachable", async () => {
  const router = await openPage("/?carpeta=reels&estado=approved");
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
  expect(await screen.findByRole("link", { name: "Grabar ahora" }), `${shortcutError}`).toBeTruthy();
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
it("keeps Lite one tap from capture and recording without losing the old links", async () => {
  localStorage.setItem("auth_token", "local");
  await openPage("/lite/hoy");
  expect((await screen.findByRole("link", { name: "Grabar ahora" })).getAttribute("href"), `${phoneError}`).toBe(
    "/lite/g/20261219-123456?record=1",
  );
  for (const name of ["Crear", "Revisar", "Guiones", "Historias"])
    expect(screen.getAllByRole("link", { name })[0], `${phoneError}`).toBeTruthy();
});
it("finds projects by topic, expands the brief and keeps changes while folded", async () => {
  await openPage("/proyectos");
  const search = await screen.findByRole("searchbox", { name: "Buscar piezas" });
  fireEvent.change(search, { target: { value: "primer" } });
  expect(screen.queryByText(video.title), `${briefError}`).toBeNull();
  fireEvent.click(screen.getByRole("link", { name: /El primer paso/ }));
  const toggle = await screen.findByRole("button", { name: /Público y objetivo/ });
  fireEvent.click(toggle);
  fireEvent.change(screen.getByLabelText("¿Qué le preocupa?"), { target: { value: "Entender los pasos" } });
  fireEvent.click(toggle);
  fireEvent.click(toggle);
  expect(screen.getByDisplayValue("Entender los pasos"), `${briefError}`).toBeTruthy();
});
it("does not turn an observation into a preference until the person confirms it", async () => {
  const active = {
    ...emptyBrief,
    id: script.key,
    revision: 1,
    title: script.title,
    history: [],
    profile: "ana",
    style: "claro",
    updatedAt,
  };
  await openPage("/aprendizajes?project=" + script.key, {
    "GET /api/production": ok({ projects: [active], preferences: [] }),
  });
  fireEvent.click(await screen.findByRole("button", { name: "Nueva preferencia" }));
  expect(await screen.findByLabelText("Qué querés recordar"), `${consentError}`).toBeTruthy();
  expect(
    server.requests.some((call) => call.method !== "GET"),
    `${consentError}`,
  ).toBe(false);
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
it("sends what the person wrote without asking for a format, a project or an assistant", async () => {
  await openPage("/crear");
  const request = await screen.findByRole("textbox", { name: "Tu pedido" });
  fireEvent.change(request, { target: { value: "Quiero contar cómo sacar un turno" } });
  expect(within(screen.getByRole("main")).queryAllByRole("combobox"), `${oneBoxError}`).toHaveLength(0);
  expect(screen.getByText(/Claude atento está apagado/), `${oneBoxError}`).toBeTruthy();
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
  fireEvent.click(screen.getByRole("button", { name: "Pedírselo a Claude" }));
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
      ganchos: [],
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
async function prepareCorrection() {
  fireEvent.click(await screen.findByRole("button", { name: "Elegir cómo aplicarlo" }));
  fireEvent.click(screen.getByRole("button", { name: "Preparar corrección" }));
  return screen.findByRole<HTMLTextAreaElement>("textbox", { name: "Tu pedido" });
}

it("prepares a one-off correction from a video comment without saving preferences", async () => {
  const router = await openPage("/aprendizajes?video=abcdeabcde&comment=c1", {
    "GET /api/meta/abcdeabcde": ok({
      vid: "abcdeabcde",
      title: "Un cierre nuevo",
      comments: [{ id: "c1", t: 7, text: "Dejá la pausa final." }],
    }),
  });
  fireEvent.click(await screen.findByRole("button", { name: "Elegir cómo aplicarlo" }));
  expect((screen.getByLabelText("Cuándo aplicarlo") as HTMLSelectElement).value, `${consentError}`).toBe("once");
  fireEvent.click(screen.getByRole("button", { name: "Preparar corrección" }));
  expect(await screen.findByDisplayValue("Dejá la pausa final."), `${consentError}`).toBeTruthy();
  expect(router.state.location.pathname, `${consentError}`).toBe("/crear");
  expect(
    server.requests.every((call) => call.method === "GET"),
    `${consentError}`,
  ).toBe(true);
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
it("asks which project owns the correction when a source belongs to two projects", async () => {
  const projects = ["Ana", "Sol"].map((title, index) => ({
    ...emptyBrief,
    title,
    profile: title,
    id: "project:123456789012345" + index,
    resources: [video.key],
    history: [],
    revision: 1,
    updatedAt,
  }));
  await openPage("/aprendizajes?video=abcdeabcde&comment=c1", {
    "GET /api/production": ok({ projects, preferences: [] }),
    "GET /api/meta/abcdeabcde": ok({
      vid: "abcdeabcde",
      title: video.title,
      comments: [{ id: "c1", t: 7, text: "Dejá la pausa final." }],
    }),
  });
  const choice = await screen.findByLabelText("Proyecto");
  expect((choice as HTMLSelectElement).value, `${ownerError}`).toBe("");
  expect(screen.getByText(/Elegí en qué proyecto/), `${ownerError}`).toBeTruthy();
  fireEvent.change(choice, { target: { value: projects[1]!.id } });
  expect(await screen.findByText("Dejá la pausa final."), `${ownerError}`).toBeTruthy();
});

it("keeps the comment's exact range in the request even if the person rewrites the correction", async () => {
  await openPage("/aprendizajes?video=abcdeabcde&comment=marked", {
    "GET /api/meta/abcdeabcde": ok({
      vid: "abcdeabcde",
      title: "Un cierre nuevo",
      comments: [{ id: "marked", t: 7.125, out: 15.5, text: "Dejá aire." }],
    }),
  });
  const field = await prepareCorrection();
  fireEvent.change(field, { target: { value: "Dale un poco más de aire." } });
  expect(screen.getByText(/7,125 s a 15,5 s/), `${rangeError}`).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Enviar pedido" }));
  await waitFor(() =>
    expect(server.requests.find((request) => request.method === "PUT")?.json, `${rangeError}`).toMatchObject({
      request: "De 7,125 s a 15,5 s · Un cierre nuevo\nDale un poco más de aire.",
      resources: ["video:abcdeabcde"],
    }),
  );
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

it("never proposes experiments between productions with different known owners", async () => {
  const values = { audience: "Docentes", campaign: "Formación", from: "2026-03-01", to: "2026-03-12", inquiries: 0 };
  const measured = { ...video, result: { values, revision: 1, savedAt: updatedAt } };
  const other = {
    ...measured,
    key: "video:bcdefbcdef",
    title: "La segunda clase",
    result: { ...measured.result, values: { ...values, inquiries: 4 } },
  };
  const projects = [measured, other].map((asset, index) => ({
    ...emptyBrief,
    id: asset.key,
    title: asset.title,
    profile: index ? "Luz" : "Ana",
    revision: 1,
    updatedAt,
    history: [],
  }));
  await openPage("/aprendizajes", {
    "GET /api/production/catalog": ok({ assets: [measured, other], unavailable: [] }),
    "GET /api/production": ok({ projects, preferences: [] }),
  });
  expect(await screen.findByRole("button", { name: "Ver mediciones" }), `${audienceError}`).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Probar otro inicio" }), `${audienceError}`).toBeNull();
});

it("identifies versions before long shared names in phone selectors and pairs each measurement with its title", async () => {
  localStorage.setItem("auth_token", "local");
  const title = "Encontrá el archivo de la clase sin tener que abrir todas las carpetas";
  const values = { audience: "Docentes", campaign: "Prueba", from: "2026-03-01", to: "2026-03-12", inquiries: 0 };
  const first = { ...video, title: title + " · v11", result: { values, revision: 1, savedAt: updatedAt } };
  const other = {
    ...first,
    key: "video:bcdefbcdef",
    title: title + " · v12b",
    result: { ...first.result, values: { ...values, inquiries: 4 } },
  };
  await openPage("/lite/aprendizajes", {
    "GET /api/production/catalog": ok({ assets: [first, other], unavailable: [] }),
  });
  const field = await screen.findByRole("combobox", { name: "Video" });
  expect(within(field).getByRole("option", { name: "v11 · " + title }), `${measurementError}`).toBeTruthy();
  expect(within(field).getByRole("option", { name: "v12b · " + title }), `${measurementError}`).toBeTruthy();
  const results = screen.getByRole("list", { name: "Consultas" });
  const rows = within(results).getAllByRole("listitem");
  expect(rows[0]?.textContent, `${measurementError}`).toContain("v11 · " + title);
  expect(rows[1]?.textContent, `${measurementError}`).toContain("v12b · " + title);
  expect(within(rows[0]!).getByText("0"), `${measurementError}`).toBeTruthy();
  expect(within(rows[1]!).getByText("4"), `${measurementError}`).toBeTruthy();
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

it("keeps unrelated edits from another device and lets the person resolve the overlapping field before saving", async () => {
  const id = "project:1234567890abcdef";
  const original = { ...emptyBrief, id, title: "Demo", profile: "ana", revision: 1, history: [], updatedAt };
  const latest = { ...original, goal: "Explicar el problema", audience: "Docentes", revision: 2 };
  let current = original;
  const updates: unknown[] = [];
  await openPage("/proyectos?project=" + id, {
    "GET /api/production": () => ok({ projects: [current], preferences: [] }),
    ["PUT /api/production/projects/" + id]: ({ json }) => {
      updates.push(json);
      if (updates.length === 1) {
        current = latest;
        return { status: 409, body: { error: "Se guardó otro cambio." } };
      }
      current = { ...latest, concern: "Falta de tiempo", revision: 3 };
      return ok(current);
    },
  });
  fireEvent.change(await screen.findByLabelText("¿Qué le preocupa?"), { target: { value: "Falta de tiempo" } });
  fireEvent.change(screen.getByLabelText("¿Qué querés conseguir?"), { target: { value: "Preparar la clase" } });
  fireEvent.click(screen.getByRole("button", { name: "Guardar proyecto" }));
  const useSaved = await screen.findByRole("button", { name: /Usar lo guardado.*Explicar el problema/ });
  expect(updates, `${conflictError}`).toHaveLength(1);
  fireEvent.click(useSaved);
  fireEvent.click(screen.getByRole("button", { name: "Combinar cambios" }));
  expect(screen.getByDisplayValue("Falta de tiempo"), `${conflictError}`).toBeTruthy();
  expect(screen.getByDisplayValue("Docentes"), `${conflictError}`).toBeTruthy();
  expect(screen.getByDisplayValue("Explicar el problema"), `${conflictError}`).toBeTruthy();
  expect(updates, `${conflictError}`).toHaveLength(1);
  fireEvent.click(screen.getByRole("button", { name: "Guardar proyecto" }));
  await screen.findByText("Guardado");
  expect(updates[1], `${conflictError}`).toMatchObject({
    revision: 2,
    goal: "Explicar el problema",
    audience: "Docentes",
    concern: "Falta de tiempo",
  });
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

it("keeps separate correction drafts for different comments on the same video", async () => {
  const videoPage = "/aprendizajes?video=abcdeabcde&comment=";
  const router = await openPage(videoPage + "first", {
    "GET /api/meta/abcdeabcde": ok({
      vid: "abcdeabcde",
      title: video.title,
      comments: [
        { id: "first", t: 1, out: 3, text: "Acortá la apertura." },
        { id: "last", t: 7, out: 8, text: "Ajustá el final." },
      ],
    }),
  });
  const first = await prepareCorrection();
  const revision = "Dejá la primera palabra.";
  fireEvent.change(first, { target: { value: revision } });
  await act(() => router.navigate({ href: videoPage + "last" }));
  const second = await prepareCorrection();

  const guide =
    "POR QUÉ: Un video puede tener varias correcciones en distintos segundos. CÓMO: revisá la identidad del borrador y la ubicación en preferences.tsx y create.tsx.";
  expect(second.value, `ERROR: Se mezclaron los comentarios. ${guide}`).toBe("Ajustá el final.");
  expect(screen.getByText(/7 s a 8 s/), `ERROR: Se perdió el tramo final. ${guide}`).toBeTruthy();
  router.history.back();
  await screen.findByRole("button", { name: "Elegir cómo aplicarlo" });
  router.history.back();
  await waitFor(() => expect(currentRequest().value, `ERROR: Se perdió la primera edición. ${guide}`).toBe(revision));
  expect(screen.getByText(/1 s a 3 s/), `ERROR: Se perdió el tramo inicial. ${guide}`).toBeTruthy();
});
