/**
 * The video page (`/v/$id`) mounted for real in jsdom against a fake Reloop that answers like the real one: what it
 * shows from the video's meta, commenting, replying, resolving and editing, the owner's «Para Faro» panel (status,
 * Claude atento, the status locked while Claude has the video), the settings, the transcript, the keyboard and moving to
 * another video. jsdom has no media playback: these tests do not play the video.
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryHistory } from "@tanstack/react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApiClient } from "../../web/src/app/api/api-client.ts";
import { ReloopApp } from "../../web/src/app/reloop-app.tsx";
import { createAppRouter } from "../../web/src/app/router.tsx";
import type { VideoComment, VideoMeta } from "../../web/src/app/routes/video/model/video-meta.ts";
import { VIDEO_ATTENTIVE_TEXTS, statusLockedText } from "../../web/src/comun/attentive-status.ts";
import { startFakeReloop, type FakeReloop, type FakeRequest } from "./fake-reloop.ts";
import { installFakeMicrophone } from "./fake-microphone.ts";

const commentError =
  "ERROR: El enlace cambió el comentario o guardó una regla. POR QUÉ: La decisión sobre la corrección sigue siendo de la persona. CÓMO: Revisá el destino de Aprendizajes y el caso de video-page.test.tsx.";

const VID = "abcdef0123";

const comment = (fields: Partial<VideoComment> & Pick<VideoComment, "id" | "name" | "t">): VideoComment => ({
  text: "",
  color: "#8B5CF6",
  replies: [],
  resolved: false,
  ...fields,
});

/** A Reloop with one video whose meta changes with each call, like the real one. */
async function startVideoReloop(initial: Partial<VideoMeta> = {}, extra: Record<string, unknown> = {}) {
  let meta: VideoMeta = { vid: VID, title: "Reel de prueba", type: "video/mp4", fps: 25, comments: [], ...initial };
  const answerMeta = () => ({ status: 200, body: meta });
  const reloop = await startFakeReloop({
    [`GET /api/meta/${VID}`]: answerMeta,
    [`POST /api/comment/${VID}`]: (request: FakeRequest) => {
      const body = request.json as VideoComment;
      meta = { ...meta, comments: [...(meta.comments ?? []), comment({ ...body, id: "nuevo123" })] };
      return answerMeta();
    },
    [`PATCH /api/comment/${VID}`]: (request: FakeRequest) => {
      const body = request.json as VideoComment & { cid: string };
      meta = {
        ...meta,
        comments: (meta.comments ?? []).map((item) =>
          item.id === body.cid ? { ...item, text: body.text ?? "" } : item,
        ),
      };
      return answerMeta();
    },
    [`POST /api/resolve/${VID}`]: (request: FakeRequest) => {
      const body = request.json as { cid: string; resolved: boolean };
      meta = {
        ...meta,
        comments: (meta.comments ?? []).map((item) =>
          item.id === body.cid ? { ...item, resolved: body.resolved } : item,
        ),
      };
      return answerMeta();
    },
    [`POST /api/reply/${VID}`]: (request: FakeRequest) => {
      const body = request.json as { cid: string; name: string; text: string };
      meta = {
        ...meta,
        comments: (meta.comments ?? []).map((item) =>
          item.id === body.cid
            ? { ...item, replies: [...(item.replies ?? []), { name: body.name, text: body.text }] }
            : item,
        ),
      };
      return answerMeta();
    },
    [`DELETE /api/comment/${VID}?cid=c1`]: () => {
      meta = { ...meta, comments: (meta.comments ?? []).filter((item) => item.id !== "c1") };
      return answerMeta();
    },
    [`PATCH /api/meta/${VID}`]: (request: FakeRequest) => {
      const change = request.json as Record<string, unknown>;
      if ("settings" in change) meta = { ...meta, settings: { ...meta.settings, ...(change.settings as object) } };
      if ("title" in change) meta = { ...meta, title: String(change.title) };
      if ("status" in change) meta = { ...meta, status: (change.status ?? null) as NonNullable<VideoMeta["status"]> };
      return answerMeta();
    },
    "GET /api/watch": { status: 200, body: { enabled: false } },
    "GET /api/skills": { status: 200, body: { skills: [{ v: "reel", n: "Reel" }] } },
    "GET /api/folders": { status: 200, body: [] },
    "GET /api/videos": { status: 200, body: [] },
    "GET /api/storage": { status: 200, body: { bytes: 0, limit: 0 } },
    "POST /api/watch/reveal": { status: 200, body: {} },
    ...(extra as Record<string, never>),
  });
  return reloop;
}

function mountVideo(reloop: FakeReloop, path = `/v/${VID}`) {
  const router = createAppRouter({ history: createMemoryHistory({ initialEntries: [path] }) });
  render(<ReloopApp router={router} api={createApiClient({ baseUrl: reloop.baseUrl })} />);
  return router;
}

const lastRequest = (reloop: FakeReloop, method: string, pathStart: string) =>
  reloop.requests.filter((request) => request.method === method && request.path.startsWith(pathStart)).at(-1);

async function waitForRequest(reloop: FakeReloop, method: string, pathStart: string): Promise<FakeRequest> {
  await vi.waitFor(() => expect(lastRequest(reloop, method, pathStart)).toBeTruthy());
  return lastRequest(reloop, method, pathStart) as FakeRequest;
}

/** Types a whole value into a field at once, like pasting it (React reads it on the `input` event). */
function typeInto(field: HTMLElement, value: string): void {
  fireEvent.input(field, { target: { value } });
}

/** The first row of the comments list (the notices at the bottom are a list too). */
async function firstCommentRow(): Promise<HTMLElement> {
  const [row] = within(await screen.findByRole("list", { name: "Comentarios" })).getAllByRole("listitem");
  if (!row) throw new Error("video-page.test: la lista de comentarios no tiene filas");
  return row;
}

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

let reloop: FakeReloop;

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

afterEach(async () => {
  cleanup();
  await reloop?.stop();
});

