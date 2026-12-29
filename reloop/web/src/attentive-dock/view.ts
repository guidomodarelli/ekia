/**
 * The floating «Claude atento» button on the page. Closed it shows the name and status alongside the light (it
 * beats while Claude works and carries a mark when something just finished) and a switch to turn Claude atento on or
 * off right there. What the light means (the state, which video, the last step, done or failed) goes in its
 * accessible name and in its tooltip, in a live region, and in the panel that opens when the light is tapped (every video,
 * its steps, the link). It paints what `describeDock` says each time the store hears Reloop. Every text from outside
 * (titles, steps, reasons) goes in as plain text.
 */
import codex from "../comun/faro-codex.json";
import { DOCK_TEXTS, attentiveTurnedOnMessage } from "../comun/attentive-status";
import { ASSISTANT_PROVIDERS, isAssistantProvider, providerOf, type WatchUpdate } from "../comun/assistant-provider";
import { type DockDescription, type DockItem, describeDock } from "./model";
import type { AttentiveStore } from "./store";
import {
  DOCK_CSS,
  DOCK_FLOATING_CLASSES,
  DOCK_MESSAGE_MS,
  DOCK_ROOT_ID,
  DOCK_SIZE_CLASSES,
  DOCK_TOOLTIP_DELAY_MS,
  type DockSize,
} from "./styles";

/** Where the button lives: this page's video (to say «este video») and the clock. */
export interface DockOptions {
  currentVid: string | null;
  now: () => number;
}

/** The mounted button. */
export interface AttentiveDock {
  root: HTMLElement;
  unmount(): void;
  /** The closed bar (the light and the switch): what must not cover the page's controls. */
  bar: HTMLElement;
  open(): void;
  close(focusButton?: boolean): void;
  isOpen(): boolean;
  /** Moves up above a bar fixed at the bottom of the page (`bottom`: px from the bottom), or back with `null`. */
  liftTo(bottom: number | null): void;
  /** Moves left, beside a side panel of the page (`right`: px from the right), or back to its corner with `null`. */
  moveLeftTo(right: number | null): void;
  /** The closed bar's size, so it does not cover a control of the page. */
  setSize(size: DockSize): void;
  setEmbedded(embedded: boolean): void;
  size(): DockSize;
}

const codexModel = codex.model.replace(/^gpt-/, "GPT-").replace(/-astra$/, " Astra");
const codexEffort = codex.effort === "medium" ? "medio" : codex.effort;
const codexDetail = ` <small>(${codexModel} · esfuerzo ${codexEffort})</small>`;

const PANEL_ID = `${DOCK_ROOT_ID}-panel`;
/** The switch, in the bar and (when only the light fits) in the panel's header: one shows at a time. */
const SWITCH = `<button type="button" class="fa-sw" role="switch" aria-checked="false" aria-label="${DOCK_TEXTS.nombre}" data-atento-switch><span class="fa-pista" aria-hidden="true"><i></i></span></button>`;

