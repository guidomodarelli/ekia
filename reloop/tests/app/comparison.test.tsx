/** Desktop and Lite use their real route, dialog, query cache and API client against a local HTTP fixture. */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryHistory } from "@tanstack/react-router";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApiClient } from "../../web/src/app/api/api-client.ts";
import { ReloopApp } from "../../web/src/app/reloop-app.tsx";
import { createAppRouter } from "../../web/src/app/router.tsx";
import { startFakeReloop, type FakeReloop, type FakeRoutes } from "./fake-reloop.ts";

const first = "aa11111111";
const second = "bb22222222";
const path = `/api/compare/${first}/${second}`;
const edits = {
  base: { id: first, title: "Mi video", duration: 12, etag: "file-a" },
  alternative: { id: second, title: "Otra edición", duration: 9, etag: "file-b" },
  revision: 0,
  history: [],
  markers: [{ source: "base", start: 2, end: 4, note: "Revisar voz" }],
};
const library = [
  { vid: first, title: edits.base.title, duration: 12, created: "2026-12-19T10:00:00Z" },
  { vid: second, title: edits.alternative.title, duration: 9, created: "2026-12-20T10:00:00Z" },
];
let server: FakeReloop;

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem("auth_token", "local");
});

afterEach(async () => {
  cleanup();
  await server.stop();
});

async function showReview(url: string, endpoints: FakeRoutes = {}) {
  server = await startFakeReloop({
    [`GET /api/meta/${first}`]: { status: 200, body: { ...library[0], type: "video/mp4", comments: [] } },
    [`GET ${path}`]: { status: 200, body: edits },
    "GET /api/watch": { status: 200, body: { enabled: false, videos: {} } },
    "GET /api/skills": { status: 200, body: { skills: [] } },
    "GET /api/folders": { status: 200, body: [] },
    "GET /api/videos": { status: 200, body: library },
    "GET /api/storage": { status: 200, body: { bytes: 0, limit: 0 } },
    "POST /api/watch/reveal": { status: 200, body: {} },
    ...endpoints,
  });
  const router = createAppRouter({ history: createMemoryHistory({ initialEntries: [url] }) });
  render(<ReloopApp router={router} api={createApiClient({ baseUrl: server.baseUrl })} />);
  return router;
}

const dialog = () => screen.findByRole("dialog", { name: "Comparar ediciones" });

describe.each(["/v/", "/lite/v/"])("choosing an edit from %s", (route) => {
  it.each(["12345e6789", "1234e00006", "1234567890", "%221234e00006%22"])(
    "loads the exact video from a numeric-looking link %s",
    async (encoded) => {
      const alternativeId = encoded.replaceAll("%22", "");
      const endpoint = `/api/compare/${first}/${alternativeId}`;
      const router = await showReview(`${route}${first}?compare=${encoded}`, {
        [`GET ${endpoint}`]: {
          status: 200,
          body: { ...edits, alternative: { ...edits.alternative, id: alternativeId } },
        },
      });
      const panel = within(await dialog());
      expect(
        router.state.location.href,
        "ERROR: El enlace cambió de video. POR QUÉ: un código hexadecimal puede parecer un exponente. CÓMO: preservá el identificador literal al leer y escribir la URL en router.tsx.",
      ).toBe(`${route}${first}?compare=${alternativeId}`);
      await panel.findByLabelText("Video B");
      expect(
        server.requests.filter((request) => request.path.startsWith("/api/compare/")).map((request) => request.path),
        "ERROR: Se consultó otra edición. POR QUÉ: cada par tiene sus propias decisiones. CÓMO: enviá el código original al consultar la comparación.",
      ).toStrictEqual([endpoint]);
    },
  );

  it("searches only other library edits, recovers from no matches and links to the chosen pair", async () => {
    const router = await showReview(route + first);
    const launch = await screen.findByRole("button", { name: "Comparar ediciones" });
    fireEvent.click(launch);
    const picker = within(await dialog());
    const search = await picker.findByRole("searchbox", { name: "Buscar en la biblioteca" });
    expect(
      picker.queryByRole("button", { name: /Mi video/ }),
      "ERROR: Aparece A entre las opciones. POR QUÉ: no sirve comparar consigo mismo. CÓMO: excluí el video abierto.",
    ).toBeNull();
    fireEvent.change(search, { target: { value: "sincoincidencias" } });
    fireEvent.click(await picker.findByRole("button", { name: "Limpiar búsqueda" }));
    fireEvent.click(await picker.findByRole("button", { name: /Otra edición/ }));
    await waitFor(() =>
      expect(
        router.state.location.href,
        "ERROR: El enlace no conserva el par. POR QUÉ: se comparte por URL. CÓMO: mantené compare al elegir la edición.",
      ).toBe(route + first + "?compare=" + second),
    );
    fireEvent.click(picker.getByRole("button", { name: "Cerrar" }));
    await waitFor(() =>
      expect(
        router.state.location.href,
        "ERROR: Cerrar dejó el comparador abierto. POR QUÉ: se debe volver al video. CÓMO: quitá compare de la URL.",
      ).toBe(route + first),
    );
  });
});

