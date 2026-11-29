/**
 * The video page (`/v/$id`) mounted for real in jsdom against a fake Felia that answers like `_worker.js`: what it
 * shows from the video's meta, commenting, replying, resolving and editing, the owner's «Para Claude» panel (status,
 * Claude atento, the status locked while Claude has the video), the settings, the transcript, the keyboard and moving to
 * another video. jsdom has no media playback: these tests do not play the video.
 */
import { cleanup, fireEvent, render, screen, within } from "@solidjs/testing-library";
import { createMemoryHistory } from "@tanstack/solid-router";
import { flush } from "solid-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApiClient } from "../../web/src/app/api/api-client.ts";
import { FeliaApp } from "../../web/src/app/felia-app.tsx";
import { createAppRouter } from "../../web/src/app/router.tsx";
import type { VideoComment, VideoMeta } from "../../web/src/app/routes/video/model/video-meta.ts";
import { VIDEO_ATTENTIVE_TEXTS, statusLockedText } from "../../web/src/comun/attentive-status.ts";
import { startFakeFelia, type FakeFelia, type FakeRequest } from "./fake-felia.ts";
import { installFakeMicrophone } from "./fake-microphone.ts";

const VID = "abcdef0123";
const SEEN_TIPS = ["felia_tip_tools", "felia_tip_claude", "felia_tip_dictado"];

const comment = (fields: Partial<VideoComment> & Pick<VideoComment, "id" | "name" | "t">): VideoComment => ({
  text: "",
  color: "#8B5CF6",
  replies: [],
  resolved: false,
  ...fields,
});

/** A Felia with one video whose meta changes with each call, like the real one. */
async function startVideoFelia(initial: Partial<VideoMeta> = {}, extra: Record<string, unknown> = {}) {
  let meta: VideoMeta = { vid: VID, title: "Reel de prueba", type: "video/mp4", fps: 25, comments: [], ...initial };
  const answerMeta = () => ({ status: 200, body: meta });
  const felia = await startFakeFelia({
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
      if ("ajustes" in change) meta = { ...meta, ajustes: { ...meta.ajustes, ...(change.ajustes as object) } };
      if ("title" in change) meta = { ...meta, title: String(change.title) };
      if ("status" in change) meta = { ...meta, status: (change.status ?? null) as NonNullable<VideoMeta["status"]> };
      return answerMeta();
    },
    "GET /api/atento": { status: 200, body: { prendido: false } },
    "GET /api/skills": { status: 200, body: { skills: [{ v: "reel", n: "Reel" }] } },
    "GET /api/folders": { status: 200, body: [] },
    "GET /api/videos": { status: 200, body: [] },
    "POST /api/atento/revelar": { status: 200, body: {} },
    ...(extra as Record<string, never>),
  });
  return felia;
}

function mountVideo(felia: FakeFelia, path = `/v/${VID}`) {
  const router = createAppRouter({ history: createMemoryHistory({ initialEntries: [path] }) });
  render(() => <FeliaApp router={router} api={createApiClient({ baseUrl: felia.baseUrl })} />);
  return router;
}

const lastRequest = (felia: FakeFelia, method: string, pathStart: string) =>
  felia.requests.filter((request) => request.method === method && request.path.startsWith(pathStart)).at(-1);

async function waitForRequest(felia: FakeFelia, method: string, pathStart: string): Promise<FakeRequest> {
  await vi.waitFor(() => expect(lastRequest(felia, method, pathStart)).toBeTruthy());
  return lastRequest(felia, method, pathStart) as FakeRequest;
}

/**
 * Types like the person does: in a browser the input and the next click are separate tasks, so Solid commits the
 * typed value in between; here both run in the same tick, so it commits it with `flush()`.
 */
function typeInto(field: HTMLElement, value: string): void {
  fireEvent.input(field, { target: { value } });
  flush();
}

let felia: FakeFelia;

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  for (const tip of SEEN_TIPS) localStorage.setItem(tip, "1");
});

afterEach(async () => {
  cleanup();
  await felia?.stop();
});

