/**
 * The floating button's styles, injected once by `mountAttentiveDock`: the button carries them with it, so every page
 * gets it from the app's layout. Closed it is a small bar bottom right (name, status and switch) that
 * floats over the page; open, a panel above it. It stays under the pages' overlays (`--layer-attentive-dock`) and
 * hidden while the review's video fills the window. Chromium and WebKit: `-webkit-` prefixes next to the standard
 * properties, `svh` for the panel.
 *
 * It is plain DOM (no React), so it cannot use the shared components, but it looks like them: only ReUI's tokens of
 * `ui/theme.css` (`var(--popover)`, `var(--muted-foreground)`, `var(--primary)`…) and its radius (`var(--radius)`).
 * The bar, the message and the panel float like ReUI's popover (its surface here, its `shadow-md ring-1
 * ring-foreground/10` as Tailwind classes in `view.ts`); the light's button is ReUI's ghost icon button; the switch is
 * ReUI's (`input` off, `primary` on, a `background` thumb); the light's colors are the review status' tokens (on
 * `success`, working or starting `warning`, not reading `warning`, missing `destructive`, off `muted-foreground`).
 */
export const DOCK_ROOT_ID = "reloop-atento";
/**
 * The closed bar's sizes: `normal` (status and switch), `light` (the name and light, with the switch in the panel)
 * and `hidden` (not even the compact bar fits without covering a control, like the buttons under the video on a phone). It takes the biggest one that does not cover a control, at most the compact bar on a phone.
 */
export type DockSize = "normal" | "light" | "hidden";
export const DOCK_SIZE_CLASSES = { light: "fa-light-only", hidden: "fa-hidden" } as const;

/** How long the message after saving the switch stays (an error stays until the next try). */
export const DOCK_MESSAGE_MS = 6000;

/** How long the mouse rests on a control of the bar before its tooltip shows (the shared tooltip's `TOOLTIP_DELAY_MS`). */
export const DOCK_TOOLTIP_DELAY_MS = 400;

/** The classes of what floats (the bar, the message, the panel): ReUI popover's shadow and hairline ring. */
export const DOCK_FLOATING_CLASSES = "shadow-md ring-1 ring-foreground/10";

/** ReUI's focus ring (`focus-visible:ring-3 focus-visible:ring-ring/50`), as a shadow. */
const FOCUS_RING = "0 0 0 3px color-mix(in oklab,var(--ring) 50%,transparent)";