describe("lo que muestra", () => {
  it("opens a specific comment for a one-off correction without saving a rule", async () => {
    localStorage.setItem("auth_token", "local");
    reloop = await startVideoReloop({
      comments: [comment({ id: "c1", name: "Ana", t: 2, text: "Más aire al cerrar" })],
    });
    mountVideo(reloop);
    const row = await firstCommentRow();
    expect(within(row).getByRole("button", { name: "Pedirle este cambio a Faro" }), `${commentError}`).toBeTruthy();
    expect(lastRequest(reloop, "PUT", "/api/production/"), `${commentError}`).toBeUndefined();
  });
  it("el título, el video y los comentarios como filas de una lista, por tiempo", async () => {
    reloop = await startVideoReloop({
      comments: [
        comment({ id: "c2", name: "Ana", t: 8, text: "Después" }),
        comment({ id: "c1", name: "Beto", t: 2, out: 4, text: "Antes", verdict: "bad" }),
      ],
    });
    mountVideo(reloop);

    expect(await screen.findByRole("heading", { level: 1, name: "Reel de prueba" })).toBeTruthy();
    expect(document.querySelector("video")?.getAttribute("src")).toBe(`/raw/${VID}`);
    const list = await screen.findByRole("list", { name: "Comentarios" });
    const rows = within(list).getAllByRole("listitem");
    expect(rows.map((row) => row.textContent)).toEqual([
      expect.stringContaining("Antes"),
      expect.stringContaining("Después"),
    ]);
    expect(rows[0]?.textContent).toContain("00:00:02:00 → 00:00:04:00");
    expect(rows[0]?.textContent).toContain("✗ MAL");
  });

  it("la velocidad se cambia en un solo lugar: los controles del reproductor", async () => {
    reloop = await startVideoReloop({});
    mountVideo(reloop);
    await screen.findByRole("button", { name: "Velocidad: 1×" });
    expect(
      screen.getAllByRole("group", { name: "Velocidad" }),
      "ERROR: La velocidad está dos veces en el video. POR QUÉ: tapa la imagen y repite el botón de los controles. CÓMO: dejala solo en PlayerControls, no en la portada de video-player.tsx.",
    ).toHaveLength(1);
  });
  it("sin comentarios lo dice y deja a mano el cuadro para escribir", async () => {
    reloop = await startVideoReloop();
    mountVideo(reloop);

    expect(await screen.findByText("Todavía no hay comentarios.")).toBeTruthy();
    expect(
      screen.getByRole("textbox", { name: "Comentario" }),
      "ERROR: sin comentarios no está el cuadro para escribir. POR QUÉ: es lo único que dice cómo empezar. CÓMO: mostrá Composer debajo de CommentList en reloop/web/src/app/routes/video/video-page.tsx.",
    ).toBeTruthy();
  });

  it("si falta el video ofrece volver a la biblioteca o los guiones y volver a buscarlo", async () => {
    reloop = await startVideoReloop({}, { [`GET /api/meta/${VID}`]: { status: 404, body: { error: "no existe" } } });
    mountVideo(reloop);

    const issue =
      "ERROR: El enlace queda sin salida. POR QUÉ: Aún puede faltar grabar o subir la pieza. CÓMO: Mostrá el estado sin video y las acciones disponibles.";
    expect(await screen.findByText("Video no disponible"), `${issue}`).toBeTruthy();
    expect(screen.getByRole("link", { name: "Ir a la biblioteca" }).getAttribute("href"), `${issue}`).toBe(
      "/biblioteca",
    );
    expect(screen.getByRole("link", { name: "Ver guiones" }).getAttribute("href"), `${issue}`).toBe(
      "/preproduction#/all",
    );
    expect(screen.queryByRole("alert"), `${issue}`).toBeNull();
    const metaPath = `/api/meta/${VID}`;
    const reads = () => reloop.requests.filter((request) => request.path === metaPath).length;
    const before = reads();
    fireEvent.click(screen.getByRole("button", { name: "Volver a buscar" }));
    await waitFor(() => expect(reads(), `${issue}`).toBe(before + 1));
  });

  it("conserva el error y el reintento cuando el servidor no responde", async () => {
    reloop = await startVideoReloop(
      {},
      { [`GET /api/meta/${VID}`]: { status: 503, body: { error: "servicio ocupado" } } },
    );
    mountVideo(reloop);
    const notice = await screen.findByRole("alert");
    expect(notice.textContent).toContain("No se pudo cargar el video.");
    expect(notice.textContent).toContain("Reloop respondió: servicio ocupado (error 503).");
  });

  it("la leyenda de personas aparece solo con dos o más", async () => {
    reloop = await startVideoReloop({ comments: [comment({ id: "c1", name: "Ana", t: 1, text: "Uno" })] });
    mountVideo(reloop);
    await screen.findByRole("list", { name: "Comentarios" });
    expect(screen.queryByRole("group", { name: "Personas" })).toBeNull();
    cleanup();
    await reloop.stop();

    reloop = await startVideoReloop({
      comments: [comment({ id: "c1", name: "Ana", t: 1 }), comment({ id: "c2", name: "Beto", t: 2 })],
    });
    mountVideo(reloop);
    const legend = await screen.findByRole("group", { name: "Personas" });
    expect(within(legend).getByRole("button", { name: /Ana/ })).toBeTruthy();
  });
});

