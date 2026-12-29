/** The current shared routes read and save a shared recording through real HTTP. */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryHistory } from "@tanstack/react-router";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApiClient } from "../../web/src/app/api/api-client.ts";
import { ReloopApp } from "../../web/src/app/reloop-app.tsx";
import { createAppRouter } from "../../web/src/app/router.tsx";
import { editScript, newScript } from "../../web/src/server/storage/preproduction.ts";
import { applyRecordingCommand, recordingView } from "../../web/src/server/storage/recording-session.ts";
import { startFakeReloop, type FakeReloop } from "./fake-reloop.ts";

const FIRST = "20261221-111001";
const SECOND = "20261221-111002";
const VIDEO = "f112233445";
const ok = (body: unknown) => ({ status: 200, body });
const recordingPath = `/api/recording/${FIRST}`;
const recordingAddress = `/preproduction?record=1#/g/${FIRST}`;
const scriptOf = (id = FIRST) =>
  newScript(
    {
      estado: "por grabar",
      titulo: id === FIRST ? "Encontrá el archivo" : "Armá la carpeta",
      ritmo: 2.4,
      ganchos: [
        {
          dice: "¿Perdiste el <em>archivo</em>?",
          tomas: [{ plano: "medio", lugar: "En el escritorio", accion: "Levantá el teléfono" }],
        },
      ],
      variantes: [{ dice: "¿Otra vez buscando?" }, { dice: "Ayer no lo encontraba." }],
      partes: [{ texto: "Abrí esa carpeta.", pantalla: "La pantalla del teléfono" }],
      cierre: "¿Qué estabas buscando?",
      pedido: { tipo: "pregunta" },
    },
    id,
    null,
  );

let reloop: FakeReloop;
let script: ReturnType<typeof scriptOf>;
const saves = () => reloop.requests.filter((request) => request.method === "POST" && request.path === recordingPath);
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const heading = (name: string | RegExp) => screen.findByRole("heading", { name });

function openPage(path: string) {
  const router = createAppRouter({ history: createMemoryHistory({ initialEntries: [path] }) });
  const view = render(<ReloopApp router={router} api={createApiClient({ baseUrl: reloop.baseUrl })} />);
  return { router, ...view };
}

beforeAll(async () => {
  reloop = await startFakeReloop({});
});
beforeEach(() => {
  localStorage.clear();
  localStorage.setItem("auth_token", "local");
  script = scriptOf();
  const next = scriptOf(SECOND);
  for (const key of Object.keys(reloop.routes)) delete reloop.routes[key];
  Object.assign(reloop.routes, {
    "GET /api/videos": ok([{ vid: VIDEO, title: "Prueba del teléfono", status: "review" }]),
    "GET /api/folders": ok([]),
    "GET /api/storage": ok({ bytes: 0, limit: 10 * 1024 ** 3 }),
    "GET /api/watch": ok({ enabled: false, videos: {} }),
    "GET /api/scale": ok([]),
    "GET /api/stories": ok({ stories: [] }),
    "GET /api/preproduction": () => ok({ guiones: [script, next], ritmoPorDefecto: 2.7 }),
    [`GET /api/preproduction/scripts/${FIRST}`]: () => ok(script),
    [`GET /api/preproduction/scripts/${SECOND}`]: () => ok(next),
    [`GET ${recordingPath}`]: () => ok(recordingView(script)),
    [`GET /api/recording/${SECOND}`]: () => ok(recordingView(next)),
  });
  reloop.routes[`POST ${recordingPath}`] = (request) => {
    script = applyRecordingCommand(script, request.json as Record<string, unknown>);
    script.editado++;
    return ok(recordingView(script));
  };
  reloop.requests.length = 0;
});
afterEach(cleanup);
afterAll(async () => {
  await reloop.stop();
});

const routeError =
  "ERROR: La navegación perdió el guion. POR QUÉ: Un toque debe abrir la lectura y volver al mismo guion. CÓMO: Revisá recording-links.ts y recording-page.tsx.";
