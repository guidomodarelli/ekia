/**
 * Tests of the floating «Claude atento» button (`web/src/attentive-dock/`), the same on every Felia page: what it says
 * for each `GET /api/watch` response (`describeDock`), how it keeps that response up to date (`createAttentiveStore`)
 * and how it behaves on the page (`mountAttentiveDock`: open and close, Escape, the switch, the live region).
 *
 * The store runs with a fake of its own port to Felia (`AttentiveRequest`, the project's edge); the view, over jsdom's
 * real DOM.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { describeDock, DOCK_RECENT_MS } from "../web/src/attentive-dock/model.ts";
import { createAttentiveStore, type AttentiveRequest, ATTENTIVE_POLL_MS } from "../web/src/attentive-dock/store.ts";
import { mountAttentiveDock } from "../web/src/attentive-dock/view.ts";
import {
  type AttentiveResponse,
  DOCK_TEXTS,
  VIDEO_ATTENTIVE_TEXTS,
  busyVideoIds,
  statusLockedText,
} from "../web/src/comun/attentive-status.ts";

const NOW = Date.parse("2026-11-29T15:00:00Z");
const minutesAgo = (minutes: number): string => new Date(NOW - minutes * 60e3).toISOString();
const listening: AttentiveResponse = { enabled: true, listening: true, claude: "ready" };

describe("statusLockedText y busyVideoIds", () => {
  it("un video: «Claude está corrigiendo este video» y cuándo se puede cambiar", () => {
    expect(statusLockedText(1, 1)).toBe(VIDEO_ATTENTIVE_TEXTS.estadoBloqueado);
    expect(statusLockedText(1, 1)).toContain("Claude está corrigiendo este video");
  });

  it("varios: cuántos de los elegidos tiene Claude", () => {
    expect(statusLockedText(2, 2)).toContain("estos 2 videos");
    expect(statusLockedText(1, 3)).toContain("1 de los 3 videos elegidos");
  });

  it("solo cuentan los pedidos y los que Claude está trabajando", () => {
    const response: AttentiveResponse = {
      ...listening,
      videos: {
        aaaaaaaaaa: { state: "requested" },
        bbbbbbbbbb: { state: "working" },
        cccccccccc: { state: "done", finishedAt: minutesAgo(1) },
        dddddddddd: { state: "failed", finishedAt: minutesAgo(1) },
      },
    };
    expect(busyVideoIds(response, ["aaaaaaaaaa", "bbbbbbbbbb", "cccccccccc", "dddddddddd", "eeeeeeeeee"])).toEqual([
      "aaaaaaaaaa",
      "bbbbbbbbbb",
    ]);
    expect(busyVideoIds(null, ["aaaaaaaaaa"])).toEqual([]);
  });
});

describe("describeDock", () => {
  it("sin respuesta todavía no se muestra", () => {
    expect(describeDock(null, { nowMs: NOW }).visible).toBe(false);
  });

  it("apagado: la luz apagada y el switch para prenderlo, sin nada destacado", () => {
    const dock = describeDock({ enabled: false }, { nowMs: NOW });
    expect(dock).toMatchObject({
      visible: true,
      enabled: false,
      estado: "off",
      indicador: "Apagado",
      destacado: null,
    });
    expect(dock.anuncio).toBe("Claude atento: Apagado");
  });

  it("atento sin pedidos: solo el estado general", () => {
    const dock = describeDock(listening, { nowMs: NOW });
    expect(dock).toMatchObject({ estado: "vivo", indicador: "Atento", destacado: null, ocupado: false, videos: [] });
  });

  it("falta un paso: lo dice y explica qué hacer en el detalle", () => {
    const dock = describeDock({ enabled: true, listening: true, claude: "needs_authorization" }, { nowMs: NOW });
    expect(dock.indicador).toBe("Falta un paso");
    expect(dock.detalle).toContain("Autorizá Claude atento");
  });

  it("trabajando en un video: su título, el último paso y la lista de pasos", () => {
    const vid = "a1b2c3d4e5";
    const dock = describeDock(
      {
        enabled: true,
        working: true,
        progress: { steps: ["Leyendo los comentarios", "Cortando el gancho"], videos: [vid], finishedAt: null },
        videos: {
          [vid]: { state: "working", title: "#4 · gancho 3 · v9", requestedAt: minutesAgo(3), takenAt: minutesAgo(2) },
        },
      },
      { nowMs: NOW },
    );
    expect(dock.destacado).toMatchObject({
      vid,
      estado: "working",
      titulo: "Claude está corrigiendo #4 · gancho 3 · v9",
      detalle: "Cortando el gancho",
      pasos: ["Leyendo los comentarios", "Cortando el gancho"],
      enlace: `/v/${vid}`,
    });
    expect(dock.ocupado).toBe(true);
    expect(dock.corto).toBe(DOCK_TEXTS.corto.working);
    expect(dock.anuncio).toBe("Claude está corrigiendo #4 · gancho 3 · v9. Cortando el gancho");
  });

  it("en la página de ese mismo video dice «este video» y no ofrece ir a él", () => {
    const vid = "a1b2c3d4e5";
    const dock = describeDock(
      { ...listening, videos: { [vid]: { state: "requested", title: "Reel", requestedAt: minutesAgo(0) } } },
      { nowMs: NOW, currentVid: vid },
    );
    expect(dock.destacado?.titulo).toBe(VIDEO_ATTENTIVE_TEXTS.requested.titulo);
    expect(dock.destacado?.enlace).toBeNull();
  });

  it("no pudo: el motivo completo, aunque sea largo", () => {
    const vid = "f0f0f0f0f0",
      motivo =
        "El gancho 2 v6 no tiene comentarios y la v7 ya está en Revisar: no hay nada nuevo para corregir. Dejá un comentario y apretá de nuevo.";
    const dock = describeDock(
      {
        ...listening,
        videos: { [vid]: { state: "failed", title: "gancho 2 v6", finishedAt: minutesAgo(5), reason: motivo } },
      },
      { nowMs: NOW },
    );
    expect(dock.destacado).toMatchObject({ titulo: "Claude no pudo corregir gancho 2 v6", detalle: motivo });
    expect(dock.ocupado).toBe(false);
  });

  it("listo: link a la versión nueva", () => {
    const vid = "f0f0f0f0f0";
    const dock = describeDock(
      {
        ...listening,
        videos: { [vid]: { state: "done", title: "Reel", finishedAt: minutesAgo(1), newVersion: "abababab01" } },
      },
      { nowMs: NOW },
    );
    expect(dock.destacado).toMatchObject({
      titulo: "Listo: Claude corrigió Reel",
      enlace: "/v/abababab01",
      enlaceTexto: VIDEO_ATTENTIVE_TEXTS.done.verVersion,
    });
  });

  it("lo que está en curso gana sobre lo que ya terminó, y lo terminado hace mucho no se destaca", () => {
    const dock = describeDock(
      {
        ...listening,
        videos: {
          aaaaaaaaaa: { state: "done", title: "Recién", finishedAt: minutesAgo(1) },
          bbbbbbbbbb: { state: "requested", title: "Pedido", requestedAt: minutesAgo(2) },
          cccccccccc: {
            state: "failed",
            title: "Viejo",
            finishedAt: new Date(NOW - DOCK_RECENT_MS - 60e3).toISOString(),
          },
        },
      },
      { nowMs: NOW },
    );
    expect(dock.destacado?.vid).toBe("bbbbbbbbbb");
    expect(dock.videos.map((video) => video.vid)).toEqual(["bbbbbbbbbb", "aaaaaaaaaa"]);
  });

  it("un video sin título guardado se nombra igual", () => {
    const dock = describeDock({ ...listening, videos: { aaaaaaaaaa: { state: "requested" } } }, { nowMs: NOW });
    expect(dock.destacado?.titulo).toBe(DOCK_TEXTS.requested(DOCK_TEXTS.unVideo));
  });

  it("un trabajo que no es de un video (renderizar, proyecto): qué hace y el último paso", () => {
    const dock = describeDock(
      {
        enabled: true,
        working: true,
        progress: { task: "Renderizar «Lanzamiento»", steps: ["Armando el video 2 de 3"], finishedAt: null },
      },
      { nowMs: NOW },
    );
    expect(dock.destacado).toMatchObject({
      vid: null,
      estado: "working",
      titulo: DOCK_TEXTS.trabajandoEn("Renderizar «Lanzamiento»"),
      detalle: "Armando el video 2 de 3",
    });
    expect(dock.ocupado).toBe(true);
  });
});

/** A Felia that answers `GET /api/watch` and `PUT /api/watch` from memory. */
class FakeFelia {
  response: AttentiveResponse = listening;
  status = 200;
  calls: string[] = [];
  request: AttentiveRequest = async (method, body) => {
    this.calls.push(method);
    if (method === "PUT" && body) this.response = { ...this.response, enabled: body.enabled };
    return { status: this.status, body: this.status === 200 ? this.response : { error: "clave incorrecta" } };
  };
}

