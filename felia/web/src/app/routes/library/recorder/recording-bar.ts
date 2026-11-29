/**
 * The recording's controls (like Loom): finish (with the clock inside), pause, start again, discard and, with a
 * camera, turn it on/off and change its corner. The same bar goes in the page and in Chrome's floating window
 * (Document Picture-in-Picture), which is another document: that is why it is built with plain DOM and not with React
 * (React listens to events on the root of the page's own document only).
 */
import type { CameraCorner, CameraSize } from "./compositor.ts";

/** What a tap on the bar asks for. */
export type BarAction = "stop" | "pause" | "restart" | "discard" | "camera" | "corner";

const ICONS = {
  pause:
    '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>',
  play: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 5v14l12-7z"/></svg>',
  restart:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>',
  trash:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/></svg>',
  camera:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><rect x="3" y="6.5" width="12.5" height="11" rx="2.5"/><path d="m15.5 10.5 5-3v9l-5-3z"/></svg>',
  cameraOff:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M15.5 9.5 19 7v10l-3.5-2.5M3 7h9a2 2 0 0 1 2 2v6M14 17H5a2 2 0 0 1-2-2V7M2 2l20 20"/></svg>',
  corner: (corner: CameraCorner) =>
    `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="2.5" y="4.5" width="19" height="15" rx="2.5"/><circle cx="${corner[1] === "l" ? 7.5 : 16.5}" cy="${corner[0] === "t" ? 9.5 : 14.5}" r="2.6" fill="currentColor" stroke="none"/></svg>`,
} as const;

/**
 * The bar's styles, put once in each document that has a bar. Its colors and radii are ReUI's tokens (`ui/theme.css`)
 * under the `dark` class: in the page the bar goes inside the recording layer, which is `dark`; the floating window
 * gets the page's styles and `dark` on its root (`recorder-controller.ts`). Its buttons look like ReUI's: `ghost`
 * (`--accent` on hover), and the soft `destructive` (its color at 20 %, 30 % on hover) for finishing, the camera on and
 * confirming.
 */
export const BAR_CSS = `.rb{display:inline-flex;align-items:center;gap:4px;padding:6px;border-radius:calc(var(--radius) + 4px);background:var(--popover);color:var(--popover-foreground);box-shadow:0 0 0 1px var(--border);font:500 13px 'Bricolage Grotesque',system-ui,sans-serif;-webkit-user-select:none;user-select:none;white-space:nowrap}
.rb button{display:flex;align-items:center;justify-content:center;gap:6px;width:32px;height:32px;flex:none;padding:0;border:0;border-radius:var(--radius);background:transparent;color:var(--muted-foreground);font:inherit;cursor:pointer;transition:background .12s,color .12s}
.rb button:hover{background:var(--accent);color:var(--accent-foreground)}.rb button svg{width:16px;height:16px;flex:none}
.rb .stop,.rb [data-a=camera].on,.rb button.warn{background:color-mix(in oklch,var(--destructive) 20%,transparent);color:var(--destructive)}
.rb .stop:hover,.rb [data-a=camera].on:hover,.rb button.warn:hover{background:color-mix(in oklch,var(--destructive) 30%,transparent);color:var(--destructive)}
.rb .stop{width:auto;height:32px;padding:0 12px 0 11px;gap:8px;font:500 13px 'Bricolage Grotesque',system-ui,sans-serif}
.rb .stop i{display:block;width:10px;height:10px;border-radius:calc(var(--radius) - 7px);background:currentColor}.rb .stop .t{min-width:34px;text-align:left}
.rb.paused .stop .t{animation:rbblink 1.2s infinite}.rb.paused [data-a=pause]{background:var(--foreground);color:var(--background)}
.rb .sep{width:1px;height:18px;margin:0 3px;background:var(--border);flex:none}
.rb [data-a=camera]{color:var(--foreground)}
.rb button.warn{width:auto;padding:0 12px}.rb .lb2{display:none}.rb button.warn .lb2{display:inline}
.rb.warning button:not(.warn):not(.stop),.rb.warning .sep{display:none}
@keyframes rbblink{50%{opacity:.3}}
@media (prefers-reduced-motion:reduce){.rb.paused .stop .t{animation:none}}`;

/**
 * The floating window's own styles (the whole window is the bar, or the live view with the bar under it), with
 * ReUI's dark tokens like the bar.
 */
