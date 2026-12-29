/**
 * Tests of the floating «Claude atento» button (`web/src/attentive-dock/`), the same on every Reloop page: what it says
 * for each `GET /api/watch` response (`describeDock`), how it keeps that response up to date (`createAttentiveStore`)
 * and how it behaves on the page (`mountAttentiveDock`: open and close, Escape, the switch, the live region).
 *
 * The store runs with a fake of its own port to Reloop (`AttentiveRequest`, the project's edge); the view, over jsdom's
 * real DOM.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { describeDock, DOCK_RECENT_MS } from "../web/src/attentive-dock/model.ts";
import { createAttentiveStore, type AttentiveRequest, ATTENTIVE_POLL_MS } from "../web/src/attentive-dock/store.ts";
import { mountAttentiveDock } from "../web/src/attentive-dock/view.ts";
import { mountDockOnPage, sizeThatFits } from "../web/src/attentive-dock/install.ts";
import { DOCK_ROOT_ID, DOCK_SIZE_CLASSES, DOCK_TOOLTIP_DELAY_MS } from "../web/src/attentive-dock/styles.ts";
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

/** The bar's tooltip, and the mouse resting over a control. */
const tip = (): HTMLElement => document.querySelector<HTMLElement>('[role="tooltip"]')!;
const mouseOver = (target: Element): void => {
  target.dispatchEvent(Object.assign(new Event("pointerover", { bubbles: true }), { pointerType: "mouse" }));
};

describe("statusLockedText y busyVideoIds", () => {
  it("un video: «Faro está corrigiendo este video» y cuándo se puede cambiar", () => {
    expect(statusLockedText(1, 1)).toBe(VIDEO_ATTENTIVE_TEXTS.estadoBloqueado);
    expect(statusLockedText(1, 1)).toContain("Faro está corrigiendo este video");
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
    expect(dock.anuncio).toBe("Faro: Apagado");
  });

  it("atento sin pedidos: solo el estado general", () => {
    const dock = describeDock(listening, { nowMs: NOW });
    expect(dock).toMatchObject({ estado: "vivo", indicador: "Atento", destacado: null, busy: false, videos: [] });
  });

  it("falta un paso: lo dice y explica qué hacer en el detalle", () => {
    const dock = describeDock({ enabled: true, listening: true, claude: "needs_authorization" }, { nowMs: NOW });
    expect(dock.indicador).toBe("Falta un paso");
    expect(dock.detalle).toContain("iniciá sesión");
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
      titulo: "Faro está corrigiendo #4 · gancho 3 · v9",
      detalle: "Cortando el gancho",
      pasos: ["Leyendo los comentarios", "Cortando el gancho"],
      enlace: `/v/${vid}`,
    });
    expect(dock.busy).toBe(true);
    expect(dock.finished).toBeNull();
    expect(dock.anuncio).toBe("Faro está corrigiendo #4 · gancho 3 · v9. Cortando el gancho");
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
    expect(dock.destacado).toMatchObject({ titulo: "Faro no pudo corregir gancho 2 v6", detalle: motivo });
    expect(dock.busy).toBe(false);
    expect(dock.finished).toEqual({ state: "failed", key: `${vid}:failed:${minutesAgo(5)}` });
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
      titulo: "Listo: Faro corrigió Reel",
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
    expect(dock.busy).toBe(true);
  });
});

/** A Reloop that answers `GET /api/watch` and `PUT /api/watch` from memory. */
class FakeReloop {
  response: AttentiveResponse = listening;
  status = 200;
  calls: string[] = [];
  request: AttentiveRequest = async (method, body) => {
    this.calls.push(method);
    if (method === "PUT" && body && this.status === 200) this.response = { ...this.response, ...body };
    return { status: this.status, body: this.status === 200 ? this.response : { error: "clave incorrecta" } };
  };
}