const readerError =
  "ERROR: La lectura dejó de mostrar el avance guardado. POR QUÉ: Hay que retomar la frase en ambos dispositivos. CÓMO: Revisá recording-page.tsx y las consultas de use-recording.ts.";
const conflictError =
  "ERROR: La página no pudo recuperarse del conflicto. POR QUÉ: Un dispositivo no puede pisar el avance de otro. CÓMO: Revisá el manejo de 409 en use-recording.ts.";
const saveError =
  "ERROR: Se perdió una edición antes de grabar. POR QUÉ: La lectura debe mostrar el último texto confirmado. CÓMO: Revisá el guardado de script-editor.tsx.";
const prepError =
  "ERROR: La revisión y los apoyos no reflejan el guion. POR QUÉ: Hay que saber qué falta preparar antes de grabar. CÓMO: Revisá recording-preparation.tsx.";
const blockError =
  "ERROR: Se alteró el avance al cambiar de bloque o de guion. POR QUÉ: Solo Siguiente debe completar un bloque. CÓMO: Revisá recording-panels.tsx y recording-queue.tsx.";
const supportError =
  "ERROR: Se perdió o modificó un video de apoyo. POR QUÉ: El vínculo solo corresponde a la indicación elegida. CÓMO: Revisá el selector de recording-preparation.tsx.";
const linkError =
  "ERROR: Las tomas no reflejan la selección de la biblioteca. POR QUÉ: Vincular debe conservar los originales y el avance. CÓMO: Revisá recording-videos.tsx y use-recording.ts.";
const evidenceError =
  "ERROR: Falta evidencia en la revisión de tomas. POR QUÉ: Hay que poder escuchar cada diferencia antes de aceptarla. CÓMO: Revisá recording-takes.tsx.";
const previewError =
  "ERROR: La vista previa perdió controles o modificó el original. POR QUÉ: Audio y encuadre son pruebas locales. CÓMO: Revisá recording-preview.tsx.";
const retryError =
  "ERROR: El reintento de la comparación perdió el vínculo. POR QUÉ: Debe volver a consultar sin escribir. CÓMO: Revisá el reintento en recording-takes.tsx.";