const SKELETON = `
<div class="fa-panel ${DOCK_FLOATING_CLASSES}" id="${PANEL_ID}" data-atento-panel role="region" aria-label="${DOCK_TEXTS.nombre}" hidden>
  <div class="fa-cab"><span class="fa-luz" aria-hidden="true"></span><span class="fa-nom">${DOCK_TEXTS.nombre}</span><span class="fa-ind"></span>${SWITCH}</div>
  <fieldset class="fa-providers" hidden>
    <legend>Asistente para los próximos pedidos</legend>
    <div>${Object.entries(ASSISTANT_PROVIDERS)
      .map(
        ([value, label]) =>
          `<label><input type="radio" name="faro-provider" value="${value}"><span>${label}${value === "codex" ? codexDetail : ""}</span></label>`,
      )
      .join("")}</div>
  </fieldset>
  <p class="fa-det"></p>
  <ol class="fa-lista"></ol>
  <p class="fa-vacio">${DOCK_TEXTS.sinNada}</p>
</div>
<p class="fa-msg ${DOCK_FLOATING_CLASSES}" role="status" hidden></p>
<div class="fa-barra ${DOCK_FLOATING_CLASSES}" data-atento-barra>
  <button type="button" class="fa-btn" data-atento-abrir aria-expanded="false" aria-controls="${PANEL_ID}">
    <span class="fa-luz" aria-hidden="true"></span>
    <span class="fa-caption"><span>${DOCK_TEXTS.nombre}</span><span class="fa-status"><span class="fa-state"></span><span class="fa-engine"></span></span></span>
  </button>
  ${SWITCH}
  <p class="fa-tip" id="${DOCK_ROOT_ID}-tip" role="tooltip" data-slot="tooltip-content" hidden></p>
</div>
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

/** The control of the bar a pointer or focus event came from, if it has a tooltip (`data-tip`). */
const tipTargetOf = (event: Event): HTMLElement | null =>
  event.target instanceof Element ? event.target.closest<HTMLElement>("[data-tip]") : null;

/**
 * Puts the button on the page (once) and keeps it painted with what the store hears.
 *
 * @param doc the page.
 * @param store the page's reader of `GET /api/watch`.
 * @param options this page's video and the clock.
 */
export function mountAttentiveDock(doc: Document, store: AttentiveStore, options: DockOptions): AttentiveDock {
  const styleId = `${DOCK_ROOT_ID}-css`;
  const style = doc.getElementById(styleId) ?? doc.createElement("style");
  style.id = styleId;
  // Vite conserva el documento al actualizar la barra. Refrescá también la hoja que ya estaba montada.
  if (style.textContent !== DOCK_CSS) style.textContent = DOCK_CSS;
  if (!style.isConnected) doc.head.appendChild(style);
  const root = doc.createElement("div");
  root.id = DOCK_ROOT_ID;
  root.hidden = true;
  root.innerHTML = SKELETON;
  doc.body.appendChild(root);

  const $ = <T extends Element>(selector: string): T => root.querySelector<T>(selector)!;
  const panel = $<HTMLElement>("[data-atento-panel]"),
    bar = $<HTMLElement>("[data-atento-barra]"),
    toggle = $<HTMLButtonElement>("[data-atento-abrir]"),
    switches = [...root.querySelectorAll<HTMLButtonElement>("[data-atento-switch]")],
    providers = $<HTMLFieldSetElement>(".fa-providers"),
    choices = [...providers.querySelectorAll("input")],
    live = $<HTMLElement>(".fa-vivo"),
    tooltip = $<HTMLElement>(".fa-tip"),
    message = $<HTMLElement>(".fa-msg");
  let lastAnnouncement = "",
    lastListSignature = "",
    saving = false,
    /** The finished result the person already saw (opening the panel): its mark does not show again. */
    seenFinished = "",
    messageTimer: ReturnType<typeof setTimeout> | null = null,
    tooltipTimer: ReturnType<typeof setTimeout> | null = null,
    tooltipTarget: HTMLElement | null = null;

  /** Takes the bar's tooltip away (the pointer left, the focus moved, something was pressed or the panel opened). */
  function hideTooltip(): void {
    if (tooltipTimer) clearTimeout(tooltipTimer);
    tooltipTimer = null;
    tooltip.hidden = true;
    tooltipTarget?.removeAttribute("aria-describedby");
    tooltipTarget = null;
  }
  /** Shows what the control says in its `data-tip`, after `delayMs` (the keyboard focus shows it at once). */
  function showTooltip(target: HTMLElement, delayMs: number): void {
    hideTooltip();
    if (isOpen()) return; // the panel says it all, and the tip would cover it
    tooltipTarget = target;
    tooltipTimer = setTimeout(() => {
      if (!target.dataset.tip) return;
      tooltip.textContent = target.dataset.tip;
      tooltip.hidden = false;
      target.setAttribute("aria-describedby", tooltip.id);
    }, delayMs);
  }
  // like the shared tooltip: it opens with the mouse after a rest and with the keyboard focus, never with a touch
  bar.addEventListener("pointerover", (event) => {
    const target = tipTargetOf(event);
    if (target && event.pointerType === "mouse") showTooltip(target, DOCK_TOOLTIP_DELAY_MS);
  });
  bar.addEventListener("pointerout", hideTooltip);
  bar.addEventListener("pointerdown", hideTooltip);
  bar.addEventListener("focusin", (event) => {
    const target = tipTargetOf(event);
    if (target?.matches(":focus-visible")) showTooltip(target, 0);
  });
  bar.addEventListener("focusout", hideTooltip);

  function showMessage(text: string, staysUntilNextTry: boolean): void {
    if (messageTimer) clearTimeout(messageTimer);
    messageTimer = null;
    message.textContent = text;
    message.hidden = !text;
    if (text && !staysUntilNextTry) messageTimer = setTimeout(() => showMessage("", true), DOCK_MESSAGE_MS);
  }

  let current: DockDescription | null = null;
  let embedded = false;
  function paint(dock: DockDescription): void {
    current = dock;
    root.hidden = !dock.visible;
    if (!dock.visible) return;
    root.dataset.estado = dock.estado;
    root.dataset.busy = String(dock.busy);
    if (dock.finished && isOpen()) seenFinished = dock.finished.key; // the person is looking at it
    if (dock.finished && dock.finished.key !== seenFinished) root.dataset.finished = dock.finished.state;
    else delete root.dataset.finished;
    const idle = dock.estado === "vivo" || dock.estado === "off";
    $(".fa-cab .fa-ind").textContent = idle ? "" : dock.indicador;
    const status = dock.estado === "vivo" ? "Activo" : dock.estado === "trab" ? "Trabajando" : dock.indicador;
    const response = store.get();
    const provider = providerOf(response);
    const destination = embedded && response ? ASSISTANT_PROVIDERS[provider] : "";
    const caption = $(".fa-caption > span");
    const label = destination || DOCK_TEXTS.nombre;
    if (caption.textContent !== label) caption.textContent = label;
    providers.hidden = !response?.canChooseProvider;
    for (const choice of choices) {
      choice.checked = choice.value === (response?.pendingProvider ?? provider);
      choice.setAttribute("aria-disabled", String(saving));
    }
    const shown = response?.working ? response.workingProvider : provider;
    const engine = providers.hidden || !shown ? "" : ASSISTANT_PROVIDERS[shown];
    const prefix = engine ? `${status} · ` : status;
    $<HTMLElement>(".fa-status").hidden = idle && !engine;
    $(".fa-state").textContent = idle ? "" : prefix;
    $(".fa-engine").textContent = embedded ? "" : engine;
    const name = destination
      ? `${destination}. ${DOCK_TEXTS.nombre}: ${response?.working && engine ? prefix + engine : status}`
      : `${DOCK_TEXTS.nombre}: ${prefix}${engine}`;
    const detail = dock.destacado ? `${dock.destacado.titulo}. ${dock.destacado.detalle}` : "";
    toggle.dataset.tip = detail || `Ver actividad de ${DOCK_TEXTS.nombre}`;
    toggle.setAttribute("aria-label", detail ? `${name}. ${detail}` : name);
    if (tooltipTarget === toggle && !tooltip.hidden) tooltip.textContent = toggle.dataset.tip;
    for (const switchButton of switches) {
      switchButton.setAttribute("aria-checked", String(dock.enabled));
      switchButton.dataset.tip = dock.enabled ? DOCK_TEXTS.apagar : DOCK_TEXTS.prender;
      switchButton.setAttribute("aria-disabled", String(saving));
    }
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
    hideTooltip();
    panel.hidden = false;
    toggle.setAttribute("aria-expanded", "true");
    if (current) paint(current); // what just finished is seen now: its mark goes
  }
  function close(focusButton = false): void {
    if (!isOpen()) return;
    panel.hidden = true;
    toggle.setAttribute("aria-expanded", "false");
    if (focusButton) toggle.focus();
  }
  toggle.addEventListener("click", (event) => {
    if (isOpen()) return close();
    open();
    // The panel precedes the trigger in the tab order. Enter and Space should take the user inside.
    if (event.detail === 0 && !providers.hidden)
      choices.find((choice) => choice.checked)?.focus({ preventScroll: true });
  });
  function onKeyDown(event: KeyboardEvent) {
    if (event.key === "Escape") hideTooltip();
    if (event.key === "Escape" && isOpen()) close(true);
  }
  function onPointerDown(event: PointerEvent) {
    if (isOpen() && event.target instanceof Node && !root.contains(event.target)) close();
  }
  doc.addEventListener("keydown", onKeyDown);
  doc.addEventListener("pointerdown", onPointerDown);
  async function save(change: WatchUpdate): Promise<void> {
    if (saving) return;
    saving = true;
    root.setAttribute("aria-busy", "true");
    showMessage("", true);
    try {
      if ("provider" in change) {
        await store.setProvider(change.provider);
      } else {
        const response = await store.setSwitch(change.enabled);
        if (change.enabled && !isOpen()) showMessage(attentiveTurnedOnMessage(response), false);
      }
    } catch (saveError) {
      console.error("attentive-dock:view no se pudo guardar la configuración de Faro (PUT /api/watch)", saveError);
      showMessage(saveError instanceof Error && saveError.message ? saveError.message : DOCK_TEXTS.noSeGuardo, true);
    } finally {
      saving = false;
      root.setAttribute("aria-busy", "false");
      repaint();
    }
  }
  for (const switchButton of switches)
    switchButton.addEventListener(
      "click",
      () => void save({ enabled: switchButton.getAttribute("aria-checked") !== "true" }),
    );
  for (const choice of choices) {
    // No deshabilitar el radio nativo durante el envío. El foco debe seguir ahí para la próxima flecha.
    choice.addEventListener("click", (event) => {
      if (saving) event.preventDefault();
    });
    choice.addEventListener("change", () => {
      if (saving) return repaint();
      if (choice.checked && isAssistantProvider(choice.value)) void save({ provider: choice.value });
    });
  }

  const unsubscribe = store.subscribe(repaint);
  repaint();
  return {
    root,
    unmount() {
      unsubscribe();
      doc.removeEventListener("keydown", onKeyDown);
      doc.removeEventListener("pointerdown", onPointerDown);
      hideTooltip();
      if (messageTimer) clearTimeout(messageTimer);
      root.remove();
    },
    bar,
    open,
    close,
    liftTo(bottom) {
      root.style.bottom = bottom === null ? "" : `${Math.round(bottom)}px`;
    },
    moveLeftTo(right) {
      root.style.right = right === null ? "" : `${Math.round(right)}px`;
      root.style.setProperty("--fa-right", root.style.right);
    },
    setEmbedded(value) {
      if (embedded === value) return;
      embedded = value;
      repaint();
    },
    setSize(size) {
      root.classList.toggle(DOCK_SIZE_CLASSES.light, size === "light" || size === "hidden"); // hidden keeps the light's place
      root.classList.toggle(DOCK_SIZE_CLASSES.hidden, size === "hidden");
    },
    size: () =>
      root.classList.contains(DOCK_SIZE_CLASSES.hidden)
        ? "hidden"
        : root.classList.contains(DOCK_SIZE_CLASSES.light)
          ? "light"
          : "normal",
    isOpen,
  };
}