export const DOCK_CSS = `
#${DOCK_ROOT_ID}{--fa-luz:var(--muted-foreground);
  position:fixed;right:16px;bottom:calc(16px + env(safe-area-inset-bottom,0px));z-index:var(--layer-attentive-dock);display:flex;flex-direction:column;align-items:flex-end;gap:8px;
  max-width:calc(100vw - 32px);color:var(--popover-foreground);-webkit-text-size-adjust:100%;text-size-adjust:100%}
#${DOCK_ROOT_ID}[hidden],body.con-ventana-completa #${DOCK_ROOT_ID}{display:none}
#${DOCK_ROOT_ID}[data-estado=vivo]{--fa-luz:var(--success)}
#${DOCK_ROOT_ID}[data-estado=trab],#${DOCK_ROOT_ID}[data-estado=arranca],#${DOCK_ROOT_ID}[data-estado=sin]{--fa-luz:var(--warning)}
#${DOCK_ROOT_ID}[data-estado=falta]{--fa-luz:var(--destructive)}
#${DOCK_ROOT_ID} .fa-luz{position:relative;flex:none;width:8px;height:8px;border-radius:50%;background:var(--fa-luz)}
#${DOCK_ROOT_ID}[data-busy=true] .fa-luz{-webkit-animation:faPulso 1.6s ease-out infinite;animation:faPulso 1.6s ease-out infinite}
@-webkit-keyframes faPulso{0%{box-shadow:0 0 0 0 color-mix(in oklab,var(--fa-luz) 45%,transparent)}70%,100%{box-shadow:0 0 0 7px transparent}}
@keyframes faPulso{0%{box-shadow:0 0 0 0 color-mix(in oklab,var(--fa-luz) 45%,transparent)}70%,100%{box-shadow:0 0 0 7px transparent}}
#${DOCK_ROOT_ID} .fa-barra .fa-luz::after{content:"";position:absolute;top:-4px;right:-5px;width:7px;height:7px;border-radius:50%;border:2px solid var(--popover);background:var(--fa-marca);display:none}
#${DOCK_ROOT_ID}[data-finished=done]{--fa-marca:var(--success)}
#${DOCK_ROOT_ID}[data-finished=failed]{--fa-marca:var(--destructive)}
#${DOCK_ROOT_ID}[data-finished] .fa-barra .fa-luz::after{display:block}
#${DOCK_ROOT_ID} .fa-tip{position:absolute;right:0;bottom:calc(100% + 8px);z-index:1;box-sizing:border-box;width:-webkit-max-content;width:max-content;max-width:min(280px,calc(100vw - 32px));margin:0;padding:6px 12px;
  border-radius:6px;background:var(--foreground);color:var(--background);font-size:12px;line-height:1.4;overflow-wrap:anywhere;pointer-events:none}
#${DOCK_ROOT_ID} .fa-tip[hidden]{display:none}
#${DOCK_ROOT_ID} .fa-barra{position:relative;display:inline-flex;align-items:center;gap:.125rem;padding:.125rem;border-radius:var(--radius);background:var(--popover)}
#${DOCK_ROOT_ID} .fa-btn{display:flex;align-items:center;gap:.5rem;flex:none;min-height:2.5rem;margin:0;padding:.25rem .625rem;border:0;border-radius:calc(var(--radius) - 2px);
  background:transparent;color:inherit;font:inherit;cursor:pointer;outline:none;-webkit-tap-highlight-color:transparent;transition:background-color .15s}
#${DOCK_ROOT_ID} .fa-caption{display:grid;gap:.0625rem;text-align:left;font-size:.8125rem;font-weight:600;line-height:1.25;white-space:nowrap}
#${DOCK_ROOT_ID} .fa-status{font-size:.75rem;font-weight:400;color:var(--muted-foreground)}
#${DOCK_ROOT_ID} .fa-engine:not(:empty){display:inline-block;min-inline-size:4.5em}
#${DOCK_ROOT_ID} .fa-btn::after{content:"";width:.375rem;height:.375rem;border:solid currentColor;border-width:1.5px 1.5px 0 0;transform:translateY(.1rem) rotate(-45deg)}
#${DOCK_ROOT_ID} .fa-btn[aria-expanded=true]::after{transform:translateY(-.1rem) rotate(135deg)}
#${DOCK_ROOT_ID} .fa-btn:hover{background:var(--muted)}
#${DOCK_ROOT_ID} .fa-sw{position:relative;display:flex;align-items:center;justify-content:center;flex:none;width:44px;height:32px;margin:0;padding:0;border:0;border-radius:calc(var(--radius) - 2px);
  background:transparent;cursor:pointer;outline:none;-webkit-tap-highlight-color:transparent}
#${DOCK_ROOT_ID} .fa-pista{position:relative;display:block;box-sizing:border-box;width:32px;height:18.4px;border:1px solid transparent;border-radius:999px;background:var(--muted-foreground);transition:background-color .15s,box-shadow .15s}
#${DOCK_ROOT_ID} .fa-pista i{position:absolute;top:50%;left:0;width:16px;height:16px;margin-top:-8px;border-radius:50%;background:var(--background);transition:transform .15s}
#${DOCK_ROOT_ID} .fa-sw[aria-checked=true] .fa-pista{background:var(--primary)}
#${DOCK_ROOT_ID} .fa-sw[aria-checked=true] .fa-pista i{-webkit-transform:translateX(14px);transform:translateX(14px)}
#${DOCK_ROOT_ID} .fa-sw[aria-disabled=true]{cursor:progress}
#${DOCK_ROOT_ID} .fa-btn:focus-visible{box-shadow:${FOCUS_RING}}
#${DOCK_ROOT_ID} .fa-sw:focus-visible .fa-pista{border-color:var(--ring);box-shadow:${FOCUS_RING}}
#${DOCK_ROOT_ID} a:focus-visible,#${DOCK_ROOT_ID} summary:focus-visible{outline:none;border-radius:4px;box-shadow:${FOCUS_RING}}
#${DOCK_ROOT_ID} .fa-msg{box-sizing:border-box;max-width:min(320px,calc(100vw - 32px));margin:0;padding:8px 12px;border-radius:var(--radius);background:var(--popover);
  font-size:13px;font-weight:500;line-height:1.4;color:var(--warning-foreground);overflow-wrap:anywhere}
#${DOCK_ROOT_ID} .fa-msg[hidden]{display:none}
#${DOCK_ROOT_ID} .fa-panel{box-sizing:border-box;width:min(360px,calc(100vw - 32px));max-height:min(520px,calc(100svh - 120px));overflow:auto;-webkit-overflow-scrolling:touch;overscroll-behavior:contain;
  padding:12px 14px 14px;border-radius:var(--radius);background:var(--popover);font-size:14px;
  -webkit-animation:faAbre .1s ease-out;animation:faAbre .1s ease-out}
#${DOCK_ROOT_ID} .fa-panel[hidden]{display:none}
#${DOCK_ROOT_ID} .fa-providers{border:0;padding:0;min-width:0;margin:.625rem 0}
#${DOCK_ROOT_ID} .fa-providers legend{font-size:.75rem;color:var(--muted-foreground);padding:0;margin-bottom:.375rem}
#${DOCK_ROOT_ID} .fa-providers div{display:flex;gap:.25rem;background:var(--muted);border-radius:.625rem;padding:.1875rem}
#${DOCK_ROOT_ID} .fa-providers label{flex:1;min-width:0;position:relative;cursor:pointer}
#${DOCK_ROOT_ID} .fa-providers input{position:absolute;inset:0;width:100%;height:100%;opacity:0;margin:0;cursor:inherit}
#${DOCK_ROOT_ID} .fa-providers span{display:grid;height:100%;text-align:center;align-content:center;place-items:center;padding:.375rem;min-height:2.125rem;border-radius:.5rem;font-size:.8125rem;font-weight:500;color:var(--muted-foreground)}
#${DOCK_ROOT_ID} .fa-providers small{font-size:.75rem;line-height:1.3;font-weight:400;text-wrap:balance}
#${DOCK_ROOT_ID} .fa-providers input:checked+span{background:var(--popover);color:var(--popover-foreground);box-shadow:0 1px 3px #0002}
#${DOCK_ROOT_ID} .fa-providers input:focus-visible+span{outline:2px solid var(--ring)}
#${DOCK_ROOT_ID} .fa-providers input[aria-disabled=true]{cursor:progress}
@-webkit-keyframes faAbre{from{opacity:0;-webkit-transform:scale(.95);transform:scale(.95)}}
@keyframes faAbre{from{opacity:0;transform:scale(.95)}}
#${DOCK_ROOT_ID} .fa-cab{display:flex;align-items:center;gap:10px;min-height:32px}
#${DOCK_ROOT_ID} .fa-cab .fa-nom{font-size:14px;font-weight:500}
#${DOCK_ROOT_ID} .fa-cab .fa-ind{flex:1;min-width:0;font-size:12.5px;color:var(--muted-foreground);overflow-wrap:anywhere}
#${DOCK_ROOT_ID}[data-estado=trab] .fa-cab .fa-ind,#${DOCK_ROOT_ID}[data-estado=sin] .fa-cab .fa-ind,#${DOCK_ROOT_ID}[data-estado=falta] .fa-cab .fa-ind,#${DOCK_ROOT_ID}[data-estado=arranca] .fa-cab .fa-ind{color:var(--warning-foreground)}
#${DOCK_ROOT_ID} .fa-cab .fa-sw{display:none;margin-right:-8px}
#${DOCK_ROOT_ID}.fa-light-only .fa-cab .fa-sw{display:flex}
#${DOCK_ROOT_ID} .fa-det,#${DOCK_ROOT_ID} .fa-vacio{margin:8px 0 0;font-size:13px;line-height:1.45;color:var(--muted-foreground);overflow-wrap:anywhere}
#${DOCK_ROOT_ID} .fa-vacio[hidden]{display:none}
#${DOCK_ROOT_ID} .fa-lista{list-style:none;margin:12px 0 0;padding:12px 0 0;border-top:1px solid var(--border);display:grid;gap:14px}
#${DOCK_ROOT_ID} .fa-lista:empty{display:none}
#${DOCK_ROOT_ID} .fa-item{--fa-c:var(--warning);display:grid;grid-template-columns:auto minmax(0,1fr);column-gap:10px;row-gap:3px}
#${DOCK_ROOT_ID} .fa-item.done{--fa-c:var(--success)}#${DOCK_ROOT_ID} .fa-item.failed{--fa-c:var(--destructive)}
#${DOCK_ROOT_ID} .fa-item>i{grid-row:1/span 4;width:8px;height:8px;margin-top:5px;border-radius:50%;background:var(--fa-c)}
#${DOCK_ROOT_ID} .fa-item>*:not(i){grid-column:2}
#${DOCK_ROOT_ID} .fa-item .fa-it{margin:0;font-size:13.5px;font-weight:500;line-height:1.3;overflow-wrap:anywhere}
#${DOCK_ROOT_ID} .fa-item .fa-id{margin:0;font-size:12.5px;line-height:1.4;color:var(--muted-foreground);overflow-wrap:anywhere}
#${DOCK_ROOT_ID} .fa-item details{font-size:12.5px;color:var(--muted-foreground)}
#${DOCK_ROOT_ID} .fa-item summary{cursor:pointer;width:-webkit-max-content;width:max-content}
#${DOCK_ROOT_ID} .fa-item ol{margin:6px 0 0;padding-left:18px;display:grid;gap:3px}
#${DOCK_ROOT_ID} .fa-item a{justify-self:start;font-size:13px;font-weight:500;color:var(--primary);text-decoration:none;text-underline-offset:4px}
#${DOCK_ROOT_ID} .fa-item a:hover{text-decoration:underline}
#${DOCK_ROOT_ID} .fa-vivo{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0 0 0 0);-webkit-clip-path:inset(50%);clip-path:inset(50%);white-space:nowrap;border:0}
#${DOCK_ROOT_ID}.fa-light-only .fa-barra .fa-sw,#${DOCK_ROOT_ID}.fa-light-only .fa-status{display:none}
#${DOCK_ROOT_ID}.fa-light-only .fa-btn{min-height:2rem;gap:.375rem;padding:.25rem .5rem}
#${DOCK_ROOT_ID}.fa-light-only .fa-caption{font-size:.75rem}
#${DOCK_ROOT_ID}.fa-hidden{pointer-events:none}
#${DOCK_ROOT_ID}.fa-hidden .fa-panel{pointer-events:auto}
#${DOCK_ROOT_ID}.fa-hidden .fa-barra{visibility:hidden}
@media (max-width:640px){
  #${DOCK_ROOT_ID}{right:12px;bottom:calc(12px + env(safe-area-inset-bottom,0px));max-width:calc(100vw - 24px)}
  #${DOCK_ROOT_ID} .fa-panel{position:relative;left:calc(var(--fa-right,12px) - 12px);width:calc(100vw - 24px);max-height:calc(100svh - 96px)}
}
body:has([data-attentive-seat]) #${DOCK_ROOT_ID} .fa-barra{padding:0;background:transparent;box-shadow:none}
body:has([data-attentive-seat]) #${DOCK_ROOT_ID} .fa-btn{min-height:2.5rem;width:4.5rem;justify-content:center}
body:has([data-attentive-seat]) #${DOCK_ROOT_ID} .fa-tip{left:0;right:auto}
body:has([data-attentive-seat]) #${DOCK_ROOT_ID} :is(.fa-panel,.fa-msg){position:relative;left:max(0px,calc(100% + var(--fa-right,0px) - 100vw + 12px))}
@media (prefers-reduced-motion:reduce){
  #${DOCK_ROOT_ID} .fa-luz{-webkit-animation:none!important;animation:none!important}
  #${DOCK_ROOT_ID}[data-busy=true] .fa-luz{box-shadow:0 0 0 3px color-mix(in oklab,var(--fa-luz) 45%,transparent)}
  #${DOCK_ROOT_ID} .fa-panel{-webkit-animation:none;animation:none}
  #${DOCK_ROOT_ID} .fa-btn,#${DOCK_ROOT_ID} .fa-pista,#${DOCK_ROOT_ID} .fa-pista i{transition:none}
}
`;