describe("recording from a script", () => {
  it.each([[recordingAddress, `/preproduction#/g/${FIRST}`]])(
    "vuelve a la revisión al abrir %s si la propuesta todavía no está lista",
    async (address, editor) => {
      script.estado = "en revisión";
      const { router } = openPage(address);
      const failure =
        "ERROR: sigue abierta la grabación. POR QUÉ: el guion está en revisión en otro dispositivo. CÓMO: comprobá el estado de la sesión antes de mostrar la guía.";
      await waitFor(() => expect(router.state.location.href, `${failure}`).toBe(editor));
      expect(await screen.findByRole("button", { name: "Listo para grabar" }), `${failure}`).toBeTruthy();
      expect(saves(), `${failure}`).toHaveLength(0);
    },
  );

  it.each([[recordingAddress, "/preproduction#/all"]])(
    "returns to the list when the script at %s is gone",
    async (address, list) => {
      const user = userEvent.setup();
      reloop.routes[`GET ${recordingPath}`] = { status: 404, body: { error: "Este guion ya no está." } };
      const { router } = openPage(address);

      await screen.findByText("No pude abrir la grabación.");
      await user.click(button("Volver a Guiones"));

      const error =
        "ERROR: La vuelta lleva a un guion borrado. POR QUÉ: Se eliminó en otro dispositivo. CÓMO: Revisá el destino de la flecha ante un 404 en Grabación.";
      await waitFor(() => expect(router.state.location.href, `${error}`).toBe(list));
    },
  );

  it("keeps the reader recoverable after a temporary failure to open", async () => {
    const user = userEvent.setup();
    reloop.routes[`GET ${recordingPath}`] = { status: 503, body: { error: "Falta conexión." } };
    openPage(recordingAddress);
    await screen.findByText("No pude abrir la grabación.");

    reloop.routes[`GET ${recordingPath}`] = ok(recordingView(script));
    await user.click(button("Probar de nuevo"));

    expect(await heading("Apertura 1"), `${routeError}`).toBeInstanceOf(HTMLElement);
    expect(saves(), `${routeError}`).toHaveLength(0);
  });

  it.each([[`/preproduction#/g/${FIRST}`, recordingAddress]])(
    "starts from %s in one click, then returns to the same script",
    async (address, active) => {
      const user = userEvent.setup();
      const { router } = openPage(address);

      await heading("Encontrá el archivo");
      await user.click(button("Guía de grabación"));

      expect(await heading("Apertura 1"), `${routeError}`).toBeInstanceOf(HTMLElement);
      expect(router.state.location.href, `${routeError}`).toBe(active);
      expect(
        reloop.requests.some((request) => request.path.endsWith("/takes")),
        `${routeError}`,
      ).toBe(false);
      await user.click(button("Volver al guion"));
      await waitFor(() => expect(router.state.location.href, `${routeError}`).toBe(address));
      expect(await screen.findByRole("button", { name: "Leer mientras grabo" }), `${routeError}`).toBeInstanceOf(
        HTMLElement,
      );
    },
  );

  it.each([
    ["the piece that opened the recording", [recordingAddress]],
    ["the script", [`/preproduction#/g/${FIRST}`, "Guía de grabación"]],
  ])("from %s, going back twice leaves the script instead of returning to the recording", async (_origin, steps) => {
    const user = userEvent.setup();
    const { router } = openPage("/preproduction#/all");
    await screen.findByRole("list", { name: "Tus guiones" });
    await act(() => router.navigate({ href: steps[0]! }));
    if (steps[1]) await user.click(await screen.findByRole("button", { name: steps[1] }));
    await heading("Apertura 1");

    await user.click(button("Volver al guion"));
    await screen.findByRole("button", { name: "Leer mientras grabo" });
    act(() => router.history.back());
    await waitFor(() =>
      expect(
        router.state.location.href,
        "ERROR: Volver desde el guion abre otra vez la grabación. POR QUÉ: en el celu no hay menú en esas pantallas y la persona queda encerrada entre las dos. CÓMO: `back` de recording-page.tsx no tiene que sumar otra entrada al historial.",
      ).toBe("/preproduction#/all"),
    );
  });

  it("repeats without advancing, resumes on the phone and reaches the next script after every line", async () => {
    const user = userEvent.setup();
    const first = openPage(recordingAddress);

    await heading("Apertura 1");
    expect(screen.getByText("archivo", { selector: "em" }), `${readerError}`).toBeInstanceOf(HTMLElement);
    expect(screen.getByText(/Levantá el teléfono/), `${readerError}`).toBeInstanceOf(HTMLElement);
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow"), `${readerError}`).toBe("0");
    await user.click(button("Repetir"));
    expect(await screen.findByText(/Intento 2/), `${readerError}`).toBeInstanceOf(HTMLElement);
    await user.click(button("Siguiente"));
    await heading("Apertura 2");
    expect(
      reloop.requests.filter((request) => request.method === "GET" && request.path === recordingPath),
      `${readerError}`,
    ).toHaveLength(1);
    expect(screen.getByText("¿Otra vez buscando?"), `${readerError}`).toBeInstanceOf(HTMLElement);
    first.unmount();

    const second = openPage(recordingAddress);
    await heading("Apertura 2");
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow"), `${readerError}`).toBe("20");
    for (const next of ["Apertura 3", "Cuerpo · 1", "Cierre"]) {
      await user.click(button("Siguiente"));
      expect(await heading(next), `${readerError}`).toBeInstanceOf(HTMLElement);
    }
    await user.click(button("Terminar guion"));
    expect(await heading("Guion grabado"), `${readerError}`).toBeInstanceOf(HTMLElement);
    expect(script.estado, `${readerError}`).toBe("grabado");
    const edit = screen.getByRole("link", { name: "Preparar edición" });
    const destination = new URL(edit.getAttribute("href")!, "http://localhost");
    expect(destination.pathname, `${routeError}`).toBe("/crear");
    expect(destination.searchParams.get("resource"), `${routeError}`).toBe("script:" + FIRST);
    expect(destination.searchParams.get("kind"), `${routeError}`).toBe("edit");
    await user.click(await screen.findByRole("button", { name: /Seguir con Armá la carpeta/ }));
    await heading("Apertura 1");
    expect(second.router.state.location.href, `${readerError}`).toBe(`/preproduction?record=1#/g/${SECOND}`);
  });

  it("hides stale actions until the latest progress is fetched after a conflict", async () => {
    const user = userEvent.setup();
    reloop.routes[`POST ${recordingPath}`] = { status: 409, body: { error: "Cambió en otro dispositivo." } };
    openPage(recordingAddress);
    await heading("Apertura 1");
    const next = button("Siguiente");

    fireEvent.click(next);
    fireEvent.click(next);

    expect(await screen.findByText(/Cambió en otro dispositivo/), `${conflictError}`).toBeInstanceOf(HTMLElement);
    expect(next.hasAttribute("disabled"), `${conflictError}`).toBe(true);
    expect(saves(), `${conflictError}`).toHaveLength(1);
    script = applyRecordingCommand(script, { version: script.editado, action: "complete", blockId: "hook-1" });
    script.editado++;
    await user.click(button("Actualizar avance"));
    expect(await heading("Apertura 2"), `${conflictError}`).toBeInstanceOf(HTMLElement);
    expect(button("Siguiente").hasAttribute("disabled"), `${conflictError}`).toBe(false);
  });
});

