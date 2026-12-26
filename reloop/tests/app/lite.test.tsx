/**
 * Reloop Lite (`/lite`, the phone's version) in the React app, mounted for real in jsdom against a real HTTP server that
 * answers like Reloop (fake-reloop.ts): the review list with its filters, search, row actions and selection; the reel
 * with its comment, verdict, status (locked while Claude has the video), skill and comments drawer; the scripts with
 * «Leer mientras grabo»; and the sign-in when there is no session.
 */
import { EMPTY_RESOURCES } from "../../web/src/server/storage/script-resources.ts";
import { isLayerOpen } from "../../web/src/app/routes/lite/lite-ui.tsx";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryHistory } from "@tanstack/react-router";
import { afterAll, afterEach, assert, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApiClient } from "../../web/src/app/api/api-client.ts";
import { ReloopApp } from "../../web/src/app/reloop-app.tsx";
import { createAppRouter } from "../../web/src/app/router.tsx";
import { VIDEO_ATTENTIVE_TEXTS } from "../../web/src/comun/attentive-status.ts";
import { startFakeReloop, type FakeReloop, type FakeRequest, type FakeRoutes } from "./fake-reloop.ts";
import { installFakeMicrophone } from "./fake-microphone.ts";
import { notify } from "../../web/src/ui/toaster.tsx";

const REEL = "a1a1a1a1a1";
const PODCAST = "b2b2b2b2b2";
const APPROVED = "c3c3c3c3c3";
const REDO = "d4d4d4d4d4";
const SCRIPT_ID = "20261128-120000";
const LONG_PRESS_WAIT_MS = 650;

const VIDEOS = [
  { vid: REEL, title: "Reel corto", status: "review", created: "2026-11-29T10:00:00Z", duration: 12, comments: 2 },
  { vid: PODCAST, title: "Podcast episodio 4", status: "review", created: "2026-11-28T10:00:00Z", duration: 90 },
  { vid: APPROVED, title: "Aprobado final", status: "approved", created: "2026-11-27T10:00:00Z" },
  { vid: REDO, title: "Hacer de nuevo v2", status: "redo", created: "2026-11-26T10:00:00Z" },
];

const REEL_COMMENTS = [
  { id: "c1", name: "Guido", text: "El gancho tarda", t: 3, out: null, color: "#22C55E", verdict: "bad", draw: [] },
  { id: "c2", name: "Ana", text: "Arranca bien", t: 1, out: 2, color: "#3B82F6", verdict: "good", draw: [] },
];

const reelMeta = (extra: Record<string, unknown> = {}) => ({
  vid: REEL,
  title: "Reel corto",
  status: "review",
  duration: 12,
  fps: 25,
  type: "video/mp4",
  comments: REEL_COMMENTS,
  ...extra,
});

const SCRIPT = {
  id: SCRIPT_ID,
  titulo: "Cómo edito un reel en <em>10 minutos</em>",
  recursos: EMPTY_RESOURCES,
  descripcion: "",
  ganchos: [{ dice: "Esto <em>cambia</em> todo" }],
  pedido: { tipo: "pregunta" },
  variantes: [{ dice: "Nadie te cuenta este truco" }],
  partes: [{ texto: "Primera línea del guion" }, { texto: "Segunda línea" }],
  cierre: "¿Y vos cuánto tardás?",
  estado: "por grabar",
  editado: 1,
};

/** One pause of `cut.py`, with its moment in the reel. */
const fixturePause = (id: string, before: string, after: string, extra: Record<string, unknown> = {}) => ({
  id,
  segment: 1,
  before: { index: 1, word: before },
  after: { index: 2, word: after },
  start: 4,
  end: 4.33,
  duration: 0.33,
  kind: "unintentional",
  reasons: ["la voz sigue en el mismo tono"],
  signals: {},
  confidence: "high",
  confidence_reasons: [],
  decided_by: "classifier",
  result_duration: 0.13,
  shortened: true,
  mark: null,
  reelAt: 2.4,
  reelNote: null,
  ...extra,
});

/** The pauses of a video as Reloop keeps them (`pauses/<vid>.json`): one sure, one Claude left for the person, one low. */
const videoPauses = (marks: Record<string, unknown>[] = []) => {
  return {
    person: "guido",
    updatedAt: "2026-12-03T12:00:00.000Z",
    sources: [
      {
        raw: "IMG_5064.MOV",
        marksFile: "C:/3 Edited/skill/IMG_5064.pause_marks.json",
        marksSource: "../../2 Raw/IMG_5064.MOV",
        pausesFiles: [],
        pauses: [
          fixturePause("psure000001", "segura", "pausa"),
          fixturePause("pclaude0001", "ceba", "mate", { kind: "action", reelAt: 5, result_duration: 1.2 }),
          fixturePause("plow0000001", "dudosa", "medida", {
            confidence: "low",
            confidence_reasons: ["el movimiento queda cerca del umbral"],
            reelAt: null,
            reelNote: "esta pausa no quedó en este reel",
          }),
        ],
        marks: [
          {
            id: "pclaude0001",
            decision: "keep",
            author: "claude",
            at: "2026-12-03T11:00:00Z",
            needs_review: true,
            note: "¿ceba el mate o piensa?",
          },
          ...marks,
        ],
      },
    ],
  };
};

function baseRoutes(): FakeRoutes {
  return {
    "GET /api/videos": { status: 200, body: VIDEOS },
    "GET /api/watch": { status: 200, body: { enabled: false, videos: {} } },
    "GET /api/skills": {
      status: 200,
      body: {
        skills: [
          { v: "reel", n: "Reel" },
          { v: "mia", n: "Mi skill" },
        ],
      },
    },
    [`GET /api/meta/${REEL}`]: { status: 200, body: reelMeta() },
    [`PATCH /api/meta/${REEL}`]: { status: 200, body: reelMeta({ status: "approved" }) },
    [`POST /api/comment/${REEL}`]: {
      status: 200,
      body: reelMeta({ comments: [...REEL_COMMENTS, { id: "c3", name: "Guido", text: "Cortá antes", t: 0 }] }),
    },
    [`DELETE /api/videos/${REEL}`]: { status: 200, body: { ok: true, trashed: true, days: 30 } },
    "POST /api/videos/bulk": { status: 200, body: { n: 1 } },
    "GET /api/production/jobs": { status: 200, body: { jobs: [] } },
    "GET /api/preproduction": {
      status: 200,
      body: {
        ritmo: { valor: 2.5 },
        guiones: [
          {
            id: SCRIPT_ID,
            titulo: SCRIPT.titulo,
            estado: "por grabar",
            segundos: 15,
            palabras: 25,
            ganchos: 2,
            creado: 0,
          },
          { id: "20261127-090000", titulo: "Un guion ya grabado", estado: "grabado", palabras: 10, creado: 0 },
        ],
      },
    },
    [`GET /api/preproduction/scripts/${SCRIPT_ID}`]: { status: 200, body: SCRIPT },
    [`POST /api/preproduction/scripts/${SCRIPT_ID}`]: {
      status: 200,
      body: { ...SCRIPT, estado: "grabado", editado: 2 },
    },
    "POST /api/login": { status: 200, body: { token: "abc.firma", name: "Guido Modarelli" } },
  };
}