describe("comentar", () => {
  it("manda el comentario con el nombre y el momento, y lo muestra", async () => {
    reloop = await startVideoReloop();
    mountVideo(reloop);
    typeInto(await screen.findByPlaceholderText("Tu nombre"), "Ana");
    typeInto(screen.getByRole("textbox", { name: "Comentario" }), "Subí la música");
    fireEvent.click(screen.getByRole("button", { name: /^Comentar en 0:00$/ }));

    const request = await waitForRequest(reloop, "POST", `/api/comment/${VID}`);
    expect(request.json).toMatchObject({ name: "Ana", text: "Subí la música", t: 0, out: null, draw: [], pin: null });
    expect(await screen.findByText("Subí la música")).toBeTruthy();
    expect(await screen.findByText("Comentario guardado")).toBeTruthy();
    expect(localStorage.getItem("reviewer_name")).toBe("Ana");
  });

  it("sin nombre avisa y no manda nada", async () => {
    reloop = await startVideoReloop();
    mountVideo(reloop);
    typeInto(await screen.findByRole("textbox", { name: "Comentario" }), "Hola");
    fireEvent.click(screen.getByRole("button", { name: /Comentar en/ }));

    expect(await screen.findByText("Poné tu nombre")).toBeTruthy();
    expect(lastRequest(reloop, "POST", "/api/comment/")).toBeUndefined();
  });

  it("resolver, responder y editar llegan a Reloop y se ven", async () => {
    reloop = await startVideoReloop({ comments: [comment({ id: "c1", name: "Ana", t: 1, text: "Muy largo" })] });
    localStorage.setItem("reviewer_name", "Ana");
    mountVideo(reloop);
    const row = await firstCommentRow();

    fireEvent.click(within(row).getByRole("checkbox", { name: "Resuelto" }));
    expect((await waitForRequest(reloop, "POST", `/api/resolve/${VID}`)).json).toMatchObject({
      cid: "c1",
      resolved: true,
    });

    fireEvent.click(within(row).getByRole("button", { name: "Responder" }));
    typeInto(await within(row).findByPlaceholderText("Tu respuesta…"), "Ya lo corto");
    fireEvent.click(within(row).getByRole("button", { name: "Enviar" }));
    expect((await waitForRequest(reloop, "POST", `/api/reply/${VID}`)).json).toMatchObject({
      cid: "c1",
      name: "Ana",
      text: "Ya lo corto",
    });
    expect(await screen.findByText("Ya lo corto")).toBeTruthy();

    const [commentRow] = within(screen.getByRole("list", { name: "Comentarios" })).getAllByRole("listitem");
    fireEvent.click(within(commentRow as HTMLElement).getByRole("button", { name: "Editar" }));
    const box = screen.getByRole("textbox", { name: "Comentario" }) as HTMLTextAreaElement;
    await vi.waitFor(() => expect(box.value).toBe("Muy largo"));
    typeInto(box, "Más corto");
    fireEvent.click(screen.getByRole("button", { name: /Guardar cambios en/ }));
    expect((await waitForRequest(reloop, "PATCH", `/api/comment/${VID}`)).json).toMatchObject({
      cid: "c1",
      text: "Más corto",
    });
    expect(await screen.findByText("Comentario actualizado")).toBeTruthy();
  });

  it("el dueño borra un comentario después de confirmarlo", async () => {
    localStorage.setItem("auth_token", "local");
    reloop = await startVideoReloop({ comments: [comment({ id: "c1", name: "Ana", t: 1, text: "Borrame" })] });
    mountVideo(reloop);

    fireEvent.click(within(await firstCommentRow()).getByRole("button", { name: "Borrar" }));
    const question = await screen.findByRole("alertdialog", { name: "¿Borrar este comentario?" });
    expect(lastRequest(reloop, "DELETE", "/api/comment/")).toBeUndefined();
    fireEvent.click(within(question).getByRole("button", { name: "Borrar" }));

    await waitForRequest(reloop, "DELETE", `/api/comment/${VID}?cid=c1`);
    expect(await screen.findByText("Todavía no hay comentarios.")).toBeTruthy();
  });

  it("si el dueño no confirma, el comentario queda", async () => {
    localStorage.setItem("auth_token", "local");
    reloop = await startVideoReloop({ comments: [comment({ id: "c1", name: "Ana", t: 1, text: "Quedate" })] });
    mountVideo(reloop);

    fireEvent.click(within(await firstCommentRow()).getByRole("button", { name: "Borrar" }));
    const question = await screen.findByRole("alertdialog", { name: "¿Borrar este comentario?" });
    fireEvent.click(within(question).getByRole("button", { name: "Cancelar" }));

    await vi.waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    // a DELETE would already be at the server by now
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(lastRequest(reloop, "DELETE", "/api/comment/")).toBeUndefined();
    expect(screen.getByText("Quedate")).toBeTruthy();
  });

  it("con los comentarios cerrados, quien no es el dueño lo lee y no puede comentar", async () => {
    reloop = await startVideoReloop({ settings: { com: false } });
    mountVideo(reloop);

    expect(await screen.findByText("Los comentarios están cerrados")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Comentar en/ })).toBeNull();
    expect(screen.queryByRole("navigation", { name: "Herramientas" })).toBeNull();
  });
});

const refusal = (field: string, length: number, max: number) =>
  `${field} tiene ${length} caracteres y se admiten hasta ${max}: acortá el texto`;