describe("preparing a recording", () => {
  it("waits for the last words typed while opening the recorder", async () => {
    let release!: () => void;
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    const path = `POST /api/preproduction/scripts/${FIRST}`;
    reloop.routes[path] = async (request) => {
      await pending;
      script = editScript(script, request.json as Record<string, unknown>);
      return ok(script);
    };
    const { router } = openPage(`/preproduction#/g/${FIRST}`);
    const hook = await screen.findByRole("textbox", { name: "Gancho" });
    const latest = "¿Dónde guardaste las fotos de ayer?";
    const edits = () => reloop.requests.filter((request) => request.method === "POST").map((request) => request.json);
    hook.textContent = "¿Dónde guardaste las fotos?";
    fireEvent.input(hook);
    fireEvent.click(button("Guía de grabación"));
    try {
      await waitFor(() => expect(edits(), `${saveError}`).toHaveLength(1));
      hook.textContent = latest;
      fireEvent.input(hook);
    } finally {
      release();
    }

    await heading("Apertura 1");
    expect(router.state.location.href, `${routeError}`).toBe(recordingAddress);
    expect(edits(), `${saveError}`).toMatchObject([{ gancho: "¿Dónde guardaste las fotos?" }, { gancho: latest }]);
    expect(screen.getByText(latest), `${saveError}`).toBeInstanceOf(HTMLElement);
  });

  it("keeps an unsaved edit on screen after a failed save and uses it as soon as the owner retries", async () => {
    const user = userEvent.setup();
    const path = `POST /api/preproduction/scripts/${FIRST}`;
    reloop.routes[path] = { status: 503, body: { error: "No se guardaron los textos." } };
    const { router } = openPage(`/preproduction#/g/${FIRST}`);
    const hook = await screen.findByRole("textbox", { name: "Gancho" });
    hook.innerHTML = "¿Otra vez llegaste tarde?";
    fireEvent.input(hook);
    await user.click(button("Guía de grabación"));
    await screen.findByText(/No se pudo guardar/);
    expect(router.state.location.href, `${saveError}`).toBe(`/preproduction#/g/${FIRST}`);
    expect(hook.textContent, `${saveError}`).toBe("¿Otra vez llegaste tarde?");

    reloop.routes[path] = (request) => {
      script = editScript(script, request.json as Record<string, unknown>);
      return { status: 200, body: script };
    };
    await user.click(button("Guía de grabación"));

    await heading("Apertura 1");
    expect(screen.getByText("¿Otra vez llegaste tarde?"), `${saveError}`).toBeInstanceOf(HTMLElement);
    expect(
      reloop.requests.filter((request) => request.method === "POST"),
      `${saveError}`,
    ).toHaveLength(2);
  });

  it.each([recordingAddress])(
    "reviews a reference and a shot before recording at %s, then marks a support",
    async (path) => {
      const user = userEvent.setup();
      script.recursos = {
        mensaje: "",
        pregunta: "",
        archivos: [{ id: "12345678901234567890123456789012", nombre: "Guía.pdf", tipo: "application/pdf", bytes: 800 }],
      };
      openPage(path);
      await heading("Apertura 1");
      await user.click(button(/Revisar guion/));
      const review = await screen.findByRole("dialog", { name: "Antes de grabar" });
      expect(within(review).getByText(/¿A qué te referís con «esa carpeta»/), `${prepError}`).toBeInstanceOf(
        HTMLElement,
      );
      expect(within(review).getByText(/Cuerpo · 1/), `${prepError}`).toBeInstanceOf(HTMLElement);
      await user.click(within(review).getByRole("button", { name: "Cerrar" }));
      expect(saves(), `${prepError}`).toHaveLength(0);
      expect(button(/Apoyos/).textContent, `${prepError}`).toContain("1");
      await user.click(button(/Apoyos/));
      const supports = await screen.findByRole("dialog", { name: "Apoyos y dirección" });
      expect(
        within(supports)
          .getByRole("link", { name: /Guía.pdf/ })
          .getAttribute("href"),
        `${prepError}`,
      ).toBe(`/api/preproduction/scripts/${FIRST}/files/12345678901234567890123456789012`);
      const phoneSupport = within(supports).getByRole("checkbox", { name: /La pantalla del teléfono/ });
      await user.click(phoneSupport);
      await waitFor(() => expect(phoneSupport.getAttribute("aria-checked"), `${prepError}`).toBe("true"));
      await user.keyboard("{Escape}");
      expect(button(/Apoyos/).textContent, `${prepError}`).not.toContain("1");
      expect(script.recording?.readySupports, `${prepError}`).toStrictEqual(["body-1"]);
    },
  );

  it("jumps to the block the person chooses without marking the skipped lines and repeats finished ones", async () => {
    const user = userEvent.setup();
    openPage(recordingAddress);
    await heading("Apertura 1");
    await user.click(button("Siguiente"));
    await heading("Apertura 2");
    await user.click(button("Bloques"));
    await user.click(await screen.findByRole("button", { name: /Ir a Cuerpo · 1/ }));
    await heading("Cuerpo · 1");
    expect(screen.getByText(/Apoyo pendiente · La pantalla del teléfono/), `${blockError}`).toBeInstanceOf(HTMLElement);
    expect(script.recording?.completedBlocks, `${blockError}`).toStrictEqual(["hook-1"]);
    await user.click(button("Bloques"));
    await user.click(await screen.findByRole("button", { name: /Repetir Apertura 1/ }));
    await heading("Apertura 1");
    expect(script.recording?.completedBlocks, `${blockError}`).toStrictEqual([]);
    expect(script.recording?.retakes, `${blockError}`).toStrictEqual({ "hook-1": 1 });
  });

  it("lets the person choose a different script and resume it before finishing the current one", async () => {
    const user = userEvent.setup();
    const { router } = openPage(recordingAddress);
    await heading("Apertura 1");
    await user.click(button("Guiones"));
    await user.click(await screen.findByRole("button", { name: /Seguir con Armá la carpeta/ }));
    await screen.findByText("Armá la carpeta");
    expect(router.state.location.href, `${blockError}`).toBe(`/preproduction?record=1#/g/${SECOND}`);
    expect(saves(), `${blockError}`).toHaveLength(0);
  });
});