describe("createAttentiveStore", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("le avisa a cada página lo mismo que leyó, y pregunta más seguido mientras Claude tiene algo", async () => {
    const felia = new FakeFelia(),
      store = createAttentiveStore({ request: felia.request, isHidden: () => false }),
      seen: (AttentiveResponse | null)[] = [];
    store.subscribe((response) => seen.push(response));
    felia.response = { ...listening, videos: { aaaaaaaaaa: { state: "working" } } };
    await store.start();
    expect(seen.at(-1)).toEqual(felia.response);
    await vi.advanceTimersByTimeAsync(ATTENTIVE_POLL_MS.ocupado);
    expect(felia.calls.filter((method) => method === "GET")).toHaveLength(2);

    felia.response = listening;
    await vi.advanceTimersByTimeAsync(ATTENTIVE_POLL_MS.ocupado);
    const getsWhenIdle = felia.calls.length;
    await vi.advanceTimersByTimeAsync(ATTENTIVE_POLL_MS.ocupado);
    expect(felia.calls).toHaveLength(getsWhenIdle);
    await vi.advanceTimersByTimeAsync(ATTENTIVE_POLL_MS.quieto);
    expect(felia.calls.length).toBeGreaterThan(getsWhenIdle);
    store.stop();
  });

  it("sin sesión (401) no muestra nada y vuelve a probar despacio, por si la persona entra", async () => {
    const felia = new FakeFelia();
    felia.status = 401;
    const store = createAttentiveStore({ request: felia.request, isHidden: () => false }),
      listener = vi.fn<(response: AttentiveResponse | null) => void>();
    store.subscribe(listener);
    await store.start();
    await vi.advanceTimersByTimeAsync(ATTENTIVE_POLL_MS.ocupado);
    expect(felia.calls).toEqual(["GET"]);
    expect(listener).not.toHaveBeenCalled();

    felia.status = 200;
    await vi.advanceTimersByTimeAsync(ATTENTIVE_POLL_MS.quieto);
    expect(listener).toHaveBeenLastCalledWith(listening);

    felia.status = 401; // signed out: the button goes away
    await vi.advanceTimersByTimeAsync(ATTENTIVE_POLL_MS.quieto);
    expect(listener).toHaveBeenLastCalledWith(null);
    expect(store.get()).toBeNull();
    store.stop();
  });

  it("el switch guarda y avisa la respuesta nueva; si falla, vuelve atrás y lo dice", async () => {
    const felia = new FakeFelia(),
      store = createAttentiveStore({ request: felia.request, isHidden: () => false });
    await store.start();
    await store.setSwitch(false);
    expect(store.get()?.enabled).toBe(false);

    felia.status = 409;
    await expect(store.setSwitch(true)).rejects.toThrow("clave incorrecta");
    expect(store.get()?.enabled).toBe(false);
    store.stop();
  });
});

