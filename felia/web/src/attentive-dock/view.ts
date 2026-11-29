/**
 * The floating «Claude atento» button on the page: closed, the light, the general state and what Claude is doing (or
 * has just finished); open, the detail (which video, its steps, the link) and the switch. It paints what `describeDock`
 * says each time the store hears Felia. Every text from outside (titles, steps, reasons) goes in as plain text.
 */
import { DOCK_TEXTS, attentiveTurnedOnMessage } from "../comun/attentive-status";
import { type DockDescription, type DockItem, describeDock } from "./model";
import type { AttentiveStore } from "./store";
import { DOCK_CSS, DOCK_ROOT_ID, DOCK_SIZE_CLASSES, type DockSize } from "./styles";

/** Where the button lives: this page's video (to say «este video») and the clock. */
export interface DockOptions {
  currentVid: string | null;
  now: () => number;
}

/** The mounted button. */
export interface AttentiveDock {
  root: HTMLElement;
  open(): void;
  close(focusButton?: boolean): void;
  isOpen(): boolean;
  /** Moves up above a bar fixed at the bottom of the page (`bottom`: px from the bottom), or back with `null`. */
  liftTo(bottom: number | null): void;
  /** The closed button's size, so it does not cover a control of the page. */
  setSize(size: DockSize): void;
  size(): DockSize;
}

const PANEL_ID = `${DOCK_ROOT_ID}-panel`;
const CHEVRON =
  '<svg class="fa-flecha" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 15 6-6 6 6"/></svg>';

const SKELETON = `
<div class="fa-panel" id="${PANEL_ID}" data-atento-panel role="region" aria-label="${DOCK_TEXTS.nombre}" hidden>
  <div class="fa-cab"><span class="fa-luz" aria-hidden="true"></span><span class="fa-nom">${DOCK_TEXTS.nombre}</span><span class="fa-ind"></span>
    <button type="button" class="fa-sw" role="switch" aria-checked="false" data-atento-switch><i></i></button></div>
  <p class="fa-det"></p>
  <p class="fa-msg" role="status"></p>
  <ol class="fa-lista"></ol>
  <p class="fa-vacio">${DOCK_TEXTS.sinNada}</p>
</div>
<button type="button" class="fa-btn" data-atento-abrir aria-expanded="false" aria-controls="${PANEL_ID}">
  <span class="fa-luz" aria-hidden="true"></span>
  <span class="fa-txt"><span class="fa-linea"><b>${DOCK_TEXTS.nombre}</b><span aria-hidden="true">·</span><span class="fa-ind"></span></span><span class="fa-tit"></span><span class="fa-sub"></span></span>
  <span class="fa-corto"><b>Claude</b> · <span></span></span>${CHEVRON}
</button>
<span class="fa-vivo" aria-live="polite"></span>`;

function itemElement(doc: Document, item: DockItem): HTMLLIElement {
  const li = doc.createElement("li"),
    dot = doc.createElement("i"),
    title = doc.createElement("p"),
    detail = doc.createElement("p");
  li.className = `fa-item ${item.estado}`;
  dot.setAttribute("aria-hidden", "true");
  title.className = "fa-it";
  title.textContent = item.titulo;
  detail.className = "fa-id";
  detail.textContent = item.detalle;
  li.append(dot, title, detail);
  if (item.pasos.length > 1) {
    const details = doc.createElement("details"),
      summary = doc.createElement("summary"),
      list = doc.createElement("ol");
    summary.textContent = `${DOCK_TEXTS.pasos} (${item.pasos.length})`;
    for (const step of item.pasos) {
      const stepItem = doc.createElement("li");
      stepItem.textContent = step;
      list.appendChild(stepItem);
    }
    details.append(summary, list);
    li.appendChild(details);
  }
  if (item.enlace && item.enlaceTexto) {
    const link = doc.createElement("a");
    link.href = item.enlace;
    link.textContent = item.enlaceTexto;
    li.appendChild(link);
  }
  return li;
}

/**
 * Puts the button on the page (once) and keeps it painted with what the store hears.
 *
 * @param doc the page.
 * @param store the page's reader of `GET /api/atento`.
 * @param options this page's video and the clock.
 */