it.each([
  ["La apertura · v2", "La apertura v1b", "La apertura", "v2", "v1b"],
  ["La apertura · v2", "El final v1", "", "La apertura · v2", "El final v1"],
  ["La apertura", "La apertura v1", "", "La apertura", "La apertura v1"],
])(
  "shows the shared title once without losing either version in %s and %s",
  async (base, other, shared, left, right) => {
    await showReview(`/lite/v/${first}?compare=${second}`, {
      [`GET ${path}`]: {
        status: 200,
        body: {
          ...edits,
          base: { ...edits.base, title: base },
          alternative: { ...edits.alternative, title: other },
        },
      },
    });
    const player = within(await screen.findByRole("region", { name: "Reproductor de comparación" }));
    const firstChoice = player.getByRole("button", { name: "Ver edición A" });
    const secondChoice = player.getByRole("button", { name: "Ver edición B" });
    expect(
      {
        shared: shared ? player.queryAllByText(shared).length : 0,
        choices: [firstChoice.textContent, secondChoice.textContent],
        titles: [firstChoice.title, secondChoice.title],
      },
      "ERROR: la comparación repite el título o pierde una versión. POR QUÉ: dos nombres largos tapan el video en Lite. CÓMO: compartí solo el título idéntico de dos versiones explícitas en comparison-player.tsx.",
    ).toEqual({ shared: shared ? 1 : 0, choices: [`A${left}`, `B${right}`], titles: [base, other] });
  },
);

it.each(["/v/", "/lite/v/"])("opens the previous version right away from %s and can change it", async (route) => {
  const older = "cc33333333";
  const versions = [
    { ...library[0], title: "Mate · v3" },
    { ...library[1], title: "Mate · v2" },
    { ...library[1], vid: older, title: "Mate · v1" },
  ];
  // it comes from the library, as the person does: the versions are already loaded
  const router = await showReview("/biblioteca", { "GET /api/videos": { status: 200, body: versions } });
  await screen.findAllByText("Mate · v3");
  await act(() => router.navigate({ href: route + first }));
  fireEvent.click(await screen.findByRole("button", { name: "Comparar ediciones" }));
  await waitFor(() =>
    expect(
      router.state.location.href,
      "ERROR: Hay que elegir la versión anterior a mano. POR QUÉ: el título ya dice cuál es. CÓMO: revisá versionToCompare en compare-button.tsx.",
    ).toBe(`${route}${first}?compare=${second}`),
  );
  const panel = within(await dialog());
  await panel.findByLabelText("Video B");
  fireEvent.click(panel.getByRole("button", { name: "Elegir otra edición" }));
  expect(
    await panel.findByRole("button", { name: /Mate · v1/ }),
    "ERROR: No se puede elegir otra versión. POR QUÉ: la anterior no siempre es la que se quiere comparar. CÓMO: conservá la biblioteca del comparador.",
  ).toBeTruthy();
});

it("distinguishes an empty library from a failed search", async () => {
  await showReview(`/v/${first}?compare=choose`, { "GET /api/videos": { status: 200, body: [library[0]] } });
  const picker = within(await dialog());
  expect(
    await picker.findByText("Todavía no hay otra edición"),
    "ERROR: No se entiende por qué falta B. POR QUÉ: la biblioteca tiene un solo video. CÓMO: mostrale cómo agregar otra edición.",
  ).toBeTruthy();
});

