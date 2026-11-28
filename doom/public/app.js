// DOOM · biblioteca: carpetas, fijados, selección de varios videos y acciones en grupo.
const $ = s => document.querySelector(s);
let tok = localStorage.getItem("doom_token") || "", me = null;
const api = (p, o = {}) => fetch(p, { cache: "no-store", ...o, headers: { ...(o.headers || {}), authorization: "Bearer " + tok } });   // no-store: al volver atrás el navegador usaría la lista vieja que tiene guardada
const apiJ = async (p, o) => { const r = await api(p, o), d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error || "No se pudo"); return d; };
const ini = n => (n || "?").split(" ").map(w => w[0]).slice(0, 2).join("").toUpperCase();
const fmt = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const toastErr = t => { const d = document.createElement("div"); d.className = "toast"; d.style.cssText = "background:#ff4d5e;cursor:pointer;max-width:90vw"; d.textContent = t + "  (tocá para cerrar)"; d.onclick = () => d.remove(); document.body.appendChild(d); };
const toast = t => { const d = document.createElement("div"); d.className = "toast"; d.textContent = t; document.body.appendChild(d); setTimeout(() => d.remove(), 2600); };
const ago = d => { const s = (Date.now() - new Date(d)) / 1000; if (s < 3600) return `hace ${Math.max(1, Math.round(s / 60))} min`; if (s < 86400) return `hace ${Math.round(s / 3600)} h`; const x = Math.round(s / 86400); return x < 30 ? `hace ${x} día${x > 1 ? "s" : ""}` : `hace ${Math.round(x / 30)} mes${x >= 60 ? "es" : ""}`; };
const plural = (n, a, b) => `${n} ${n === 1 ? a : b}`;
const copy = t => navigator.clipboard.writeText(t).then(() => true, () => false);
const IC = {
  pin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M9 4h6l-1 6 3 3H7l3-3zM12 13v7"/></svg>',
  link: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/></svg>',
  more: '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="5.5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="18.5" cy="12" r="1.7"/></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>',
  folder: '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>',
  folderSm: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>',
  home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m10 9.5 4.5 2.5-4.5 2.5z"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/></svg>',
  sel: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="4" y="4" width="16" height="16" rx="4"/><path d="m8.5 12 2.5 2.5 4.5-5"/></svg>',
};
const STATES = [["revisar", "Revisar", "#F59E0B"], ["hacer de nuevo", "Hacer de nuevo", "#F97316"], ["rechazado", "Rechazado", "#EF4444"], ["aprobado", "Aprobado", "#22C55E"]];
const CHIP = { revisar: "bg-[#FEF3C7] text-[#92400E]", pendiente: "bg-[#FEF3C7] text-[#92400E]", "hacer de nuevo": "bg-[#FFEDD5] text-[#C2410C]", rechazado: "bg-[#FEE2E2] text-[#B91C1C]", aprobado: "bg-[#DCFCE7] text-[#15803D]" };
const PAGE = 24;
let all = [], folders = [], cur = null, shown = {}, order = [], lastClick = null, dragging = null;
const sel = new Set(), cargadas = new Set();   // cargadas: miniaturas ya vistas, para que al redibujar no parpadeen
const byNew = (a, b) => String(b.created).localeCompare(String(a.created));
const byPin = (a, b) => String(b.pinnedAt).localeCompare(String(a.pinnedAt));
const sortV = l => l.filter(v => v.pinnedAt).sort(byPin).concat(l.filter(v => !v.pinnedAt).sort(byNew));   // fijados primero
const folderOf = v => v.folder && folders.some(f => f.id === v.folder) ? v.folder : null;
const fName = id => (folders.find(f => f.id === id) || {}).name || "Biblioteca";
const vidOf = id => all.find(v => v.vid === id);
// subcarpetas: cada carpeta puede tener parent; "Anteriores" (old) guarda versiones ya rehechas y no suma en los conteos
const parentOf = f => f && f.parent && folders.some(x => x.id === f.parent) ? f.parent : null;
const kids = id => folders.filter(f => parentOf(f) === (id || null));
const chain = id => { const out = []; let f = folders.find(x => x.id === id); while (f && out.length < 20) { out.unshift(f); f = folders.find(x => x.id === parentOf(f)); } return out; };   // de la raíz a la carpeta
const under = id => { const s = new Set([id]); let grow = true; while (grow) { grow = false; for (const f of folders) if (!s.has(f.id) && s.has(parentOf(f))) { s.add(f.id); grow = true; } } return s; };   // la carpeta y todas sus subcarpetas
const isOld = id => !!id && chain(id).some(f => f.old);
const inside = id => { const s = under(id), old = isOld(id); return all.filter(v => s.has(folderOf(v)) && (old || !isOld(folderOf(v)))); };
// filtro por estado (en todas las vistas) y color sobre la miniatura
const FILTS = [["", "Todos"], ["sin", "Sin estado"], ["revisar", "Revisar"], ["hacer de nuevo", "Hacer de nuevo"], ["rechazado", "Rechazado"], ["aprobado", "Aprobado"]];
const TINT = { revisar: "st-rev", "hacer de nuevo": "st-redo", rechazado: "st-rej", aprobado: "st-ok" };
let fil = new URLSearchParams(location.search).get("estado") || "";
const pass = v => !fil || (fil === "sin" ? !v.status : v.status === fil);
const qs = () => { const p = new URLSearchParams(); if (cur) p.set("carpeta", cur); if (fil) p.set("estado", fil); const s = p.toString(); return s ? "/?" + s : "/"; };

// ---------- copia local: la biblioteca se dibuja al instante con lo último que se vio y se actualiza de fondo ----------
const LISTA = "doom_lista", CAMBIOS = "doom_cambios", VISTA = "doom_vista", ESPACIO = "doom_espacio";
const leerJ = (k, d, m = localStorage) => { try { return JSON.parse(m.getItem(k)) ?? d; } catch (e) { return d; } };
const escribirJ = (k, x, m = localStorage) => { try { m.setItem(k, JSON.stringify(x)); } catch (e) {} };
let listo = false, tocado = 0;
// al volver atrás se recuperan los "Ver más" abiertos y el lugar donde estabas
let vista = performance.getEntriesByType("navigation")[0]?.type === "back_forward" ? leerJ(VISTA, null, sessionStorage) : null;
if (vista?.u !== location.search) vista = null;
const guardarCopia = () => { if (tok && listo) escribirJ(LISTA, { me, all, folders }); };
function aplicarCambios(delServidor) {   // el estado recién cambiado en la pantalla del video (lo anota ver.html) se ve sin esperar al servidor
  const c = leerJ(CAMBIOS, {}); let hubo = false;
  for (const [vid, x] of Object.entries(c)) {
    const v = vidOf(vid), igual = v && (v.status || null) === x.status;
    if (Date.now() - x.at > 120000 || (delServidor && igual)) delete c[vid];
    else if (v && !igual) { v.status = x.status; hubo = true; }
  }
  escribirJ(CAMBIOS, c);
  return hubo;
}
function dibujar() { render(); if (vista) { scrollTo(0, vista.y); vista = null; } }