describe("createAttentiveStore", () => {
  it("una lectura anterior no revierte un cambio de motor confirmado", async () => {
    const issue =
      "ERROR: Cambió el motor al actualizar. POR QUÉ: El sondeo puede terminar después de guardar. CÓMO: Invalidá la lectura anterior en attentive-dock/store.";
    let resolveOld!: (answer: { status: number; body: unknown }) => void;
    const store = createAttentiveStore({
      isHidden: () => false,
      request: (method, body) =>
        method === "GET"
          ? new Promise((resolve) => {
              resolveOld = resolve;
            })
          : Promise.resolve({ status: 200, body: { enabled: false, ...body } }),
    });
    const read = store.refresh();
    await store.setProvider("codex");
    resolveOld({ status: 200, body: { enabled: false, provider: "claude" } });
    await read;
    expect(store.get(), `${issue}`).toMatchObject({ enabled: false, provider: "codex" });
  });

  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("le avisa a cada página lo mismo que leyó, y pregunta más seguido mientras Claude tiene algo", async () => {
    const reloop = new FakeReloop(),
      store = createAttentiveStore({ request: reloop.request, isHidden: () => false }),
      seen: (AttentiveResponse | null)[] = [];
    store.subscribe((response) => seen.push(response));
    reloop.response = { ...listening, videos: { aaaaaaaaaa: { state: "working" } } };
    await store.start();
    expect(seen.at(-1)).toEqual(reloop.response);
    await vi.advanceTimersByTimeAsync(ATTENTIVE_POLL_MS.ocupado);
    expect(reloop.calls.filter((method) => method === "GET")).toHaveLength(2);

    reloop.response = listening;
    await vi.advanceTimersByTimeAsync(ATTENTIVE_POLL_MS.ocupado);
    const getsWhenIdle = reloop.calls.length;
    await vi.advanceTimersByTimeAsync(ATTENTIVE_POLL_MS.ocupado);
    expect(reloop.calls).toHaveLength(getsWhenIdle);
    await vi.advanceTimersByTimeAsync(ATTENTIVE_POLL_MS.quieto);
    expect(reloop.calls.length).toBeGreaterThan(getsWhenIdle);
    store.stop();
  });

  it("sin sesión (401) no muestra nada y vuelve a probar despacio, por si la persona entra", async () => {
    const reloop = new FakeReloop();
    reloop.status = 401;
    const store = createAttentiveStore({ request: reloop.request, isHidden: () => false }),
      listener = vi.fn<(response: AttentiveResponse | null) => void>();
    store.subscribe(listener);
    await store.start();
    await vi.advanceTimersByTimeAsync(ATTENTIVE_POLL_MS.ocupado);
    expect(reloop.calls).toEqual(["GET"]);
    expect(listener).not.toHaveBeenCalled();

    reloop.status = 200;
    await vi.advanceTimersByTimeAsync(ATTENTIVE_POLL_MS.quieto);
    expect(listener).toHaveBeenLastCalledWith(listening);

    reloop.status = 401; // signed out: the button goes away
    await vi.advanceTimersByTimeAsync(ATTENTIVE_POLL_MS.quieto);
    expect(listener).toHaveBeenLastCalledWith(null);
    expect(store.get()).toBeNull();
    store.stop();
  });

  it("el switch guarda y avisa la respuesta nueva; si falla, vuelve atrás y lo dice", async () => {
    const reloop = new FakeReloop(),
      store = createAttentiveStore({ request: reloop.request, isHidden: () => false });
    await store.start();
    await store.setSwitch(false);
    expect(store.get()?.enabled).toBe(false);

    reloop.status = 409;
    await expect(store.setSwitch(true)).rejects.toThrow("clave incorrecta");
    expect(store.get()?.enabled).toBe(false);
    store.stop();
  });
});

/** The button and its panel on the page. */
const toggle = (): HTMLButtonElement => document.querySelector<HTMLButtonElement>("[data-atento-abrir]")!;
const panel = (): HTMLElement => document.querySelector<HTMLElement>("[data-atento-panel]")!;
/** The closed bar: the light and the switch, what the page has to leave room for. */
const bar = (): HTMLElement => document.querySelector<HTMLElement>("[data-atento-barra]")!;
const barSwitch = (): HTMLButtonElement => document.querySelector<HTMLButtonElement>(".fa-barra [data-atento-switch]")!;