describe("linked material", () => {
  it("retries a library failure without saying the support is gone", async () => {
    const user = userEvent.setup();
    script = applyRecordingCommand(script, {
      action: "support-video",
      supportId: "body-1",
      videoId: VIDEO,
      version: script.editado,
    });
    openPage(recordingAddress);
    await heading("Apertura 1");
    const videosPath = "GET /api/videos";
    const library = reloop.routes[videosPath]!;
    reloop.routes[videosPath] = { status: 503, body: { error: "Falló la consulta de la biblioteca." } };
    await user.click(button(/Apoyos/));
    await screen.findByText("No pude traer los videos de apoyo.");

    const error =
      "ERROR: Falló la consulta de un apoyo. POR QUÉ: No sabemos si se borró el video. CÓMO: Verificá el reintento de la biblioteca en recording-preparation.tsx.";
    expect(screen.queryByText("Video fuera de la biblioteca"), `${error}`).toBeNull();
    reloop.routes[videosPath] = library;
    await user.click(button("Probar de nuevo"));
    expect(await screen.findByRole("link", { name: "Ver Prueba del teléfono" }), `${error}`).toBeInstanceOf(
      HTMLElement,
    );
    expect(saves(), `${error}`).toHaveLength(0);
  });

  it("chooses a video for one support, restores its link on the phone and removes only the link", async () => {
    const user = userEvent.setup();
    const first = openPage(recordingAddress);
    await heading("Apertura 1");
    await user.click(button(/Apoyos/));
    await user.click(button("Vincular video a La pantalla del teléfono"));
    await user.click(await screen.findByRole("button", { name: "Vincular Prueba del teléfono" }));
    expect(await screen.findByRole("link", { name: /Ver Prueba del teléfono/ }), `${supportError}`).toBeInstanceOf(
      HTMLElement,
    );
    expect(script.recording?.supportVideos, `${supportError}`).toStrictEqual({ "body-1": VIDEO });
    first.unmount();

    openPage(recordingAddress);
    await heading("Apertura 1");
    await user.click(button(/Apoyos/));
    const linked = await screen.findByRole("link", { name: /Ver Prueba del teléfono/ });
    expect(linked.getAttribute("href"), `${supportError}`).toBe(`/raw/${VIDEO}`);
    await user.click(button("Desvincular Prueba del teléfono"));

    await waitFor(() => expect(script.recording?.supportVideos, `${supportError}`).toStrictEqual({}));
    expect(script.recording?.videoIds, `${supportError}`).toStrictEqual([]);
    expect(
      reloop.requests.some((request) => request.method === "DELETE" || request.path.endsWith("/takes")),
      `${supportError}`,
    ).toBe(false);
  });

  it("searches the local library and links voice without copying the files or changing blocks", async () => {
    const user = userEvent.setup();
    openPage(recordingAddress);
    await heading("Apertura 1");
    expect(
      reloop.requests.some((request) => request.path.startsWith("/api/videos")),
      `${linkError}`,
    ).toBe(false);
    reloop.routes[`GET ${recordingPath}/takes`] = ok({
      videos: [
        { id: VIDEO, title: "Prueba del teléfono", transcript: "missing", width: 1920, height: 1080, duration: 15 },
      ],
      blocks: [{ id: "hook-1", label: "Apertura 1", scripted: "¿Perdiste el archivo?", status: "unknown", takes: [] }],
      suggestions: [],
    });
    await user.click(button(/Tomas/));
    const search = await screen.findByRole("searchbox", { name: "Buscar videos" });
    await user.type(search, "error");
    expect(screen.getByText("No encontré videos con ese nombre."), `${linkError}`).toBeInstanceOf(HTMLElement);
    await user.clear(search);
    await user.type(search, "telefono");
    await user.click(button("Vincular Prueba del teléfono"));

    expect(await screen.findByText(/Sin transcripción/), `${linkError}`).toBeInstanceOf(HTMLElement);
    expect(screen.getByText("Todavía no puedo comparar este bloque."), `${linkError}`).toBeInstanceOf(HTMLElement);
    expect(script.recording, `${linkError}`).toMatchObject({ videoIds: [VIDEO], completedBlocks: [] });
    await user.click(button("Desvincular Prueba del teléfono"));
    await waitFor(() => expect(script.recording?.videoIds, `${linkError}`).toStrictEqual([]));
    expect(
      reloop.requests.filter((request) => request.path.endsWith("/takes")),
      `${linkError}`,
    ).toHaveLength(1);
    expect(
      saves().map((request) => request.json),
      `${linkError}`,
    ).toStrictEqual([
      { action: "video", version: expect.any(Number), videoId: VIDEO, linked: true },
      { action: "video", version: expect.any(Number), videoId: VIDEO, linked: false },
    ]);
  });
});