describe("lo que muestra", () => {
  it("el título, el video y los comentarios como filas de una lista, por tiempo", async () => {
    felia = await startVideoFelia({
      comments: [
        comment({ id: "c2", name: "Ana", t: 8, text: "Después" }),
        comment({ id: "c1", name: "Beto", t: 2, out: 4, text: "Antes", verdict: "mal" }),
      ],
    });
    mountVideo(felia);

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

  it("sin comentarios dice cómo empezar", async () => {
    felia = await startVideoFelia();
    mountVideo(felia);

    expect(await screen.findByText("Todavía no hay comentarios. Pausá, dibujá sobre el video y escribí.")).toBeTruthy();
  });

  it("si Felia no tiene el video lo dice, con lo que respondió", async () => {
    felia = await startVideoFelia({}, { [`GET /api/meta/${VID}`]: { status: 404, body: { error: "no existe" } } });
    mountVideo(felia);

    const notice = await screen.findByRole("alert");
    expect(notice.textContent).toContain("No se pudo cargar el video.");
    expect(notice.textContent).toContain("Felia respondió: no existe (error 404).");
  });

  it("la leyenda de personas aparece solo con dos o más", async () => {
    felia = await startVideoFelia({ comments: [comment({ id: "c1", name: "Ana", t: 1, text: "Uno" })] });
    mountVideo(felia);
    await screen.findByRole("list", { name: "Comentarios" });
    expect(screen.queryByRole("group", { name: "Personas" })).toBeNull();
    cleanup();
    await felia.stop();

    felia = await startVideoFelia({
      comments: [comment({ id: "c1", name: "Ana", t: 1 }), comment({ id: "c2", name: "Beto", t: 2 })],
    });
    mountVideo(felia);
    const legend = await screen.findByRole("group", { name: "Personas" });
    expect(within(legend).getByRole("button", { name: /Ana/ })).toBeTruthy();
  });
});

describe("comentar", () => {
  it("manda el comentario con el nombre y el momento, y lo muestra", async () => {
    felia = await startVideoFelia();
    mountVideo(felia);
    typeInto(await screen.findByPlaceholderText("Tu nombre"), "Ana");
    typeInto(screen.getByPlaceholderText(/Escribí o dictá/), "Subí la música");
    fireEvent.click(screen.getByRole("button", { name: /Comentar en 00:00:00:00/ }));

    const request = await waitForRequest(felia, "POST", `/api/comment/${VID}`);
    expect(request.json).toMatchObject({ name: "Ana", text: "Subí la música", t: 0, out: null, draw: [], pin: null });
    expect(await screen.findByText("Subí la música")).toBeTruthy();
    expect(await screen.findByText("Comentario guardado")).toBeTruthy();
    expect(localStorage.getItem("felia_name")).toBe("Ana");
  });

  it("sin nombre avisa y no manda nada", async () => {
    felia = await startVideoFelia();
    mountVideo(felia);
    typeInto(await screen.findByPlaceholderText(/Escribí o dictá/), "Hola");
    fireEvent.click(screen.getByRole("button", { name: /Comentar en/ }));

    expect(await screen.findByText("Poné tu nombre")).toBeTruthy();
    expect(lastRequest(felia, "POST", "/api/comment/")).toBeUndefined();
  });

  it("resolver, responder y editar llegan a Felia y se ven", async () => {
    felia = await startVideoFelia({ comments: [comment({ id: "c1", name: "Ana", t: 1, text: "Muy largo" })] });
    localStorage.setItem("felia_name", "Ana");
    mountVideo(felia);
    const row = await screen.findByRole("listitem");

    fireEvent.click(within(row).getByRole("checkbox", { name: "Resuelto" }));
    expect((await waitForRequest(felia, "POST", `/api/resolve/${VID}`)).json).toMatchObject({
      cid: "c1",
      resolved: true,
    });

    fireEvent.click(within(row).getByRole("button", { name: "Responder" }));
    typeInto(await within(row).findByPlaceholderText("Tu respuesta…"), "Ya lo corto");
    fireEvent.click(within(row).getByRole("button", { name: "Enviar" }));
    expect((await waitForRequest(felia, "POST", `/api/reply/${VID}`)).json).toMatchObject({
      cid: "c1",
      name: "Ana",
      text: "Ya lo corto",
    });
    expect(await screen.findByText("Ya lo corto")).toBeTruthy();

    const [commentRow] = within(screen.getByRole("list", { name: "Comentarios" })).getAllByRole("listitem");
    fireEvent.click(within(commentRow as HTMLElement).getByRole("button", { name: "Editar" }));
    const box = screen.getByPlaceholderText(/Escribí o dictá/) as HTMLTextAreaElement;
    await vi.waitFor(() => expect(box.value).toBe("Muy largo"));
    typeInto(box, "Más corto");
    fireEvent.click(screen.getByRole("button", { name: /Guardar cambios en/ }));
    expect((await waitForRequest(felia, "PATCH", `/api/comment/${VID}`)).json).toMatchObject({
      cid: "c1",
      text: "Más corto",
    });
    expect(await screen.findByText("Comentario actualizado")).toBeTruthy();
  });

  it("el dueño borra un comentario después de confirmarlo", async () => {
    // jsdom has no window.confirm (it only warns «not implemented»): the narrowest stand-in is the person saying yes
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(true);
    localStorage.setItem("felia_token", "local");
    felia = await startVideoFelia({ comments: [comment({ id: "c1", name: "Ana", t: 1, text: "Borrame" })] });
    mountVideo(felia);

    fireEvent.click(within(await screen.findByRole("listitem")).getByRole("button", { name: "Borrar" }));

    await waitForRequest(felia, "DELETE", `/api/comment/${VID}?cid=c1`);
    expect(confirmSpy).toHaveBeenCalledWith("¿Borrar este comentario?");
    expect(await screen.findByText("Todavía no hay comentarios. Pausá, dibujá sobre el video y escribí.")).toBeTruthy();
    confirmSpy.mockRestore();
  });

  it("con los comentarios cerrados, quien no es el dueño lo lee y no puede comentar", async () => {
    felia = await startVideoFelia({ ajustes: { com: false } });
    mountVideo(felia);

    expect(await screen.findByText("Los comentarios están cerrados")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Comentar en/ })).toBeNull();
    expect(screen.queryByRole("navigation", { name: "Herramientas" })).toBeNull();
  });
});