export const PIP_CSS = `[hidden]{display:none!important}html,body{margin:0;height:100%;background:var(--popover);color:var(--popover-foreground);overflow:hidden;font-family:'Bricolage Grotesque',system-ui,sans-serif}
body{display:flex;flex-direction:column}
.mv{position:relative;flex:1;min-height:0;background:var(--background)}.mv video{display:block;width:100%;height:100%;object-fit:contain}
.mv .hit{position:absolute;width:26px;height:26px;padding:0;border:2px dashed color-mix(in oklch,var(--foreground) 85%,transparent);border-radius:50%;background:color-mix(in oklch,var(--background) 35%,transparent);cursor:pointer;opacity:0;transition:opacity .15s}
.mv:hover .hit{opacity:1}.mv .hit:hover{background:color-mix(in oklch,var(--foreground) 35%,transparent)}
.mv .hit[data-c=tl]{left:8px;top:8px}.mv .hit[data-c=tr]{right:8px;top:8px}.mv .hit[data-c=bl]{left:8px;bottom:8px}.mv .hit[data-c=br]{right:8px;bottom:8px}
.mv .hit.on{display:none}
.cd{position:absolute;inset:0;z-index:5;display:flex;align-items:center;justify-content:center;background:color-mix(in oklch,var(--popover) 82%,transparent);font:400 72px 'Bricolage Grotesque',system-ui,sans-serif}
body.pill .cd{font-size:28px;background:var(--popover)}
body.pill{justify-content:flex-start;align-items:flex-start;gap:10px;padding:10px 10px 0;box-sizing:border-box}
.bub{width:150px;height:150px;flex:none;margin-left:auto;margin-right:2px;border-radius:50%;overflow:hidden;background:var(--background);box-shadow:0 0 0 3px var(--foreground)}
.bub video{width:100%;height:100%;object-fit:cover;transform:scaleX(-1)}
.rb{transition:opacity .25s,filter .25s}html:not(:hover) .rb{opacity:.72;filter:grayscale(.55)}
.foot{flex:none;display:flex;justify-content:center;padding:6px}.foot .rb,body.pill .rb{box-shadow:none;background:transparent;padding:0}`;

/**
 * The bar's HTML.
 *
 * @param withCamera whether there is a camera bubble (its buttons show).
 * @param withCorner whether it can change corner (not when the camera hangs from the floating window).
 * @returns the HTML.
 */
export function barHtml(withCamera: boolean, withCorner = true): string {
  return `<div class="rb">
    <button type="button" class="stop" data-a="stop" title="Terminar y subir"><i></i><span class="t">0:00</span></button>
    <button type="button" data-a="pause" title="Pausar"></button>
    <button type="button" data-a="restart" title="Empezar de nuevo">${ICONS.restart}<span class="lb2">¿Empezar de nuevo?</span></button>
    <button type="button" data-a="discard" title="Descartar la grabación">${ICONS.trash}<span class="lb2">¿Descartar?</span></button>
    ${withCamera ? `<span class="sep"></span><button type="button" data-a="camera"></button>${withCorner ? `<button type="button" data-a="corner" title="Mover la cámara a otra esquina"></button>` : ""}` : ""}
  </div>`;
}

const CONFIRM_MS = 3000;

/**
 * Listens to a bar's taps. «Empezar de nuevo» and «Descartar» need two taps, so the take is not lost by accident.
 *
 * @param bar the `.rb` element.
 * @param onAction what each confirmed tap asks for.
 */
export function wireBar(bar: HTMLElement, onAction: (action: BarAction) => void): void {
  const timers = new WeakMap<HTMLElement, ReturnType<typeof setTimeout>>();
  bar.addEventListener("click", (event) => {
    const button = (event.target as Element).closest<HTMLButtonElement>("button[data-a]");
    if (!button) return;
    const action = button.dataset["a"] as BarAction;
    if (action === "restart" || action === "discard") {
      if (button.classList.contains("warn")) {
        button.classList.remove("warn");
        bar.classList.remove("warning");
        onAction(action);
        return;
      }
      button.classList.add("warn");
      bar.classList.add("warning");
      clearTimeout(timers.get(button));
      timers.set(
        button,
        setTimeout(() => {
          button.classList.remove("warn");
          bar.classList.remove("warning");
        }, CONFIRM_MS),
      );
      return;
    }
    onAction(action);
  });
}

/**
 * Paints a bar's state: paused or not, the camera on or off, its corner and the clock.
 *
 * @param bar the `.rb` element.
 * @param state what to show.
 */
export function paintBar(
  bar: HTMLElement,
  state: { paused: boolean; cameraSize: CameraSize; corner: CameraCorner; clock: string },
): void {
  bar.classList.toggle("paused", state.paused);
  const pause = bar.querySelector<HTMLElement>("[data-a=pause]");
  if (pause) {
    pause.innerHTML = state.paused ? ICONS.play : ICONS.pause;
    pause.title = state.paused ? "Seguir grabando" : "Pausar";
  }
  const camera = bar.querySelector<HTMLElement>("[data-a=camera]");
  if (camera) {
    const on = state.cameraSize !== "hidden";
    camera.innerHTML = on ? ICONS.camera : ICONS.cameraOff;
    camera.title = on ? "Cámara prendida · tocá para apagarla" : "Cámara apagada · tocá para prenderla";
    camera.classList.toggle("on", on);
    const corner = bar.querySelector<HTMLElement>("[data-a=corner]");
    if (corner) {
      corner.innerHTML = ICONS.corner(state.corner);
      corner.hidden = !on;
    }
  }
  const bubble = bar.ownerDocument.querySelector<HTMLElement>(".bub");
  if (bubble) bubble.hidden = state.cameraSize === "hidden";
  const clock = bar.querySelector(".t");
  if (clock && state.clock) clock.textContent = state.clock;
}