const compared = {
  videos: [{ id: VIDEO, title: "Prueba del teléfono", transcript: "ready", width: 1920, height: 1080, duration: 15 }],
  blocks: [
    {
      id: "hook-1",
      label: "Apertura 1",
      scripted: "¿Perdiste el archivo?",
      status: "different",
      takes: [3, 5].map((start) => ({
        videoId: VIDEO,
        start,
        end: start + 1,
        spoken: "¿Olvidaste el archivo?",
        difference: { scripted: "Perdiste", spoken: "Olvidaste" },
      })),
    },
    { id: "hook-2", label: "Apertura 2", scripted: "¿Otra vez buscando?", status: "missing", takes: [] },
  ],
  suggestions: [{ blockId: "hook-1", scripted: "Perdiste", spoken: "Olvidaste", count: 2, videoId: VIDEO, start: 3 }],
};

describe("recorded words and evidence", () => {
  beforeEach(() => {
    script = applyRecordingCommand(script, { action: "video", version: script.editado, videoId: VIDEO, linked: true });
    reloop.routes[`GET ${recordingPath}/takes`] = ok(compared);
  });

  it.each([[recordingAddress, ""]])(
    "reviews gaps, repetitions and a possible change in wording at %s without saving it",
    async (path) => {
      const user = userEvent.setup();
      openPage(path);
      await heading("Apertura 1");
      await user.click(button(/Tomas/));

      expect(await heading(/^Apertura 1\s*·\s*2 tomas$/), `${evidenceError}`).toBeInstanceOf(HTMLElement);
      expect(screen.getByText("No encontré esta frase en las tomas."), `${evidenceError}`).toBeInstanceOf(HTMLElement);
      expect(screen.getAllByText("¿Olvidaste el archivo?"), `${evidenceError}`).toHaveLength(2);
      expect(screen.getByText("¿Perdiste el archivo?"), `${evidenceError}`).toBeInstanceOf(HTMLElement);
      expect(
        screen.getByText(/Dijiste «Olvidaste» en lugar de «Perdiste» en 2 tomas/),
        `${evidenceError}`,
      ).toBeInstanceOf(HTMLElement);
      expect(saves(), `${evidenceError}`).toHaveLength(0);
      expect(screen.queryByLabelText(/Vista previa de/), `${evidenceError}`).toBeNull();
      await user.click(button(/Ver toma 2 de Apertura 1/));
      const video = screen.getByLabelText("Vista previa de Prueba del teléfono");
      expect(video.getAttribute("src"), `${evidenceError}`).toBe(`/raw/${VIDEO}#t=5,6`);
      expect(video.hasAttribute("controls"), `${evidenceError}`).toBe(true);
      expect(video.hasAttribute("playsinline"), `${evidenceError}`).toBe(true);
    },
  );

  it("remembers the person's own words only when asked, and says when it failed", async () => {
    const user = userEvent.setup();
    const kept = () => reloop.requests.filter((call) => call.path.startsWith("/api/production/preferences/"));
    const guide =
      "ERROR: No se guardó tu forma de decirlo o se guardó sin pedirlo. POR QUÉ: Claude la va a aplicar en los próximos guiones. CÓMO: Revisá RememberWording en recording-takes.tsx.";
    openPage(recordingAddress);
    await heading("Apertura 1");
    await user.click(button(/Tomas/));
    const remember = await screen.findByRole("button", { name: "Decirlo siempre así" });
    expect(kept(), `${guide}`).toHaveLength(0);
    await user.click(remember);
    expect(await screen.findByRole("alert"), `${guide}`).toBeInstanceOf(HTMLElement);
    const path = kept()[0]!.path;
    reloop.routes["PUT " + path] = ok({ id: path.split("/").at(-1) });
    await user.click(button("Decirlo siempre así"));
    expect(await screen.findByText("Claude lo va a recordar."), `${guide}`).toBeInstanceOf(HTMLElement);
    expect(kept().at(-1)?.json, `${guide}`).toStrictEqual({
      text: "Usar «Olvidaste» en lugar de «Perdiste».",
      source: "Lo dijiste así en 2 tomas",
    });
  });

  it("allows checking sound and framing without replacing or downloading the original", async () => {
    const user = userEvent.setup();
    openPage(recordingAddress);
    await heading("Apertura 1");
    await user.click(button(/Tomas/));
    await user.click(await screen.findByRole("button", { name: "Revisar Prueba del teléfono" }));
    expect(screen.getByText(/1920 × 1080/), `${previewError}`).toBeInstanceOf(HTMLElement);
    await user.click(button("Probar encuadre vertical"));
    expect(screen.getByText(/Queda a la vista el 32 % del cuadro/), `${previewError}`).toBeInstanceOf(HTMLElement);
    expect(button("Ver cuadro completo").getAttribute("aria-pressed"), `${previewError}`).toBe("true");
    await user.click(button("Medir audio"));
    expect(await screen.findByText(/Este navegador no puede medir el audio/), `${previewError}`).toBeInstanceOf(
      HTMLElement,
    );
    expect(screen.getByLabelText("Vista previa de Prueba del teléfono").getAttribute("src"), `${previewError}`).toBe(
      `/raw/${VIDEO}`,
    );
    expect(saves(), `${previewError}`).toHaveLength(0);
  });

  it("keeps the same player and framing through failed and successful refreshes of the same take", async () => {
    const user = userEvent.setup();
    openPage(recordingAddress);
    await heading("Apertura 1");
    await user.click(button(/Tomas/));
    await user.click(await screen.findByRole("button", { name: "Revisar Prueba del teléfono" }));
    const player = screen.getByLabelText("Vista previa de Prueba del teléfono");
    await user.click(button("Probar encuadre vertical"));

    const path = `GET ${recordingPath}/takes`;
    reloop.routes[path] = { status: 503, body: { error: "Comparación interrumpida" } };
    await user.click(button("Actualizar comparación"));
    await screen.findByText("No pude comparar las tomas.");
    const error =
      "ERROR: Se perdió la vista previa al actualizar. POR QUÉ: Detiene el video y borra el encuadre. CÓMO: Conservá el reproductor de la toma vigente en recording-takes.tsx.";
    expect(screen.queryByLabelText("Vista previa de Prueba del teléfono"), `${error}`).toBe(player);

    reloop.routes[path] = ok(compared);
    await user.click(button("Probar de nuevo"));
    await waitFor(() => expect(screen.queryByText("No pude comparar las tomas."), `${error}`).toBeNull());
    expect(screen.getByLabelText("Vista previa de Prueba del teléfono"), `${error}`).toBe(player);
    expect(button("Ver cuadro completo").getAttribute("aria-pressed"), `${error}`).toBe("true");
  });

  it("keeps the voice association and retries a failed comparison only", async () => {
    const user = userEvent.setup();
    const path = `GET ${recordingPath}/takes`;
    reloop.routes[path] = { status: 503, body: { error: "Comparación interrumpida" } };
    openPage(recordingAddress);
    await heading("Apertura 1");
    await user.click(button(/Tomas/));
    await screen.findByText("No pude comparar las tomas.");
    reloop.routes[path] = ok(compared);
    await user.click(button("Probar de nuevo"));
    expect(await screen.findByText("No encontré esta frase en las tomas."), `${retryError}`).toBeInstanceOf(
      HTMLElement,
    );
    expect(saves(), `${retryError}`).toHaveLength(0);
  });
});
