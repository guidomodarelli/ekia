/**
 * The floating button's styles, injected once by `mountAttentiveDock`: the button carries them with it, so every page
 * only includes `/claude-atento.js`. It floats over the page (its own surface, compact), bottom left, under the pages'
 * overlays (z-index 29: the library's bulk bar is 30, the menus 70, the recorder 45) and hidden while the review's video
 * fills the window. Chromium and WebKit: `-webkit-` prefixes next to the standard properties, `svh` for the panel.
 */
export const DOCK_ROOT_ID = "felia-atento";
/**
 * The closed button's sizes: `completo` (light, state, title and detail), `minimo` (the light and a short text, always on the
 * phone), `luz` (only the light) and `oculto` (not even the light fits without covering a control, like the buttons under
 * the reel in Felia Lite, `/lite/v/<id>`). It takes the biggest one that does not cover a control of the page.
 */
export type DockSize = "completo" | "minimo" | "luz" | "oculto";
export const DOCK_SIZE_CLASSES = { minimo: "fa-min", luz: "fa-luzsola", oculto: "fa-oculto" } as const;

export const DOCK_CSS = `
#${DOCK_ROOT_ID}{--fa-ink:#121215;--fa-soft:#5e5c6e;--fa-mute:#7b798e;--fa-line:#d7d6e4;--fa-paper:#fff;--fa-hover:#f1f0f7;--fa-luz:#b4b2c9;--fa-pulso:rgba(180,178,201,.45);
  position:fixed;left:16px;bottom:calc(16px + env(safe-area-inset-bottom,0px));z-index:29;display:flex;flex-direction:column;align-items:flex-start;gap:8px;
  max-width:calc(100vw - 32px);font-family:'Bricolage Grotesque',system-ui,sans-serif;color:var(--fa-ink);-webkit-text-size-adjust:100%;text-size-adjust:100%}
#${DOCK_ROOT_ID}[hidden],body.con-ventana-completa #${DOCK_ROOT_ID}{display:none}
#${DOCK_ROOT_ID}[data-estado=vivo]{--fa-luz:#22C55E;--fa-pulso:rgba(34,197,94,.45)}
#${DOCK_ROOT_ID}[data-estado=trab],#${DOCK_ROOT_ID}[data-estado=arranca]{--fa-luz:#D97706;--fa-pulso:rgba(217,119,6,.45)}
#${DOCK_ROOT_ID}[data-estado=sin]{--fa-luz:#F59E0B}
#${DOCK_ROOT_ID}[data-estado=falta]{--fa-luz:#DC2626}
#${DOCK_ROOT_ID} .fa-luz{flex:none;width:9px;height:9px;border-radius:50%;background:var(--fa-luz)}
#${DOCK_ROOT_ID}[data-estado=vivo] .fa-luz,#${DOCK_ROOT_ID}[data-estado=trab] .fa-luz,#${DOCK_ROOT_ID}[data-estado=arranca] .fa-luz{-webkit-animation:faPulso 2s ease-out infinite;animation:faPulso 2s ease-out infinite}
@-webkit-keyframes faPulso{0%{box-shadow:0 0 0 0 var(--fa-pulso)}70%,100%{box-shadow:0 0 0 7px rgba(0,0,0,0)}}
@keyframes faPulso{0%{box-shadow:0 0 0 0 var(--fa-pulso)}70%,100%{box-shadow:0 0 0 7px rgba(0,0,0,0)}}
#${DOCK_ROOT_ID} .fa-btn{display:flex;align-items:center;gap:10px;box-sizing:border-box;max-width:min(340px,calc(100vw - 32px));min-height:44px;padding:8px 12px 8px 14px;
  border:1px solid var(--fa-line);border-radius:14px;background:var(--fa-paper);color:inherit;font:inherit;text-align:left;cursor:pointer;
  box-shadow:0 12px 32px -14px rgba(18,18,21,.35);-webkit-tap-highlight-color:transparent;transition:border-color .15s,box-shadow .15s}
#${DOCK_ROOT_ID} .fa-btn:hover{border-color:#b4b2c9}
#${DOCK_ROOT_ID} .fa-btn:focus-visible,#${DOCK_ROOT_ID} .fa-sw:focus-visible,#${DOCK_ROOT_ID} a:focus-visible,#${DOCK_ROOT_ID} summary:focus-visible{outline:2px solid #321fad;outline-offset:2px}
#${DOCK_ROOT_ID} .fa-txt{display:grid;gap:2px;min-width:0;flex:1}
#${DOCK_ROOT_ID} .fa-linea{display:flex;align-items:baseline;gap:6px;min-width:0;font-size:12.5px;line-height:1.3;color:var(--fa-mute);white-space:nowrap}
#${DOCK_ROOT_ID} .fa-linea b{font-weight:600;color:var(--fa-ink)}
#${DOCK_ROOT_ID} .fa-linea .fa-ind{min-width:0;overflow:hidden;text-overflow:ellipsis}
#${DOCK_ROOT_ID}[data-estado=vivo] .fa-ind{color:#15803D}
#${DOCK_ROOT_ID}[data-estado=trab] .fa-ind,#${DOCK_ROOT_ID}[data-estado=sin] .fa-ind,#${DOCK_ROOT_ID}[data-estado=falta] .fa-ind,#${DOCK_ROOT_ID}[data-estado=arranca] .fa-ind{color:#92400E}
#${DOCK_ROOT_ID} .fa-tit{font-size:13.5px;font-weight:600;line-height:1.3;overflow-wrap:anywhere;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;line-clamp:2;overflow:hidden}
#${DOCK_ROOT_ID} .fa-sub{font-size:12.5px;line-height:1.35;color:var(--fa-soft);overflow-wrap:anywhere;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;line-clamp:2;overflow:hidden}
#${DOCK_ROOT_ID} .fa-tit:empty,#${DOCK_ROOT_ID} .fa-sub:empty{display:none}
#${DOCK_ROOT_ID} .fa-corto{display:none;font-size:13px;font-weight:500;white-space:nowrap}
#${DOCK_ROOT_ID} .fa-corto b{font-weight:600}
#${DOCK_ROOT_ID} .fa-flecha{flex:none;width:16px;height:16px;color:var(--fa-mute);transition:transform .15s}
#${DOCK_ROOT_ID} .fa-btn[aria-expanded=true] .fa-flecha{transform:rotate(180deg)}
#${DOCK_ROOT_ID} .fa-panel{box-sizing:border-box;width:min(360px,calc(100vw - 32px));max-height:min(520px,calc(100svh - 120px));overflow:auto;-webkit-overflow-scrolling:touch;overscroll-behavior:contain;
  padding:14px 16px 16px;border:1px solid var(--fa-line);border-radius:16px;background:var(--fa-paper);box-shadow:0 24px 60px -18px rgba(18,18,21,.4);
  -webkit-animation:faAbre .16s ease-out;animation:faAbre .16s ease-out}
#${DOCK_ROOT_ID} .fa-panel[hidden]{display:none}
@-webkit-keyframes faAbre{from{opacity:0;-webkit-transform:translateY(6px);transform:translateY(6px)}}
@keyframes faAbre{from{opacity:0;transform:translateY(6px)}}
#${DOCK_ROOT_ID} .fa-cab{display:flex;align-items:center;gap:10px}
#${DOCK_ROOT_ID} .fa-cab .fa-nom{font-size:15px;font-weight:600}
#${DOCK_ROOT_ID} .fa-cab .fa-ind{flex:1;min-width:0;font-size:12.5px;color:var(--fa-mute);overflow-wrap:anywhere}
#${DOCK_ROOT_ID} .fa-sw{position:relative;flex:none;width:44px;height:26px;padding:0;border:0;border-radius:999px;background:#d7d6e4;cursor:pointer;transition:background .15s}
#${DOCK_ROOT_ID} .fa-sw i{position:absolute;top:3px;left:3px;width:20px;height:20px;border-radius:50%;background:#fff;box-shadow:0 1px 3px rgba(18,18,21,.25);transition:transform .15s}
#${DOCK_ROOT_ID} .fa-sw[aria-checked=true]{background:#16A34A}
#${DOCK_ROOT_ID} .fa-sw[aria-checked=true] i{-webkit-transform:translateX(18px);transform:translateX(18px)}
#${DOCK_ROOT_ID} .fa-sw:disabled{opacity:.6;cursor:default}
#${DOCK_ROOT_ID} .fa-det,#${DOCK_ROOT_ID} .fa-msg,#${DOCK_ROOT_ID} .fa-vacio{margin:8px 0 0;font-size:13px;line-height:1.45;color:var(--fa-soft);overflow-wrap:anywhere}
#${DOCK_ROOT_ID} .fa-msg{color:#92400E;font-weight:500}
#${DOCK_ROOT_ID} .fa-msg:empty,#${DOCK_ROOT_ID} .fa-vacio[hidden]{display:none}
#${DOCK_ROOT_ID} .fa-lista{list-style:none;margin:12px 0 0;padding:12px 0 0;border-top:1px solid #e7e6f0;display:grid;gap:14px}
#${DOCK_ROOT_ID} .fa-lista:empty{display:none}
#${DOCK_ROOT_ID} .fa-item{--fa-c:#D97706;display:grid;grid-template-columns:auto minmax(0,1fr);column-gap:10px;row-gap:3px}
#${DOCK_ROOT_ID} .fa-item.listo{--fa-c:#16A34A}#${DOCK_ROOT_ID} .fa-item.no_pudo{--fa-c:#DC2626}
#${DOCK_ROOT_ID} .fa-item>i{grid-row:1/span 4;width:8px;height:8px;margin-top:5px;border-radius:50%;background:var(--fa-c)}
#${DOCK_ROOT_ID} .fa-item>*:not(i){grid-column:2}
#${DOCK_ROOT_ID} .fa-item .fa-it{margin:0;font-size:13.5px;font-weight:600;line-height:1.3;overflow-wrap:anywhere}
#${DOCK_ROOT_ID} .fa-item .fa-id{margin:0;font-size:12.5px;line-height:1.4;color:var(--fa-soft);overflow-wrap:anywhere}
#${DOCK_ROOT_ID} .fa-item details{font-size:12.5px;color:var(--fa-soft)}
#${DOCK_ROOT_ID} .fa-item summary{cursor:pointer;color:var(--fa-mute);width:-webkit-max-content;width:max-content}
#${DOCK_ROOT_ID} .fa-item ol{margin:6px 0 0;padding-left:18px;display:grid;gap:3px}
#${DOCK_ROOT_ID} .fa-item a{justify-self:start;font-size:13px;font-weight:600;color:#15803D;text-decoration:underline;text-underline-offset:3px}
#${DOCK_ROOT_ID} .fa-item.trabajando a,#${DOCK_ROOT_ID} .fa-item.pedido a,#${DOCK_ROOT_ID} .fa-item.no_pudo a{color:#321fad}
#${DOCK_ROOT_ID} .fa-vivo{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0 0 0 0);-webkit-clip-path:inset(50%);clip-path:inset(50%);white-space:nowrap;border:0}
#${DOCK_ROOT_ID}.fa-min .fa-btn,#${DOCK_ROOT_ID}.fa-luzsola .fa-btn{min-height:36px;gap:8px;padding:6px 10px 6px 12px;border-radius:999px}
#${DOCK_ROOT_ID}.fa-min .fa-txt,#${DOCK_ROOT_ID}.fa-min .fa-flecha,#${DOCK_ROOT_ID}.fa-luzsola .fa-txt,#${DOCK_ROOT_ID}.fa-luzsola .fa-flecha,#${DOCK_ROOT_ID}.fa-luzsola .fa-corto{display:none}
#${DOCK_ROOT_ID}.fa-min .fa-corto{display:inline}
#${DOCK_ROOT_ID}.fa-luzsola .fa-btn{justify-content:center;width:36px;padding:0}
#${DOCK_ROOT_ID}.fa-oculto .fa-btn{visibility:hidden}
@media (max-width:640px){
  #${DOCK_ROOT_ID}{left:12px;bottom:calc(12px + env(safe-area-inset-bottom,0px));max-width:calc(100vw - 24px)}
  #${DOCK_ROOT_ID} .fa-btn{min-height:36px;gap:8px;padding:6px 10px 6px 12px;border-radius:999px}
  #${DOCK_ROOT_ID} .fa-txt,#${DOCK_ROOT_ID} .fa-flecha{display:none}
  #${DOCK_ROOT_ID} .fa-corto{display:inline}
  #${DOCK_ROOT_ID} .fa-panel{width:calc(100vw - 24px);max-height:calc(100svh - 96px)}
}
@media (prefers-reduced-motion:reduce){
  #${DOCK_ROOT_ID} .fa-luz{-webkit-animation:none!important;animation:none!important}
  #${DOCK_ROOT_ID} .fa-panel{-webkit-animation:none;animation:none}
  #${DOCK_ROOT_ID} .fa-btn,#${DOCK_ROOT_ID} .fa-flecha,#${DOCK_ROOT_ID} .fa-sw,#${DOCK_ROOT_ID} .fa-sw i{transition:none}
}
`;