/** The button and its panel on the page. */
const toggle = (): HTMLButtonElement => document.querySelector<HTMLButtonElement>("[data-atento-abrir]")!;
const panel = (): HTMLElement => document.querySelector<HTMLElement>("[data-atento-panel]")!;

describe("mountAttentiveDock", () => {
  let felia: FakeFelia, store: ReturnType<typeof createAttentiveStore>, mounted: ReturnType<typeof mountAttentiveDock>;
  beforeEach(async () => {
    document.body.innerHTML = '<main><button id="otro">Otro</button></main>';
    felia = new FakeFelia();
    store = createAttentiveStore({ request: felia.request, isHidden: () => true });
    mounted = mountAttentiveDock(document, store, { currentVid: null, now: () => NOW });
    await store.refresh();
  });
  afterEach(() => store.stop());

  it("cerrado muestra la luz y el estado; al tocarlo se despliega con aria-expanded", () => {
    expect(toggle().getAttribute("aria-expanded")).toBe("false");
    expect(toggle().textContent).toContain("Atento");
    expect(panel().hidden).toBe(true);
    toggle().click();
    expect(toggle().getAttribute("aria-expanded")).toBe("true");
    expect(panel().hidden).toBe(false);
    expect(toggle().getAttribute("aria-controls")).toBe(panel().id);
  });

  it("con cualquier tamaño (aun solo la luz) el botón dice qué pasa en su nombre accesible", () => {
    const dock = document.getElementById("felia-atento")!;
    expect(toggle().getAttribute("aria-label")).toBe("Claude atento: Atento");
    for (const [size, className] of [
      ["luz", "fa-luzsola"],
      ["minimo", "fa-min"],
      ["oculto", "fa-oculto"],
    ] as const) {
      mounted.setSize(size);
      expect(mounted.size()).toBe(size);
      expect(dock.classList.contains(className)).toBe(true);
    }
    mounted.setSize("completo");
    expect(dock.className).toBe("");
  });

  it("Escape lo cierra y devuelve el foco al botón", () => {
    toggle().click();
    document.querySelector<HTMLButtonElement>("[data-atento-switch]")!.focus();
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(panel().hidden).toBe(true);
    expect(document.activeElement).toBe(toggle());
  });

  it("el estado va en una región aria-live polite que cambia solo cuando cambia lo que dice", async () => {
    const live = document.querySelector<HTMLElement>("[aria-live]")!;
    expect(live.getAttribute("aria-live")).toBe("polite");
    expect(live.textContent).toBe("Claude atento: Atento");
    felia.response = {
      enabled: true,
      working: true,
      videos: { aaaaaaaaaa: { state: "working", title: "Reel <b>largo</b>" } },
    };
    await store.refresh();
    expect(live.textContent).toBe(
      `Claude está corrigiendo Reel <b>largo</b>. ${VIDEO_ATTENTIVE_TEXTS.working.detalle}`,
    );
    expect([...document.querySelectorAll("b")].map((bold) => bold.textContent)).not.toContain("largo");
    expect(toggle().textContent).toContain("Claude está corrigiendo Reel <b>largo</b>");
  });

  it("el switch del panel lo apaga y lo prende", async () => {
    toggle().click();
    const switchButton = document.querySelector<HTMLButtonElement>("[data-atento-switch]")!;
    expect(switchButton.getAttribute("role")).toBe("switch");
    expect(switchButton.getAttribute("aria-checked")).toBe("true");
    switchButton.click();
    await vi.waitFor(() => expect(switchButton.getAttribute("aria-checked")).toBe("false"));
    expect(felia.calls).toContain("PUT");
    expect(toggle().textContent).toContain("Apagado");
  });

  it("el panel lista los videos con su detalle y el link", async () => {
    felia.response = {
      ...listening,
      videos: {
        aaaaaaaaaa: {
          state: "done",
          title: "Reel",
          finishedAt: new Date(NOW - 60e3).toISOString(),
          newVersion: "bbbbbbbbbb",
        },
      },
    };
    await store.refresh();
    toggle().click();
    const link = panel().querySelector<HTMLAnchorElement>("a[href='/v/bbbbbbbbbb']");
    expect(link?.textContent).toBe(VIDEO_ATTENTIVE_TEXTS.done.verVersion);
    expect(panel().textContent).toContain("Listo: Claude corrigió Reel");
  });
});