function mountAt(path: string, baseUrl: string) {
  const router = createAppRouter({ history: createMemoryHistory({ initialEntries: [path] }) });
  render(<ReloopApp router={router} api={createApiClient({ baseUrl })} />);
  return router;
}

/** The row of a video in the list (its swipe actions live in the same wrapper). */
async function rowOf(title: string): Promise<HTMLElement> {
  const text = await screen.findByText(title);
  const row = text.closest<HTMLElement>("[data-vid]");
  if (!row) throw new Error(`rowOf: «${title}» no está dentro de una fila con data-vid`);
  return row;
}

function lastBodyOf(reloop: FakeReloop, method: string, path: string): unknown {
  const request = reloop.requests.filter((entry) => entry.method === method && entry.path === path).at(-1);
  if (!request?.body) throw new Error(`lastBodyOf: no hubo ${method} ${path} con cuerpo`);
  return JSON.parse(request.body);
}

describe("Reloop Lite", () => {
  let reloop: FakeReloop;
  let routes: FakeRoutes;

  beforeAll(async () => {
    // jsdom has no layout, so it does not implement ResizeObserver (Chromium and WebKit do): the reel measures its
    // stage with it. Without sizes there is nothing to observe, so this no-op stands in for it only here.
    globalThis.ResizeObserver ??= class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    };
    routes = baseRoutes();
    reloop = await startFakeReloop(routes);
  });

  beforeEach(() => {
    Object.assign(routes, baseRoutes());
    localStorage.clear();
    localStorage.setItem("auth_token", "local");
    localStorage.setItem("reviewer_name", "Guido");
  });

  afterEach(() => {
    cleanup();
  });

  afterAll(async () => {
    await reloop.stop();
  });

  it("uploads a video from Revisar and opens it", async () => {
    Object.assign(routes, {
      "POST /api/upload/start": { status: 200, body: { vid: REEL } },
      "POST /api/upload/open": { status: 200, body: { uploadId: "subida" } },
      "PUT /api/upload/part": { status: 200, body: { partNumber: 1, etag: "etag" } },
      "POST /api/upload/finish": { status: 200, body: { url: "http://reloop/v/x" } },
    });
    const router = mountAt("/lite", reloop.baseUrl);
    const picker = await screen.findByLabelText("Elegir el video para subir", { selector: "input" });
    await userEvent.upload(picker, new File(["video"], "Mi reel.mov", { type: "video/quicktime" }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/lite/v/${REEL}`));
    // Revisar reads its list again: the new video is there when the person goes back
    const listReads = () => reloop.requests.filter((request) => request.path === "/api/videos").length;
    const readsBefore = listReads();
    await router.navigate({ to: "/lite" });
    await waitFor(() => expect(listReads()).toBeGreaterThan(readsBefore));
  });

  it("choosing several videos does not drop the one that is going up", async () => {
    const gate: { open?: () => void } = {};
    const held = new Promise<void>((resolve) => (gate.open = resolve));
    Object.assign(routes, {
      "POST /api/upload/start": async () => {
        await held;
        return { status: 400, body: { error: "No hay lugar" } };
      },
    });
    mountAt("/lite", reloop.baseUrl);
    const picker = await screen.findByLabelText("Elegir el video para subir", { selector: "input" });
    await userEvent.upload(picker, new File(["video"], "Mi reel.mov", { type: "video/quicktime" }));
    await screen.findByText(/^Subiendo/);
    fireEvent.click(screen.getByRole("button", { name: "Seleccionar" }));
    const closing = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(closing);
    expect(
      closing.defaultPrevented,
      "ERROR: se puede cerrar la pestaña sin aviso mientras sube un video. POR QUÉ: «Seleccionar» desmontó el botón que sube y su aviso. CÓMO: dejalo montado (home-page.tsx).",
    ).toBe(true);
    gate.open!();
    await screen.findByText(/No se pudo subir «Mi reel.mov»/);
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(screen.getByRole("button", { name: "Reintentar" })).toBeTruthy();
  });

  it("espera los datos del video antes de abrir el reproductor en Lite", async () => {
    const issue =
      "ERROR: Se inició el reproductor sin confirmar que exista el video. POR QUÉ: Eso pide un archivo inexistente. CÓMO: Esperá la respuesta de la ficha.";
    let release!: () => void;
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    routes[`GET /api/meta/${REEL}`] = async () => {
      await pending;
      return { status: 200, body: reelMeta() };
    };
    mountAt(`/lite/v/${REEL}`, reloop.baseUrl);
    await screen.findByText("Abriendo el video…");
    const initial = document.querySelector("video[src]");
    release();
    await screen.findByRole("heading", { name: "Reel corto" });
    expect(initial, `${issue}`).toBeNull();
    expect(document.querySelector("video")?.getAttribute("src"), `${issue}`).toBe(`/raw/${REEL}`);
  });

  it("conserva la fuente del video si falla una actualización transitoria", async () => {
    const issue =
      "ERROR: Se perdió la posición del video. POR QUÉ: La actualización falló después de la carga inicial. CÓMO: Mantené la fuente confirmada ante un fallo transitorio.";
    mountAt(`/lite/v/${REEL}`, reloop.baseUrl);
    await screen.findByRole("heading", { name: "Reel corto" });
    routes[`GET /api/meta/${REEL}`] = { status: 503, body: { error: "No disponible por ahora" } };
    window.dispatchEvent(new Event("visibilitychange"));
    await screen.findByText("No se pudo abrir el video.");
    expect(document.querySelector("video")?.getAttribute("src"), `${issue}`).toBe(`/raw/${REEL}`);
  });

  it("muestra una salida en Lite si todavía no existe el video", async () => {
    const issue =
      "ERROR: Quedó el reproductor sin video. POR QUÉ: No se puede revisar un video ausente. CÓMO: Ofrecé ir a Guiones o al inicio de Lite.";
    routes[`GET /api/meta/${REEL}`] = { status: 404, body: { error: "no existe" } };
    mountAt(`/lite/v/${REEL}`, reloop.baseUrl);
    expect(await screen.findByText("Video no disponible"), `${issue}`).toBeTruthy();
    expect(screen.getByRole("link", { name: "Ver guiones" }).getAttribute("href"), `${issue}`).toBe("/lite/guiones");
    expect(screen.getByRole("link", { name: "Ir a la biblioteca" }).getAttribute("href"), `${issue}`).toBe("/lite");
    expect(screen.queryByRole("button", { name: /Comentar en/ }), `${issue}`).toBeNull();
  });

  it("saves, reopens and edits an outcome without losing tiny metrics", async () => {
    const path = `/api/outcomes/${REEL}`;
    const history: { revision: number; savedAt: string; values: unknown }[] = [];
    routes["GET " + path] = () => ({ status: 200, body: { history, comparable: [] } });
    routes["PUT " + path] = (request) => {
      const sent = request.json as { revision: number; values: unknown };
      const entry = { revision: sent.revision + 1, savedAt: "2026-12-10T12:00:00Z", values: sent.values };
      history.unshift(entry);
      return { status: 200, body: entry };
    };
    mountAt(`/lite/v/${REEL}`, reloop.baseUrl);
    const trigger = await screen.findByRole("button", { name: /Resultados/ });
    const open = async () => {
      fireEvent.click(trigger);
      return within(await screen.findByRole("dialog", { name: "Resultados" }));
    };
    const dialog = await open();
    const submit = { name: "Guardar resultados" };
    fireEvent.input(await dialog.findByLabelText("Me gusta"), { target: { value: "0" } });
    fireEvent.click(dialog.getByRole("button", { name: "Más campos" }));
    const metric = "Finalización (%)";
    for (const invalid of ["NaN", "Infinity", "1.000,5", "1e-7"]) {
      fireEvent.input(dialog.getByLabelText(metric), { target: { value: invalid } });
      fireEvent.click(dialog.getByRole("button", submit));
      expect(dialog.getByRole("alert").textContent).toContain("Revisá Finalización");
    }
    fireEvent.input(dialog.getByLabelText(metric), { target: { value: "0.0000001" } });
    fireEvent.input(dialog.getByLabelText("Retención por segundo (%)"), { target: { value: "89,5; -; 0" } });
    const user = userEvent.setup();
    const campaign = dialog.getByLabelText<HTMLInputElement>("Campaña");
    await user.click(campaign);
    await user.paste("c".repeat(120));
    fireEvent.click(dialog.getByRole("button", submit));
    expect(
      dialog.getByRole("alert").textContent,
      "ERROR: la caja cortó la campaña pegada. POR QUÉ: la persona pierde texto sin enterarse. CÓMO: outcome-form.tsx no lleva maxLength.",
    ).toBe("Campaña tiene 120 caracteres y se admiten hasta 100: acortá el texto");
    expect(campaign.value).toHaveLength(120);
    fireEvent.input(campaign, { target: { value: "Verano" } });
    fireEvent.click(dialog.getByRole("button", submit));
    await dialog.findByText("Resultados guardados. El video ya cuenta como publicado.");
    expect(dialog.getByText("0,0000001")).toBeTruthy();
    fireEvent.click(dialog.getByRole("button", { name: "Cerrar" }));
    const reopened = await open();
    fireEvent.click(await reopened.findByRole("button", { name: "Editar última medición" }));
    fireEvent.click(reopened.getByRole("button", { name: "Más campos" }));
    fireEvent.input(reopened.getByLabelText("Compartidos"), { target: { value: "4" } });
    fireEvent.click(reopened.getByRole("button", submit));
    const repair =
      "ERROR: se perdió precisión al editar. POR QUÉ: una cifra exponencial puede impedir el segundo guardado. CÓMO: revisá el formato de los valores en outcome-form.tsx.";
    await waitFor(() => expect(history).toHaveLength(2));
    expect.soft(history[0], repair).toEqual({
      revision: 2,
      savedAt: "2026-12-10T12:00:00Z",
      values: { completion: 1e-7, likes: 0, shares: 4, campaign: "Verano", retentionBySecond: [89.5, null, 0] },
    });
  });

  it("keeps the outcome draft after a failed save, including a zero", async () => {
    const path = `/api/outcomes/${REEL}`;
    routes["GET " + path] = { status: 200, body: { history: [], comparable: [] } };
    routes["PUT " + path] = { status: 409, body: { error: "Hay otra revisión" } };
    mountAt(`/lite/v/${REEL}`, reloop.baseUrl);
    fireEvent.click(await screen.findByRole("button", { name: /Resultados/ }));
    const panel = await screen.findByRole("dialog", { name: "Resultados" });
    expect
      .soft(
        panel.getAttribute("data-side"),
        "ERROR: panel incorrecto. POR QUÉ: Lite debe abrir una hoja inferior. CÓMO: revisá outcome-dialog.tsx.",
      )
      .toBe("bottom");
    const dialog = within(panel);
    fireEvent.input(await dialog.findByLabelText("Reproducciones"), { target: { value: "150" } });
    fireEvent.input(dialog.getByLabelText("Compartidos"), { target: { value: "0" } });
    for (const name of ["Cerrar", "Guardar resultados"]) {
      expect
        .soft(
          dialog.getByRole("button", { name }).querySelector('svg[aria-hidden="true"]'),
          "ERROR: falta un ícono. POR QUÉ: la acción debe distinguirse sin leer. CÓMO: revisá outcome-form.tsx.",
        )
        .toBeTruthy();
    }
    const latest = { revision: 1, savedAt: "2026-12-10T12:00:00Z", values: { shares: 3 } };
    routes["GET " + path] = { status: 200, body: { history: [latest], comparable: [] } };
    fireEvent.click(dialog.getByRole("button", { name: "Guardar resultados" }));
    expect(await dialog.findByText(/Hay otra revisión/)).toBeTruthy();
    const resolve = await dialog.findByRole("button", { name: "Usar mi versión" });
    expect(
      resolve.querySelector('svg[aria-hidden="true"]'),
      "ERROR: falta un ícono. POR QUÉ: debe distinguirse la resolución del conflicto. CÓMO: revisá outcome-dialog.tsx.",
    ).toBeTruthy();
    expect(dialog.getByRole("button", { name: "Guardar resultados" }).hasAttribute("disabled")).toBe(true);
    fireEvent.click(resolve);
    expect((dialog.getByLabelText("Reproducciones") as HTMLInputElement).value).toBe("150");
    expect(lastBodyOf(reloop, "PUT", path)).toEqual({ revision: 0, values: { views: 150, shares: 0 } });
  });

  it("lists the videos to review with each filter's count, and the two tabs", async () => {
    mountAt("/lite", reloop.baseUrl);

    expect(await screen.findByRole("heading", { name: "Revisar" })).toBeTruthy();
    expect(await screen.findByText("Reel corto")).toBeTruthy();
    expect(screen.getByText("Podcast episodio 4")).toBeTruthy();
    expect(screen.queryByText("Aprobado final")).toBeNull();
    for (const [name, count] of [
      ["Por revisar", "2"],
      ["Hacer de nuevo", "1"],
      ["Aprobados", "1"],
      ["Todos", "4"],
    ]) {
      expect(screen.getByRole("button", { name: `${name} ${count}` })).toBeTruthy();
    }
    expect(screen.getByRole("link", { name: "Revisar" }).getAttribute("href")).toBe("/lite");
    expect(screen.getByRole("link", { name: "Guiones" }).getAttribute("href")).toBe("/lite/guiones");
    // the open tab is marked as the current page (its violet hangs from that mark), the other one is not
    expect(screen.getByRole("link", { name: "Revisar" }).getAttribute("aria-current")).toBe("page");
    expect(screen.getByRole("link", { name: "Guiones" }).getAttribute("aria-current")).toBeNull();
  });

  it("says where the videos are when none waits for a review", async () => {
    reloop.routes["GET /api/videos"] = { status: 200, body: [{ vid: "aaaaaaaaaa", title: "Sin estado", status: "" }] };
    mountAt("/lite", reloop.baseUrl);
    expect(
      await screen.findByText("Nada en «Por revisar». Tu video está en «Todos»."),
      "ERROR: la lista vacía no dice que hay videos. POR QUÉ: la persona cree que no se subió nada. CÓMO: el EmptyState de lite/video-panel.tsx.",
    ).toBeTruthy();
  });

  it("filters by status (and remembers it) and searches by title in every status", async () => {
    mountAt("/lite", reloop.baseUrl);
    await screen.findByText("Reel corto");

    fireEvent.click(screen.getByRole("button", { name: "Aprobados 1" }));

    expect(await screen.findByText("Aprobado final")).toBeTruthy();
    expect(screen.queryByText("Reel corto")).toBeNull();
    expect(localStorage.getItem("lite_video_filter")).toBe("approved");

    fireEvent.input(screen.getByRole("searchbox", { name: "Buscar" }), { target: { value: "podcast" } });
    expect(await screen.findByText("Podcast episodio 4")).toBeTruthy();

    fireEvent.input(screen.getByRole("searchbox", { name: "Buscar" }), { target: { value: "nada parecido" } });
    expect(await screen.findByText("No hay videos con ese nombre.")).toBeTruthy();
  });

  it("tells the person when the videos could not be loaded", async () => {
    routes["GET /api/videos"] = { status: 500, body: { error: "R2 no respondió" } };
    mountAt("/lite", reloop.baseUrl);

    const notice = await screen.findByRole("alert");
    expect(notice.textContent).toContain("No se pudieron cargar tus videos.");
    expect(notice.textContent).toContain("Reloop respondió: R2 no respondió (error 500).");
  });

  it("opens a video from the list and comments at the playhead with its verdict", async () => {
    const router = mountAt("/lite", reloop.baseUrl);
    fireEvent.click(await screen.findByRole("button", { name: /Reel corto/ }));

    expect(await screen.findByRole("heading", { name: "Reel corto" })).toBeTruthy();
    expect(router.state.location.pathname).toBe(`/lite/v/${REEL}`);
    expect((await screen.findByRole("button", { name: "Comentarios (2)" })).textContent).toContain("2");

    fireEvent.input(screen.getByRole("textbox", { name: "Comentario" }), { target: { value: "Cortá antes" } });
    fireEvent.click(screen.getByRole("button", { name: "✗ Mal" }));
    expect((await screen.findByRole("button", { name: "✗ Mal" })).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: /Comentar en/ }));

    expect(await screen.findByText("Comentario guardado")).toBeTruthy();
    expect(lastBodyOf(reloop, "POST", `/api/comment/${REEL}`)).toMatchObject({
      name: "Guido",
      text: "Cortá antes",
      t: 0,
      out: null,
      draw: [],
      verdict: "bad",
    });
    expect(await screen.findByRole("button", { name: "Comentarios (3)" })).toBeTruthy();
    expect((screen.getByRole("textbox", { name: "Comentario" }) as HTMLTextAreaElement).value).toBe("");
  });

  it("dictates the comment: without live text, Reloop transcribes the iPhone's mp4 and it lands in the box", async () => {
    routes["POST /api/dictate"] = { status: 200, body: { text: "Cortá el silencio" } };
    const microphone = installFakeMicrophone({ liveRecognition: false, recordingTypes: ["audio/mp4"] });
    try {
      mountAt(`/lite/v/${REEL}`, reloop.baseUrl);
      await screen.findByRole("heading", { name: "Reel corto" });
      const mic = screen.getByRole("button", { name: "Dictar" });

      fireEvent.click(mic);
      expect(await screen.findByText("Hablá… tocá de nuevo para terminar")).toBeTruthy();
      await waitFor(() => expect(mic.getAttribute("aria-pressed")).toBe("true"));
      fireEvent.click(mic);

      const box = screen.getByRole("textbox", { name: "Comentario" }) as HTMLTextAreaElement;
      await waitFor(() => expect(box.value).toBe("Cortá el silencio"));
      const sent = reloop.requests.filter((request) => request.method === "POST" && request.path === "/api/dictate");
      expect(sent.map((request) => request.contentType)).toEqual(["audio/mp4"]);
      expect(mic.getAttribute("aria-pressed")).toBe("false");
    } finally {
      microphone.uninstall();
    }
  });

  it("says how to dictate when the phone gives no microphone (no HTTPS on the home wifi)", async () => {
    const microphone = installFakeMicrophone({ allowed: false, secureContext: false });
    try {
      mountAt(`/lite/v/${REEL}`, reloop.baseUrl);
      await screen.findByRole("heading", { name: "Reel corto" });
      fireEvent.click(screen.getByRole("button", { name: "Dictar" }));
      expect(await screen.findByText("Sin HTTPS no hay micrófono: dictá con el micrófono del teclado")).toBeTruthy();
    } finally {
      microphone.uninstall();
    }
  });

  it("asks for a text or a drawing before commenting", async () => {
    mountAt(`/lite/v/${REEL}`, reloop.baseUrl);
    await screen.findByRole("heading", { name: "Reel corto" });
    const requestsBefore = reloop.requests.length;

    fireEvent.click(screen.getByRole("button", { name: /Comentar en/ }));

    expect(await screen.findByText("Escribí algo o dibujá sobre el video")).toBeTruthy();
    expect(reloop.requests.slice(requestsBefore).some((request) => request.path === `/api/comment/${REEL}`)).toBe(
      false,
    );
  });

  it("changes the status and says so; Reloop's 409 puts it back and says why", async () => {
    mountAt(`/lite/v/${REEL}`, reloop.baseUrl);
    const status = (await screen.findByRole("combobox", { name: "Estado" })) as HTMLSelectElement;
    await waitFor(() => expect(status.value).toBe("review"));

    fireEvent.change(status, { target: { value: "approved" } });

    expect(await screen.findByText("Estado: Aprobado")).toBeTruthy();
    expect(lastBodyOf(reloop, "PATCH", `/api/meta/${REEL}`)).toEqual({ status: "approved" });

    routes[`PATCH /api/meta/${REEL}`] = {
      status: 409,
      body: { error: "Claude está corrigiendo este video: esperá a que termine para cambiarle el estado." },
    };
    fireEvent.change(status, { target: { value: "rejected" } });

    expect(await screen.findByText(/esperá a que termine para cambiarle el estado/)).toBeTruthy();
    await waitFor(() => expect(status.value).toBe("approved"));
  });

  it("locks the status while Claude atento has the video, and tapping it says why", async () => {
    routes["GET /api/watch"] = { status: 200, body: { enabled: true, videos: { [REEL]: { state: "working" } } } };
    const requestsBefore = reloop.requests.length;
    mountAt(`/lite/v/${REEL}`, reloop.baseUrl);
    await screen.findByRole("heading", { name: "Reel corto" }); // the video loaded: only Claude can lock it now
    const status = (await screen.findByRole("combobox", { name: "Estado" })) as HTMLSelectElement;

    await waitFor(() => expect(status.disabled).toBe(true));
    fireEvent.click(status.closest("label")!);

    expect(await screen.findByText(VIDEO_ATTENTIVE_TEXTS.estadoBloqueado)).toBeTruthy();
    // the lock reads the floating button's answer: one GET /api/watch for the whole tab
    await new Promise((resolve) => setTimeout(resolve, 200));
    const reads = reloop.requests.slice(requestsBefore).filter((request) => request.path === "/api/watch");
    expect(reads).toHaveLength(1);
  });

  it("opens the comments drawer in time order, and closes it when one is picked or with ✕", async () => {
    mountAt(`/lite/v/${REEL}`, reloop.baseUrl);
    fireEvent.click(await screen.findByRole("button", { name: "Comentarios (2)" }));

    const drawer = await screen.findByRole("dialog", { name: "Comentarios" });
    const items = within(drawer).getAllByRole("button", { name: /Guido|Ana/ });
    expect(items.map((item) => item.textContent?.includes("Ana"))).toEqual([true, false]);
    expect(within(drawer).getByText("Arranca bien")).toBeTruthy();
    expect(
      within(drawer).getAllByRole("button", { name: "Pedirle este cambio a Claude" }),
      "ERROR: Lite no deja pedir el cambio de un comentario. POR QUÉ: Es el camino para corregir sin volver a escribirlo. CÓMO: Revisá CommentAction en comments-drawer.tsx.",
    ).toHaveLength(2);

    fireEvent.click(items[1]!);
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Comentarios" })).toBeNull());

    fireEvent.click(screen.getByRole("button", { name: "Comentarios (2)" }));
    fireEvent.click(
      within(await screen.findByRole("dialog", { name: "Comentarios" })).getByRole("button", { name: "Cerrar" }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Comentarios" })).toBeNull());
  });

  it("opens the pauses from their button, with the ones waiting for the person on top, and marks one", async () => {
    let pauses = videoPauses();
    routes[`GET /api/meta/${REEL}`] = { status: 200, body: reelMeta({ hasPauses: true }) };
    routes[`GET /api/pauses/${REEL}`] = () => ({ status: 200, body: pauses });
    routes[`POST /api/pauses/${REEL}/mark`] = (request) => {
      const sent = request.json as { id: string; decision: string };
      pauses = videoPauses([
        { id: sent.id, decision: sent.decision, author: "guido", at: "2026-12-03T12:30:00Z", needs_review: false },
      ]);
      return { status: 200, body: pauses };
    };
    mountAt(`/lite/v/${REEL}`, reloop.baseUrl);
    fireEvent.click(await screen.findByRole("button", { name: "Pausas (2 para decidir)" }));

    const drawer = await screen.findByRole("dialog", { name: "Pausas" });
    const toDecide = within(drawer).getByRole("region", { name: "Para decidir" });
    const row = within(toDecide).getAllByRole("listitem")[0]!;
    expect(row.textContent).toContain("ceba");
    fireEvent.click(within(row).getByRole("button", { name: "Está bien" }));
    await waitFor(() => expect(within(drawer).getByText(/1 espera tu decisión/)).toBeTruthy());
    expect(reloop.requests.find((request) => request.path === `/api/pauses/${REEL}/mark`)?.json).toEqual({
      id: "pclaude0001",
      decision: "ok",
    });

    fireEvent.click(within(drawer).getByRole("button", { name: "Cerrar" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Pausas" })).toBeNull());
    expect(screen.getByRole("button", { name: "Pausas (1 para decidir)" })).toBeTruthy();
  });

  it("saves the skill that learns from the comments, with the person's own skills", async () => {
    routes[`PATCH /api/meta/${REEL}`] = { status: 200, body: reelMeta({ skill: "mia" }) };
    mountAt(`/lite/v/${REEL}`, reloop.baseUrl);
    const skill = (await screen.findByRole("combobox", {
      name: "Skill que aprende de tus comentarios",
    })) as HTMLSelectElement;
    await screen.findByRole("option", { name: "Mi skill" });

    fireEvent.change(skill, { target: { value: "mia" } });

    expect(await screen.findByText("Skill: Mi skill")).toBeTruthy();
    expect(lastBodyOf(reloop, "PATCH", `/api/meta/${REEL}`)).toEqual({ skill: "mia" });
  });

  it("a name that is too long stays in the sheet with why, and goes once it is shorter", async () => {
    const refusal = "El título tiene 230 caracteres y se admiten hasta 200: acortá el texto";
    routes[`PATCH /api/meta/${REEL}`] = (request: FakeRequest) => {
      const { title } = request.json as { title: string };
      return title.length > 200
        ? { status: 400, body: { error: refusal } }
        : { status: 200, body: reelMeta({ title }) };
    };
    mountAt("/lite", reloop.baseUrl);
    fireEvent.click(within(await rowOf("Reel corto")).getByRole("button", { name: "Renombrar" }));
    const sheet = await screen.findByRole("dialog", { name: "Cambiar el nombre" });
    const field = within(sheet).getByRole("textbox") as HTMLInputElement;
    const user = userEvent.setup();
    await user.clear(field);
    await user.paste("n".repeat(230));
    expect(field.value.length, "ERROR: la hoja cortó lo pegado").toBe(230);
    await user.click(within(sheet).getByRole("button", { name: "Guardar" }));

    expect((await within(sheet).findByRole("alert")).textContent).toBe(refusal);
    expect(field.value).toHaveLength(230);

    await user.clear(field);
    await user.paste("Reel nuevo");
    expect(within(sheet).queryByRole("alert")).toBeNull();
    await user.click(within(sheet).getByRole("button", { name: "Guardar" }));
    expect(await screen.findByText("Nombre cambiado")).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Cambiar el nombre" })).toBeNull());
  });

  it("a rename that answers after its sheet was cancelled does not answer the next one", async () => {
    const held = new EventTarget();
    routes[`PATCH /api/meta/${REEL}`] = async () => {
      await new Promise((resolve) => held.addEventListener("answer", resolve, { once: true }));
      return { status: 200, body: reelMeta({ title: "Reel nuevo" }) };
    };
    mountAt("/lite", reloop.baseUrl);
    const user = userEvent.setup();
    fireEvent.click(within(await rowOf("Reel corto")).getByRole("button", { name: "Renombrar" }));
    const renameSheet = await screen.findByRole("dialog", { name: "Cambiar el nombre" });
    fireEvent.input(within(renameSheet).getByRole("textbox"), { target: { value: "Reel nuevo" } });
    await user.click(within(renameSheet).getByRole("button", { name: "Guardar" }));
    await user.click(within(renameSheet).getByRole("button", { name: "Cancelar" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Cambiar el nombre" })).toBeNull());
    fireEvent.click(within(await rowOf("Reel corto")).getByRole("button", { name: "Eliminar" }));
    await screen.findByRole("dialog", { name: "¿Eliminar «Reel corto»?" });
    const before = reloop.requests.length;

    held.dispatchEvent(new Event("answer"));
    expect(await screen.findByText("Nombre cambiado")).toBeTruthy();
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(
      reloop.requests.slice(before).filter((request) => request.method === "DELETE"),
      "ERROR: se borró un video sin confirmarlo. POR QUÉ: la respuesta tardía de una hoja cerrada contestó la hoja nueva. CÓMO: lite-ui.tsx ata cada respuesta a su hoja (finishSheet).",
    ).toEqual([]);
    expect(screen.getByRole("dialog", { name: "¿Eliminar «Reel corto»?" })).toBeTruthy();
    act(() => notify.clear());
    await waitFor(() => expect(screen.queryByText("Nombre cambiado")).toBeNull());
  });

  it("a comment that is too long stays in the box with why", async () => {
    const refusal = "El comentario tiene 4100 caracteres y se admiten hasta 4000: acortá el texto";
    routes[`POST /api/comment/${REEL}`] = { status: 400, body: { error: refusal } };
    mountAt(`/lite/v/${REEL}`, reloop.baseUrl);
    await screen.findByRole("heading", { name: "Reel corto" });
    const box = (await screen.findByRole("textbox", { name: /comentario/i })) as HTMLTextAreaElement;
    fireEvent.input(box, { target: { value: "c".repeat(4100) } });
    fireEvent.click(screen.getByRole("button", { name: /^Comentar en/ }));
    expect(await screen.findByText(refusal)).toBeTruthy();
    expect(box.value).toHaveLength(4100);
  });

  it("renames and deletes a video from its row's actions, and the delete can be undone", async () => {
    routes[`PATCH /api/meta/${REEL}`] = { status: 200, body: reelMeta({ title: "Reel nuevo" }) };
    mountAt("/lite", reloop.baseUrl);

    fireEvent.click(within(await rowOf("Reel corto")).getByRole("button", { name: "Renombrar" }));
    const renameSheet = await screen.findByRole("dialog", { name: "Cambiar el nombre" });
    fireEvent.input(within(renameSheet).getByRole("textbox"), { target: { value: "Reel nuevo" } });
    fireEvent.click(within(renameSheet).getByRole("button", { name: "Guardar" }));

    expect(await screen.findByText("Nombre cambiado")).toBeTruthy();
    expect(lastBodyOf(reloop, "PATCH", `/api/meta/${REEL}`)).toEqual({ title: "Reel nuevo" });

    fireEvent.click(within(await rowOf("Reel nuevo")).getByRole("button", { name: "Eliminar" }));
    const deleteSheet = await screen.findByRole("dialog", { name: "¿Eliminar «Reel nuevo»?" });
    fireEvent.click(within(deleteSheet).getByRole("button", { name: "Eliminar video" }));

    expect(await screen.findByText("Video en la papelera")).toBeTruthy();
    expect(
      reloop.requests.some((request) => request.method === "DELETE" && request.path === `/api/videos/${REEL}`),
    ).toBe(true);
    await waitFor(() => expect(screen.queryByText("Reel nuevo")).toBeNull());

    fireEvent.click(screen.getByRole("button", { name: "Deshacer" }));

    expect(await screen.findByText("Video recuperado")).toBeTruthy();
    expect(lastBodyOf(reloop, "POST", "/api/videos/bulk")).toEqual({ vids: [REEL], action: "restore" });
  });

  it("a long press offers the link actions, and «Seleccionar varios» starts choosing videos", async () => {
    mountAt("/lite", reloop.baseUrl);
    const reelRow = within(await rowOf("Reel corto")).getByRole("button", { name: /Reel corto/ });

    fireEvent.pointerDown(reelRow, { pointerId: 1, clientX: 40, clientY: 40, button: 0, pointerType: "touch" });
    await new Promise((resolve) => setTimeout(resolve, LONG_PRESS_WAIT_MS));
    fireEvent.pointerUp(reelRow, { pointerId: 1, clientX: 40, clientY: 40, pointerType: "touch" });

    const sheet = await screen.findByRole("dialog", { name: "Reel corto" });
    for (const option of ["Copiar link", "Compartir…", "Descargar", "Seleccionar varios"]) {
      expect(within(sheet).getByRole("button", { name: option })).toBeTruthy();
    }
    fireEvent.click(within(sheet).getByRole("button", { name: "Seleccionar varios" }));

    expect(await screen.findByText("1 video")).toBeTruthy();
    expect(screen.queryByRole("navigation", { name: "Secciones" })).toBeNull();
    fireEvent.click(within(await rowOf("Podcast episodio 4")).getByRole("button", { name: /Podcast episodio 4/ }));
    expect(await screen.findByText("2 videos")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    await waitFor(() => expect(screen.queryByText("2 videos")).toBeNull());
    expect(screen.getByRole("navigation", { name: "Secciones" })).toBeTruthy();
  });

  it("muestra En revisión en Lite y permite marcar sin pasar por la grabación", async () => {
    const issue =
      "ERROR: Lite perdió la revisión. POR QUÉ: Las marcas deben verse también en el teléfono. CÓMO: Verificá script-panel.tsx, script-page.tsx y la versión enviada.";
    const path = `/api/preproduction/scripts/${SCRIPT_ID}`;
    const draft = {
      ...SCRIPT,
      estado: "en revisión",
      intencion: "educar",
      forma: "demo",
      idea: "Mostrar cómo separar dos tomas.",
      phraseReviews: { "body-2": { comment: "Acortar el final." } },
    };
    routes["GET /api/preproduction"] = { status: 200, body: { guiones: [{ ...draft, ganchos: 2 }] } };
    routes[`GET ${path}`] = { status: 200, body: draft };
    routes[`POST ${path}`] = {
      status: 200,
      body: { ...draft, editado: 2, phraseReviews: { "body-2": { comment: "Acortar el final.", vote: "down" } } },
    };
    mountAt("/lite/guiones", reloop.baseUrl);
    const toReview = await screen.findByRole("button", { name: "En revisión 1" });
    expect(toReview.getAttribute("aria-pressed"), `${issue}`).toBe("true");
    expect(screen.getByText("Enseñar"), `${issue}`).toBeTruthy();
    expect(screen.getByText("Demostración"), `${issue}`).toBeTruthy();
    fireEvent.click(await screen.findByRole("button", { name: /Cómo edito un reel en 10 minutos/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Editar comentario sobre la línea 2" }));
    const comment = screen.getByRole("dialog", { name: "Comentario sobre la línea 2" });
    expect(within(comment).getByDisplayValue("Acortar el final."), `${issue}`).toBeTruthy();
    fireEvent.click(within(comment).getByRole("button", { name: "Cancelar" }));
    expect(screen.getByText("Enseñar"), `${issue}`).toBeTruthy();
    expect(screen.getByText("Demostración"), `${issue}`).toBeTruthy();
    expect(screen.getByText(draft.idea), `${issue}`).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Ya lo grabé" }), `${issue}`).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "No me gusta la línea 2" }));
    await waitFor(() =>
      expect(lastBodyOf(reloop, "POST", path), `${issue}`).toStrictEqual({
        phraseReview: { id: "body-2", vote: "down" },
        editado_base: 1,
      }),
    );
    expect(await screen.findByRole("button", { name: "Listo para grabar" }), `${issue}`).toBeTruthy();
  });

  it("lists the scripts to record and marks one as recorded", async () => {
    const router = mountAt("/lite/guiones", reloop.baseUrl);

    expect(await screen.findByRole("heading", { name: "Guiones" })).toBeTruthy();
    expect(await screen.findByRole("button", { name: "Por grabar 1" })).toBeTruthy();
    expect(screen.queryByText("Un guion ya grabado")).toBeNull();
    expect(
      screen.queryByRole("button", { name: /≈ 10 s a tu ritmo con G1 · 2 ganchos · Rango 12–18 s/ }),
      "ERROR: el resumen de Lite no identifica a G1. POR QUÉ: la lista solo trae su duración. CÓMO: aclará qué versión se midió en script-panel.tsx.",
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Cómo edito un reel en 10 minutos/ }));

    expect(await screen.findByText("Primera línea del guion")).toBeTruthy();
    expect(router.state.location.pathname).toBe(`/lite/g/${SCRIPT_ID}`);
    expect(screen.getByText("Gancho 1 de 2 · Trial Reel")).toBeTruthy();
    expect(screen.getByText("Pregunta final")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Ya lo grabé" }));

    expect(await screen.findByText('Listo: quedó en "Grabados"')).toBeTruthy();
    expect(lastBodyOf(reloop, "POST", `/api/preproduction/scripts/${SCRIPT_ID}`)).toEqual({
      estado: "grabado",
      editado_base: SCRIPT.editado,
    });
    expect(await screen.findByRole("button", { name: 'Volver a "Por grabar"' })).toBeTruthy();
  });

  it("without scripts, Guiones leads to where they are asked for", async () => {
    routes["GET /api/preproduction"] = { status: 200, body: { ritmo: { valor: 2.5 }, guiones: [] } };
    mountAt("/lite/guiones", reloop.baseUrl);
    const empty = (await screen.findByText("Todavía no tenés guiones")).parentElement!;
    expect(
      within(empty).getByRole("link", { name: "Crear" }).getAttribute("href"),
      "ERROR: Guiones vacío no lleva a donde se piden. POR QUÉ: en el celu se piden desde Crear, no hace falta la compu. CÓMO: revisá el EmptyState de reloop/web/src/app/routes/lite/script-panel.tsx.",
    ).toBe("/lite/crear");
  });

  it("rounds exact half seconds and tenths at the same pace in the list and the open script", async () => {
    routes["GET /api/preproduction"] = {
      status: 200,
      body: {
        ritmo: { valor: 2.24 },
        guiones: [{ id: SCRIPT_ID, titulo: SCRIPT.titulo, segundos: 15, palabras: 28, ganchos: 3 }],
      },
    };
    routes[`GET /api/preproduction/scripts/${SCRIPT_ID}`] = {
      status: 200,
      body: {
        ...SCRIPT,
        segundos: 15,
        variantes: [{ dice: "dato ".repeat(17) }, { dice: "dato ".repeat(101) }],
        partes: [{ texto: "dato ".repeat(21) }],
      },
    };
    mountAt("/lite/guiones", reloop.baseUrl);
    const open = await screen.findByRole("button", { name: /Cómo edito un reel en 10 minutos/ });
    const summary = open.textContent;
    fireEvent.click(open);
    const table = await screen.findByRole("table", { name: "Duración por versión" });

    expect(
      [
        summary,
        ...within(table)
          .getAllByRole("cell")
          .map((cell) => cell.textContent),
      ],
      "ERROR: se perdió precisión en el reloj. POR QUÉ: 28, 42 y 126 palabras a 2,24 duran 12,5, 18,75 y 56,25 s. CÓMO: usá centésimas de palabra en script-text.ts y lite-format.ts.",
    ).toStrictEqual([
      expect.stringContaining("≈ 13 s a tu ritmo con G1 · 3 ganchos · Rango 12–18 s"),
      "1,3 s",
      "28",
      "0:13",
      "",
      "7,6 s",
      "42",
      "0:19",
      "+0,8 s por encima del rango",
      "45,1 s",
      "126",
      "0:56",
      "+38,3 s por encima del rango",
    ]);
  });

  it("compares each opening with the same body and closing at the current pace", async () => {
    routes[`GET /api/preproduction/scripts/${SCRIPT_ID}`] = {
      status: 200,
      body: { ...SCRIPT, segundos: 5, ritmo: 4, variantes: [...SCRIPT.variantes, { dice: "¿Dudas? Mirá." }] },
    };
    mountAt(`/lite/g/${SCRIPT_ID}`, reloop.baseUrl);
    await screen.findByText("Gancho 3 de 3 · Trial Reel");
    const table = screen.getByRole("table", { name: "Duración por versión" });
    await waitFor(() =>
      expect(
        within(table)
          .getAllByRole("row")
          .slice(1)
          .map((row) =>
            within(row)
              .getAllByRole("cell")
              .map((cell) => cell.textContent),
          ),
        "ERROR: tiempos incorrectos en Lite. POR QUÉ: cada video usa una apertura y el mismo cuerpo y cierre. CÓMO: compartí el cálculo de Guiones en script-page.tsx.",
      ).toStrictEqual([
        ["1,2 s", "13", "0:05", ""],
        ["2 s", "15", "0:06", ""],
        ["0,8 s", "12", "0:05", ""],
      ]),
    );
    expect(
      screen.queryByText("Rango del video 4–6 s"),
      "ERROR: falta el objetivo en Lite. POR QUÉ: el margen es del total. CÓMO: pasá segundos a ScriptDurations en script-page.tsx.",
    ).toBeTruthy();
  });

  it("keeps the short duration line for a script without alternatives", async () => {
    routes[`GET /api/preproduction/scripts/${SCRIPT_ID}`] = {
      status: 200,
      body: { ...SCRIPT, variantes: [] },
    };
    mountAt(`/lite/g/${SCRIPT_ID}`, reloop.baseUrl);
    expect(await screen.findByText("≈ 5 s a tu ritmo · Por grabar")).toBeTruthy();
    expect(screen.queryByRole("table", { name: "Duración por versión" })).toBeNull();
  });

  it("uses one comparison sign when a single opening rounds to the upper limit", async () => {
    routes[`GET /api/preproduction/scripts/${SCRIPT_ID}`] = {
      status: 200,
      body: { ...SCRIPT, segundos: 5, variantes: [], partes: [{ texto: "dato ".repeat(9) }] },
    };
    mountAt(`/lite/g/${SCRIPT_ID}`, reloop.baseUrl);
    await screen.findByText("Pregunta final");
    await waitFor(() =>
      expect(
        screen.queryByText("16 palabras · dura >0:06 a tu ritmo"),
        "ERROR: se confundió el tiempo con el límite. POR QUÉ: 6,4 s supera los 6. CÓMO: mostrá el signo una sola vez en script-durations.tsx.",
      ).toBeTruthy(),
    );
    expect(
      screen.queryByText("Rango 4–6 s"),
      "ERROR: se perdió el rango corto. POR QUÉ: la unidad debe leerse junto a sus límites. CÓMO: revisá script-durations.tsx.",
    ).toBeTruthy();
  });

  it("shows the capped range and the difference from the closest limit with only one opening", async () => {
    routes[`GET /api/preproduction/scripts/${SCRIPT_ID}`] = {
      status: 200,
      body: { ...SCRIPT, segundos: 90, variantes: [], partes: [{ texto: "dato ".repeat(190) }] },
    };
    mountAt(`/lite/g/${SCRIPT_ID}`, reloop.baseUrl);
    await screen.findByText("Pregunta final");
    await waitFor(() =>
      expect(
        screen.queryByText("197 palabras · dura ≈ 1:19 a tu ritmo"),
        "ERROR: falta el tiempo de un solo gancho. POR QUÉ: se calcula al ritmo actual. CÓMO: usá ScriptDurations en script-page.tsx.",
      ).toBeTruthy(),
    );
    expect(
      screen.queryByText("Rango 80–100 s"),
      "ERROR: falta el rango para un solo gancho. POR QUÉ: la referencia de 90 s admite de 80 a 100. CÓMO: usá ScriptDurations en script-page.tsx.",
    ).toBeTruthy();
    expect(
      screen.queryByText("−1,2 s"),
      "ERROR: falta el desvío en Lite. POR QUÉ: se mide contra 80 s. CÓMO: compará con el borde más cercano en script-durations.tsx.",
    ).toBeTruthy();
  });

  it("shows the caption and the resources of a script that promises something, to see and download from the phone", async () => {
    const fileId = "c".repeat(32);
    const copiedTexts: string[] = [];
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: async (text: string) => void copiedTexts.push(text) },
    });
    routes[`GET /api/preproduction/scripts/${SCRIPT_ID}`] = {
      status: 200,
      body: {
        ...SCRIPT,
        descripcion: "Una introducción para el Reel 📷 #Guía",
        pedido: { tipo: "comenta", palabra: "GUIA", que: "la guía en PDF" },
        recursos: {
          archivos: [{ id: fileId, nombre: "guia.pdf", tipo: "application/pdf", bytes: 2048 }],
          mensaje: "Acá está la guía.",
          pregunta: "¿Qué te pareció?",
        },
      },
    };
    mountAt(`/lite/g/${SCRIPT_ID}`, reloop.baseUrl);

    await screen.findByRole("button", { name: "Leer mientras grabo" });
    expect(
      screen.queryByRole("tab", { name: "Guion", selected: true }),
      "ERROR: Lite abrió las notas primero. POR QUÉ: el texto es la vista inicial. CÓMO: seleccioná Guion.",
    ).toBeTruthy();
    const reason = "ERROR: faltó separar la descripción. POR QUÉ: se copia al publicar. CÓMO: revisá ScriptExtras.";
    assert.isNull(screen.queryByRole("tab", { name: "Para grabar" }), reason);
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Descripción" }), { button: 0 });
    assert.isOk(await screen.findByText("Una introducción para el Reel 📷 #Guía"), reason);
    expect(
      isLayerOpen(),
      "ERROR: Quedó una capa abierta. POR QUÉ: la pestaña permite actualizar el guion. CÓMO: mantené las notas en la página.",
    ).toBe(false);
    expect(
      screen.queryByRole("dialog"),
      "ERROR: Se abrió un diálogo. POR QUÉ: tapa las acciones del guion. CÓMO: usá las pestañas compartidas.",
    ).toBeNull();
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Para compartir" }), { button: 0 });
    const resources = await screen.findByRole("tabpanel", { name: "Para compartir" });
    expect(screen.queryByRole("tabpanel", { name: "Descripción" })).toBeNull();
    expect(within(resources).getByText("GUIA")).toBeTruthy();
    expect(within(resources).getByRole("link", { name: "Descargar" }).getAttribute("href")).toBe(
      `/api/preproduction/scripts/${SCRIPT_ID}/files/${fileId}?download=1`,
    );
    expect(within(resources).queryByRole("button", { name: /Quitar/ })).toBeNull();
    expect(within(resources).getByText("Acá está la guía.")).toBeTruthy();
    fireEvent.click(within(resources).getByRole("button", { name: "Copiar mensaje" }));
    await waitFor(() => expect(copiedTexts).toContain("Acá está la guía."));
  });

  it("says on the tab that the promised resource is missing, and why inside", async () => {
    routes[`GET /api/preproduction/scripts/${SCRIPT_ID}`] = {
      status: 200,
      body: { ...SCRIPT, pedido: { tipo: "comenta", palabra: "GUIA", que: "la guía en PDF" } },
    };
    mountAt(`/lite/g/${SCRIPT_ID}`, reloop.baseUrl);
    fireEvent.mouseDown(await screen.findByRole("tab", { name: /^Para compartir\s*Falta$/ }), { button: 0 });
    const resources = await screen.findByRole("tabpanel", { name: /^Para compartir/ });
    expect(within(resources).getByText(/Falta hacer el recurso antes de publicar/)).toBeTruthy();
  });

  it("hides the sharing tab when there are no resources to share", async () => {
    mountAt(`/lite/g/${SCRIPT_ID}`, reloop.baseUrl);
    await screen.findByRole("button", { name: "Leer mientras grabo" });
    expect(
      screen.queryByRole("tab", { name: /^Para compartir/ }),
      "ERROR: Sobra la pestaña Para compartir. POR QUÉ: el guion no ofrece ni adjunta un recurso. CÓMO: revisá promisesResources antes de mostrarla.",
    ).toBeNull();
  });

  it("frena la lectura si otra pantalla acaba de pasar el guion a revisión", async () => {
    mountAt(`/lite/g/${SCRIPT_ID}`, reloop.baseUrl);
    const start = await screen.findByRole("button", { name: "Leer mientras grabo" });
    routes[`GET /api/preproduction/scripts/${SCRIPT_ID}`] = {
      status: 200,
      body: { ...SCRIPT, estado: "en revisión", editado: 2 },
    };
    fireEvent.click(start);
    await screen.findByRole("button", { name: "Listo para grabar" });
    expect(
      screen.queryByRole("dialog", { name: "Leer mientras grabo" }),
      "ERROR: Se abrió una versión en revisión. POR QUÉ: Falta aprobarla. CÓMO: Volvé a verificar el estado después de refrescar en Lite.",
    ).toBeNull();
  });

  it("reads the script while recording, in big type, and closes with Listo", async () => {
    mountAt(`/lite/g/${SCRIPT_ID}`, reloop.baseUrl);
    fireEvent.click(await screen.findByRole("button", { name: "Leer mientras grabo" }));

    const reader = await screen.findByRole("dialog", { name: "Leer mientras grabo" });
    expect(within(reader).getByText("Primera línea del guion")).toBeTruthy();
    expect(within(reader).getByText("El texto sube solo · tocá para pausar")).toBeTruthy();

    fireEvent.click(within(reader).getByRole("button", { name: "Listo" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Leer mientras grabo" })).toBeNull());
  });

  it("asks to sign in without a session, says what failed, and enters with the Reloop account", async () => {
    localStorage.clear();
    routes["POST /api/login"] = { status: 401, body: { error: "Mail o contraseña incorrectos" } };
    mountAt("/lite", reloop.baseUrl);

    expect(await screen.findByRole("heading", { name: "Reloop Lite" })).toBeTruthy();
    fireEvent.input(screen.getByLabelText("Mail"), { target: { value: "guido@ejemplo.com" } });
    fireEvent.input(screen.getByLabelText("Contraseña"), { target: { value: "bad" } });
    fireEvent.click(screen.getByRole("button", { name: "Entrar" }));
    expect(await screen.findByText("Mail o contraseña incorrectos")).toBeTruthy();

    routes["POST /api/login"] = { status: 200, body: { token: "abc.firma", name: "Guido Modarelli" } };
    fireEvent.click(screen.getByRole("button", { name: "Entrar" }));

    expect(await screen.findByRole("heading", { name: "Revisar" })).toBeTruthy();
    expect(localStorage.getItem("auth_token")).toBe("abc.firma");
    expect(localStorage.getItem("reviewer_name")).toBe("Guido");
  });

  it("puts the phone's manifest and home screen icon in the <head> while Lite is open", async () => {
    mountAt("/lite", reloop.baseUrl);
    await screen.findByText("Reel corto");

    expect(document.head.querySelector('link[rel="manifest"]')?.getAttribute("href")).toBe("/lite.webmanifest");
    expect(document.head.querySelector('link[rel="apple-touch-icon"]')?.getAttribute("href")).toBe("/lite-180.png");
    expect(document.head.querySelector('meta[name="apple-mobile-web-app-capable"]')?.getAttribute("content")).toBe(
      "yes",
    );

    cleanup();
    expect(document.head.querySelector('link[rel="manifest"]')).toBeNull();
  });
});