describe("el panel «Para Faro» (solo el dueño)", () => {
  beforeEach(() => {
    localStorage.setItem("auth_token", "local");
  });

  it("quien no es el dueño no lo ve, ni los ajustes ni el botón de borrar", async () => {
    localStorage.removeItem("auth_token");
    reloop = await startVideoReloop({ comments: [comment({ id: "c1", name: "Ana", t: 1, text: "Hola" })] });
    mountVideo(reloop);
    await firstCommentRow();

    expect(screen.queryByRole("region", { name: "Para Faro" })).toBeNull();
    expect(screen.queryByRole("tab", { name: "Ajustes" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Borrar" })).toBeNull();
  });

  it("cambia el estado del video desde su menú", async () => {
    reloop = await startVideoReloop({ status: "review" });
    mountVideo(reloop);
    const panel = await screen.findByRole("region", { name: "Para Faro" });

    await userEvent.click(within(panel).getByRole("button", { name: /Revisar/ }));
    await userEvent.click(await screen.findByRole("menuitemradio", { name: "Aprobado" }));

    expect((await waitForRequest(reloop, "PATCH", `/api/meta/${VID}`)).json).toEqual({ status: "approved" });
    expect(await within(panel).findByRole("button", { name: /Aprobado/ })).toBeTruthy();
  });

  it("si Reloop responde 409 porque Claude tiene el video, lo dice y el estado vuelve", async () => {
    reloop = await startVideoReloop(
      { status: "review" },
      {
        [`PATCH /api/meta/${VID}`]: {
          status: 409,
          body: { error: "Faro está corrigiendo este video: esperá a que termine para cambiarle el estado." },
        },
      },
    );
    mountVideo(reloop);
    const panel = await screen.findByRole("region", { name: "Para Faro" });

    await userEvent.click(within(panel).getByRole("button", { name: /Revisar/ }));
    await userEvent.click(await screen.findByRole("menuitemradio", { name: "Rechazado" }));

    expect(await screen.findByText(/Faro está corrigiendo este video: esperá a que termine/)).toBeTruthy();
    expect(await within(panel).findByRole("button", { name: /Revisar/ })).toBeTruthy();
  });

  it("mientras Claude tiene el video el estado queda bloqueado y dice por qué", async () => {
    reloop = await startVideoReloop(
      { status: "redo" },
      {
        "GET /api/watch": {
          status: 200,
          body: { enabled: true, listening: true, claude: "ready", videos: { [VID]: { state: "working" } } },
        },
      },
    );
    mountVideo(reloop);
    const panel = await screen.findByRole("region", { name: "Para Faro" });

    const statusButton = await within(panel).findByRole("button", { name: /Hacer de nuevo/ });
    await vi.waitFor(() => expect((statusButton as HTMLButtonElement).disabled).toBe(true));
    expect(within(panel).getByText(statusLockedText(1, 1))).toBeTruthy();
    expect(within(panel).getByRole("button", { name: VIDEO_ATTENTIVE_TEXTS.botonOcupado })).toHaveProperty(
      "disabled",
      true,
    );
    expect(within(panel).getByText(VIDEO_ATTENTIVE_TEXTS.working.titulo)).toBeTruthy();
    // the panel, the header and the page read the floating button's answer: one GET /api/watch for the whole tab
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(reloop.requests.filter((request) => request.path === "/api/watch")).toHaveLength(1);
  });

  it("con Faro escuchando, «Hacer de nuevo con Faro» se lo pide y avisa que comentar solo no alcanza", async () => {
    const listening = { enabled: true, listening: true, claude: "ready" };
    const asked = { ...listening, videos: { [VID]: { state: "requested" } } };
    let askedForIt = false; // like the server: after the request, GET /api/watch has the video «pedido»
    reloop = await startVideoReloop(
      { status: "review", comments: [comment({ id: "c1", name: "Ana", t: 1, text: "Pendiente" })] },
      {
        "GET /api/watch": () => ({ status: 200, body: askedForIt ? asked : listening }),
        "POST /api/watch/request": () => {
          askedForIt = true;
          return { status: 200, body: asked };
        },
      },
    );
    mountVideo(reloop);
    const panel = await screen.findByRole("region", { name: "Para Faro" });

    expect(await within(panel).findByText(VIDEO_ATTENTIVE_TEXTS.comentarNoAlcanza)).toBeTruthy();
    fireEvent.click(await within(panel).findByRole("button", { name: `✦ ${VIDEO_ATTENTIVE_TEXTS.boton}` }));

    expect((await waitForRequest(reloop, "POST", "/api/watch/request")).json).toEqual({ vid: VID });
    expect(await within(panel).findByText(VIDEO_ATTENTIVE_TEXTS.requested.titulo)).toBeTruthy();
    expect(within(panel).getByRole("button", { name: /Copiar pedido/ })).toBeTruthy();
  });

  it("con Faro apagado, prenderlo va antes que copiar y ninguno compite con «Comentar»", async () => {
    const attentive = { enabled: false, listening: false, claude: "ready" };
    reloop = await startVideoReloop(
      { comments: [comment({ id: "c1", name: "Ana", t: 1, text: "Pendiente" })] },
      { "GET /api/watch": { status: 200, body: attentive } },
    );
    mountVideo(reloop);
    const panel = await screen.findByRole("region", { name: "Para Faro" });

    const turnOn = await within(panel).findByRole("button", { name: "Prender Faro" });
    const copy = within(panel).getByRole("button", { name: /Copiar pedido/ });
    expect(turnOn.compareDocumentPosition(copy) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect([turnOn.dataset.variant, copy.dataset.variant]).toEqual(["secondary", "outline"]);
  });

  it("sin Faro, «Copiar pedido» trae los pendientes", async () => {
    reloop = await startVideoReloop({ comments: [comment({ id: "c1", name: "Ana", t: 1, text: "Pendiente" })] });
    mountVideo(reloop);
    const panel = await screen.findByRole("region", { name: "Para Faro" });

    const copy = await within(panel).findByRole("button", { name: /Copiar pedido/ });
    expect(copy.textContent).toContain("1 pendiente");
    expect(within(panel).queryByRole("button", { name: `✦ ${VIDEO_ATTENTIVE_TEXTS.boton}` })).toBeNull();
  });

  it("la skill elegida se ve elegida también después de que llega la lista de skills de la persona", async () => {
    (window as { RELOOP_LOCAL?: number }).RELOOP_LOCAL = 1; // the skills list only exists on the computer
    reloop = await startVideoReloop(
      { skill: "mia" },
      {
        "GET /api/skills": {
          status: 200,
          body: {
            skills: [
              { v: "reel", n: "Reel" },
              { v: "mia", n: "Mi skill" },
            ],
          },
        },
      },
    );
    mountVideo(reloop);
    const panel = await screen.findByRole("region", { name: "Para Faro" });

    await within(panel).findByRole("option", { name: "Mi skill" });
    await vi.waitFor(() => expect((within(panel).getByRole("combobox") as HTMLSelectElement).value).toBe("mia"));
    delete (window as { RELOOP_LOCAL?: number }).RELOOP_LOCAL;
  });

  it("los ajustes guardan qué pueden hacer los demás", async () => {
    reloop = await startVideoReloop();
    mountVideo(reloop);

    await userEvent.click(await screen.findByRole("tab", { name: "Ajustes" }));
    fireEvent.click(await screen.findByRole("switch", { name: "Permitir comentarios" }));

    expect((await waitForRequest(reloop, "PATCH", `/api/meta/${VID}`)).json).toEqual({ settings: { com: false } });
    expect(await screen.findByText("Comentarios cerrados para los demás")).toBeTruthy();
  });

  it("el título se edita en el lugar y se guarda al salir", async () => {
    reloop = await startVideoReloop();
    mountVideo(reloop);
    const title = await screen.findByRole("heading", { level: 1, name: "Reel de prueba" });

    title.textContent = "Reel final";
    fireEvent.blur(title);

    expect((await waitForRequest(reloop, "PATCH", `/api/meta/${VID}`)).json).toEqual({ title: "Reel final" });
    expect(await screen.findByText("Título guardado")).toBeTruthy();
  });

  describe("un texto que se pasa del límite", () => {
    it("el título queda como se escribió, con el motivo, y al acortarlo se guarda", async () => {
      let title = "Reel de prueba";
      reloop = await startVideoReloop(
        {},
        {
          [`PATCH /api/meta/${VID}`]: (request: FakeRequest) => {
            const sent = (request.json as { title: string }).title;
            if (sent.length > 200) return { status: 400, body: { error: refusal("El título", sent.length, 200) } };
            title = sent;
            return { status: 200, body: { vid: VID, title, type: "video/mp4", fps: 25, comments: [] } };
          },
        },
      );
      mountVideo(reloop);
      const heading = await screen.findByRole("heading", { level: 1, name: "Reel de prueba" });

      heading.textContent = "t".repeat(230);
      fireEvent.blur(heading);
      expect(await screen.findByText(/El título tiene 230 caracteres/)).toBeTruthy();
      expect(
        heading.textContent,
        "ERROR: el título rechazado se perdió. POR QUÉ: hay que escribirlo de nuevo. CÓMO: EditableTitle deja lo escrito.",
      ).toHaveLength(230);

      heading.textContent = "t".repeat(190);
      fireEvent.blur(heading);
      await vi.waitFor(() => expect(title).toHaveLength(190));
    });

    it("el comentario y la respuesta quedan en su caja, con el motivo", async () => {
      reloop = await startVideoReloop(
        { comments: [comment({ id: "c1", name: "Ana", t: 1, text: "Cortalo" })] },
        {
          [`POST /api/comment/${VID}`]: { status: 400, body: { error: refusal("El comentario", 4100, 4000) } },
          [`POST /api/reply/${VID}`]: { status: 400, body: { error: refusal("La respuesta", 2100, 2000) } },
        },
      );
      localStorage.setItem("reviewer_name", "Guido");
      mountVideo(reloop);
      const row = await firstCommentRow();
      const box = screen.getByRole("textbox", { name: "Comentario" }) as HTMLTextAreaElement;
      const name = screen.queryByPlaceholderText("Tu nombre");
      if (name) typeInto(name, "Guido");
      typeInto(box, "c".repeat(4100));
      fireEvent.click(screen.getByRole("button", { name: /Comentar en/ }));
      expect(await screen.findByText(/El comentario tiene 4100 caracteres/)).toBeTruthy();
      expect(box.value).toHaveLength(4100);

      fireEvent.click(within(row).getByRole("button", { name: "Responder" }));
      const reply = (await within(row).findByPlaceholderText("Tu respuesta…")) as HTMLInputElement;
      typeInto(reply, "r".repeat(2100));
      fireEvent.click(within(row).getByRole("button", { name: "Enviar" }));
      expect(await screen.findByText(/La respuesta tiene 2100 caracteres/)).toBeTruthy();
      expect(reply.value).toHaveLength(2100);
    });

    it("el texto sobre el video se vuelve a pedir, entero, hasta que entra", async () => {
      const asked: unknown[][] = [];
      const answers = ["m".repeat(230), "Corto"];
      vi.stubGlobal("prompt", (...question: unknown[]) => {
        asked.push(question);
        return answers.shift() ?? null;
      });
      reloop = await startVideoReloop();
      mountVideo(reloop);
      fireEvent.click(await screen.findByRole("button", { name: /Texto/ }));
      fireEvent.pointerDown(document.querySelector("svg.touch-none")!, { clientX: 5, clientY: 5 });
      expect(asked).toEqual([
        ["Texto:"],
        [`${refusal("El texto escrito sobre la imagen", 230, 200)}.`, "m".repeat(230)],
      ]);
      vi.unstubAllGlobals();
    });
  });

  it("Anterior y Siguiente recorren la lista que se abrió desde la biblioteca", async () => {
    sessionStorage.setItem("folder_sequence", JSON.stringify(["aaaaaaaaaa", VID, "cccccccccc"]));
    reloop = await startVideoReloop();
    const router = mountVideo(reloop);
    const navigation = await screen.findByRole("navigation", { name: "Otros videos de la carpeta" });

    expect(navigation.textContent).toContain("2 de 3");
    fireEvent.click(within(navigation).getByRole("button", { name: /Siguiente/ }));

    await vi.waitFor(() => expect(router.state.location.pathname).toBe("/v/cccccccccc"));
  });

  it("con un comentario sin enviar, pasar al siguiente pregunta antes", async () => {
    sessionStorage.setItem("folder_sequence", JSON.stringify(["aaaaaaaaaa", VID, "cccccccccc"]));
    reloop = await startVideoReloop();
    const router = mountVideo(reloop);
    const navigation = await screen.findByRole("navigation", { name: "Otros videos de la carpeta" });
    typeInto(screen.getByRole("textbox", { name: "Comentario" }), "Todavía no lo mandé");

    fireEvent.click(within(navigation).getByRole("button", { name: /Siguiente/ }));
    const question = await screen.findByRole("alertdialog", {
      name: "Tenés un comentario sin enviar. ¿Pasar al siguiente igual?",
    });
    fireEvent.click(within(question).getByRole("button", { name: "Cancelar" }));
    await vi.waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(router.state.location.pathname).toBe(`/v/${VID}`);

    fireEvent.click(within(navigation).getByRole("button", { name: /Siguiente/ }));
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Pasar al siguiente" }));
    await vi.waitFor(() => expect(router.state.location.pathname).toBe("/v/cccccccccc"));
  });

  it("la primera visita no tapa la página con consejos: ni al abrir ni al tocar el comentario", async () => {
    localStorage.setItem("auth_token", "local");
    reloop = await startVideoReloop();
    mountVideo(reloop);
    fireEvent.focus(await screen.findByRole("textbox", { name: "Comentario" }));
    await new Promise((resolve) => setTimeout(resolve, 1100)); // the first tip waited 900 ms
    expect(
      screen.queryByRole("dialog"),
      "ERROR: Un consejo tapa la página del video. POR QUÉ: explica controles que ya tienen su texto y frena el primer comentario. CÓMO: ponelo en el nombre o el tooltip del control.",
    ).toBeNull();
  });
});

describe("la transcripción", () => {
  it("muestra las frases y, si está oculta, quien no es el dueño no tiene la pestaña", async () => {
    const tx = { status: "done" as const, segments: [{ s: 0, e: 2, t: "Hola. Chau." }] };
    reloop = await startVideoReloop({ tx });
    mountVideo(reloop);

    await userEvent.click(await screen.findByRole("tab", { name: /Transcripción/ }));
    expect(await screen.findByRole("button", { name: /Hola\./ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Chau\./ })).toBeTruthy();
    cleanup();
    await reloop.stop();

    reloop = await startVideoReloop({ tx, settings: { tx: false } });
    mountVideo(reloop);
    await screen.findByRole("tab", { name: /Comentarios/ });
    expect(screen.queryByRole("tab", { name: /Transcripción/ })).toBeNull();
  });
});

describe("una transcripción que falló en la compu", () => {
  it("no nombra un botón que en la compu no está", async () => {
    localStorage.setItem("auth_token", "local");
    (window as { RELOOP_LOCAL?: number }).RELOOP_LOCAL = 1;
    reloop = await startVideoReloop({ tx: { status: "error" } });
    mountVideo(reloop);
    await userEvent.click(await screen.findByRole("tab", { name: /Transcripción/ }));
    const note = await screen.findByText(/No se pudo transcribir/);
    delete (window as { RELOOP_LOCAL?: number }).RELOOP_LOCAL;
    expect(screen.queryByRole("button", { name: "Transcribir" })).toBeNull();
    expect(
      note.textContent,
      "ERROR: El aviso manda a tocar «Transcribir». POR QUÉ: en la compu ese botón no aparece. CÓMO: sacá del aviso de transcript-pane.tsx lo que no se puede hacer ahí.",
    ).not.toContain("«Transcribir»");
  });
});

describe("el teclado", () => {
  it("? abre la ayuda y Esc la cierra; R toma el rectángulo y Esc lo suelta; Q marca la entrada", async () => {
    reloop = await startVideoReloop();
    mountVideo(reloop);
    await screen.findByRole("heading", { level: 1 });

    fireEvent.keyDown(document.body, { key: "?" });
    expect(await screen.findByRole("dialog", { name: "Más rápido con el teclado" })).toBeTruthy();
    fireEvent.keyDown(document.body, { key: "Escape" });
    await vi.waitFor(() => expect(screen.queryByRole("dialog", { name: "Más rápido con el teclado" })).toBeNull());

    fireEvent.keyDown(document.body, { key: "r" });
    const rectangle = screen.getByRole("button", { name: "Rectángulo (R)" });
    await vi.waitFor(() => expect(rectangle.getAttribute("aria-pressed")).toBe("true"));
    fireEvent.keyDown(document.body, { key: "Escape" });
    await vi.waitFor(() => expect(rectangle.getAttribute("aria-pressed")).toBe("false"));

    fireEvent.keyDown(document.body, { key: "q" });
    expect(await screen.findByText("desde 00:00:00:00")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Entrada (Q)" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("los atajos no se disparan mientras se escribe un comentario", async () => {
    reloop = await startVideoReloop();
    mountVideo(reloop);
    const box = await screen.findByRole("textbox", { name: "Comentario" });

    fireEvent.keyDown(box, { key: "r" });

    expect(screen.getByRole("button", { name: "Rectángulo (R)" }).getAttribute("aria-pressed")).toBe("false");
  });
});

describe("dictar", () => {
  it("⌃ Control abre el micrófono: lo que el navegador escribe en vivo va al comentario y no se manda a Reloop", async () => {
    const microphone = installFakeMicrophone();
    try {
      reloop = await startVideoReloop();
      mountVideo(reloop);
      await screen.findByRole("heading", { level: 1, name: "Reel de prueba" });

      fireEvent.keyDown(document, { key: "Control" });
      fireEvent.keyUp(document, { key: "Control" });
      expect(await screen.findByText("● Escuchando… tocá ⌃ Control para terminar")).toBeTruthy();
      act(() => microphone.recognitions[0]!.hear("Subí la música"));
      fireEvent.click(screen.getByRole("button", { name: "Dictar" }));

      const box = screen.getByRole("textbox", { name: "Comentario" }) as HTMLTextAreaElement;
      await vi.waitFor(() => expect(box.value).toBe("Subí la música"));
      await vi.waitFor(() => expect(screen.queryByText(/Escuchando/)).toBeNull());
      expect(reloop.requests.some((request) => request.path === "/api/dictate")).toBe(false);
    } finally {
      microphone.uninstall();
    }
  });

  it("sin texto en vivo, Reloop transcribe la grabación; si falla, lo dice", async () => {
    const microphone = installFakeMicrophone({ liveRecognition: false });
    try {
      reloop = await startVideoReloop(
        {},
        { "POST /api/dictate": { status: 500, body: { error: "Whisper no respondió" } } },
      );
      mountVideo(reloop);
      await screen.findByRole("heading", { level: 1, name: "Reel de prueba" });
      const mic = screen.getByRole("button", { name: "Dictar" });

      fireEvent.click(mic);
      await vi.waitFor(() => expect(mic.getAttribute("aria-pressed")).toBe("true"));
      fireEvent.click(mic);

      const failure = await screen.findByText("No se pudo transcribir lo que dictaste. Probá de nuevo o escribilo.");
      const misplaced =
        "ERROR: el aviso de dictado tapa el editor o no se puede descartar. POR QUÉ: impide seguir escribiendo. " +
        "CÓMO: revisá la posición y el cierre de los avisos de dictado en ui/toaster.tsx.";
      const placement = failure.closest("[data-y-position]");
      expect(placement?.getAttribute("data-y-position"), `${misplaced}`).toBe("top");
      expect(placement?.getAttribute("data-x-position"), `${misplaced}`).toBe("right");
      fireEvent.click(within(failure.closest("li")!).getByRole("button", { name: "Cerrar aviso" }));
      await vi.waitFor(() => expect(failure.isConnected, `${misplaced}`).toBe(false));
      expect((await waitForRequest(reloop, "POST", "/api/dictate")).contentType).toContain("audio/webm");
    } finally {
      microphone.uninstall();
    }
  });
});

describe("la barra lateral (solo el dueño)", () => {
  it("el ☰ abre la barra lateral de Reloop con la carpeta del video marcada, y un link va con el router", async () => {
    localStorage.setItem("auth_token", "local");
    reloop = await startVideoReloop(
      { folder: "reels" },
      {
        "GET /api/folders": { status: 200, body: [{ id: "reels", name: "Reels" }] },
        "GET /api/videos": { status: 200, body: [{ vid: VID, created: "2026-11-28T10:00:00Z", folder: "reels" }] },
        "GET /api/storage": { status: 200, body: { bytes: 0, limit: 0 } },
      },
    );
    const router = mountVideo(reloop);
    await screen.findByRole("heading", { level: 1, name: "Reel de prueba" });
    const toggle = screen.getByRole("button", { name: "Abrir el menú" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");

    fireEvent.click(toggle);
    await vi.waitFor(() => expect(toggle.getAttribute("aria-expanded")).toBe("true"));
    const nav = screen.getByRole("navigation", { name: "Reloop" });
    const folder = await within(nav).findByRole("link", { name: /Reels/ });
    expect(folder.getAttribute("aria-current")).toBe("page");
    expect(
      within(nav)
        .getByRole("link", { name: /Guiones/ })
        .getAttribute("href"),
    ).toBe("/preproduction#/all");

    // while it is open the page's keys do nothing («?» would open the keyboard help)
    fireEvent.keyDown(document, { key: "?" });
    expect(screen.queryByText("Más rápido con el teclado")).toBeNull();
    fireEvent.keyDown(document, { key: "Escape" });
    await vi.waitFor(() => expect(toggle.getAttribute("aria-expanded")).toBe("false"));

    fireEvent.click(toggle);
    fireEvent.click(
      await within(screen.getByRole("navigation", { name: "Reloop" })).findByRole("link", { name: /Reels/ }),
    );
    await vi.waitFor(() => expect(router.state.location.search).toEqual({ carpeta: "reels" }));
    expect(
      router.state.location.pathname,
      "ERROR: Al salir del video no se abrió la biblioteca. POR QUÉ: La persona debe poder seguir revisando otras piezas. CÓMO: Revisá el destino de salida en video-page.tsx.",
    ).toBe("/biblioteca");
    expect(await screen.findByRole("heading", { level: 1, name: "Reels" })).toBeTruthy();
  });

  it("quien no es el dueño no tiene ☰ ni barra lateral", async () => {
    reloop = await startVideoReloop();
    mountVideo(reloop);
    await screen.findByRole("heading", { level: 1, name: "Reel de prueba" });
    expect(screen.queryByRole("button", { name: "Abrir el menú" })).toBeNull();
    expect(screen.queryByRole("navigation", { name: "Reloop" })).toBeNull();
  });
});

describe("las pausas (solo el dueño, si el video se subió con sus pausas)", () => {
  beforeEach(() => {
    localStorage.setItem("auth_token", "local");
  });

  it("sin pausas no hay pestaña", async () => {
    reloop = await startVideoReloop();
    mountVideo(reloop);
    await screen.findByRole("tab", { name: /Comentarios/ });
    expect(screen.queryByRole("tab", { name: /Pausas/ })).toBeNull();
    // no pauses in the meta: it does not even ask (no 404 in the console for every video)
    expect(lastRequest(reloop, "GET", "/api/pauses")).toBeUndefined();
  });

  it("muestra arriba las que esperan a la persona, con su clase, duración, quién decidió y por qué", async () => {
    reloop = await startVideoReloop(
      { hasPauses: true },
      { [`GET /api/pauses/${VID}`]: { status: 200, body: videoPauses() } },
    );
    mountVideo(reloop);
    const tab = await screen.findByRole("tab", { name: /Pausas/ });
    expect(tab.textContent).toContain("2");
    await userEvent.click(tab);

    const toDecide = await screen.findByRole("region", { name: "Para decidir" });
    const rows = within(toDecide).getAllByRole("listitem");
    expect(rows.map((row) => row.getAttribute("data-pause"))).toEqual(["pclaude0001", "plow0000001"]);
    expect(rows[0]?.textContent).toContain("acción");
    expect(rows[0]?.textContent).toContain("0,33 s → quedó en 1,20 s");
    expect(rows[0]?.textContent).toContain("Decidió Claude: Respetar");
    expect(rows[0]?.textContent).toContain("¿ceba el mate o piensa?");
    expect(within(rows[0]!).getByRole("button", { name: "Escuchar la pausa en 0:05" })).toBeTruthy();
    expect(rows[1]?.textContent).toContain("no está segura: el movimiento queda cerca del umbral");
    expect(rows[1]?.textContent).toContain("No se puede escuchar: esta pausa no quedó en este reel");
    expect(screen.getByText("Resueltas (1)")).toBeTruthy();
  });

  it("marcar una pausa la guarda con el autor de la persona y la deja en su lugar, marcada", async () => {
    let pauses = videoPauses();
    reloop = await startVideoReloop(
      { hasPauses: true },
      {
        [`GET /api/pauses/${VID}`]: () => ({ status: 200, body: pauses }),
        [`POST /api/pauses/${VID}/mark`]: (request: FakeRequest) => {
          const sent = request.json as { id: string; decision: string };
          pauses = videoPauses([
            { id: sent.id, decision: sent.decision, author: "guido", at: "2026-12-03T12:30:00Z", needs_review: false },
          ]);
          return { status: 200, body: pauses };
        },
      },
    );
    mountVideo(reloop);
    await userEvent.click(await screen.findByRole("tab", { name: /Pausas/ }));
    const row = (await screen.findAllByRole("listitem")).find(
      (item) => item.getAttribute("data-pause") === "pclaude0001",
    )!;

    await userEvent.click(within(row).getByRole("button", { name: "Achicar" }));

    expect((await waitForRequest(reloop, "POST", `/api/pauses/${VID}/mark`)).json).toEqual({
      id: "pclaude0001",
      decision: "shorten",
    });
    await vi.waitFor(() => expect(screen.getByText(/1 espera tu decisión/)).toBeTruthy());
    expect(
      within(screen.getByRole("region", { name: "Para decidir" }))
        .getAllByRole("listitem")
        .map((item) => item.getAttribute("data-pause")),
    ).toEqual(["pclaude0001", "plow0000001"]);
    const markedRow = document.querySelector<HTMLElement>('[data-pause="pclaude0001"]')!;
    expect(markedRow.textContent).toContain("Decidió Guido: Achicar");
    expect(within(markedRow).getByRole("button", { name: "Achicar" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("tab", { name: /Pausas/ }).textContent).toBe("Pausas1");
  });

  it("si Reloop no guarda la marca, lo dice y la pausa vuelve a esperar", async () => {
    reloop = await startVideoReloop(
      { hasPauses: true },
      {
        [`GET /api/pauses/${VID}`]: { status: 200, body: videoPauses() },
        [`POST /api/pauses/${VID}/mark`]: {
          status: 404,
          body: { error: "Este video no tiene la pausa «pclaude0001»" },
        },
      },
    );
    mountVideo(reloop);
    await userEvent.click(await screen.findByRole("tab", { name: /Pausas/ }));
    const row = (await screen.findAllByRole("listitem")).find(
      (item) => item.getAttribute("data-pause") === "pclaude0001",
    )!;

    await userEvent.click(within(row).getByRole("button", { name: "Respetar" }));

    expect(await screen.findByText(/No se guardó la marca de la pausa\. Este video no tiene la pausa/)).toBeTruthy();
    await vi.waitFor(() =>
      expect(
        within(screen.getByRole("region", { name: "Para decidir" }))
          .getAllByRole("listitem")
          .map((item) => item.getAttribute("data-pause")),
      ).toEqual(["pclaude0001", "plow0000001"]),
    );
  });
});

it("opens saved outcomes on demand and compares matching variants", async () => {
  localStorage.setItem("auth_token", "local");
  const values = { shares: 0, averageSeconds: 7.5, retentionBySecond: [100, null, 20, 12.5] };
  const saved = { values, revision: 1, savedAt: "2026-12-11T08:00:00Z" };
  reloop = await startVideoReloop(
    {},
    {
      "GET /api/production/jobs": { status: 200, body: { jobs: [] } },
      [`GET /api/outcomes/${VID}`]: {
        status: 200,
        body: {
          history: [saved],
          comparable: [
            {
              ...saved,
              vid: "abcdef0124",
              title: "Segunda versión",
              values: { views: 320, shares: 14, campaign: "Verano", retentionBySecond: [80, 60, 61] },
            },
          ],
        },
      },
    },
  );
  mountVideo(reloop);
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "Más opciones" }));
  expect(
    await screen.findByRole("menuitem", { name: "Lo relacionado" }),
    "ERROR: El video no ofrece lo relacionado. POR QUÉ: Proyectos ya no está en el menú. CÓMO: Revisá el menú de video-header.tsx.",
  ).toBeTruthy();
  await user.keyboard("{Escape}");
  await user.click(await screen.findByRole("button", { name: "Resultados" }));
  const panel = await screen.findByRole("dialog", { name: "Resultados" });
  expect(
    panel.getAttribute("data-slot"),
    "ERROR: se perdió el diálogo. POR QUÉ: la compu usa un panel centrado. CÓMO: revisá outcome-dialog.tsx.",
  ).toBe("dialog-content");
  const dialog = within(panel);
  await dialog.findByText("14");
  expect(
    within(dialog.getAllByRole("table")[0]!)
      .getAllByRole("rowheader")
      .map((cell) => cell.textContent),
    "ERROR: la tabla muestra números que nadie midió. POR QUÉ: las filas vacías tapan los que sí hay. CÓMO: revisá Measurements en outcome-view.tsx.",
  ).toEqual([
    "Hora de publicación (hora de la cuenta)",
    "Primera imagen del video",
    "Audiencia",
    "Campaña",
    "Alcance y atención",
    "Reproducciones",
    "Tiempo medio (s)",
    "Interacción",
    "Compartidos",
  ]);
  expect(dialog.getByRole("img", { name: /Retención por segundo/ })).toBeTruthy();
  expect(dialog.getByText(/Del segundo 3 al 4 bajó 7,5 puntos porcentuales/)).toBeTruthy();
  expect(dialog.getByText(/Del segundo 1 al 2 bajó 20 puntos porcentuales/)).toBeTruthy();
  expect(
    dialog.getByRole("button", { name: "Corregir la última" }).querySelector('svg[aria-hidden="true"]'),
    "ERROR: acción sin ícono. POR QUÉ: editar debe reconocerse de un vistazo. CÓMO: revisá outcome-dialog.tsx.",
  ).toBeTruthy();
  expect(dialog.getByText("14")).toBeTruthy();
  expect(dialog.getByText("0")).toBeTruthy();
});