describe("mountAttentiveDock", () => {
  let reloop: FakeReloop,
    store: ReturnType<typeof createAttentiveStore>,
    mounted: ReturnType<typeof mountAttentiveDock>;
  beforeEach(async () => {
    document.body.innerHTML = '<main><button id="otro">Otro</button></main>';
    reloop = new FakeReloop();
    store = createAttentiveStore({ request: reloop.request, isHidden: () => true });
    mounted = mountAttentiveDock(document, store, { currentVid: null, now: () => NOW });
    await store.refresh();
  });
  afterEach(() => store.stop());

  it("actualiza el estilo al montar Faro de nuevo sin duplicar la hoja", () => {
    const issue =
      "ERROR: Faro retuvo los estilos anteriores. POR QUÉ: La recarga en caliente conserva el documento. CÓMO: Actualizá la hoja existente al volver a montar el control.";
    const sheet = document.getElementById(mounted.root.id + "-css")!;
    const current = sheet.textContent;
    sheet.textContent = "";
    mounted.unmount();
    mounted = mountAttentiveDock(document, store, { currentVid: null, now: () => NOW });
    expect(document.querySelectorAll("#" + sheet.id), `${issue}`).toHaveLength(1);
    expect(sheet.textContent, `${issue}`).toBe(current);
  });

  it("permite elegir con Faro apagado y conserva la selección si falla el guardado", async () => {
    const issue =
      "ERROR: El selector no respeta el motor. POR QUÉ: Cambiar la cuenta y encender Faro son acciones independientes. CÓMO: Revisá las opciones del panel y la reversión del PUT.";
    reloop.response = { enabled: false, provider: "claude", canChooseProvider: true };
    await store.refresh();
    toggle().click();
    const choice = (value: string) =>
      panel().querySelector<HTMLInputElement>('input[type=radio][value="' + value + '"]')!;
    expect(toggle().textContent, `${issue}`).toContain("Faro");
    expect(
      Array.from(panel().querySelectorAll(".fa-providers label"), (label) => label.textContent),
      `${issue}`,
    ).toEqual(["ChatGPT (GPT-6.3 Astra · esfuerzo medio)", "Claude"]);
    expect(choice("claude").checked, `${issue}`).toBe(true);
    choice("codex").click();
    await vi.waitFor(() => expect(choice("codex").getAttribute("aria-disabled"), `${issue}`).toBe("false"));
    expect(reloop.response, `${issue}`).toMatchObject({ enabled: false, provider: "codex" });
    reloop.status = 503;
    choice("claude").click();
    await vi.waitFor(() => expect(choice("codex").checked, `${issue}`).toBe(true));
    expect(panel().hidden, `${issue}`).toBe(false);
    expect(barSwitch().getAttribute("aria-checked"), `${issue}`).toBe("false");
  });

  it("mantiene el nombre del asistente ocupado aunque el siguiente pedido sea para otro", async () => {
    const issue =
      "ERROR: Se atribuyó un trabajo en curso al asistente siguiente. POR QUÉ: La elección solo afecta pedidos futuros. CÓMO: Usá workingProvider en la barra.";
    reloop.response = {
      enabled: true,
      canChooseProvider: true,
      provider: "codex",
      working: true,
      workingProvider: "claude",
    };
    await store.refresh();
    expect(toggle().textContent, `${issue}`).toContain("Trabajando · Claude");
    expect(panel().querySelector<HTMLInputElement>("input:checked")?.value, `${issue}`).toBe("codex");
  });
  it("deja solo el nombre y el asistente a la vista y anuncia el estado a lectores de pantalla", async () => {
    const issue =
      "ERROR: La barra repite u oculta el estado. POR QUÉ: El punto y el interruptor ya lo muestran. CÓMO: Conservá el estado accesible sin repetirlo en el rótulo.";
    expect(toggle().textContent?.trim(), `${issue}`).toBe("Faro");
    reloop.response = { ...listening, provider: "claude", canChooseProvider: true };
    await store.refresh();
    expect(toggle().textContent?.trim(), `${issue}`).toBe("FaroClaude");
    expect(toggle().getAttribute("aria-label"), `${issue}`).toBe("Faro: Activo · Claude");
    expect(barSwitch().getAttribute("aria-checked"), `${issue}`).toBe("true");
    reloop.response = { enabled: false, provider: "codex", canChooseProvider: true };
    await store.refresh();
    expect(toggle().textContent?.trim(), `${issue}`).toBe("FaroChatGPT");
    expect(toggle().getAttribute("aria-label"), `${issue}`).toBe("Faro: Apagado · ChatGPT");
    expect(panel().textContent, `${issue}`).not.toContain("Apagado");
    expect(barSwitch().getAttribute("aria-checked"), `${issue}`).toBe("false");
    expect(panel().hidden, `${issue}`).toBe(true);
  });

  it("tocar el nombre abre el panel y conserva el interruptor separado", () => {
    expect(barSwitch().getAttribute("role")).toBe("switch");
    expect(barSwitch().getAttribute("aria-checked")).toBe("true");
    expect(panel().contains(barSwitch())).toBe(false);
    expect(toggle().getAttribute("aria-expanded")).toBe("false");
    expect(panel().hidden).toBe(true);
    toggle().click();
    expect(toggle().getAttribute("aria-expanded")).toBe("true");
    expect(panel().hidden).toBe(false);
    expect(toggle().getAttribute("aria-controls")).toBe(panel().id);
    expect(panel().textContent).not.toContain("Atento");
  });

  it("la bolita dice qué pasa en su nombre accesible y en su tooltip, con cualquier tamaño", () => {
    const dock = document.getElementById("reloop-atento")!;
    expect(toggle().getAttribute("aria-label")).toBe("Faro: Activo");
    expect(toggle().dataset.tip).toBe("Ver actividad de Faro");
    for (const [size, className] of [
      ["light", "fa-light-only"],
      ["hidden", "fa-hidden"],
    ] as const) {
      mounted.setSize(size);
      expect(mounted.size()).toBe(size);
      expect(dock.classList.contains(className)).toBe(true);
    }
    mounted.setSize("normal");
    expect(mounted.size()).toBe("normal");
    expect(dock.className).toBe("");
  });

  it("solo la bolita: el switch pasa al panel, con el mismo estado", () => {
    mounted.setSize("light");
    const panelSwitch = panel().querySelector<HTMLButtonElement>("[data-atento-switch]")!;
    expect(panelSwitch.getAttribute("role")).toBe("switch");
    expect(panelSwitch.getAttribute("aria-checked")).toBe("true");
  });

  it("Escape lo cierra y devuelve el foco a la bolita", () => {
    toggle().click();
    panel().querySelector<HTMLButtonElement>("[data-atento-switch]")!.focus();
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(panel().hidden).toBe(true);
    expect(document.activeElement).toBe(toggle());
  });

  it("el estado va en una región aria-live polite que cambia solo cuando cambia lo que dice", async () => {
    const live = document.querySelector<HTMLElement>("[aria-live]")!;
    expect(live.getAttribute("aria-live")).toBe("polite");
    expect(live.textContent).toBe("Faro: Atento");
    reloop.response = {
      enabled: true,
      working: true,
      videos: { aaaaaaaaaa: { state: "working", title: "Reel <b>largo</b>" } },
    };
    await store.refresh();
    expect(live.textContent).toBe(`Faro está corrigiendo Reel <b>largo</b>. ${VIDEO_ATTENTIVE_TEXTS.working.detalle}`);
    expect([...document.querySelectorAll("b")].map((bold) => bold.textContent)).not.toContain("largo");
    expect(toggle().dataset.tip).toBe(
      `Faro está corrigiendo Reel <b>largo</b>. ${VIDEO_ATTENTIVE_TEXTS.working.detalle}`,
    );
    expect(toggle().getAttribute("aria-label")).toBe(`Faro: Trabajando. ${toggle().dataset.tip}`);
  });

  describe("tooltip de la barra", () => {
    it("sale cuando el mouse se queda sobre la bolita, dice qué pasa y la describe", () => {
      vi.useFakeTimers();
      mouseOver(toggle());
      expect(tip().hidden).toBe(true);
      vi.advanceTimersByTime(DOCK_TOOLTIP_DELAY_MS);
      expect(tip().hidden).toBe(false);
      expect(tip().textContent).toBe("Ver actividad de Faro");
      expect(toggle().getAttribute("aria-describedby")).toBe(tip().id);
      vi.useRealTimers();
    });

    it("el switch dice qué hace al tocarlo", () => {
      vi.useFakeTimers();
      const barSwitchButton = document.querySelector<HTMLElement>("[data-atento-barra] [data-atento-switch]")!;
      mouseOver(barSwitchButton);
      vi.advanceTimersByTime(DOCK_TOOLTIP_DELAY_MS);
      expect(tip().textContent).toBe(DOCK_TEXTS.apagar);
      vi.useRealTimers();
    });

    it("se va cuando el mouse sale, con Escape y al abrir el panel; con un toque no sale", () => {
      vi.useFakeTimers();
      mouseOver(toggle());
      vi.advanceTimersByTime(DOCK_TOOLTIP_DELAY_MS);
      toggle().dispatchEvent(new Event("pointerout", { bubbles: true }));
      expect(tip().hidden).toBe(true);
      expect(toggle().hasAttribute("aria-describedby")).toBe(false);

      mouseOver(toggle());
      vi.advanceTimersByTime(DOCK_TOOLTIP_DELAY_MS);
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      expect(tip().hidden).toBe(true);

      mouseOver(toggle());
      vi.advanceTimersByTime(DOCK_TOOLTIP_DELAY_MS);
      toggle().click();
      expect(tip().hidden).toBe(true);

      toggle().click();
      toggle().dispatchEvent(Object.assign(new Event("pointerover", { bubbles: true }), { pointerType: "touch" }));
      vi.advanceTimersByTime(DOCK_TOOLTIP_DELAY_MS);
      expect(tip().hidden).toBe(true);
      vi.useRealTimers();
    });
  });

  it("mientras Claude trabaja la bolita late, y quieto no", async () => {
    const dock = document.getElementById("reloop-atento")!;
    expect(dock.dataset.busy).toBe("false");
    reloop.response = { ...listening, videos: { aaaaaaaaaa: { state: "requested", title: "Reel" } } };
    await store.refresh();
    expect(dock.dataset.busy).toBe("true");
  });

  it("lo que terminó hace poco deja una marca en la bolita hasta que la persona abre el panel", async () => {
    const dock = document.getElementById("reloop-atento")!;
    expect(dock.dataset.finished).toBeUndefined();
    reloop.response = {
      ...listening,
      videos: { aaaaaaaaaa: { state: "failed", title: "Reel", finishedAt: new Date(NOW - 60e3).toISOString() } },
    };
    await store.refresh();
    expect(dock.dataset.finished).toBe("failed");
    toggle().click();
    expect(dock.dataset.finished).toBeUndefined();
    toggle().click();
    await store.refresh();
    expect(dock.dataset.finished, "ya la vio: no vuelve a marcarla").toBeUndefined();

    reloop.response = {
      ...listening,
      videos: { bbbbbbbbbb: { state: "done", title: "Otro", finishedAt: new Date(NOW - 30e3).toISOString() } },
    };
    await store.refresh();
    expect(dock.dataset.finished).toBe("done");
  });

  it("el switch de la barra lo apaga sin abrir el panel", async () => {
    barSwitch().click();
    await vi.waitFor(() => expect(barSwitch().getAttribute("aria-checked")).toBe("false"));
    expect(reloop.calls).toContain("PUT");
    expect(panel().hidden).toBe(true);
    expect(toggle().getAttribute("aria-label")).toBe("Faro: Apagado");
  });

  it("si el switch no se guarda, vuelve atrás y lo dice a la vista, con el panel cerrado", async () => {
    reloop.status = 409;
    barSwitch().click();
    const message = document.querySelector<HTMLElement>("#reloop-atento [role=status]")!;
    await vi.waitFor(() => expect(message.textContent).toBe("clave incorrecta"));
    expect(barSwitch().getAttribute("aria-checked")).toBe("true");
    expect(panel().contains(message), "el aviso no puede quedar adentro del panel cerrado").toBe(false);
    expect(message.hidden).toBe(false);
  });

  it("el panel lista los videos con su detalle y el link", async () => {
    reloop.response = {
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
    expect(panel().textContent).toContain("Listo: Faro corrigió Reel");
  });
});

/** The room the button reserved at the page's end (in the content's column or, without one, in the body). */
const reservedRoom = (): number =>
  [document.body, document.querySelector<HTMLElement>("[data-attentive-room]")].reduce(
    (total, element) => total + (parseFloat(element?.style.paddingBottom ?? "") || 0),
    0,
  );

/** An element's box on the page (left, top, width, height): fixed, or measured again each time (the button moves). */
type PageBox = number[] | (() => number[]);

/**
 * A page laid out by hand (jsdom has no layout): each element says its own box, and `elementsFromPoint` answers the
 * elements whose box holds the point, the topmost (last added) first. By default it is the phone's screen (375 × 812).
 */
function layOutPage(options: { pageHeight: number; viewportWidth?: number; viewportHeight?: number }): {
  place: (element: Element, box: PageBox) => void;
} {
  const viewportHeight = options.viewportHeight ?? 812;
  const boxes = new Map<Element, () => DOMRect>();
  const place = (element: Element, box: PageBox): void => {
    const measure = (): DOMRect => {
      const [left, top, width, height] = typeof box === "function" ? box() : box;
      return new DOMRect(left, top, width, height);
    };
    boxes.set(element, measure);
    element.getBoundingClientRect = measure;
  };
  Object.defineProperty(window, "innerHeight", { configurable: true, value: viewportHeight });
  const scroller = document.scrollingElement ?? document.documentElement;
  Object.defineProperty(scroller, "clientHeight", { configurable: true, value: viewportHeight });
  Object.defineProperty(scroller, "clientWidth", { configurable: true, value: options.viewportWidth ?? 375 });
  Object.defineProperty(scroller, "scrollHeight", {
    configurable: true,
    get: () => options.pageHeight + reservedRoom(),
  });
  vi.spyOn(document, "elementsFromPoint").mockImplementation((x, y) =>
    [...boxes]
      .map(([element, measure]) => [element, measure()] as const)
      .filter(
        ([element, box]) => element.isConnected && x >= box.left && x <= box.right && y >= box.top && y <= box.bottom,
      )
      .reduce<Element[]>((topmostFirst, [element]) => [element, ...topmostFirst], []),
  );
  return { place };
}

describe("el botón en una página que se desplaza (el celu)", () => {
  let reloop: FakeReloop, store: ReturnType<typeof createAttentiveStore>;
  beforeEach(async () => {
    document.body.innerHTML = '<main><button id="herramienta">Pin</button></main>';
    document.body.style.paddingBottom = "";
    reloop = new FakeReloop();
    store = createAttentiveStore({ request: reloop.request, isHidden: () => true });
    await store.refresh();
  });
  afterEach(() => {
    store.stop();
    vi.restoreAllMocks();
  });

  /** A small control (a drawing tool, «✓ Bien») that the bar covers most of, at the bottom left. */
  const SMALL_CONTROL_BOX = [16, 770, 70, 40];
  /** A list's row, as wide as the phone: the bar covers only its corner. */
  const ROW_BOX = [0, 740, 375, 92];

  /** Mounts the button with its bar where the phone puts it (bottom left) and a page control under it. */
  function mountOverControl(pageHeight: number, options: { controlIsFixed?: boolean; controlBox?: number[] } = {}) {
    const page = layOutPage({ pageHeight });
    const control = document.getElementById("herramienta")!;
    if (options.controlIsFixed) control.parentElement!.style.position = "fixed";
    const dock = mountAttentiveDock(document, store, { currentVid: null, now: () => NOW });
    page.place(bar(), [12, 764, 92, 36]);
    page.place(control, options.controlBox ?? SMALL_CONTROL_BOX);
    return dock;
  }

  it("does not hide part of the text of a multi-line choice", () => {
    document.body.innerHTML = '<main><button id="herramienta" aria-pressed="true">Usar lo guardado</button></main>';
    const dock = mountOverControl(1557, { controlBox: ROW_BOX });
    expect(
      sizeThatFits(document, dock),
      "ERROR: El interruptor tapa la opción. POR QUÉ: el texto de la decisión queda oculto. CÓMO: reservá los botones de selección en install.ts.",
    ).toBe("hidden");
  });

  it("mantiene legible una frase en el celular bajo la barra compacta", () => {
    document.body.innerHTML = '<main><p id="herramienta" data-script-phrase>Frase de solo lectura.</p></main>';
    const dock = mountOverControl(1557, { controlBox: ROW_BOX });
    expect(
      sizeThatFits(document, dock),
      "ERROR: Faro tapa las palabras. POR QUÉ: En el celular las líneas también se leen hasta el final. CÓMO: Protegé las frases de solo lectura.",
    ).toBe("hidden");
  });

  it("protege un renglón largo aunque el centro de la barra caiga entre dos renglones cortos", () => {
    document.body.innerHTML =
      '<main><p><span id="herramienta" data-script-phrase>Un renglón largo<br>Fin.</span></p></main>';
    const page = layOutPage({ pageHeight: 1557 });
    const phrase = document.getElementById("herramienta")!;
    const dock = mountAttentiveDock(document, store, { currentVid: null, now: () => NOW });
    page.place(bar(), [12, 764, 92, 36]);
    page.place(phrase, [12, 760, 224, 12]);
    phrase.getBoundingClientRect = () => new DOMRect(12, 760, 224, 40);
    const lines = [new DOMRect(12, 760, 224, 12), new DOMRect(12, 788, 28, 12)];
    phrase.getClientRects = () => Object.assign(lines, { item: (index: number) => lines[index] ?? null });
    expect(
      sizeThatFits(document, dock),
      "ERROR: El botón tapa parte de una frase. POR QUÉ: La última línea corta deja un hueco. CÓMO: Comprobá cada renglón en install.ts.",
    ).toBe("hidden");
  });

  it("deja libre una frase editable aunque ocupe solo una esquina del texto", () => {
    document.body.innerHTML =
      '<main><p id="herramienta" role="textbox" contenteditable="true">La última frase.</p></main>';
    const dock = mountOverControl(1557, { controlBox: ROW_BOX });
    expect(
      sizeThatFits(document, dock),
      "ERROR: Faro tapa la frase. POR QUÉ: El cursor y las palabras necesitan el ancho completo. CÓMO: Revisá los campos editables en install.ts.",
    ).toBe("hidden");
  });

  it.each(["select", "input", "textarea"])(
    "keeps the editing surface of a wide %s clear even when only its corner is under the dock",
    (tag) => {
      document.body.innerHTML = "<main><" + tag + ' id="herramienta"></' + tag + "></main>";
      const dock = mountOverControl(1557, { controlBox: [0, 785, 320, 40] });
      expect(
        sizeThatFits(document, dock),
        "ERROR: el interruptor tapa un campo. POR QUÉ: aunque cubra una esquina, puede tapar el selector nativo del teléfono. CÓMO: reservá el campo completo en install.ts.",
      ).toBe("hidden");
    },
  );

  it("deja entera la acción principal de la pantalla aunque solo le toque una esquina", () => {
    document.body.innerHTML = '<main><button id="herramienta" data-variant="default">Comentar en 00:12</button></main>';
    const dock = mountOverControl(1557, { controlBox: ROW_BOX });
    expect(
      sizeThatFits(document, dock),
      "ERROR: Faro tapa parte de la acción principal. POR QUÉ: en el reel tapaba el tiempo de «Comentar en…» en un celular. CÓMO: contá el botón principal entero en install.ts.",
    ).toBe("hidden");
  });

  it("no se esconde por una fila de una lista que pasa debajo al desplazar: solo le tapa una esquina", () => {
    const dock = mountOverControl(1557, { controlBox: ROW_BOX });
    const fits = sizeThatFits(document, dock);
    expect(
      fits,
      `ERROR: el botón quedó «${fits}» sobre una fila de una lista. POR QUÉ: en el celu las filas llenan la pantalla y Faro desaparecía (29/11/2026). CÓMO: en install.ts, un control que se va al desplazar cuenta solo si el botón le tapa una buena parte (COVERED_SHARE).`,
    ).toBe("light");
  });

  it("en una página que se desplaza no tapa un control chico que está debajo al abrirla", () => {
    const dock = mountOverControl(1557);
    const fits = sizeThatFits(document, dock);
    expect(
      fits,
      `ERROR: el botón quedó «${fits}» encima de un control chico (una herramienta de dibujo, «✓ Bien»). POR QUÉ: al abrir el video o el reel en el celu lo tapaba hasta desplazar la página (29/11/2026). CÓMO: en install.ts, contar los controles que se van al desplazar cuando el botón les tapa al menos COVERED_SHARE.`,
    ).toBe("hidden");
  });

  it("tampoco tapa la esquina de un botón («✓ Bien» bajo la luz sola, un 21 %)", () => {
    const dock = mountOverControl(1557, { controlBox: [60, 740, 100, 46] });
    const fits = sizeThatFits(document, dock);
    expect(
      fits,
      `ERROR: el botón quedó «${fits}» sobre la esquina de un botón. POR QUÉ: en el reel la luz sola tapaba la esquina de «✓ Bien» (29/11/2026). CÓMO: en install.ts, bajar COVERED_SHARE por debajo de lo que tapa (21 %) y por encima de una fila (menos del 10 %).`,
    ).toBe("hidden");
  });

  it("no cuenta un control escondido detrás de otra cosa (el «Eliminar» detrás de una fila)", () => {
    const page = layOutPage({ pageHeight: 1557 });
    const hiddenAction = document.getElementById("herramienta")!;
    const row = document.createElement("div");
    document.querySelector("main")!.append(row);
    const dock = mountAttentiveDock(document, store, { currentVid: null, now: () => NOW });
    page.place(bar(), [12, 764, 92, 36]);
    page.place(hiddenAction, [0, 740, 96, 92]);
    page.place(row, [0, 740, 375, 92]); // placed last: on top of the action
    const fits = sizeThatFits(document, dock);
    expect(
      fits,
      `ERROR: el botón quedó «${fits}» por un control que no se ve. POR QUÉ: la fila puede esconder su «Eliminar» y Faro desaparecía. CÓMO: en install.ts, contar un control solo si es lo primero que se ve en ese punto (sin contar el botón).`,
    ).toBe("light");
  });

  it("en el celu muestra solo la luz: el interruptor queda en el panel y no tapa texto", () => {
    const page = layOutPage({ pageHeight: 1557, viewportWidth: 390, viewportHeight: 844 });
    const dock = mountAttentiveDock(document, store, { currentVid: null, now: () => NOW });
    page.place(bar(), [292, 792, 82, 36]);
    page.place(document.getElementById("herramienta")!, [16, 20, 70, 40]); // nothing under the button
    expect(
      sizeThatFits(document, dock),
      "ERROR: en el celu el botón flotante ocupa la luz y el interruptor. POR QUÉ: tapa el doble de texto en la pantalla más chica (22/12/2026). CÓMO: en install.ts, por debajo de PHONE_MAX_WIDTH_PX el tamaño más grande es «light».",
    ).toBe("light");
  });

  it("en una página que no se desplaza sigue achicándose para no tapar un control", () => {
    const dock = mountOverControl(700);
    expect(sizeThatFits(document, dock)).toBe("hidden");
  });

  it("un control fijo (que no se va al desplazar) sigue contando", () => {
    const dock = mountOverControl(1557, { controlIsFixed: true });
    expect(sizeThatFits(document, dock)).toBe("hidden");
  });

  it("desconecta la barra anterior al volver a cargar Faro", async () => {
    const issue =
      "ERROR: Sigue activa la barra desmontada. POR QUÉ: Cada recarga acumularía respuestas a las teclas y al estado. CÓMO: Liberá la suscripción y los eventos en el desmontaje.";
    const unmount = mountDockOnPage(window, store);
    const oldSwitch = barSwitch();
    const oldPanel = panel();
    const initial = oldSwitch.getAttribute("aria-checked");
    toggle().click();
    expect(oldPanel.hidden, `${issue}`).toBe(false);
    unmount();
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    reloop.response = { enabled: initial !== "true" };
    await store.refresh();
    expect(oldSwitch.getAttribute("aria-checked"), `${issue}`).toBe(initial);
    expect(oldPanel.hidden, `${issue}`).toBe(false);
  });

  it("deja lugar abajo de la página para que el último control quede por encima del botón", () => {
    const unmount = mountDockOnPage(window, store);
    const page = layOutPage({ pageHeight: 1557 });
    page.place(bar(), [12, 764, 92, 36]);
    window.dispatchEvent(new Event("resize"));
    const reserve = parseFloat(document.body.style.paddingBottom) || 0;
    expect(
      reserve,
      "ERROR: la página no deja lugar abajo para el botón. POR QUÉ: al final de la página el botón tapa «Comentar» y lo pega al borde. CÓMO: mountDockOnPage reserva en el body el alto del botón y su margen cuando la página se desplaza.",
    ).toBeGreaterThanOrEqual(812 - 764);
    unmount();
    expect(document.body.style.paddingBottom).toBe("");
  });

  it("se sienta en el lugar que le guarda el chat del documento, sin sumar espacio a la página", () => {
    document.body.innerHTML = `<div data-attentive-room><span data-attentive-seat></span></div>`;
    const unmount = mountDockOnPage(window, store);
    const page = layOutPage({ pageHeight: 1557 });
    page.place(bar(), [12, 764, 92, 36]);
    const seat = document.querySelector<HTMLElement>("[data-attentive-seat]")!;
    page.place(seat, [200, 700, 92, 44]);
    window.dispatchEvent(new Event("resize"));
    const { right, bottom } = document.getElementById(DOCK_ROOT_ID)!.style;
    expect(
      { right, bottom, width: seat.style.width, room: reservedRoom() },
      `ERROR: Faro no quedó en su lugar del chat. POR QUÉ: en otro lado tapa las frases, y un espacio debajo despega el chat del borde. CÓMO: en install.ts, sit ubica a Faro sobre [data-attentive-seat] y reserveRoomBelow no reserva nada.`,
    ).toEqual({ right: `${375 - 292}px`, bottom: `${812 - 744}px`, width: "92px", room: 0 });
    unmount();
  });

  it("deja el lugar dentro de la columna del contenido, no en el body (la barra lateral sticky no se corta)", () => {
    const column = document.createElement("div");
    column.setAttribute("data-attentive-room", "");
    document.body.append(column);
    const unmount = mountDockOnPage(window, store);
    const page = layOutPage({ pageHeight: 1557 });
    page.place(bar(), [12, 764, 92, 36]);
    window.dispatchEvent(new Event("resize"));
    expect(
      { column: parseFloat(column.style.paddingBottom) || 0, body: document.body.style.paddingBottom },
      `ERROR: Faro reservó su lugar en el body. POR QUÉ: el lugar queda fuera del marco y la barra lateral (sticky) termina antes del final de la página, con un hueco blanco abajo (29/11/2026). CÓMO: en install.ts, reservá el lugar en el elemento [data-attentive-room] (la columna del contenido de SidebarLayout) y en el body solo si la página no tiene uno.`,
    ).toEqual({ column: expect.any(Number), body: "" });
    expect(parseFloat(column.style.paddingBottom)).toBeGreaterThanOrEqual(812 - 764);
    unmount();
    expect(column.style.paddingBottom).toBe("");
  });

  it.for([
    {
      position: "sticky",
      extra: 0,
      why: "esa barra baja con el contenido al llegar al final: el lugar de más desaparece y la página salta justo cuando se va a tocar un campo",
    },
    { position: "fixed", extra: 72, why: "esa barra no se va nunca y taparía el último control" },
  ])("al subir por una barra $position reserva $extra px más", ({ position, extra, why }) => {
    const unmount = mountDockOnPage(window, store);
    const page = layOutPage({ pageHeight: 1557 });
    const dockRoot = document.getElementById("reloop-atento")!;
    const [height, ownBottom] = [36, 12];
    page.place(bar(), () => [12, 812 - (parseFloat(dockRoot.style.bottom) || ownBottom) - height, 92, height]);
    window.dispatchEvent(new Event("resize"));
    const alone = parseFloat(document.body.style.paddingBottom);
    const footer = document.createElement("div");
    footer.style.position = position;
    document.querySelector("main")!.append(footer);
    page.place(footer, [0, 740, 375, 72]);
    window.dispatchEvent(new Event("resize")); // the button climbs over the bar
    window.dispatchEvent(new Event("resize")); // and the room is measured with it up there
    const lifted = parseFloat(dockRoot.style.bottom);
    const withBar = parseFloat(document.body.style.paddingBottom);
    unmount();
    expect(
      { lifted, room: withBar - alone },
      `ERROR: el lugar reservado al final de la página no es el que corresponde a una barra ${position}. POR QUÉ: ${why}. CÓMO: en reserveRoomBelow (reloop/web/src/attentive-dock/install.ts) sumá solo las barras fijas.`,
    ).toEqual({ lifted: 72 + 10, room: extra ? extra + 10 - ownBottom : 0 });
  });

  it("no agrega lugar en una página que entra entera en la pantalla", () => {
    const unmount = mountDockOnPage(window, store);
    const page = layOutPage({ pageHeight: 700 });
    page.place(bar(), [12, 764, 92, 36]);
    window.dispatchEvent(new Event("resize"));
    expect(document.body.style.paddingBottom).toBe("");
    unmount();
  });
});

/** The closed bar's size, and its margin from the window's right edge. */
const BAR_WIDTH = 108;
const BAR_HEIGHT = 36;
const BAR_MARGIN = 16;
const sidePanel = (): HTMLElement => document.querySelector<HTMLElement>("aside")!;
const commentButton = (): HTMLElement => document.getElementById("comentar")!;
const dockRoot = (): HTMLElement => document.getElementById(DOCK_ROOT_ID)!;
const dockSize = (): string =>
  dockRoot().classList.contains(DOCK_SIZE_CLASSES.hidden)
    ? "hidden"
    : dockRoot().classList.contains(DOCK_SIZE_CLASSES.light)
      ? "light"
      : "normal";

/** Places the closed bar where the dock's `right` puts it (16 px from the window's edge by default), at the bottom. */
function placeBar(page: ReturnType<typeof layOutPage>, viewportWidth: number, viewportHeight: number): void {
  page.place(bar(), () => {
    const right = parseFloat(dockRoot().style.right) || BAR_MARGIN;
    return [viewportWidth - right - BAR_WIDTH, viewportHeight - BAR_MARGIN - BAR_HEIGHT, BAR_WIDTH, BAR_HEIGHT];
  });
}

describe("el botón junto a un panel lateral (la columna de comentarios del video en la compu)", () => {
  let reloop: FakeReloop, store: ReturnType<typeof createAttentiveStore>;
  beforeEach(async () => {
    document.body.innerHTML =
      '<main><aside data-attentive-beside><button id="comentar">Comentar en 00:00:00:00</button></aside></main>';
    reloop = new FakeReloop();
    store = createAttentiveStore({ request: reloop.request, isHidden: () => true });
    await store.refresh();
  });
  afterEach(() => {
    store.stop();
    vi.restoreAllMocks();
  });

  it("en la compu se pone a la izquierda de la columna, a su lado, y se ve sin tapar «Comentar»", () => {
    const unmount = mountDockOnPage(window, store);
    const page = layOutPage({ pageHeight: 950, viewportWidth: 1864, viewportHeight: 950 });
    page.place(sidePanel(), [1482, 0, 382, 950]);
    page.place(commentButton(), [1505, 902, 343, 36]);
    placeBar(page, 1864, 950);
    window.dispatchEvent(new Event("resize"));
    const barBox = bar().getBoundingClientRect();
    const shown = dockSize();
    expect(
      { size: shown, besideColumn: barBox.right <= 1482 && barBox.right >= 1482 - 2 * BAR_MARGIN },
      `ERROR: en la página del video en la compu Faro quedó «${shown}» y no al lado de la columna de comentarios (su borde derecho en ${barBox.right}, la columna empieza en 1482). POR QUÉ: abajo a la derecha tapaba «Comentar» en todos sus tamaños y no aparecía nunca (30/11/2026). CÓMO: en install.ts, si un [data-attentive-beside] está debajo del lugar del botón y ocupa el lado derecho, correr el botón a su izquierda (right = ancho de la ventana - left de la columna + margen).`,
    ).toEqual({ size: "normal", besideColumn: true });
    unmount();
  });

  it("en el celu la columna va abajo, a todo el ancho: el botón queda en su lugar de siempre", () => {
    const unmount = mountDockOnPage(window, store);
    const page = layOutPage({ pageHeight: 1557 });
    page.place(sidePanel(), [0, 700, 375, 857]);
    page.place(commentButton(), [16, 1500, 343, 36]);
    placeBar(page, 375, 812);
    window.dispatchEvent(new Event("resize"));
    expect(
      dockRoot().style.right,
      "ERROR: en el celu Faro se corrió por la columna de comentarios. POR QUÉ: ahí la columna va abajo del video, a todo el ancho, y el botón tiene que quedar abajo a la derecha. CÓMO: en install.ts, correr el botón solo junto a un panel que ocupa el lado derecho de la ventana.",
    ).toBe("");
    unmount();
  });
});