it("keeps a way out when the selected pair is unavailable", async () => {
  await showReview(`/lite/v/${first}?compare=${second}`, {
    [`GET ${path}`]: { status: 404, body: { error: "Se movió a la papelera." } },
  });
  const panel = within(await dialog());
  expect(
    (await panel.findByRole("alert")).textContent,
    "ERROR: Falta el motivo del rechazo. POR QUÉ: hay que elegir otra edición. CÓMO: conservá el error de la API.",
  ).toContain("Se movió a la papelera.");
  fireEvent.click(panel.getByRole("button", { name: "Elegir otra edición" }));
  expect(
    await panel.findByRole("searchbox"),
    "ERROR: No hay salida. POR QUÉ: la edición no está. CÓMO: reabrí la biblioteca.",
  ).toBeTruthy();
});

it.each(["%7B%22toString%22%3Atrue%7D", "1.234e9"])(
  "returns malformed comparison link %s to the picker",
  async (invalid) => {
    await showReview(`/v/${first}?compare=${invalid}`);
    const panel = within(await dialog());
    expect(
      await panel.findByRole("searchbox"),
      "ERROR: El enlace inválido rompió el diálogo. POR QUÉ: la búsqueda puede traer JSON. CÓMO: validá el tipo de compare en compare-button.tsx.",
    ).toBeTruthy();
  },
);

it("stops a save if the reviewed video stops loading and names the failed edition", async () => {
  await showReview(`/v/${first}?compare=${second}`);
  const panel = await chooseMix();
  const media = panel.getByLabelText("Video B");
  fireEvent.error(media);
  expect(
    panel.getByRole("alert").textContent,
    "ERROR: Falta la edición con problemas. POR QUÉ: hay que saber qué volver a cargar. CÓMO: nombrá el archivo en comparison-player.tsx.",
  ).toContain("video B");
  expect(
    panel.getByRole<HTMLButtonElement>("button", { name: "Guardar decisión" }).disabled,
    "ERROR: Se puede guardar con un video roto. POR QUÉ: no se pudo revisar la edición. CÓMO: bloqueá el submit mientras siga el error del reproductor.",
  ).toBe(true);
  fireEvent.loadedMetadata(media);
  expect(
    panel.getByRole<HTMLButtonElement>("button", { name: "Guardar decisión" }).disabled,
    "ERROR: El error sigue después de recuperar el video. POR QUÉ: ya se puede revisar. CÓMO: limpiá el aviso al cargar los metadatos.",
  ).toBe(false);
});

it("switches edits in place at the same instant, volume, mute and playback speed", async () => {
  await showReview(`/v/${first}?compare=${second}`);
  const panel = within(await dialog());
  const base = await panel.findByLabelText<HTMLVideoElement>("Video A");
  const alternative = panel.getByLabelText<HTMLVideoElement>("Video B");
  base.currentTime = 3.625;
  base.volume = 0.45;
  base.muted = true;
  base.playbackRate = 1.5;
  fireEvent.click(panel.getByRole("button", { name: "Ver edición B" }));

  expect(
    [alternative.currentTime, alternative.volume, alternative.muted, alternative.playbackRate],
    "ERROR: B cambió el instante o la escucha. POR QUÉ: la diferencia debe ser solo editorial. CÓMO: copiá la reproducción antes de alternar.",
  ).toStrictEqual([3.625, 0.45, true, 1.5]);
  // WebKit can report the old output volume again while seeking to the transferred position.
  alternative.volume = 0.05;
  fireEvent.seeked(alternative);
  expect(
    alternative.volume,
    "ERROR: WebKit recuperó el volumen viejo de B. POR QUÉ: el dispositivo de salida se actualiza al buscar el cuadro. CÓMO: sincronizá la escucha al completar el salto en comparison-player.tsx.",
  ).toBe(0.45);
  alternative.currentTime = 4.5;
  alternative.volume = 0.68;
  fireEvent.seeked(alternative);
  expect(
    alternative.volume,
    "ERROR: Se deshizo un ajuste manual del volumen. POR QUÉ: la posición se cambió después de alternar. CÓMO: aplicá el volumen transferido solo en el primer salto de comparison-player.tsx.",
  ).toBe(0.68);
  alternative.muted = false;
  fireEvent.click(panel.getByRole("button", { name: "Ver edición A" }));
  expect(
    [base.currentTime, base.muted],
    "ERROR: A olvidó los cambios de B. POR QUÉ: la escucha es compartida. CÓMO: sincronizá en las dos direcciones.",
  ).toStrictEqual([4.5, false]);
});