describe("el panel «Para Claude» (solo el dueño)", () => {
  beforeEach(() => {
    localStorage.setItem("felia_token", "local");
  });

  it("quien no es el dueño no lo ve, ni los ajustes ni el botón de borrar", async () => {
    localStorage.removeItem("felia_token");
    felia = await startVideoFelia({ comments: [comment({ id: "c1", name: "Ana", t: 1, text: "Hola" })] });
    mountVideo(felia);
    await screen.findByRole("listitem");

    expect(screen.queryByRole("region", { name: "Para Claude" })).toBeNull();
    expect(screen.queryByRole("tab", { name: "Ajustes" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Borrar" })).toBeNull();
  });

  it("cambia el estado del video desde su menú", async () => {
    felia = await startVideoFelia({ status: "revisar" });
    mountVideo(felia);
    const panel = await screen.findByRole("region", { name: "Para Claude" });

    fireEvent.click(within(panel).getByRole("button", { name: /Revisar/ }));
    fireEvent.click(await within(panel).findByRole("option", { name: "Aprobado" }));

    expect((await waitForRequest(felia, "PATCH", `/api/meta/${VID}`)).json).toEqual({ status: "aprobado" });
    expect(await within(panel).findByRole("button", { name: /Aprobado/ })).toBeTruthy();
  });

  it("si Felia responde 409 porque Claude tiene el video, lo dice y el estado vuelve", async () => {
    felia = await startVideoFelia(
      { status: "revisar" },
      {
        [`PATCH /api/meta/${VID}`]: {
          status: 409,
          body: { error: "Claude está corrigiendo este video: esperá a que termine para cambiarle el estado." },
        },
      },
    );
    mountVideo(felia);
    const panel = await screen.findByRole("region", { name: "Para Claude" });

    fireEvent.click(within(panel).getByRole("button", { name: /Revisar/ }));
    fireEvent.click(await within(panel).findByRole("option", { name: "Rechazado" }));

    expect(await screen.findByText(/Claude está corrigiendo este video: esperá a que termine/)).toBeTruthy();
    expect(await within(panel).findByRole("button", { name: /Revisar/ })).toBeTruthy();
  });

  it("mientras Claude tiene el video el estado queda bloqueado y dice por qué", async () => {
    felia = await startVideoFelia(
      { status: "hacer de nuevo" },
      {
        "GET /api/atento": {
          status: 200,
          body: { prendido: true, escuchando: true, claude: "listo", videos: { [VID]: { estado: "trabajando" } } },
        },
      },
    );
    mountVideo(felia);
    const panel = await screen.findByRole("region", { name: "Para Claude" });

    const statusButton = await within(panel).findByRole("button", { name: /Hacer de nuevo/ });
    await vi.waitFor(() => expect((statusButton as HTMLButtonElement).disabled).toBe(true));
    expect(within(panel).getByText(statusLockedText(1, 1))).toBeTruthy();
    expect(within(panel).getByRole("button", { name: VIDEO_ATTENTIVE_TEXTS.botonOcupado })).toHaveProperty(
      "disabled",
      true,
    );
    expect(within(panel).getByText(VIDEO_ATTENTIVE_TEXTS.trabajando.titulo)).toBeTruthy();
    // the panel, the header and the page read the floating button's answer: one GET /api/atento for the whole tab
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(felia.requests.filter((request) => request.path === "/api/atento")).toHaveLength(1);
  });

  it("con Claude atento escuchando, «Hacer de nuevo con Claude atento» se lo pide y avisa que comentar solo no alcanza", async () => {
    const listening = { prendido: true, escuchando: true, claude: "listo" };
    const asked = { ...listening, videos: { [VID]: { estado: "pedido" } } };
    let askedForIt = false; // like the server: after the request, GET /api/atento has the video «pedido»
    felia = await startVideoFelia(
      { status: "revisar", comments: [comment({ id: "c1", name: "Ana", t: 1, text: "Pendiente" })] },
      {
        "GET /api/atento": () => ({ status: 200, body: askedForIt ? asked : listening }),
        "POST /api/atento/pedir": () => {
          askedForIt = true;
          return { status: 200, body: asked };
        },
      },
    );
    mountVideo(felia);
    const panel = await screen.findByRole("region", { name: "Para Claude" });

    expect(await within(panel).findByText(VIDEO_ATTENTIVE_TEXTS.comentarNoAlcanza)).toBeTruthy();
    fireEvent.click(await within(panel).findByRole("button", { name: `✦ ${VIDEO_ATTENTIVE_TEXTS.boton}` }));

    expect((await waitForRequest(felia, "POST", "/api/atento/pedir")).json).toEqual({ vid: VID });
    expect(await within(panel).findByText(VIDEO_ATTENTIVE_TEXTS.pedido.titulo)).toBeTruthy();
    expect(within(panel).getByRole("button", { name: /Copiar para Claude/ })).toBeTruthy();
  });

  it("sin Claude atento, el botón principal es «Copiar para Claude» con los pendientes", async () => {
    felia = await startVideoFelia({ comments: [comment({ id: "c1", name: "Ana", t: 1, text: "Pendiente" })] });
    mountVideo(felia);
    const panel = await screen.findByRole("region", { name: "Para Claude" });

    const copy = await within(panel).findByRole("button", { name: /Copiar para Claude/ });
    expect(copy.textContent).toContain("1 pendiente");
    expect(within(panel).queryByRole("button", { name: `✦ ${VIDEO_ATTENTIVE_TEXTS.boton}` })).toBeNull();
  });

  it("la skill elegida se ve elegida también después de que llega la lista de skills de la persona", async () => {
    (window as { FELIA_LOCAL?: number }).FELIA_LOCAL = 1; // the skills list only exists on the computer
    felia = await startVideoFelia(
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
    mountVideo(felia);
    const panel = await screen.findByRole("region", { name: "Para Claude" });

    await within(panel).findByRole("option", { name: "Mi skill" });
    await vi.waitFor(() => expect((within(panel).getByRole("combobox") as HTMLSelectElement).value).toBe("mia"));
    delete (window as { FELIA_LOCAL?: number }).FELIA_LOCAL;
  });

  it("los ajustes guardan qué pueden hacer los demás", async () => {
    felia = await startVideoFelia();
    mountVideo(felia);

    fireEvent.click(await screen.findByRole("tab", { name: "Ajustes" }));
    fireEvent.click(await screen.findByRole("checkbox", { name: "Permitir comentarios" }));

    expect((await waitForRequest(felia, "PATCH", `/api/meta/${VID}`)).json).toEqual({ ajustes: { com: false } });
    expect(await screen.findByText("Comentarios cerrados para los demás")).toBeTruthy();
  });

  it("el título se edita en el lugar y se guarda al salir", async () => {
    felia = await startVideoFelia();
    mountVideo(felia);
    const title = await screen.findByRole("heading", { level: 1, name: "Reel de prueba" });

    title.textContent = "Reel final";
    fireEvent.blur(title);

    expect((await waitForRequest(felia, "PATCH", `/api/meta/${VID}`)).json).toEqual({ title: "Reel final" });
    expect(await screen.findByText("Título guardado")).toBeTruthy();
  });

  it("Anterior y Siguiente recorren la lista que se abrió desde la biblioteca", async () => {
    sessionStorage.setItem("felia_recorrido", JSON.stringify(["aaaaaaaaaa", VID, "cccccccccc"]));
    felia = await startVideoFelia();
    const router = mountVideo(felia);
    const navigation = await screen.findByRole("navigation", { name: "Otros videos de la carpeta" });

    expect(navigation.textContent).toContain("2 de 3");
    fireEvent.click(within(navigation).getByRole("button", { name: /Siguiente/ }));

    await vi.waitFor(() => expect(router.state.location.pathname).toBe("/v/cccccccccc"));
  });

  it("el consejo de «Para Claude» explica Claude atento", async () => {
    localStorage.removeItem("felia_tip_claude");
    felia = await startVideoFelia(
      {},
      { "GET /api/atento": { status: 200, body: { prendido: true, escuchando: true, claude: "listo" } } },
    );
    mountVideo(felia);

    const tip = await screen.findByRole("dialog", { name: "Esto es para Claude" }, { timeout: 4000 });
    expect(tip.textContent).toContain("Hacer de nuevo con Claude atento");
  });
});

describe("la transcripción", () => {
  it("muestra las frases y, si está oculta, quien no es el dueño no tiene la pestaña", async () => {
    const tx = { status: "done" as const, segments: [{ s: 0, e: 2, t: "Hola. Chau." }] };
    felia = await startVideoFelia({ tx });
    mountVideo(felia);

    fireEvent.click(await screen.findByRole("tab", { name: /Transcripción/ }));
    expect(await screen.findByRole("button", { name: /Hola\./ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Chau\./ })).toBeTruthy();
    cleanup();
    await felia.stop();

    felia = await startVideoFelia({ tx, ajustes: { tx: false } });
    mountVideo(felia);
    await screen.findByRole("tab", { name: /Comentarios/ });
    expect(screen.queryByRole("tab", { name: /Transcripción/ })).toBeNull();
  });
});

describe("el teclado", () => {
  it("? abre la ayuda y Esc la cierra; R toma el rectángulo y Esc lo suelta; Q marca la entrada", async () => {
    felia = await startVideoFelia();
    mountVideo(felia);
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
    felia = await startVideoFelia();
    mountVideo(felia);
    const box = await screen.findByPlaceholderText(/Escribí o dictá/);

    fireEvent.keyDown(box, { key: "r" });

    expect(screen.getByRole("button", { name: "Rectángulo (R)" }).getAttribute("aria-pressed")).toBe("false");
  });
});

describe("dictar", () => {
  it("⌃ Control abre el micrófono: lo que el navegador escribe en vivo va al comentario y no se manda a Felia", async () => {
    const microphone = installFakeMicrophone();
    try {
      felia = await startVideoFelia();
      mountVideo(felia);
      await screen.findByRole("heading", { level: 1, name: "Reel de prueba" });

      fireEvent.keyDown(document, { key: "Control" });
      fireEvent.keyUp(document, { key: "Control" });
      expect(await screen.findByText("● Escuchando… tocá ⌃ Control para terminar")).toBeTruthy();
      microphone.recognitions[0]!.hear("Subí la música");
      flush(); // in the browser the live result and the click are separate tasks (see typeInto)
      fireEvent.click(screen.getByRole("button", { name: "Dictar" }));

      const box = screen.getByRole("textbox", { name: "Comentario" }) as HTMLTextAreaElement;
      await vi.waitFor(() => expect(box.value).toBe("Subí la música"));
      await vi.waitFor(() => expect(screen.queryByText(/Escuchando/)).toBeNull());
      expect(felia.requests.some((request) => request.path === "/api/dictate")).toBe(false);
    } finally {
      microphone.uninstall();
    }
  });

  it("sin texto en vivo, Felia transcribe la grabación; si falla, lo dice", async () => {
    const microphone = installFakeMicrophone({ liveRecognition: false });
    try {
      felia = await startVideoFelia(
        {},
        { "POST /api/dictate": { status: 500, body: { error: "Whisper no respondió" } } },
      );
      mountVideo(felia);
      await screen.findByRole("heading", { level: 1, name: "Reel de prueba" });
      const mic = screen.getByRole("button", { name: "Dictar" });

      fireEvent.click(mic);
      await vi.waitFor(() => expect(mic.getAttribute("aria-pressed")).toBe("true"));
      fireEvent.click(mic);

      expect(
        await screen.findByText("No se pudo transcribir lo que dictaste. Probá de nuevo o escribilo."),
      ).toBeTruthy();
      expect((await waitForRequest(felia, "POST", "/api/dictate")).contentType).toContain("audio/webm");
    } finally {
      microphone.uninstall();
    }
  });
});

describe("la barra lateral (solo el dueño)", () => {
  it("el ☰ abre la barra lateral de Felia con la carpeta del video marcada, y un link va con el router", async () => {
    localStorage.setItem("felia_token", "local");
    felia = await startVideoFelia(
      { folder: "reels" },
      {
        "GET /api/folders": { status: 200, body: [{ id: "reels", name: "Reels" }] },
        "GET /api/videos": { status: 200, body: [{ vid: VID, created: "2026-11-28T10:00:00Z", folder: "reels" }] },
        "GET /api/storage": { status: 200, body: { bytes: 0, limit: 0 } },
      },
    );
    const router = mountVideo(felia);
    await screen.findByRole("heading", { level: 1, name: "Reel de prueba" });
    const toggle = screen.getByRole("button", { name: "Abrir el menú" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");

    fireEvent.click(toggle);
    await vi.waitFor(() => expect(toggle.getAttribute("aria-expanded")).toBe("true"));
    const nav = screen.getByRole("navigation", { name: "Felia" });
    const folder = await within(nav).findByRole("link", { name: /Reels/ });
    expect(folder.getAttribute("aria-current")).toBe("page");
    expect(
      within(nav)
        .getByRole("link", { name: /Guiones/ })
        .getAttribute("href"),
    ).toBe("/preproduction");

    // while it is open the page's keys do nothing («?» would open the keyboard help)
    fireEvent.keyDown(document, { key: "?" });
    flush();
    expect(screen.queryByText("Más rápido con el teclado")).toBeNull();
    fireEvent.keyDown(document, { key: "Escape" });
    await vi.waitFor(() => expect(toggle.getAttribute("aria-expanded")).toBe("false"));

    fireEvent.click(toggle);
    fireEvent.click(
      await within(screen.getByRole("navigation", { name: "Felia" })).findByRole("link", { name: /Reels/ }),
    );
    await vi.waitFor(() => expect(router.state.location.search).toEqual({ carpeta: "reels" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Reels" })).toBeTruthy();
  });

  it("quien no es el dueño no tiene ☰ ni barra lateral", async () => {
    felia = await startVideoFelia();
    mountVideo(felia);
    await screen.findByRole("heading", { level: 1, name: "Reel de prueba" });
    expect(screen.queryByRole("button", { name: "Abrir el menú" })).toBeNull();
    expect(screen.queryByRole("navigation", { name: "Felia" })).toBeNull();
  });
});