export function mountAttentiveDock(doc: Document, store: AttentiveStore, options: DockOptions): AttentiveDock {
  if (!doc.getElementById(`${DOCK_ROOT_ID}-css`)) {
    const style = doc.createElement("style");
    style.id = `${DOCK_ROOT_ID}-css`;
    style.textContent = DOCK_CSS;
    doc.head.appendChild(style);
  }
  const root = doc.createElement("div");
  root.id = DOCK_ROOT_ID;
  root.hidden = true;
  root.innerHTML = SKELETON;
  doc.body.appendChild(root);

  const $ = <T extends Element>(selector: string): T => root.querySelector<T>(selector)!;
  const panel = $<HTMLElement>("[data-atento-panel]"),
    toggle = $<HTMLButtonElement>("[data-atento-abrir]"),
    switchButton = $<HTMLButtonElement>("[data-atento-switch]"),
    live = $<HTMLElement>(".fa-vivo"),
    message = $<HTMLElement>(".fa-msg");
  let lastAnnouncement = "",
    lastListSignature = "",
    saving = false;

  function paint(dock: DockDescription): void {
    root.hidden = !dock.visible;
    if (!dock.visible) return;
    root.dataset.estado = dock.estado;
    for (const indicator of root.querySelectorAll(".fa-ind")) indicator.textContent = dock.indicador;
    $(".fa-tit").textContent = dock.destacado ? dock.destacado.titulo : "";
    $(".fa-sub").textContent = dock.destacado ? dock.destacado.detalle : "";
    $(".fa-corto span").textContent = dock.corto;
    toggle.title = dock.destacado
      ? `${dock.destacado.titulo}. ${dock.destacado.detalle}`
      : `${DOCK_TEXTS.nombre}: ${dock.indicador}`;
    toggle.setAttribute("aria-label", toggle.title); // the same name in every size (with only the light there is no text)
    switchButton.setAttribute("aria-checked", String(dock.prendido));
    switchButton.setAttribute("aria-label", dock.prendido ? DOCK_TEXTS.apagar : DOCK_TEXTS.prender);
    switchButton.disabled = saving;
    $(".fa-det").textContent = dock.detalle;
    const listSignature = JSON.stringify(dock.videos);
    if (listSignature !== lastListSignature) {
      // repainting only when it changed keeps an open «Qué hizo» open
      lastListSignature = listSignature;
      $(".fa-lista").replaceChildren(...dock.videos.map((item) => itemElement(doc, item)));
    }
    $<HTMLElement>(".fa-vacio").hidden = dock.videos.length > 0;
    if (dock.anuncio !== lastAnnouncement) {
      lastAnnouncement = dock.anuncio;
      live.textContent = dock.anuncio;
    }
  }
  const repaint = (): void =>
    paint(describeDock(store.get(), { nowMs: options.now(), currentVid: options.currentVid }));

  const isOpen = (): boolean => !panel.hidden;
  function open(): void {
    panel.hidden = false;
    toggle.setAttribute("aria-expanded", "true");
  }
  function close(focusButton = false): void {
    if (!isOpen()) return;
    panel.hidden = true;
    toggle.setAttribute("aria-expanded", "false");
    if (focusButton) toggle.focus();
  }
  toggle.addEventListener("click", () => (isOpen() ? close() : open()));
  doc.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && isOpen()) close(true);
  });
  doc.addEventListener("pointerdown", (event) => {
    if (isOpen() && event.target instanceof Node && !root.contains(event.target)) close();
  });
  switchButton.addEventListener("click", async () => {
    const turnOn = switchButton.getAttribute("aria-checked") !== "true";
    saving = true;
    message.textContent = DOCK_TEXTS.guardando;
    try {
      const response = await store.setSwitch(turnOn);
      message.textContent = turnOn ? attentiveTurnedOnMessage(response) : "";
    } catch (saveError) {
      console.error(
        `attentive-dock:view no se pudo ${turnOn ? "prender" : "apagar"} Claude atento (PUT /api/atento)`,
        saveError,
      );
      message.textContent = saveError instanceof Error && saveError.message ? saveError.message : DOCK_TEXTS.noSeGuardo;
    } finally {
      saving = false;
      repaint();
    }
  });

  store.subscribe(repaint);
  repaint();
  return {
    root,
    open,
    close,
    liftTo(bottom) {
      root.style.bottom = bottom === null ? "" : `${Math.round(bottom)}px`;
    },
    setSize(size) {
      root.classList.toggle(DOCK_SIZE_CLASSES.minimo, size === "minimo");
      root.classList.toggle(DOCK_SIZE_CLASSES.luz, size === "luz" || size === "oculto"); // hidden keeps the light's place
      root.classList.toggle(DOCK_SIZE_CLASSES.oculto, size === "oculto");
    },
    size: () =>
      root.classList.contains(DOCK_SIZE_CLASSES.oculto)
        ? "oculto"
        : root.classList.contains(DOCK_SIZE_CLASSES.luz)
          ? "luz"
          : root.classList.contains(DOCK_SIZE_CLASSES.minimo)
            ? "minimo"
            : "completo",
    isOpen,
  };
}