it("selects an exact comment range, supports custom boundaries and prevents invalid loops", async () => {
  await showReview(`/lite/v/${first}?compare=${second}`);
  const panel = within(await dialog());
  fireEvent.click(await panel.findByRole("button", { name: /Tramos comentados/ }));
  fireEvent.click(panel.getByRole("button", { name: /Revisar voz/ }));
  const start = panel.getByRole<HTMLInputElement>("spinbutton", { name: "Inicio en segundos" });
  const end = panel.getByRole<HTMLInputElement>("spinbutton", { name: "Fin en segundos" });
  const video = panel.getByLabelText<HTMLVideoElement>("Video A");
  expect(
    [start.value, end.value, video.currentTime],
    "ERROR: No se saltó al comentario. POR QUÉ: se revisan solo esos segundos. CÓMO: llevá el cabezal al inicio de la selección.",
  ).toStrictEqual(["2", "4", 2]);
  video.currentTime = 2.5;
  fireEvent.click(panel.getByRole("button", { name: "Marcar inicio acá" }));
  expect(
    start.value,
    "ERROR: No se tomó el inicio. POR QUÉ: el instante lo marca el video. CÓMO: leé currentTime.",
  ).toBe("2.5");
  fireEvent.change(end, { target: { value: "" } });
  expect(
    end.value,
    "ERROR: No se puede borrar el fin. POR QUÉ: al escribir aparece la duración. CÓMO: aplicá el valor inicial una sola vez en compare-content.tsx.",
  ).toBe("");
  fireEvent.change(end, { target: { value: "9.2" } });
  fireEvent.blur(end);
  expect(
    panel.getByRole("button", { name: "Repetir tramo" }).hasAttribute("disabled"),
    "ERROR: Se repite fuera del video más corto. POR QUÉ: B dura 9 s. CÓMO: limitá por ambas duraciones.",
  ).toBe(true);
  expect(
    end.getAttribute("aria-invalid"),
    "ERROR: Falta el aviso de fin inválido. POR QUÉ: se debe poder corregir al lado del campo. CÓMO: asociá el error al input.",
  ).toBe("true");
});

const saved = {
  revision: 1,
  start: 0,
  end: 9,
  choices: { text: "base", mix: "alternative" },
  reason: "Se entiende mejor la voz.",
  savedBy: "Ari",
  savedAt: "2026-12-20T15:43:00Z",
};
const reviewed = { ...edits, revision: 1, history: [saved] };
const saves = () => server.requests.filter((request) => request.path === path && request.method === "PUT");

async function chooseMix() {
  const panel = within(await dialog());
  fireEvent.click(await panel.findByRole("button", { name: "Conservar Textos de A" }));
  fireEvent.click(panel.getByRole("button", { name: "Conservar Mezcla de audio de B" }));
  fireEvent.change(panel.getByRole("textbox", { name: "Motivo" }), { target: { value: saved.reason } });
  return panel;
}