async function boot() {
  cur = new URLSearchParams(location.search).get("carpeta") || null;
  if (vista) shown = vista.shown || {};
  const copia = tok && leerJ(LISTA, null);
  if (copia && (!cur || copia.folders.some(f => f.id === cur))) {
    me = copia.me; $("#me").textContent = ini(me?.name); all = copia.all; folders = copia.folders; aplicarCambios(); listo = true; dibujar();
  }
  const habia = listo, pMe = tok && api("/api/me").catch(() => null), pLista = tok && load().catch(e => e), r0 = await pMe;
  if (!tok || r0?.status === 401 || (r0 && !r0.ok && !habia)) { localStorage.removeItem("doom_token"); localStorage.removeItem(LISTA); tok = ""; listo = false; all = []; folders = []; $("#lib").innerHTML = ""; $("#login").hidden = false; return; }
  if (r0?.ok) { me = await r0.json(); $("#me").textContent = ini(me.name); }
  storage().catch(() => {});
  const e = await pLista; if (e instanceof Error) toastErr("No se pudo actualizar la lista: " + e.message);
  guardarCopia();
}
async function load() {
  const t = tocado, [a, f] = await Promise.all([apiJ("/api/videos"), apiJ("/api/folders")]);
  if (t !== tocado) return;   // mientras tanto se cambió algo a mano: esta lista ya quedó vieja
  const antes = listo ? JSON.stringify([all, folders]) : "";
  all = a; folders = f; aplicarCambios(true); listo = true; guardarCopia();
  if (JSON.stringify([all, folders]) !== antes) dibujar();   // solo se redibuja si algo cambió
}

