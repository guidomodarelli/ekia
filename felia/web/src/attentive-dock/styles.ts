/**
 * The floating button's styles, injected once by `mountAttentiveDock`: the button carries them with it, so every page
 * only includes `/claude-atento.js`. Closed it is a small bar bottom left (the light and a small switch, no text) that
 * floats over the page; open, a panel above it. It stays under the pages' overlays (z-index 29: the library's bulk bar
 * is 30, the menus 70, the recorder 45) and hidden while the review's video fills the window. Chromium and WebKit:
 * `-webkit-` prefixes next to the standard properties, `svh` for the panel.
 */
export const DOCK_ROOT_ID = "felia-atento";
/**
 * The closed bar's sizes: `normal` (the light and the switch), `light` (only the light; the switch moves into the panel)
 * and `hidden` (not even the light fits without covering a control, like the buttons under the reel in Felia Lite,
 * `/lite/v/<id>`). It takes the biggest one that does not cover a control of the page.
 */
export type DockSize = "normal" | "light" | "hidden";
export const DOCK_SIZE_CLASSES = { light: "fa-light-only", hidden: "fa-hidden" } as const;

/** How long the message after saving the switch stays (an error stays until the next try). */
export const DOCK_MESSAGE_MS = 6000;

export const DOCK_CSS = `
#${DOCK_ROOT_ID}{--fa-ink:#121215;--fa-soft:#5e5c6e;--fa-mute:#7b798e;--fa-line:#d7d6e4;--fa-paper:#fff;--fa-luz:#b4b2c9;--fa-pulso:rgba(180,178,201,.45);--fa-foco:#321fad;
  position:fixed;left:16px;bottom:calc(16px + env(safe-area-inset-bottom,0px));z-index:var(--layer-attentive-dock,29);display:flex;flex-direction:column;align-items:flex-start;gap:8px;
  max-width:calc(100vw - 32px);font-family:'Bricolage Grotesque',system-ui,sans-serif;color:var(--fa-ink);-webkit-text-size-adjust:100%;text-size-adjust:100%}
#${DOCK_ROOT_ID}[hidden],body.con-ventana-completa #${DOCK_ROOT_ID}{display:none}
#${DOCK_ROOT_ID}[data-estado=vivo]{--fa-luz:#22C55E;--fa-pulso:rgba(34,197,94,.45)}
#${DOCK_ROOT_ID}[data-estado=trab],#${DOCK_ROOT_ID}[data-estado=arranca]{--fa-luz:#D97706;--fa-pulso:rgba(217,119,6,.45)}
#${DOCK_ROOT_ID}[data-estado=sin]{--fa-luz:#F59E0B}
#${DOCK_ROOT_ID}[data-estado=falta]{--fa-luz:#DC2626}
#${DOCK_ROOT_ID} .fa-luz{position:relative;flex:none;width:10px;height:10px;border-radius:50%;background:var(--fa-luz)}
#${DOCK_ROOT_ID}[data-busy=true] .fa-luz{-webkit-animation:faPulso 1.6s ease-out infinite;animation:faPulso 1.6s ease-out infinite}
@-webkit-keyframes faPulso{0%{box-shadow:0 0 0 0 var(--fa-pulso)}70%,100%{box-shadow:0 0 0 7px rgba(0,0,0,0)}}
@keyframes faPulso{0%{box-shadow:0 0 0 0 var(--fa-pulso)}70%,100%{box-shadow:0 0 0 7px rgba(0,0,0,0)}}
#${DOCK_ROOT_ID} .fa-barra .fa-luz::after{content:"";position:absolute;top:-4px;right:-5px;width:7px;height:7px;border-radius:50%;border:2px solid var(--fa-paper);background:var(--fa-marca);display:none}
#${DOCK_ROOT_ID}[data-finished=done]{--fa-marca:#16A34A}
#${DOCK_ROOT_ID}[data-finished=failed]{--fa-marca:#DC2626}
#${DOCK_ROOT_ID}[data-finished] .fa-barra .fa-luz::after{display:block}
#${DOCK_ROOT_ID} .fa-barra{display:-webkit-inline-box;display:inline-flex;align-items:center;height:36px;padding:0 2px;border:1px solid var(--fa-line);border-radius:999px;
  background:rgba(255,255,255,.92);-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px);box-shadow:0 6px 18px -10px rgba(18,18,21,.35)}
#${DOCK_ROOT_ID} .fa-btn{display:flex;align-items:center;justify-content:center;flex:none;width:34px;height:34px;margin:0;padding:0;border:0;border-radius:999px;
  background:transparent;color:inherit;font:inherit;cursor:pointer;-webkit-tap-highlight-color:transparent}
#${DOCK_ROOT_ID} .fa-sw{display:flex;align-items:center;justify-content:center;flex:none;width:40px;height:34px;margin:0;padding:0;border:0;border-radius:999px;
  background:transparent;cursor:pointer;-webkit-tap-highlight-color:transparent}
#${DOCK_ROOT_ID} .fa-pista{position:relative;display:block;width:30px;height:18px;border-radius:999px;background:#d7d6e4;transition:background .15s}
#${DOCK_ROOT_ID} .fa-pista i{position:absolute;top:2px;left:2px;width:14px;height:14px;border-radius:50%;background:#fff;box-shadow:0 1px 2px rgba(18,18,21,.3);transition:transform .15s}
#${DOCK_ROOT_ID} .fa-sw[aria-checked=true] .fa-pista{background:#16A34A}
#${DOCK_ROOT_ID} .fa-sw[aria-checked=true] .fa-pista i{-webkit-transform:translateX(12px);transform:translateX(12px)}
#${DOCK_ROOT_ID} .fa-sw:disabled{opacity:.6;cursor:default}
#${DOCK_ROOT_ID} .fa-btn:hover .fa-luz{outline:3px solid rgba(180,178,201,.35)}
#${DOCK_ROOT_ID} .fa-btn:focus-visible,#${DOCK_ROOT_ID} .fa-sw:focus-visible,#${DOCK_ROOT_ID} a:focus-visible,#${DOCK_ROOT_ID} summary:focus-visible{outline:2px solid var(--fa-foco);outline-offset:1px}
#${DOCK_ROOT_ID} .fa-msg{box-sizing:border-box;max-width:min(320px,calc(100vw - 32px));margin:0;padding:8px 12px;border:1px solid var(--fa-line);border-radius:12px;background:var(--fa-paper);
  box-shadow:0 12px 32px -14px rgba(18,18,21,.35);font-size:13px;font-weight:500;line-height:1.4;color:#92400E;overflow-wrap:anywhere}
#${DOCK_ROOT_ID} .fa-msg[hidden]{display:none}
#${DOCK_ROOT_ID} .fa-panel{box-sizing:border-box;width:min(360px,calc(100vw - 32px));max-height:min(520px,calc(100svh - 120px));overflow:auto;-webkit-overflow-scrolling:touch;overscroll-behavior:contain;
  padding:14px 16px 16px;border:1px solid var(--fa-line);border-radius:16px;background:var(--fa-paper);box-shadow:0 24px 60px -18px rgba(18,18,21,.4);
  -webkit-animation:faAbre .16s ease-out;animation:faAbre .16s ease-out}
#${DOCK_ROOT_ID} .fa-panel[hidden]{display:none}
@-webkit-keyframes faAbre{from{opacity:0;-webkit-transform:translateY(6px);transform:translateY(6px)}}
@keyframes faAbre{from{opacity:0;transform:translateY(6px)}}
#${DOCK_ROOT_ID} .fa-cab{display:flex;align-items:center;gap:10px;min-height:34px}
#${DOCK_ROOT_ID} .fa-cab .fa-nom{font-size:15px;font-weight:600}
#${DOCK_ROOT_ID} .fa-cab .fa-ind{flex:1;min-width:0;font-size:12.5px;color:var(--fa-mute);overflow-wrap:anywhere}
#${DOCK_ROOT_ID}[data-estado=vivo] .fa-cab .fa-ind{color:#15803D}
#${DOCK_ROOT_ID}[data-estado=trab] .fa-cab .fa-ind,#${DOCK_ROOT_ID}[data-estado=sin] .fa-cab .fa-ind,#${DOCK_ROOT_ID}[data-estado=falta] .fa-cab .fa-ind,#${DOCK_ROOT_ID}[data-estado=arranca] .fa-cab .fa-ind{color:#92400E}
#${DOCK_ROOT_ID} .fa-cab .fa-sw{display:none;margin-right:-8px}
#${DOCK_ROOT_ID}.fa-light-only .fa-cab .fa-sw{display:flex}
#${DOCK_ROOT_ID} .fa-det,#${DOCK_ROOT_ID} .fa-vacio{margin:8px 0 0;font-size:13px;line-height:1.45;color:var(--fa-soft);overflow-wrap:anywhere}
#${DOCK_ROOT_ID} .fa-vacio[hidden]{display:none}
#${DOCK_ROOT_ID} .fa-lista{list-style:none;margin:12px 0 0;padding:12px 0 0;border-top:1px solid #e7e6f0;display:grid;gap:14px}
#${DOCK_ROOT_ID} .fa-lista:empty{display:none}
#${DOCK_ROOT_ID} .fa-item{--fa-c:#D97706;display:grid;grid-template-columns:auto minmax(0,1fr);column-gap:10px;row-gap:3px}
#${DOCK_ROOT_ID} .fa-item.done{--fa-c:#16A34A}#${DOCK_ROOT_ID} .fa-item.failed{--fa-c:#DC2626}
#${DOCK_ROOT_ID} .fa-item>i{grid-row:1/span 4;width:8px;height:8px;margin-top:5px;border-radius:50%;background:var(--fa-c)}
#${DOCK_ROOT_ID} .fa-item>*:not(i){grid-column:2}
#${DOCK_ROOT_ID} .fa-item .fa-it{margin:0;font-size:13.5px;font-weight:600;line-height:1.3;overflow-wrap:anywhere}
#${DOCK_ROOT_ID} .fa-item .fa-id{margin:0;font-size:12.5px;line-height:1.4;color:var(--fa-soft);overflow-wrap:anywhere}
#${DOCK_ROOT_ID} .fa-item details{font-size:12.5px;color:var(--fa-soft)}
#${DOCK_ROOT_ID} .fa-item summary{cursor:pointer;color:var(--fa-mute);width:-webkit-max-content;width:max-content}
#${DOCK_ROOT_ID} .fa-item ol{margin:6px 0 0;padding-left:18px;display:grid;gap:3px}
#${DOCK_ROOT_ID} .fa-item a{justify-self:start;font-size:13px;font-weight:600;color:#15803D;text-decoration:underline;text-underline-offset:3px}
#${DOCK_ROOT_ID} .fa-item.working a,#${DOCK_ROOT_ID} .fa-item.requested a,#${DOCK_ROOT_ID} .fa-item.failed a{color:var(--fa-foco)}
#${DOCK_ROOT_ID} .fa-vivo{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0 0 0 0);-webkit-clip-path:inset(50%);clip-path:inset(50%);white-space:nowrap;border:0}
#${DOCK_ROOT_ID}.fa-light-only .fa-barra .fa-sw{display:none}
#${DOCK_ROOT_ID}.fa-hidden .fa-barra{visibility:hidden}
@media (max-width:640px){
  #${DOCK_ROOT_ID}{left:12px;bottom:calc(12px + env(safe-area-inset-bottom,0px));max-width:calc(100vw - 24px)}
  #${DOCK_ROOT_ID} .fa-panel{width:calc(100vw - 24px);max-height:calc(100svh - 96px)}
}
@media (prefers-reduced-motion:reduce){
  #${DOCK_ROOT_ID} .fa-luz{-webkit-animation:none!important;animation:none!important}
  #${DOCK_ROOT_ID}[data-busy=true] .fa-luz{box-shadow:0 0 0 3px var(--fa-pulso)}
  #${DOCK_ROOT_ID} .fa-panel{-webkit-animation:none;animation:none}
  #${DOCK_ROOT_ID} .fa-pista,#${DOCK_ROOT_ID} .fa-pista i{transition:none}
}
`;