describe.each(["", "/lite"])("recording decisions from %s/v/", (prefix) => {
  it("saves just the selected dimensions and links the pinned revision to Crear", async () => {
    await showReview(`${prefix}/v/${first}?compare=${second}`, { [`PUT ${path}`]: { status: 200, body: reviewed } });
    const panel = await chooseMix();
    fireEvent.click(panel.getByRole("button", { name: "Guardar decisión" }));
    const request = await panel.findByRole("link", { name: "Pedir versión integrada" });
    expect(
      request.getAttribute("href"),
      "ERROR: El pedido no fija la versión. POR QUÉ: otra decisión puede cambiarla. CÓMO: incluí revisión y ambos videos en el enlace a Crear.",
    ).toBe(`${prefix}/crear?comparison=${first}&revision=1&alternative=${second}`);
    expect(
      saves().map((call) => call.json),
      "ERROR: Se alteró el pedido. POR QUÉ: cada dimensión se elige por separado. CÓMO: cotejá el PUT con SelectionRequest de comparison.ts.",
    ).toStrictEqual([
      {
        start: 0,
        end: 9,
        reason: saved.reason,
        choices: saved.choices,
        revision: 0,
        baseEtag: "file-a",
        alternativeEtag: "file-b",
      },
    ]);
    expect(
      panel.getByRole("status").textContent,
      "ERROR: Al guardar no se ve qué se eligió. POR QUÉ: el formulario se limpia y parece que no quedó guardado. CÓMO: DecisionEditor muestra las choices y el motivo de la última decisión.",
    ).toMatch(/^Guardaste: Textos de A · Mezcla de audio de B\. Se entiende mejor la voz\./);
    expect(
      panel.getByRole("status").compareDocumentPosition(panel.getByRole("link", { name: /Pedir versión integrada/ })) &
        Node.DOCUMENT_POSITION_FOLLOWING,
      "ERROR: Lo guardado aparece debajo del botón. POR QUÉ: en el celu queda fuera de la pantalla y parece que se perdió. CÓMO: en decision-editor.tsx poné el aviso antes de «Pedir versión integrada».",
    ).toBeTruthy();
    expect(
      panel.getByRole<HTMLTextAreaElement>("textbox", { name: "Motivo" }).value,
      "ERROR: Quedó el motivo viejo. POR QUÉ: puede repetirse por error. CÓMO: limpiá el formulario después del PUT exitoso.",
    ).toBe("");
    fireEvent.click(panel.getByRole("button", { name: /Historial/ }));
    expect(
      panel.getByText(saved.reason, { selector: "li *" }).parentElement?.textContent,
      "ERROR: Falta el motivo de la decisión. POR QUÉ: hace falta para revisarla. CÓMO: mostrá reason en el historial.",
    ).toContain(saved.reason);
    expect(
      panel.getByText(/Ari/).querySelector("time")?.dateTime,
      "ERROR: No se ve cuándo eligió Ari. POR QUÉ: el historial documenta la revisión. CÓMO: guardá la fecha del servidor en time.",
    ).toBe(saved.savedAt);
    expect(
      panel.getByText(/Textos de A · Mezcla de audio de B/, { selector: "li *" }),
      "ERROR: El historial perdió las capas. POR QUÉ: el tramo tiene dos decisiones. CÓMO: leé todas las choices.",
    ).toBeTruthy();
    fireEvent.click(panel.getByRole("button", { name: "Conservar Encuadre de B" }));
    expect(
      panel.queryByRole("link", { name: "Pedir versión integrada" }),
      "ERROR: Se puede enviar una edición vieja. POR QUÉ: hay decisiones sin guardar. CÓMO: ocultá el enlace al editar.",
    ).toBeNull();
  });
});

it("shows the history on reopen and jumps to the exact saved interval", async () => {
  await showReview(`/v/${first}?compare=${second}`, {
    [`GET ${path}`]: { status: 200, body: { ...reviewed, history: [{ ...saved, start: 2.5, end: 5 }] } },
  });
  const panel = within(await dialog());
  fireEvent.click(await panel.findByRole("button", { name: /Historial/ }));
  fireEvent.click(panel.getByRole("button", { name: "Revisar tramo 2.5–5 s" }));
  expect(
    [
      panel.getByLabelText<HTMLVideoElement>("Video A").currentTime,
      panel.getByRole<HTMLInputElement>("spinbutton", { name: "Fin en segundos" }).value,
    ],
    "ERROR: Se saltó a otro tramo. POR QUÉ: la revisión corresponde a esos segundos. CÓMO: compartí el salto al historial con el de comentarios en comparison-player.tsx.",
  ).toStrictEqual([2.5, "5"]);
});