// ---------- pantalla ----------
function render() {
  const raw = $("#q").value.trim(), q = raw.toLowerCase(), F = folders.find(f => f.id === cur) || null;
  if (cur && !F) { cur = null; history.replaceState(null, "", qs()); }
  crumbs(F, q);
  $("#kicker").textContent = q ? "Búsqueda" : F ? (parentOf(F) ? "Subcarpeta" : "Carpeta") : "Biblioteca";
  $("#h1").textContent = q ? `“${raw}”` : F ? F.name : "Tus videos";
  $("#fActs").hidden = !F || !!q;
  document.title = (F ? F.name : "Videos") + " | Doom";
  sidebar();
  const lib = $("#lib"); lib.innerHTML = ""; order = [];
  // lo que abarca esta vista: con un filtro puesto se ven también los videos de las subcarpetas (menos Anteriores)
  const scope = q ? all.filter(v => (v.title || "").toLowerCase().includes(q)) : F ? inside(F.id) : all.filter(v => !isOld(folderOf(v)));
  filters(lib, scope);
  let n = 0;
  if (fil) {
    if (!q) foldersSection(lib, F ? F.id : null);
    const items = sortV(scope.filter(pass)); n = items.length;
    section(lib, "e:" + fil + (F ? F.id : q), FILTS.find(x => x[0] === fil)?.[1], items, true);
    $("#sub").textContent = plural(n, "VIDEO", "VIDEOS");
  }
  else if (q) { const items = sortV(scope); n = items.length; section(lib, "q", null, items, true); $("#sub").textContent = plural(n, "RESULTADO", "RESULTADOS"); }
  else if (F) { foldersSection(lib, F.id); const items = sortV(all.filter(v => folderOf(v) === F.id)); n = items.length + kids(F.id).length; section(lib, "f:" + F.id, kids(F.id).length ? "Videos" : null, items, false); $("#sub").textContent = plural(items.length, "VIDEO", "VIDEOS"); }
  else {
    const pinned = all.filter(v => v.pinnedAt).sort(byPin), loose = all.filter(v => !folderOf(v) && !v.pinnedAt).sort(byNew);
    if (pinned.length) section(lib, "pin", "Fijados", pinned, true);
    foldersSection(lib, null);
    if (loose.length) section(lib, "loose", folders.length ? "Sin carpeta" : "Videos", loose, false);
    n = all.length; $("#sub").textContent = plural(n, "VIDEO", "VIDEOS");
  }
  const emptyHere = fil ? !n : q ? !n : F ? !n : !all.length && !folders.length;
  $("#empty").hidden = !emptyHere;
  if (emptyHere) {
    $("#emptyH").textContent = fil ? "No hay videos con ese estado acá" : q ? "No hay videos con ese nombre" : F ? "Esta carpeta está vacía" : "Grabá tu primer video";
    $("#emptyP").textContent = fil ? "Probá con otro estado o tocá “Todos”." : q ? "Probá con otra palabra: se busca en todas las carpetas." : F ? "Tocá “Nuevo video” y se guarda acá, o arrastrá videos a esta carpeta." : "Tocá “Nuevo video”, elegí qué mostrar y listo.";
  }
  paintSel();
}
function crumbs(F, q) {   // Biblioteca / Carpeta / Subcarpeta
  $("#crumbs").hidden = !F || !!q; const box = $("#crumbF"); box.innerHTML = ""; if (!F) return;
  chain(F.id).forEach((f, i, l) => {
    if (i) { const s = document.createElement("span"); s.textContent = "/"; box.appendChild(s); }
    const a = document.createElement(i < l.length - 1 ? "a" : "span"); a.textContent = f.name;
    if (i < l.length - 1) { a.href = `/?carpeta=${f.id}`; a.dataset.go = f.id; a.dataset.drop = f.id; a.className = "rounded px-1 py-0.5 hover:bg-white hover:text-ink"; }
    box.appendChild(a);
  });
}
function filters(lib, scope) {   // Todos · Sin estado · Revisar · Hacer de nuevo · Rechazado · Aprobado
  if (!scope.length && !fil) return;
  const bar = document.createElement("div"); bar.className = "filt";
  for (const [k, l] of FILTS) {
    const n = k ? scope.filter(v => k === "sin" ? !v.status : v.status === k).length : scope.length;
    const b = document.createElement("button"); b.className = (fil === k ? "on " : "") + (k ? "f-" + (TINT[k] || "st-none") : "");
    b.innerHTML = `${k ? '<i class="dot"></i>' : ""}<span></span><span class="n">${n}</span>`; b.children[k ? 1 : 0].textContent = l;
    b.onclick = () => { fil = k; shown = {}; history.replaceState(null, "", qs()); render(); };
    bar.appendChild(b);
  }
  lib.appendChild(bar);
}
function sidebar() {
  $("#nAll").textContent = all.length || ""; $("#navHome").classList.toggle("on", !cur);
  const box = $("#navFolders"); box.innerHTML = ""; const open = new Set(chain(cur).map(f => f.id));
  const add = (f, d) => {   // se abre la rama de la carpeta en la que estás
    const a = document.createElement("a"), n = inside(f.id).length;
    a.className = "nav" + (cur === f.id ? " on" : ""); a.href = `/?carpeta=${f.id}`; a.dataset.go = f.id; a.dataset.drop = f.id; if (d) a.style.paddingLeft = 10 + d * 14 + "px";
    a.innerHTML = `${IC.folder}<span class="min-w-0 truncate"></span><span class="n">${n || ""}</span>`; a.querySelector(".truncate").textContent = f.name; box.appendChild(a);
    if (open.has(f.id)) kids(f.id).forEach(k => add(k, d + 1));
  };
  kids(null).forEach(f => add(f, 0));
}
function secHead(wrap, title, n) { const h = document.createElement("div"); h.className = "sec-h"; h.innerHTML = `<p class="label"></p><span class="font-mono text-[11px] text-ink-mute">${n}</span><span class="ln"></span>`; h.firstChild.textContent = title; wrap.appendChild(h); }
// la pantalla del video usa este orden para el botón Siguiente: la misma lista desde la que se abrió
const guardarRecorrido = items => { const l = JSON.stringify(items.map(v => v.vid)); for (const m of [sessionStorage, localStorage]) try { m.setItem("doom_recorrido", l); } catch (e) {} };
function section(lib, key, title, items, showFolder) {
  if (!items.length) return;
  const wrap = document.createElement("section"); if (title) secHead(wrap, title, items.length); else wrap.style.marginTop = "32px";
  if (modoVista === "lista") { tabla(wrap, key, ordenar(items), showFolder); lib.appendChild(wrap); return; }
  const grid = document.createElement("div"); grid.className = "grid grid-cols-1 gap-x-6 gap-y-9 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4";
  const lim = shown[key] || PAGE; items.slice(0, lim).forEach(v => { order.push(v.vid); const c = card(v, showFolder); c.addEventListener("pointerdown", () => guardarRecorrido(items)); grid.appendChild(c); });
  wrap.appendChild(grid);
  if (items.length > lim) { const m = document.createElement("div"); m.className = "more-btn"; m.innerHTML = `<button class="btn-line">Ver más videos (${items.length - lim})</button>`; m.firstChild.onclick = () => { shown[key] = lim + PAGE; render(); }; wrap.appendChild(m); }
  lib.appendChild(wrap);
}
function foldersSection(lib, parent) {
  const list = kids(parent); if (parent && !list.length) return;
  const wrap = document.createElement("section"); secHead(wrap, parent ? "Subcarpetas" : "Carpetas", list.length);
  const g = document.createElement("div"); g.className = "fgrid";
  for (const f of list) {
    const vids = inside(f.id).sort(byNew), c = document.createElement("a");
    c.className = "fcard"; c.href = `/?carpeta=${f.id}`; c.dataset.go = f.id; c.dataset.drop = f.id;
    c.innerHTML = `<div class="top"><span class="ico">${IC.folder}</span><div class="min-w-0"><p class="nm"></p><p class="ct">${plural(vids.length, "video", "videos")}${vids[0] ? " · " + ago(vids[0].created) : ""}</p></div></div>` +
      (vids.length ? `<div class="strip">${[0, 1, 2].map(i => vids[i] ? `<span style="background-image:url('/thumb/${vids[i].vid}')"></span>` : "<span></span>").join("")}</div>` : "");
    c.querySelector(".nm").textContent = f.name; g.appendChild(c);
  }
  const nb = document.createElement("button"); nb.className = "fcard new"; nb.innerHTML = `<svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M12 5v14M5 12h14"/></svg>${parent ? "Nueva subcarpeta" : "Nueva carpeta"}`; nb.onclick = () => newFolder(parent);
  g.appendChild(nb);
  if (!parent && window.DoomProyecto) {   // 21-11 · Contenido a escala desde la biblioteca: cargás el crudo y Claude lo corta en muchos videos
    const np = document.createElement("button"); np.className = "fcard new"; np.title = "Cargá el crudo y Claude lo corta en muchos videos (Contenido a escala)";
    np.innerHTML = `<svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="3" y="9" width="6" height="6" rx="1.5"/><rect x="15" y="3" width="6" height="5" rx="1.5"/><rect x="15" y="9.5" width="6" height="5" rx="1.5"/><rect x="15" y="16" width="6" height="5" rx="1.5"/><path d="M9 12h3m0 0V5.5h3M12 12h3m-3 0v6.5h3"/></svg>Nuevo proyecto`;
    np.onclick = () => DoomProyecto.abrir({ desde: "biblioteca" }); g.appendChild(np);
  }
  wrap.appendChild(g); lib.appendChild(wrap);
}
function card(v, showFolder) {
  const a = document.createElement("a"); a.className = "vc"; a.href = `/v/${v.vid}`; a.dataset.vid = v.vid; a.draggable = true;
  const fn = showFolder && folderOf(v) ? fName(v.folder) : "";
  a.innerHTML = `<div class="th ${TINT[v.status] || "st-none"}"><img src="/thumb/${v.vid}" alt="" loading="${cargadas.has(v.vid) ? "eager" : "lazy"}" draggable="false">
      ${v.duration ? `<span class="absolute bottom-2 right-2 rounded bg-ink/80 px-1.5 py-0.5 font-mono text-[11px] text-paper">${fmt(v.duration)}</span>` : ""}
      ${v.cam ? `<span class="absolute bottom-2 left-2 flex items-center gap-1 rounded bg-ink/80 px-1.5 py-0.5 font-mono text-[11px] text-paper"><span class="h-1.5 w-1.5 rounded-full bg-rec"></span>CÁMARA</span>` : ""}
      ${v.pinnedAt ? `<span class="pinned" title="Fijado arriba">${IC.pin}</span>` : ""}
      <button class="tool ck" title="Seleccionar" aria-label="Seleccionar">${IC.check}</button>
      <div class="acts"><button class="tool pin${v.pinnedAt ? " on" : ""}" title="${v.pinnedAt ? "Desfijar" : "Fijar arriba"}" aria-label="Fijar">${IC.pin}</button><button class="tool link" title="Copiar link" aria-label="Copiar link">${IC.link}</button><button class="tool more" title="Más opciones" aria-label="Más opciones">${IC.more}</button></div></div>
    <div class="mt-3 flex items-start gap-2"><h3 class="nm line-clamp-2 flex-1 text-[15px] font-medium leading-snug"></h3>${v.status ? `<span class="mt-0.5 flex-none rounded px-2 py-0.5 font-mono text-[10px] font-medium uppercase tracking-wider ${CHIP[v.status] || ""}">${v.status}</span>` : ""}</div>
    <p class="mt-1.5 flex flex-wrap items-center gap-x-3 font-mono text-[11px] uppercase tracking-wider text-ink-mute"><span class="au"></span><span>${ago(v.created)}</span><span>${v.views || 0} vistas</span>${v.comments ? `<span>${v.comments} coment.</span>` : ""}${fn ? `<span class="fl">${IC.folderSm}<span class="fn"></span></span>` : ""}</p>`;
  a.querySelector(".nm").textContent = v.title || "Sin título"; a.querySelector(".au").textContent = (v.author || "").split(" ")[0];
  if (fn) a.querySelector(".fn").textContent = fn;
  if (sel.has(v.vid)) a.classList.add("sel");
  const stop = e => { e.preventDefault(); e.stopPropagation(); };
  a.onclick = e => { if (e.metaKey || e.ctrlKey) return; if (sel.size || e.shiftKey) { e.preventDefault(); toggleSel(v.vid, e.shiftKey); } };
  a.querySelector(".ck").onclick = e => { stop(e); toggleSel(v.vid, e.shiftKey); };
  a.querySelector(".pin").onclick = e => { stop(e); setPin([v.vid], !v.pinnedAt); };
  a.querySelector(".link").onclick = async e => { stop(e); toast(await copy(`${location.origin}/v/${v.vid}`) ? "Link copiado" : "No se pudo copiar"); };
  a.querySelector(".more").onclick = e => { stop(e); menu(e.currentTarget, opciones(v, a.querySelector(".more"))); };
  a.querySelector("img").onload = () => cargadas.add(v.vid);
  a.querySelector("img").onerror = e => { const x = document.createElement("video"); x.src = `/raw/${v.vid}#t=1`; x.preload = "metadata"; x.muted = true; e.target.replaceWith(x); };
  a.ondragstart = e => { dragging = sel.has(v.vid) ? [...sel] : [v.vid]; e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", `${location.origin}/v/${v.vid}`); a.classList.add("drag"); };
  a.ondragend = () => { a.classList.remove("drag"); dragging = null; document.querySelectorAll(".drop").forEach(x => x.classList.remove("drop")); };
  return a;
}
// menú «⋯» de un video (el mismo en la tarjeta y en la fila de la lista)
const opciones = (v, ancla) => [
  { label: v.pinnedAt ? "Desfijar" : "Fijar arriba", icon: IC.pin, fn: () => setPin([v.vid], !v.pinnedAt) },
  { label: "Mover a una carpeta…", icon: IC.folderSm, fn: () => menu(ancla, moveItems([v.vid])) },
  { label: "Copiar link", icon: IC.link, fn: async () => toast(await copy(`${location.origin}/v/${v.vid}`) ? "Link copiado" : "No se pudo copiar") },
  { label: "Seleccionar", icon: IC.sel, fn: () => toggleSel(v.vid) },
  { hr: 1 }, { label: "Borrar", icon: IC.trash, red: 1, fn: () => delVids([v.vid]) }];

// ---------- vista de lista (como Finder): se elige arriba a la derecha y se recuerda en este navegador ----------
// clic elige uno · Cmd/Ctrl+clic suma o saca · Shift+clic elige el rango · ↑↓ mueven · Espacio = vista previa · Enter o doble clic = abrir
let modoVista = (() => { try { return localStorage.getItem("doom_vista") === "lista" ? "lista" : "cuadros"; } catch (e) { return "cuadros"; } })();
let ordenL = leerJ("doom_vista_orden", { k: "fec", d: -1 }), cursorL = null;
const LPAGE = 100, TACTIL = matchMedia("(hover: none)").matches;
const DIAS = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"], dd = n => String(n).padStart(2, "0");
const fechaDia = x => { const d = new Date(x); return `${DIAS[d.getDay()]} ${d.getDate()}/${d.getMonth() + 1} a las ${dd(d.getHours())}:${dd(d.getMinutes())}`; };   // «mar 10/11 a las 19:00»
const fechaL = x => { const d = new Date(x); return isNaN(d) ? "—" : d.getFullYear() === new Date().getFullYear() ? fechaDia(d) : `${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()}`; };
const COLS = [["nom", "Nombre", 1], ["est", "Estado", 1], ["fec", "Fecha", -1], ["dur", "Duración", -1], ["car", "Carpeta", 1], ["com", "Comentarios", -1], ["vis", "Vistas", -1]];
const EST_N = { revisar: 1, "hacer de nuevo": 2, rechazado: 3, aprobado: 4 };
const CLAVE = { nom: v => (v.title || "").toLowerCase(), est: v => EST_N[v.status] || 0, fec: v => Date.parse(v.created) || 0, dur: v => +v.duration || 0,
  car: v => folderOf(v) ? fName(v.folder).toLowerCase() : "", com: v => +v.comments || 0, vis: v => +v.views || 0 };
function ordenar(items) {   // los fijados siguen arriba; Fecha ▼ es el orden de siempre
  const { k, d } = ordenL, f = CLAVE[k]; if (!f || (k === "fec" && d < 0)) return items;
  const cmp = (a, b) => { const x = f(a), y = f(b); return (typeof x === "string" ? x.localeCompare(y, "es", { numeric: true }) : x - y) * d || byNew(a, b); };
  return items.filter(v => v.pinnedAt).sort(cmp).concat(items.filter(v => !v.pinnedAt).sort(cmp));
}
function tabla(wrap, key, items, showFolder) {
  const t = document.createElement("div"), h = document.createElement("div"), body = document.createElement("div");
  t.className = "ltab"; t.setAttribute("role", "grid"); h.className = "lhead"; h.setAttribute("role", "row"); body.className = "lbody";
  for (const [k, l, d0] of COLS) {
    if (k === "car" && !showFolder) continue;
    if (k === "pub" && !(typeof igHayPub === "function" && igHayPub())) continue;   // «Publicado» solo aparece si algo salió o está programado en Instagram
    const c = document.createElement("div"), b = document.createElement("button"), on = ordenL.k === k;
    c.className = "lc " + k; c.setAttribute("role", "columnheader"); if (on) c.setAttribute("aria-sort", ordenL.d > 0 ? "ascending" : "descending");
    b.type = "button"; b.className = on ? "on" : ""; b.innerHTML = `<span></span>${on ? `<i class="ar">${ordenL.d > 0 ? "▲" : "▼"}</i>` : ""}`; b.firstChild.textContent = l;
    b.onclick = () => { ordenL = { k, d: on ? -ordenL.d : d0 }; escribirJ("doom_vista_orden", ordenL); render(); };
    c.appendChild(b); h.appendChild(c);
  }
  h.insertAdjacentHTML("beforeend", '<div class="lc mas"></div>');
  const lim = Math.max(shown[key] || 0, LPAGE);
  items.slice(0, lim).forEach(v => { order.push(v.vid); body.appendChild(fila(v, showFolder, items)); });
  t.append(h, body); wrap.appendChild(t);
  if (items.length > lim) { const m = document.createElement("div"); m.className = "more-btn"; m.innerHTML = `<button class="btn-line">Ver más videos (${items.length - lim})</button>`; m.firstChild.onclick = () => { shown[key] = lim + LPAGE; render(); }; wrap.appendChild(m); }
}
function fila(v, showFolder, items) {
  const r = document.createElement("div"), st = STATES.find(s => s[0] === v.status), ve = v.w > 0 && v.h > v.w;
  r.className = "lrow" + (sel.has(v.vid) ? " sel" : ""); r.dataset.vid = v.vid; r.draggable = !TACTIL; r.setAttribute("role", "row"); r._items = items;
  r.innerHTML = `<div class="lc nom"><span class="lth${ve ? " ve" : ""}"><span><img src="/thumb/${v.vid}" alt="" loading="lazy" draggable="false"></span></span><span class="lnm"></span>${v.pinnedAt ? `<span class="lpin" title="Fijado arriba">${IC.pin}</span>` : ""}</div>` +
    `<div class="lc est"><i class="ldot" style="background:${st ? st[2] : "#a8a29e"}"></i><span class="et"></span></div><div class="lc fec"></div><div class="lc dur">${v.duration ? fmt(+v.duration) : "—"}</div>` +
    (showFolder ? '<div class="lc car"></div>' : "") + `<div class="lc com">${+v.comments || 0}</div><div class="lc vis">${+v.views || 0}</div>` +
    `<div class="lc mas"><button class="lmas" title="Más opciones" aria-label="Más opciones">${IC.more}</button></div>`;
  r.querySelector(".lnm").textContent = v.title || "Sin título"; r.querySelector(".lnm").title = v.title || "";
  r.querySelector(".et").textContent = st ? st[1] : v.status || "Sin estado";
  r.querySelector(".fec").textContent = fechaL(v.created); r.querySelector(".fec").title = v.created ? ago(v.created) : "";
  if (showFolder) r.querySelector(".car").textContent = folderOf(v) ? fName(v.folder) : "—";
  const img = r.querySelector("img"); img.onerror = () => img.remove();
  const mas = r.querySelector(".lmas");
  mas.onclick = e => { e.stopPropagation(); menu(mas, opciones(v, mas)); };
  r.onclick = e => { if (!e.target.closest(".lmas")) clicFila(v.vid, e); };
  r.ondblclick = e => { if (!e.target.closest(".lmas") && !e.shiftKey && !e.metaKey && !e.ctrlKey) abrirVideo(v.vid, items); };
  r.oncontextmenu = e => { e.preventDefault(); if (!sel.has(v.vid)) { sel.clear(); sel.add(v.vid); lastClick = cursorL = v.vid; paintSel(); } menu(mas, opciones(v, mas)); };
  r.ondragstart = e => { if (!sel.has(v.vid)) { sel.clear(); sel.add(v.vid); lastClick = cursorL = v.vid; paintSel(); } dragging = [...sel]; e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", `${location.origin}/v/${v.vid}`); document.querySelectorAll(".lrow.sel").forEach(x => x.classList.add("drag")); };
  r.ondragend = () => { document.querySelectorAll(".lrow.drag").forEach(x => x.classList.remove("drag")); dragging = null; document.querySelectorAll(".drop").forEach(x => x.classList.remove("drop")); };
  return r;
}
const rango = (a, b) => { const i = order.indexOf(a), j = order.indexOf(b); return i < 0 || j < 0 ? [b] : order.slice(Math.min(i, j), Math.max(i, j) + 1); };
function clicFila(vid, e) {
  if (TACTIL && !sel.size && !e.shiftKey) return abrirVideo(vid);   // en el celu: tocar abre (como las tarjetas); con algo elegido, tocar suma o saca
  if (e.shiftKey) { const a = lastClick && order.includes(lastClick) ? lastClick : vid; if (!e.metaKey && !e.ctrlKey) sel.clear(); rango(a, vid).forEach(x => sel.add(x)); lastClick = a; }
  else if (e.metaKey || e.ctrlKey || TACTIL) { if (sel.has(vid)) { sel.delete(vid); if (lastClick === vid) lastClick = order.filter(x => sel.has(x)).pop() || null; } else { sel.add(vid); lastClick = vid; } }
  else { sel.clear(); sel.add(vid); lastClick = vid; }
  cursorL = vid; paintSel();
}
const irA = u => { if (typeof R !== "undefined" && R) window.open(u, "_blank"); else location.href = u; };   // grabando: abre en otra pestaña para no cortar la grabación
function abrirVideo(vid, items) {
  if (!items) items = document.querySelector(`.lrow[data-vid="${CSS.escape(vid)}"]`)?._items;
  if (items) guardarRecorrido(items);
  irA(`/v/${vid}`);
}
function moverFila(dir, ext) {   // ↑↓ (con Shift, agranda la selección)
  if (!order.length) return;
  let i = order.indexOf(cursorL); if (i < 0 || !sel.size) i = dir > 0 ? -1 : order.length;
  const vid = order[Math.max(0, Math.min(order.length - 1, i + dir))];
  if (ext && sel.size && lastClick && order.includes(lastClick)) { sel.clear(); rango(lastClick, vid).forEach(x => sel.add(x)); }
  else { sel.clear(); sel.add(vid); lastClick = vid; }
  cursorL = vid; paintSel();
  document.querySelector(`.lrow[data-vid="${CSS.escape(vid)}"]`)?.scrollIntoView({ block: "nearest" });
}
const filaActual = () => sel.has(cursorL) ? cursorL : order.find(x => sel.has(x)) || null;
// vista previa (Espacio): el video en grande sin salir de la lista
function vistaPrevia(vid) {
  const v = vidOf(vid); if (!v) return;
  let m = $("#ql");
  if (!m) {
    m = document.createElement("div"); m.id = "ql"; m.className = "modal ql"; m.hidden = true;
    m.innerHTML = '<div class="qlb"><div class="qlh"><span class="qlt"></span><span class="qlk">Espacio cierra · ↑↓ pasan · Enter abre</span><button class="qlx" title="Cerrar" aria-label="Cerrar">×</button></div><video controls playsinline></video></div>';
    m.addEventListener("pointerdown", e => { if (e.target === m) cerrarPrevia(); }); m.querySelector(".qlx").onclick = cerrarPrevia; document.body.appendChild(m);
  }
  const x = m.querySelector("video"); m.hidden = false; m.dataset.vid = vid; m.querySelector(".qlt").textContent = v.title || "Sin título";
  x.poster = `/thumb/${vid}`; x.src = `/raw/${vid}`; x.play().catch(() => {});
}
function cerrarPrevia() { const m = $("#ql"); if (!m || m.hidden) return; const x = m.querySelector("video"); x.pause(); x.removeAttribute("src"); x.load(); m.hidden = true; }
document.addEventListener("keydown", e => {
  if (modoVista !== "lista" || e.metaKey || e.ctrlKey || e.altKey) return;
  const ql = $("#ql") && !$("#ql").hidden, k = e.key;
  if (ql) {
    if (k === " " || k === "Escape") { e.preventDefault(); cerrarPrevia(); }
    else if (k === "ArrowDown" || k === "ArrowUp") { e.preventDefault(); moverFila(k === "ArrowDown" ? 1 : -1, false); if (cursorL) vistaPrevia(cursorL); }
    else if (k === "Enter" && cursorL) { e.preventDefault(); abrirVideo(cursorL); }
    return;
  }
  if (document.querySelector(".modal:not([hidden])") || openMenu || e.target.closest?.("input,textarea,select,button,a,[contenteditable]")) return;
  if ((k === "ArrowDown" || k === "ArrowUp") && order.length) { e.preventDefault(); moverFila(k === "ArrowDown" ? 1 : -1, e.shiftKey); }
  else if (k === " " && filaActual()) { e.preventDefault(); cursorL = filaActual(); vistaPrevia(cursorL); }
  else if (k === "Enter" && filaActual()) { e.preventDefault(); abrirVideo(filaActual()); }
});
// en la lista, un clic en un lugar vacío suelta la selección (como Finder)
document.addEventListener("click", e => {
  if (modoVista !== "lista" || !sel.size || !e.target.closest("main") || e.target.closest(".lrow,.lhead,a,button,input,select,textarea,label")) return;
  sel.clear(); paintSel();
});
function ponerVista(m) {
  modoVista = m; try { localStorage.setItem("doom_vista", m); } catch (e) {}
  document.querySelectorAll("#vsel button").forEach(b => { b.classList.toggle("on", b.dataset.v === m); b.setAttribute("aria-pressed", b.dataset.v === m); });
}
document.querySelectorAll("#vsel button").forEach(b => b.onclick = () => { b.blur(); if (b.dataset.v !== modoVista) { ponerVista(b.dataset.v); render(); } });
ponerVista(modoVista);
$("#q").oninput = () => { shown = {}; render(); };

// ---------- selección y acciones en grupo ----------
function toggleSel(vid, range) {
  if (range && lastClick && order.includes(lastClick) && order.includes(vid)) { const a = order.indexOf(lastClick), b = order.indexOf(vid); order.slice(Math.min(a, b), Math.max(a, b) + 1).forEach(x => sel.add(x)); }
  else if (sel.has(vid)) sel.delete(vid); else sel.add(vid);
  lastClick = vid; paintSel();
}
function paintSel() {
  for (const id of [...sel]) if (!vidOf(id)) sel.delete(id);
  document.body.classList.toggle("selecting", sel.size > 0);
  document.querySelectorAll(".vc,.lrow").forEach(c => c.classList.toggle("sel", sel.has(c.dataset.vid)));
  $("#bulk").hidden = !sel.size; $("#bulkN").textContent = `${plural(sel.size, "video", "videos")} seleccionado${sel.size === 1 ? "" : "s"}`;
  $("#bPinT").textContent = sel.size && [...sel].every(id => vidOf(id)?.pinnedAt) ? "Desfijar" : "Fijar";
}
const bulk = (action, value, vids) => apiJ("/api/videos/bulk", { method: "POST", keepalive: true, body: JSON.stringify({ vids, action, value }) });
function moveItems(vids) {
  const here = id => vids.every(x => (folderOf(vidOf(x) || {}) || null) === id);
  const tree = (id, d) => kids(id).flatMap(f => [[f, d], ...tree(f.id, d + 1)]);   // carpetas con sus subcarpetas, sangradas
  return [{ ttl: "Mover a" }, { label: "Biblioteca (sin carpeta)", icon: IC.home, cur: here(null), fn: () => moveTo(vids, null) },
    ...tree(null, 0).map(([f, d]) => ({ label: " ".repeat(d) + f.name, icon: IC.folderSm, cur: here(f.id), fn: () => moveTo(vids, f.id) })),
    { hr: 1 }, { label: "Nueva carpeta…", icon: IC.plus, fn: async () => { const f = await newFolder(); if (f) moveTo(vids, f.id); } }];
}
async function optimistic(change, call, undo, ok) {   // se ve al instante; si el servidor falla, vuelve atrás
  tocado++; change(); render(); toast(ok);
  try { await call(); guardarCopia(); } catch (e) { undo(); render(); toastErr("No se pudo guardar: " + e.message); }
}
function moveTo(vids, folder) {
  const prev = vids.map(id => [id, vidOf(id)?.folder ?? null]);
  return optimistic(() => { vids.forEach(id => { const v = vidOf(id); if (v) v.folder = folder; }); sel.clear(); }, () => bulk("move", folder, vids),
    () => prev.forEach(([id, f]) => { const v = vidOf(id); if (v) v.folder = f; }), `${plural(vids.length, "video movido", "videos movidos")} a ${folder ? fName(folder) : "la Biblioteca"}`);
}
function setPin(vids, on) {
  const prev = vids.map(id => [id, vidOf(id)?.pinnedAt ?? null]), now = new Date().toISOString(), many = vids.length > 1;
  return optimistic(() => { vids.forEach(id => { const v = vidOf(id); if (v) v.pinnedAt = on ? (v.pinnedAt || now) : null; }); if (many) sel.clear(); }, () => bulk(on ? "pin" : "unpin", null, vids),
    () => prev.forEach(([id, p]) => { const v = vidOf(id); if (v) v.pinnedAt = p; }), on ? (many ? `${vids.length} videos fijados arriba` : "Fijado arriba") : (many ? `${vids.length} videos desfijados` : "Desfijado"));
}
function setState(vids, st) {
  const prev = vids.map(id => [id, vidOf(id)?.status ?? null]);
  return optimistic(() => { vids.forEach(id => { const v = vidOf(id); if (v) v.status = st; }); sel.clear(); }, () => bulk("status", st, vids),
    () => prev.forEach(([id, x]) => { const v = vidOf(id); if (v) v.status = x; }), st ? `Estado: ${st}` : "Sin estado");
}
/**
 * Aviso con un botón «Deshacer» que dura 8 segundos.
 * @param {string} text lo que pasó
 * @param {() => Promise<void>} undo lo que hace «Deshacer»
 */
const toastUndo = (text, undo) => {
  document.querySelectorAll(".toast").forEach(x => x.remove());
  const d = document.createElement("div"), b = document.createElement("button");
  d.className = "toast"; d.style.cssText = "display:flex;align-items:center;gap:16px"; d.setAttribute("role", "status"); d.append(text);
  b.type = "button"; b.textContent = "Deshacer"; b.style.cssText = "font:inherit;font-weight:600;color:#a9b8ff;background:none;border:0;padding:0;cursor:pointer";
  b.onclick = async () => { d.remove(); await undo(); };
  d.appendChild(b); document.body.appendChild(d); setTimeout(() => d.remove(), 8000);
};
// 28/11/2026: borrar ya no es para siempre: los videos van a la papelera (30 días) con sus comentarios y se recuperan con «Deshacer» o desde «Papelera»
async function delVids(vids) {
  const one = vids.length === 1, t = one ? `“${vidOf(vids[0])?.title || "Video"}”` : `${vids.length} videos`;
  if (!await dialog({ title: `¿Borrar ${t}?`, text: `${one ? "Va" : "Van"} a la papelera, con sus comentarios. Durante 30 días ${one ? "lo" : "los"} podés recuperar desde «Papelera».`, ok: "Borrar", danger: true })) return;
  const prev = all.slice();
  tocado++; all = all.filter(v => !vids.includes(v.vid)); vids.forEach(id => sel.delete(id)); render();
  try { await bulk("delete", null, vids); guardarCopia(); toastUndo(one ? "Video en la papelera" : `${vids.length} videos en la papelera`, () => restoreVids(vids)); }
  catch (e) { all = prev; render(); toastErr("No se pudo borrar: " + e.message); }
  storage(true);
}
/** Saca videos de la papelera y vuelve a cargar la biblioteca. */
async function restoreVids(vids) {
  try { await bulk("restore", null, vids); tocado++; await load(); render(); toast(vids.length === 1 ? "Video recuperado" : `${vids.length} videos recuperados`); }
  catch (e) { toastErr("No se pudo recuperar: " + e.message); }
}
/** La papelera: los videos borrados, con «Recuperar» y «Borrar del todo». */
async function openTrash() {
  let data; try { data = await apiJ("/api/papelera"); } catch (e) { return toastErr("No se pudo abrir la papelera: " + e.message); }
  const box = $("#trash"), list = $("#trashList"), dias = data.dias || 30;
  const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const queda = iso => Math.max(0, Math.ceil((Date.parse(iso) + dias * 864e5 - Date.now()) / 864e5));
  const pintar = () => {
    $("#trashP").textContent = data.videos.length ? `Se borran del todo ${dias} días después de ir a la papelera.` : "La papelera está vacía.";
    list.innerHTML = data.videos.map(v => `<li class="flex items-center gap-3" style="padding:10px 0" data-vid="${esc(v.vid)}">
      <img src="/thumb/${esc(v.vid)}" alt="" class="flex-none rounded-md bg-line object-cover" style="width:48px;height:48px" onerror="this.style.visibility='hidden'">
      <div class="min-w-0 flex-1"><p class="truncate text-sm font-medium">${esc(v.title || "Video")}</p><p class="text-xs text-ink-soft">${v.comments ? `${v.comments} comentario${v.comments === 1 ? "" : "s"} · ` : ""}se borra en ${queda(v.papelera)} día${queda(v.papelera) === 1 ? "" : "s"}</p></div>
      <button type="button" class="btn-line px-3 py-1.5 text-xs" data-acc="volver">Recuperar</button>
      <button type="button" class="px-2 py-1.5 text-xs text-rec" data-acc="borrar" aria-label="Borrar del todo">Borrar del todo</button></li>`).join("");
  };
  pintar(); box.hidden = false; $("#trashClose").focus();
  const cerrar = () => { box.hidden = true; list.onclick = null; box.onkeydown = null; box.onpointerdown = null; };
  $("#trashClose").onclick = cerrar; box.onkeydown = e => { if (e.key === "Escape") cerrar(); }; box.onpointerdown = e => { if (e.target === box) cerrar(); };
  list.onclick = async e => {
    const b = e.target.closest("[data-acc]"); if (!b) return; const vid = b.closest("[data-vid]").dataset.vid, v = data.videos.find(x => x.vid === vid);
    if (b.dataset.acc === "volver") { await restoreVids([vid]); }
    else {
      cerrar();
      const okBorrar = await dialog({ title: `¿Borrar del todo “${v?.title || "Video"}”?`, text: "Se borra el video con sus comentarios. Esto no se puede deshacer.", ok: "Borrar del todo", danger: true });
      if (okBorrar) { try { await bulk("purge", null, [vid]); toast("Borrado del todo"); storage(true); } catch (err) { toastErr("No se pudo borrar: " + err.message); } }
      return openTrash();
    }
    data.videos = data.videos.filter(x => x.vid !== vid); pintar();
  };
}
$("#navTrash").onclick = () => openTrash();
$("#bMove").onclick = e => menu(e.currentTarget, moveItems([...sel]));
$("#bPin").onclick = () => setPin([...sel], !([...sel].every(id => vidOf(id)?.pinnedAt)));
$("#bState").onclick = e => menu(e.currentTarget, [{ ttl: "Cambiar estado" }, ...STATES.map(([v, l, c]) => ({ label: l, dot: c, fn: () => setState([...sel], v) })), { hr: 1 }, { label: "Sin estado", fn: () => setState([...sel], null) }]);
$("#bShare").onclick = async () => { const L = [...sel].map(vidOf).filter(Boolean).sort(byNew).map(v => `${v.title || "Video"}: ${location.origin}/v/${v.vid}`); toast(await copy(L.join("\n")) ? `${plural(L.length, "link copiado", "links copiados")}` : "No se pudo copiar"); };
$("#bDel").onclick = () => delVids([...sel]);
$("#bX").onclick = () => { sel.clear(); paintSel(); };
document.addEventListener("keydown", e => { if (e.key === "Escape" && !document.querySelector(".modal:not([hidden])")) { closeMenu(); if (sel.size) { sel.clear(); paintSel(); } } });

// ---------- arrastrar videos a una carpeta (como en Drive) ----------
document.addEventListener("dragover", e => { const t = e.target.closest("[data-drop]"); if (!t || !dragging) return; e.preventDefault(); e.dataTransfer.dropEffect = "move"; document.querySelectorAll(".drop").forEach(x => x !== t && x.classList.remove("drop")); t.classList.add("drop"); });
document.addEventListener("dragleave", e => { const t = e.target.closest("[data-drop]"); if (t && !t.contains(e.relatedTarget)) t.classList.remove("drop"); });
document.addEventListener("drop", e => { const t = e.target.closest("[data-drop]"); if (!t || !dragging) return; e.preventDefault(); t.classList.remove("drop"); const vids = dragging; dragging = null; moveTo(vids, t.dataset.drop || null); });

// ---------- carpetas ----------
function go(id, push = true) { cur = id || null; shown = {}; sel.clear(); $("#q").value = ""; if (push) history.pushState(null, "", qs()); render(); scrollTo(0, 0); }
addEventListener("popstate", () => { const p = new URLSearchParams(location.search); cur = p.get("carpeta") || null; fil = p.get("estado") || ""; shown = {}; render(); });
document.addEventListener("click", e => { const a = e.target.closest("[data-go]"); if (!a || e.metaKey || e.ctrlKey || e.button) return; e.preventDefault(); go(a.dataset.go || null); });
async function newFolder(parent = null) {
  let made = null;
  await dialog({ title: parent ? `Nueva subcarpeta en “${fName(parent)}”` : "Nueva carpeta", text: "Para separar los videos por tema, cliente o proyecto.", input: true, placeholder: "Por ejemplo: Clientes", ok: "Crear carpeta",
    check: async name => { if (!name) return "Poné un nombre"; try { made = await apiJ("/api/folders", { method: "POST", body: JSON.stringify({ name, parent }) }); return null; } catch (e) { return e.message; } } });
  if (made) { folders.push(made); render(); toast(`Carpeta “${made.name}” creada`); }
  return made;
}
$("#navNewFolder").onclick = () => newFolder();
$("#fSub").onclick = () => cur && newFolder(cur);
$("#fEsc").onclick = () => { if (cur && window.DoomProyecto) DoomProyecto.abrir({ carpeta: cur, nombre: fName(cur), desde: "biblioteca" }); };   // 21-11
$("#fRen").onclick = async () => {
  const f = folders.find(x => x.id === cur); if (!f) return;
  await dialog({ title: "Renombrar carpeta", input: true, value: f.name, ok: "Guardar",
    check: async name => { if (!name) return "Poné un nombre"; try { Object.assign(f, await apiJ(`/api/folders/${f.id}`, { method: "PATCH", body: JSON.stringify({ name }) })); return null; } catch (e) { return e.message; } } });
  render();
};
$("#fDel").onclick = async () => {
  const f = folders.find(x => x.id === cur); if (!f) return; const n = all.filter(v => folderOf(v) === f.id).length, up = parentOf(f), k = kids(f.id).length;
  const dest = up ? `a “${fName(up)}”` : "a la Biblioteca, sin carpeta";
  if (!await dialog({ title: `¿Borrar la carpeta “${f.name}”?`, text: n || k ? `${n ? (n === 1 ? "El video de adentro no se borra: vuelve" : `Los ${n} videos de adentro no se borran: vuelven`) : "Sus subcarpetas no se borran: suben"} ${dest}.` : "Está vacía.", ok: "Borrar carpeta", danger: true })) return;
  try { await apiJ(`/api/folders/${f.id}`, { method: "DELETE" }); } catch (e) { return toastErr(e.message); }
  folders = folders.filter(x => x !== f); folders.forEach(x => { if (x.parent === f.id) x.parent = up || undefined; }); all.forEach(v => { if (v.folder === f.id) v.folder = up; }); go(up); toast("Carpeta borrada");
};

// ---------- menú y diálogo propios ----------
let openMenu = null;
const outside = e => { if (openMenu && !openMenu.contains(e.target)) closeMenu(); };
function closeMenu() { if (!openMenu) return; openMenu.remove(); openMenu = null; document.removeEventListener("pointerdown", outside, true); }
function menu(anchor, items) {
  closeMenu(); const m = document.createElement("div"); m.className = "menu"; m.setAttribute("role", "menu");
  for (const it of items) {
    if (it.hr) { m.appendChild(document.createElement("hr")); continue; }
    if (it.ttl) { const t = document.createElement("div"); t.className = "ttl"; t.textContent = it.ttl; m.appendChild(t); continue; }
    const b = document.createElement("button"); b.innerHTML = (it.icon || "") + (it.dot ? `<i class="dot" style="background:${it.dot}"></i>` : ""); const s = document.createElement("span"); s.textContent = it.label; b.appendChild(s);
    if (it.red) b.classList.add("red"); if (it.cur) b.classList.add("cur");
    b.onclick = e => { e.preventDefault(); e.stopPropagation(); closeMenu(); it.fn(); }; m.appendChild(b);
  }
  document.body.appendChild(m);
  const r = anchor.getBoundingClientRect(), mw = m.offsetWidth, mh = m.offsetHeight;
  let x = Math.min(innerWidth - mw - 8, Math.max(8, r.right - mw)), y = r.bottom + 6; if (y + mh > innerHeight - 8) y = Math.max(8, r.top - mh - 6);
  m.style.left = x + "px"; m.style.top = y + "px"; openMenu = m; setTimeout(() => document.addEventListener("pointerdown", outside, true));
  m.querySelector("button")?.focus({ preventScroll: true });
}
addEventListener("scroll", closeMenu, true); addEventListener("resize", closeMenu);
function dialog({ title, text = "", ok = "OK", danger = false, input = false, value = "", placeholder = "", check = null }) {
  return new Promise(res => {
    const d = $("#dlg"), inp = $("#dlgIn"), okB = $("#dlgOk"), noB = $("#dlgNo");
    $("#dlgH").textContent = title; $("#dlgP").textContent = text; $("#dlgP").hidden = !text; $("#dlgErr").textContent = "";
    inp.hidden = !input; inp.value = value; inp.placeholder = placeholder; okB.textContent = ok; okB.className = danger ? "btn-rec" : "btn-ink"; okB.disabled = false;
    d.hidden = false; setTimeout(() => { if (input) { inp.focus(); inp.select(); } else okB.focus(); }, 30);
    const done = v => { d.hidden = true; okB.onclick = noB.onclick = null; inp.removeEventListener("keydown", key); d.removeEventListener("pointerdown", back); res(v); };
    const key = e => { if (e.key === "Enter") { e.preventDefault(); okB.click(); } else if (e.key === "Escape") { e.preventDefault(); noB.click(); } };
    const back = e => { if (e.target === d) noB.click(); };
    okB.onclick = async () => {
      const v = input ? inp.value.replace(/\s+/g, " ").trim() : true;
      if (check) { okB.disabled = true; const err = await check(v); okB.disabled = false; if (err) { $("#dlgErr").textContent = err; inp.focus(); return; } }
      done(v);
    };
    noB.onclick = () => done(input ? null : false);
    inp.addEventListener("keydown", key); d.addEventListener("pointerdown", back);
    if (!input) okB.onkeydown = e => { if (e.key === "Escape") noB.click(); };
  });
}

// ---------- sesión y almacenamiento ----------
async function storage(fresco) {
  if (window.DOOM_LOCAL) {   // en tu compu no hay límite: se muestra lo que ocupan los videos
    const { bytes } = await (await api("/api/storage")).json();
    $("#storeBar").parentElement.hidden = true; $("#store").title = "Lo que ocupan tus videos en esta compu";
    $("#storeP").textContent = `${bytes < 1024 ** 3 ? Math.round(bytes / 1024 ** 2) + " MB" : (bytes / 1024 ** 3).toFixed(1) + " GB"} en tu compu`; return;
  }
  const s = leerJ(ESPACIO, null); if (s) pintarEspacio(s);
  if (s && !fresco && Date.now() - s.at < 600000) return;   // recorrer todo el bucket es caro: cada 10 minutos alcanza
  const d = await (await api("/api/storage")).json(); escribirJ(ESPACIO, { ...d, at: Date.now() }); pintarEspacio(d);
}
function pintarEspacio({ bytes, limit }) {
  const pct = bytes / limit * 100;
  $("#storeBar").style.width = Math.max(1, pct) + "%"; $("#storeBar").style.background = pct < 75 ? "" : pct < 90 ? "#d97706" : "#e5484d";
  $("#storeP").textContent = `${bytes < 1024 ** 3 ? Math.round(bytes / 1024 ** 2) + " MB" : (bytes / 1024 ** 3).toFixed(1) + " GB"} de 10 GB`;
  $("#store").title = `Almacenamiento: ${(bytes / 1024 ** 3).toFixed(2)} GB de 10 GB gratis (${pct.toFixed(1)}%)`;
}
$("#doLogin").onclick = async () => {
  const r = await fetch("/api/login", { method: "POST", body: JSON.stringify({ email: $("#email").value, password: $("#pass").value }) });
  const d = await r.json(); if (!r.ok) { $("#lerr").textContent = d.error; return; }
  tok = d.token; localStorage.setItem("doom_token", tok); $("#login").hidden = true; boot();
};
$("#pass").addEventListener("keydown", e => { if (e.key === "Enter") $("#doLogin").click(); });
$("#me").onclick = e => menu(e.currentTarget, [{ ttl: me?.name || "Vos" }, { label: "Enlaces", icon: IC.link, fn: () => location.href = "/enlaces" }, { label: "YouTube", icon: IC.home, fn: () => location.href = "/youtube" }, { label: "Actualizar", icon: IC.home, fn: () => location.reload() }]);
addEventListener("pageshow", e => { if (!e.persisted || !tok) return; if (aplicarCambios()) render(); load().catch(() => {}); });   // el navegador restauró la página guardada
addEventListener("pagehide", () => { guardarCopia(); escribirJ(VISTA, { u: location.search, shown, y: scrollY }, sessionStorage); });
addEventListener("storage", e => { if (e.key === CAMBIOS && listo && aplicarCambios()) render(); });   // el video abierto en otra pestaña
boot();