it("requires choices and a reason before saving and supports the whole image shortcut", async () => {
  await showReview(`/v/${first}?compare=${second}`, { [`PUT ${path}`]: { status: 200, body: reviewed } });
  const panel = within(await dialog());
  const save = await panel.findByRole("button", { name: "Guardar decisión" });
  fireEvent.click(save);
  expect(
    panel.getByText("Elegí qué querés conservar de A o de B."),
    "ERROR: Se acepta un tramo sin cambios. POR QUÉ: se perdería el sentido del pedido. CÓMO: verificá choices antes del PUT.",
  ).toBeTruthy();
  fireEvent.click(panel.getByRole("button", { name: "Conservar Imagen completa de B" }));
  fireEvent.click(save);
  expect(
    panel.getByRole("textbox", { name: "Motivo" }).getAttribute("aria-invalid"),
    "ERROR: Se acepta un tramo sin motivo. POR QUÉ: el historial lo exige. CÓMO: verificá reason antes del PUT.",
  ).toBe("true");
  expect(
    saves(),
    "ERROR: Llegaron pedidos inválidos. POR QUÉ: faltan campos. CÓMO: detené el submit al validar.",
  ).toHaveLength(0);
  fireEvent.click(panel.getByRole("button", { name: "Conservar Gráficos de A" }));
  fireEvent.change(panel.getByRole("textbox", { name: "Motivo" }), {
    target: { value: "Solo quiero los gráficos de la primera." },
  });
  fireEvent.click(save);
  await waitFor(() =>
    expect(
      saves()[0]?.json,
      "ERROR: La selección en bloque alteró la mezcla. POR QUÉ: solo se cambia la imagen. CÓMO: usá PICTURE_DIMENSIONS y permití sobrescribir cada capa.",
    ).toMatchObject({
      choices: {
        text: "alternative",
        framing: "alternative",
        motion: "alternative",
        graphics: "base",
        cuts: "alternative",
        color: "alternative",
      },
    }),
  );
  expect(
    saves()[0]?.json,
    "ERROR: Se eligió la mezcla sin pedirla. POR QUÉ: es independiente. CÓMO: excluí mix del acceso rápido.",
  ).not.toHaveProperty("choices.mix");
});

it("blocks a cached comparison when either video has been removed and restores its draft after retry", async () => {
  await showReview(`/v/${first}?compare=${second}`);
  const panel = await chooseMix();
  fireEvent.click(panel.getByRole("button", { name: "Cerrar" }));
  server.routes[`GET ${path}`] = { status: 404, body: { error: "Se movió a la papelera." } };
  fireEvent.click(await screen.findByRole("button", { name: "Comparar ediciones" }));
  fireEvent.click(await screen.findByRole("button", { name: /Otra edición/ }));
  const reopened = within(await dialog());
  await reopened.findByText(/Se movió a la papelera/);
  expect(
    reopened.queryByRole("button", { name: "Guardar decisión" }),
    "ERROR: Se puede editar una comparación que ya no está. POR QUÉ: el resultado cacheado dejó de estar disponible. CÓMO: atendé el 404 al reabrir en compare-content.tsx.",
  ).toBeNull();
  server.routes[`GET ${path}`] = { status: 200, body: edits };
  fireEvent.click(reopened.getByRole("button", { name: "Probar de nuevo" }));
  expect(
    (await reopened.findByRole<HTMLTextAreaElement>("textbox", { name: "Motivo" })).value,
    "ERROR: Se perdió el borrador al restaurar. POR QUÉ: es el mismo par de ediciones. CÓMO: mantenelo en compare-button.tsx mientras se recuperan los archivos.",
  ).toBe(saved.reason);
});

it("restores the range, choices and reason when the comparison is closed and reopened", async () => {
  await showReview(`/lite/v/${first}?compare=${second}`);
  const panel = await chooseMix();
  fireEvent.change(panel.getByRole("spinbutton", { name: "Inicio en segundos" }), { target: { value: "2.75" } });
  fireEvent.click(panel.getByRole("button", { name: "Cerrar" }));
  fireEvent.click(await screen.findByRole("button", { name: "Comparar ediciones" }));
  fireEvent.click(await screen.findByRole("button", { name: /Otra edición/ }));
  const reopened = within(await dialog());
  const reason = await reopened.findByRole<HTMLTextAreaElement>("textbox", { name: "Motivo" });
  expect(
    [
      reason.value,
      reopened.getByRole<HTMLInputElement>("spinbutton", { name: "Inicio en segundos" }).value,
      reopened.getByRole("button", { name: "Conservar Mezcla de audio de B" }).getAttribute("aria-pressed"),
    ],
    "ERROR: Se perdió lo escrito. POR QUÉ: se cerró el panel antes de guardar. CÓMO: mantené un borrador por par en CompareButton.",
  ).toStrictEqual([saved.reason, "2.75", "true"]);
});

it("keeps a reason that is too long, says why and lets the person shorten it", async () => {
  const refusal = "El motivo tiene 620 caracteres y se admiten hasta 500: acortá el texto";
  await showReview(`/v/${first}?compare=${second}`, { [`PUT ${path}`]: { status: 400, body: { error: refusal } } });
  const panel = await chooseMix();
  const reason = panel.getByRole<HTMLTextAreaElement>("textbox", { name: "Motivo" });
  const user = userEvent.setup();
  await user.clear(reason);
  await user.paste("r".repeat(620));
  expect(
    reason.value.length,
    "ERROR: Se cortó el motivo pegado. POR QUÉ: se pierde sin avisar. CÓMO: sacá el maxLength de decision-editor.tsx.",
  ).toBe(620);
  fireEvent.click(panel.getByRole("button", { name: "Guardar decisión" }));
  expect((await panel.findByRole("alert")).textContent).toContain(refusal);
  expect([reason.value.length, reason.disabled]).toStrictEqual([620, false]);
  await user.clear(reason);
  await user.paste(saved.reason);
  expect(panel.queryByRole("alert")).toBeNull();
  server.routes[`PUT ${path}`] = { status: 200, body: reviewed };
  fireEvent.click(panel.getByRole("button", { name: "Guardar decisión" }));
  await panel.findByRole("link", { name: "Pedir versión integrada" });
  expect(saves()[1]?.json).toMatchObject({ reason: saved.reason });
});

it("rechecks a concurrent review and asks the reviewer to save their draft on top of it", async () => {
  await showReview(`/v/${first}?compare=${second}`, {
    [`PUT ${path}`]: { status: 409, body: { error: "Alguien guardó otra decisión." } },
  });
  const panel = await chooseMix();
  fireEvent.click(panel.getByRole("button", { name: "Guardar decisión" }));
  const check = await panel.findByRole("button", { name: "Comprobar historial" });
  expect(
    panel.getByRole("alert").textContent,
    "ERROR: No se muestra el conflicto. POR QUÉ: otra revisión tiene prioridad. CÓMO: indicá el motivo del 409 en decision-editor.tsx.",
  ).toContain("Alguien guardó otra decisión.");
  expect(
    panel.getByRole<HTMLButtonElement>("button", { name: "Guardar decisión" }).disabled,
    "ERROR: Se permite reenviar el borrador viejo. POR QUÉ: pisaría decisiones nuevas. CÓMO: exigí recuperar el historial antes.",
  ).toBe(true);
  server.routes[`GET ${path}`] = {
    status: 200,
    body: { ...reviewed, history: [{ ...saved, reason: "El texto se ve mejor." }] },
  };
  fireEvent.click(check);
  await panel.findByRole("button", { name: /Historial/ });
  expect(
    panel.getByRole<HTMLTextAreaElement>("textbox", { name: "Motivo" }).value,
    "ERROR: Se perdió el motivo. POR QUÉ: otra persona guardó. CÓMO: conservá la selección local al recuperar el historial.",
  ).toBe(saved.reason);
  expect(
    saves(),
    "ERROR: Se reenvió sin permiso. POR QUÉ: hay que decidir sobre lo nuevo. CÓMO: recuperá con GET solamente.",
  ).toHaveLength(1);
  server.routes[`PUT ${path}`] = {
    status: 200,
    body: { ...reviewed, revision: 2, history: [{ ...saved, revision: 2 }, saved] },
  };
  fireEvent.click(panel.getByRole("button", { name: "Guardar decisión" }));
  await panel.findByRole("link", { name: "Pedir versión integrada" });
  expect(
    saves()[1]?.json,
    "ERROR: La revisión del reintento es vieja. POR QUÉ: se verificó una actualización. CÓMO: mandá la última revisión confirmada.",
  ).toMatchObject({ revision: 1, reason: saved.reason });
});

it("recovers an unacknowledged save without submitting it twice, even when the first refresh fails", async () => {
  await showReview(`/v/${first}?compare=${second}`, {
    [`PUT ${path}`]: { status: 503, body: { error: "No llegó la respuesta." } },
  });
  const panel = await chooseMix();
  fireEvent.click(panel.getByRole("button", { name: "Guardar decisión" }));
  const check = await panel.findByRole("button", { name: "Comprobar historial" });
  server.routes[`GET ${path}`] = { status: 503, body: { error: "No se pudo consultar." } };
  fireEvent.click(check);
  await panel.findByText(/No se pudo consultar/);
  expect(
    panel.getByRole<HTMLTextAreaElement>("textbox", { name: "Motivo" }).value,
    "ERROR: Se perdió el borrador. POR QUÉ: el historial no respondió. CÓMO: mantenelo al fallar el GET.",
  ).toBe(saved.reason);
  server.routes[`GET ${path}`] = { status: 200, body: reviewed };
  fireEvent.click(panel.getByRole("button", { name: "Comprobar historial" }));
  await panel.findByRole("link", { name: "Pedir versión integrada" });
  expect(
    saves(),
    "ERROR: Se duplicó la decisión. POR QUÉ: el servidor ya la había guardado. CÓMO: cotejá el pedido con la revisión recuperada.",
  ).toHaveLength(1);
});

it("allows one in-flight save and keeps the submitted selection intact until the server answers", async () => {
  let finish!: () => void;
  const pending = new Promise<void>((resolve) => {
    finish = resolve;
  });
  await showReview(`/v/${first}?compare=${second}`, {
    [`PUT ${path}`]: async () => {
      await pending;
      return { status: 200, body: reviewed };
    },
  });
  const panel = await chooseMix();
  const save = panel.getByRole("button", { name: "Guardar decisión" });
  fireEvent.click(save);
  fireEvent.click(save);
  try {
    await panel.findByRole("button", { name: "Guardando…" });
    expect(
      panel.getByRole<HTMLInputElement>("spinbutton", { name: "Inicio en segundos" }).disabled,
      "ERROR: El tramo se puede mover durante el guardado. POR QUÉ: los segundos visibles deben ser los del pedido. CÓMO: bloqueá las marcas hasta la respuesta.",
    ).toBe(true);
  } finally {
    finish();
  }
  await panel.findByRole("link", { name: "Pedir versión integrada" });
  expect(
    saves(),
    "ERROR: Se enviaron pedidos de más. POR QUÉ: hubo doble clic. CÓMO: protegé el submit mientras se guarda.",
  ).toHaveLength(1);
});

it.each([12, null])(
  "requires both durations and tracks WebM metadata changes when A initially has %s seconds",
  async (duration) => {
    await showReview(`/v/${first}?compare=${second}`, {
      [`GET ${path}`]: {
        status: 200,
        body: { ...edits, base: { ...edits.base, duration }, alternative: { ...edits.alternative, duration: null } },
      },
    });
    const panel = await chooseMix();
    const base = panel.getByLabelText<HTMLVideoElement>("Video A");
    const alternative = panel.getByLabelText<HTMLVideoElement>("Video B");
    const end = panel.getByRole<HTMLInputElement>("spinbutton", { name: "Fin en segundos" });
    const save = panel.getByRole<HTMLButtonElement>("button", { name: "Guardar decisión" });
    const guide =
      "POR QUÉ: El tramo debe existir en ambas ediciones. CÓMO: revisá los eventos de duración en comparison-player.tsx y el límite de compare-content.tsx.";
    Object.defineProperty(base, "duration", { configurable: true, value: 12 });
    fireEvent.loadedMetadata(base);
    Object.defineProperty(alternative, "duration", { configurable: true, value: Infinity });
    fireEvent.loadedMetadata(alternative);

    expect(end.value, `ERROR: Usó la duración de una sola edición. ${guide}`).toBe("");
    expect(save.disabled, `ERROR: Se puede guardar antes de conocer el final. ${guide}`).toBe(true);
    expect(alternative.currentTime, `ERROR: No se buscó el final del WebM. ${guide}`).toBeGreaterThan(12);
    Object.defineProperty(alternative, "duration", { configurable: true, value: 4.5 });
    fireEvent.durationChange(alternative);
    fireEvent.timeUpdate(alternative);
    expect(end.value, `ERROR: No se ajustó el límite al video corto. ${guide}`).toBe("4.5");
    expect(alternative.currentTime, `ERROR: La búsqueda dejó el video al final. ${guide}`).toBe(0);
    expect(save.disabled, `ERROR: No se habilitó el tramo comprobado. ${guide}`).toBe(false);
    fireEvent.change(end, { target: { value: "5" } });
    expect(save.disabled, `ERROR: Se habilitó un tramo demasiado largo. ${guide}`).toBe(true);
  },
);
