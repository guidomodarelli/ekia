// Felia · library: folders, pinned videos, multi-selection and bulk actions.
const $ = s => document.querySelector(s);
let tok = localStorage.getItem("felia_token") || "", me = null;
const api = (p, o = {}) => fetch(p, { cache: "no-store", ...o, headers: { ...(o.headers || {}), authorization: "Bearer " + tok } });   // no-store: when going back, the browser would otherwise reuse the stale list it has cached
const apiJ = async (p, o) => { const r = await api(p, o), d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error || "No se pudo"); return d; };
const initials = n => (n || "?").split(" ").map(w => w[0]).slice(0, 2).join("").toUpperCase();
const fmt = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const toastErr = t => { const d = document.createElement("div"); d.className = "toast"; d.style.cssText = "background:#ff4d5e;cursor:pointer;max-width:90vw"; d.textContent = t + "  (tocá para cerrar)"; d.onclick = () => d.remove(); document.body.appendChild(d); };
const toast = t => { const d = document.createElement("div"); d.className = "toast"; d.textContent = t; document.body.appendChild(d); setTimeout(() => d.remove(), 2600); };
const ago = d => { const s = (Date.now() - new Date(d)) / 1000; if (s < 3600) return `hace ${Math.max(1, Math.round(s / 60))} min`; if (s < 86400) return `hace ${Math.round(s / 3600)} h`; const x = Math.round(s / 86400); return x < 30 ? `hace ${x} día${x > 1 ? "s" : ""}` : `hace ${Math.round(x / 30)} mes${x >= 60 ? "es" : ""}`; };
const plural = (n, a, b) => `${n} ${n === 1 ? a : b}`;
const copy = t => navigator.clipboard.writeText(t).then(() => true, () => false);
const ICONS = {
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
const STATUS_CHIP_CLASSES = { revisar: "bg-[#FEF3C7] text-[#92400E]", pendiente: "bg-[#FEF3C7] text-[#92400E]", "hacer de nuevo": "bg-[#FFEDD5] text-[#C2410C]", rechazado: "bg-[#FEE2E2] text-[#B91C1C]", aprobado: "bg-[#DCFCE7] text-[#15803D]" };
const PAGE = 24;
let all = [], folders = [], cur = null, shown = {}, order = [], lastClick = null, dragging = null;
const sel = new Set(), loadedThumbnails = new Set();   // loadedThumbnails: thumbnails already seen, so they do not flicker on redraw
const byNew = (a, b) => String(b.created).localeCompare(String(a.created));
const byPin = (a, b) => String(b.pinnedAt).localeCompare(String(a.pinnedAt));
const sortV = l => l.filter(v => v.pinnedAt).sort(byPin).concat(l.filter(v => !v.pinnedAt).sort(byNew));   // pinned first
const folderOf = v => v.folder && folders.some(f => f.id === v.folder) ? v.folder : null;
const fName = id => (folders.find(f => f.id === id) || {}).name || "Biblioteca";
const vidOf = id => all.find(v => v.vid === id);
// subfolders: each folder may have a parent; "Anteriores" (old) keeps versions already redone and does not count
const parentOf = f => f && f.parent && folders.some(x => x.id === f.parent) ? f.parent : null;
const kids = id => folders.filter(f => parentOf(f) === (id || null));
const chain = id => { const out = []; let f = folders.find(x => x.id === id); while (f && out.length < 20) { out.unshift(f); f = folders.find(x => x.id === parentOf(f)); } return out; };   // from the root down to the folder
const under = id => { const s = new Set([id]); let grow = true; while (grow) { grow = false; for (const f of folders) if (!s.has(f.id) && s.has(parentOf(f))) { s.add(f.id); grow = true; } } return s; };   // the folder and all its subfolders
const isOld = id => !!id && chain(id).some(f => f.old);
const inside = id => { const s = under(id), old = isOld(id); return all.filter(v => s.has(folderOf(v)) && (old || !isOld(folderOf(v)))); };
// status filter (in every view) and color over the thumbnail
const STATUS_FILTERS = [["", "Todos"], ["sin", "Sin estado"], ["revisar", "Revisar"], ["hacer de nuevo", "Hacer de nuevo"], ["rechazado", "Rechazado"], ["aprobado", "Aprobado"]];
const TINT = { revisar: "st-rev", "hacer de nuevo": "st-redo", rechazado: "st-rej", aprobado: "st-ok" };
let statusFilter = new URLSearchParams(location.search).get("estado") || "";
const pass = v => !statusFilter || (statusFilter === "sin" ? !v.status : v.status === statusFilter);
const qs = () => { const p = new URLSearchParams(); if (cur) p.set("carpeta", cur); if (statusFilter) p.set("estado", statusFilter); const s = p.toString(); return s ? "/?" + s : "/"; };

// ---------- local copy: the library is drawn instantly with what was last seen and is refreshed in the background ----------
const LIBRARY_CACHE_KEY = "felia_lista", PENDING_CHANGES_KEY = "felia_cambios", VIEW_STATE_KEY = "felia_vista", STORAGE_USAGE_KEY = "felia_espacio";
const readJson = (k, d, m = localStorage) => { try { return JSON.parse(m.getItem(k)) ?? d; } catch (e) { return d; } };
const writeJson = (k, x, m = localStorage) => { try { m.setItem(k, JSON.stringify(x)); } catch (e) {} };
let isLoaded = false, manualChangeCount = 0;
// when going back, the open "Ver más" sections and the scroll position are restored
let restoredView = performance.getEntriesByType("navigation")[0]?.type === "back_forward" ? readJson(VIEW_STATE_KEY, null, sessionStorage) : null;
if (restoredView?.u !== location.search) restoredView = null;
const saveLocalCopy = () => { if (tok && isLoaded) writeJson(LIBRARY_CACHE_KEY, { me, all, folders }); };
function applyPendingChanges(fromServer) {   // a status just changed on the video page (the video page writes it down) shows without waiting for the server
  const c = readJson(PENDING_CHANGES_KEY, {}); let changed = false;
  for (const [vid, x] of Object.entries(c)) {
    const v = vidOf(vid), sameStatus = v && (v.status || null) === x.status;
    if (Date.now() - x.at > 120000 || (fromServer && sameStatus)) delete c[vid];
    else if (v && !sameStatus) { v.status = x.status; changed = true; }
  }
  writeJson(PENDING_CHANGES_KEY, c);
  return changed;
}
function redraw() { render(); if (restoredView) { scrollTo(0, restoredView.y); restoredView = null; } }

async function boot() {
  cur = new URLSearchParams(location.search).get("carpeta") || null;
  if (restoredView) shown = restoredView.shown || {};
  const localCopy = tok && readJson(LIBRARY_CACHE_KEY, null);
  if (localCopy && (!cur || localCopy.folders.some(f => f.id === cur))) {
    me = localCopy.me; $("#me").textContent = initials(me?.name); all = localCopy.all; folders = localCopy.folders; applyPendingChanges(); isLoaded = true; redraw();
  }
  const hadLocalCopy = isLoaded, meRequest = tok && api("/api/me").catch(() => null), listRequest = tok && load().catch(e => e), meResponse = await meRequest;
  if (!tok || meResponse?.status === 401 || (meResponse && !meResponse.ok && !hadLocalCopy)) { localStorage.removeItem("felia_token"); localStorage.removeItem(LIBRARY_CACHE_KEY); tok = ""; isLoaded = false; all = []; folders = []; $("#lib").innerHTML = ""; $("#login").hidden = false; return; }
  if (meResponse?.ok) { me = await meResponse.json(); $("#me").textContent = initials(me.name); }
  storage().catch(() => {}); pollAttentive();
  const e = await listRequest; if (e instanceof Error) toastErr("No se pudo actualizar la lista: " + e.message);
  saveLocalCopy();
}
async function load() {
  const t = manualChangeCount, [a, f] = await Promise.all([apiJ("/api/videos"), apiJ("/api/folders")]);
  if (t !== manualChangeCount) return;   // something was changed by hand in the meantime: this list is already stale
  const previousSnapshot = isLoaded ? JSON.stringify([all, folders]) : "";
  all = a; folders = f; applyPendingChanges(true); isLoaded = true; saveLocalCopy();
  if (JSON.stringify([all, folders]) !== previousSnapshot) redraw();   // redraw only if something changed
}

// ---------- screen ----------
function render() {
  const raw = $("#q").value.trim(), q = raw.toLowerCase(), F = folders.find(f => f.id === cur) || null;
  if (cur && !F) { cur = null; history.replaceState(null, "", qs()); }
  crumbs(F, q);
  $("#kicker").textContent = q ? "Búsqueda" : F ? (parentOf(F) ? "Subcarpeta" : "Carpeta") : "Biblioteca";
  $("#h1").textContent = q ? `“${raw}”` : F ? F.name : "Tus videos";
  $("#fActs").hidden = !F || !!q;
  document.title = (F ? F.name : "Videos") + " | Felia";
  sidebar();
  const lib = $("#lib"); lib.innerHTML = ""; order = [];
  // what this view covers: with a filter on, videos in subfolders show too (except Anteriores)
  const scope = q ? all.filter(v => (v.title || "").toLowerCase().includes(q)) : F ? inside(F.id) : all.filter(v => !isOld(folderOf(v)));
  filters(lib, scope);
  let n = 0;
  if (statusFilter) {
    if (!q) foldersSection(lib, F ? F.id : null);
    const items = sortV(scope.filter(pass)); n = items.length;
    section(lib, "e:" + statusFilter + (F ? F.id : q), STATUS_FILTERS.find(x => x[0] === statusFilter)?.[1], items, true);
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
  const emptyHere = statusFilter ? !n : q ? !n : F ? !n : !all.length && !folders.length;
  $("#empty").hidden = !emptyHere;
  if (emptyHere) {
    $("#emptyH").textContent = statusFilter ? "No hay videos con ese estado acá" : q ? "No hay videos con ese nombre" : F ? "Esta carpeta está vacía" : "Grabá tu primer video";
    $("#emptyP").textContent = statusFilter ? "Probá con otro estado o tocá “Todos”." : q ? "Probá con otra palabra: se busca en todas las carpetas." : F ? "Tocá “Nuevo video” y se guarda acá, o arrastrá videos a esta carpeta." : "Tocá “Nuevo video”, elegí qué mostrar y listo.";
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
  if (!scope.length && !statusFilter) return;
  const bar = document.createElement("div"); bar.className = "filt";
  for (const [k, l] of STATUS_FILTERS) {
    const n = k ? scope.filter(v => k === "sin" ? !v.status : v.status === k).length : scope.length;
    const b = document.createElement("button"); b.className = (statusFilter === k ? "on " : "") + (k ? "f-" + (TINT[k] || "st-none") : "");
    b.innerHTML = `${k ? '<i class="dot"></i>' : ""}<span></span><span class="n">${n}</span>`; b.children[k ? 1 : 0].textContent = l;
    b.onclick = () => { statusFilter = k; shown = {}; history.replaceState(null, "", qs()); render(); };
    bar.appendChild(b);
  }
  lib.appendChild(bar);
}
function sidebar() {
  $("#nAll").textContent = all.length || ""; $("#navHome").classList.toggle("on", !cur);
  const box = $("#navFolders"); box.innerHTML = ""; const open = new Set(chain(cur).map(f => f.id));
  const add = (f, d) => {   // the branch of the current folder is expanded
    const a = document.createElement("a"), n = inside(f.id).length;
    a.className = "nav" + (cur === f.id ? " on" : ""); a.href = `/?carpeta=${f.id}`; a.dataset.go = f.id; a.dataset.drop = f.id; if (d) a.style.paddingLeft = 10 + d * 14 + "px";
    a.innerHTML = `${ICONS.folder}<span class="min-w-0 truncate"></span><span class="n">${n || ""}</span>`; a.querySelector(".truncate").textContent = f.name; box.appendChild(a);
    if (open.has(f.id)) kids(f.id).forEach(k => add(k, d + 1));
  };
  kids(null).forEach(f => add(f, 0));
}
function secHead(wrap, title, n) { const h = document.createElement("div"); h.className = "sec-h"; h.innerHTML = `<p class="label"></p><span class="font-mono text-[11px] text-ink-mute">${n}</span><span class="ln"></span>`; h.firstChild.textContent = title; wrap.appendChild(h); }
// the video page uses this order for the Siguiente button: the same list it was opened from
const saveBrowseOrder = items => { const l = JSON.stringify(items.map(v => v.vid)); for (const m of [sessionStorage, localStorage]) try { m.setItem("felia_recorrido", l); } catch (e) {} };
function section(lib, key, title, items, showFolder) {
  if (!items.length) return;
  const wrap = document.createElement("section"); if (title) secHead(wrap, title, items.length); else wrap.style.marginTop = "32px";
  if (viewMode === "lista") { listTable(wrap, key, sortForList(items), showFolder); lib.appendChild(wrap); return; }
  const grid = document.createElement("div"); grid.className = "grid grid-cols-1 gap-x-6 gap-y-9 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4";
  const lim = shown[key] || PAGE; items.slice(0, lim).forEach(v => { order.push(v.vid); const c = card(v, showFolder); c.addEventListener("pointerdown", () => saveBrowseOrder(items)); grid.appendChild(c); });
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
    c.innerHTML = `<div class="top"><span class="ico">${ICONS.folder}</span><div class="min-w-0"><p class="nm"></p><p class="ct">${plural(vids.length, "video", "videos")}${vids[0] ? " · " + ago(vids[0].created) : ""}</p></div></div>` +
      (vids.length ? `<div class="strip">${[0, 1, 2].map(i => vids[i] ? `<span style="background-image:url('/thumb/${vids[i].vid}')"></span>` : "<span></span>").join("")}</div>` : "");
    c.querySelector(".nm").textContent = f.name; g.appendChild(c);
  }
  const newFolderButton = document.createElement("button"); newFolderButton.className = "fcard new"; newFolderButton.innerHTML = `<svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M12 5v14M5 12h14"/></svg>${parent ? "Nueva subcarpeta" : "Nueva carpeta"}`; newFolderButton.onclick = () => newFolder(parent);
  g.appendChild(newFolderButton);
  if (!parent && window.FeliaProject) {   // 21-11 · Contenido a escala from the library: you load the raw footage and Claude cuts it into many videos
    const newProjectButton = document.createElement("button"); newProjectButton.className = "fcard new"; newProjectButton.title = "Cargá el crudo y Claude lo corta en muchos videos (Contenido a escala)";
    newProjectButton.innerHTML = `<svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="3" y="9" width="6" height="6" rx="1.5"/><rect x="15" y="3" width="6" height="5" rx="1.5"/><rect x="15" y="9.5" width="6" height="5" rx="1.5"/><rect x="15" y="16" width="6" height="5" rx="1.5"/><path d="M9 12h3m0 0V5.5h3M12 12h3m-3 0v6.5h3"/></svg>Nuevo proyecto`;
    newProjectButton.onclick = () => FeliaProject.openProject({ desde: "biblioteca" }); g.appendChild(newProjectButton);
  }
  wrap.appendChild(g); lib.appendChild(wrap);
}
function card(v, showFolder) {
  const a = document.createElement("a"); a.className = "vc"; a.href = `/v/${v.vid}`; a.dataset.vid = v.vid; a.draggable = true;
  const fn = showFolder && folderOf(v) ? fName(v.folder) : "";
  a.innerHTML = `<div class="th ${TINT[v.status] || "st-none"}"><img src="/thumb/${v.vid}" alt="" loading="${loadedThumbnails.has(v.vid) ? "eager" : "lazy"}" draggable="false">
      ${v.duration ? `<span class="absolute bottom-2 right-2 rounded bg-ink/80 px-1.5 py-0.5 font-mono text-[11px] text-paper">${fmt(v.duration)}</span>` : ""}
      ${v.cam ? `<span class="absolute bottom-2 left-2 flex items-center gap-1 rounded bg-ink/80 px-1.5 py-0.5 font-mono text-[11px] text-paper"><span class="h-1.5 w-1.5 rounded-full bg-rec"></span>CÁMARA</span>` : ""}
      ${v.pinnedAt ? `<span class="pinned" title="Fijado arriba">${ICONS.pin}</span>` : ""}
      <button class="tool ck" title="Seleccionar" aria-label="Seleccionar">${ICONS.check}</button>
      <div class="acts"><button class="tool pin${v.pinnedAt ? " on" : ""}" title="${v.pinnedAt ? "Desfijar" : "Fijar arriba"}" aria-label="Fijar">${ICONS.pin}</button><button class="tool link" title="Copiar link" aria-label="Copiar link">${ICONS.link}</button><button class="tool more" title="Más opciones" aria-label="Más opciones">${ICONS.more}</button></div></div>
    <div class="mt-3 flex items-start gap-2"><h3 class="nm line-clamp-2 flex-1 text-[15px] font-medium leading-snug"></h3>${v.status ? `<span class="mt-0.5 flex-none rounded px-2 py-0.5 font-mono text-[10px] font-medium uppercase tracking-wider ${STATUS_CHIP_CLASSES[v.status] || ""}">${v.status}</span>` : ""}</div>
    <p class="mt-1.5 flex flex-wrap items-center gap-x-3 font-mono text-[11px] uppercase tracking-wider text-ink-mute"><span class="au"></span><span>${ago(v.created)}</span><span>${v.views || 0} vistas</span>${v.comments ? `<span>${v.comments} coment.</span>` : ""}${fn ? `<span class="fl">${ICONS.folderSm}<span class="fn"></span></span>` : ""}</p>`;
  a.querySelector(".nm").textContent = v.title || "Sin título"; a.querySelector(".au").textContent = (v.author || "").split(" ")[0];
  if (fn) a.querySelector(".fn").textContent = fn;
  paintAttentiveChip(a, v.vid);
  if (sel.has(v.vid)) a.classList.add("sel");
  const stop = e => { e.preventDefault(); e.stopPropagation(); };
  a.onclick = e => { if (e.metaKey || e.ctrlKey) return; if (sel.size || e.shiftKey) { e.preventDefault(); toggleSel(v.vid, e.shiftKey); } };
  a.querySelector(".ck").onclick = e => { stop(e); toggleSel(v.vid, e.shiftKey); };
  a.querySelector(".pin").onclick = e => { stop(e); setPin([v.vid], !v.pinnedAt); };
  a.querySelector(".link").onclick = async e => { stop(e); toast(await copy(`${location.origin}/v/${v.vid}`) ? "Link copiado" : "No se pudo copiar"); };
  a.querySelector(".more").onclick = e => { stop(e); menu(e.currentTarget, videoMenuItems(v, a.querySelector(".more"))); };
  a.querySelector("img").onload = () => loadedThumbnails.add(v.vid);
  a.querySelector("img").onerror = e => { const x = document.createElement("video"); x.src = `/raw/${v.vid}#t=1`; x.preload = "metadata"; x.muted = true; e.target.replaceWith(x); };
  a.ondragstart = e => { dragging = sel.has(v.vid) ? [...sel] : [v.vid]; e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", `${location.origin}/v/${v.vid}`); a.classList.add("drag"); };
  a.ondragend = () => { a.classList.remove("drag"); dragging = null; document.querySelectorAll(".drop").forEach(x => x.classList.remove("drop")); };
  return a;
}
// ---------- 29-11 · each video with «Claude atento»: pedido, trabajando, listo (with the new version) or no pudo ----------
// The state comes from GET /api/atento → videos (the same the review reads, kept by _worker.js); the texts from comun.js
// (describeVideoAttentive). While the page is visible it asks every few seconds and only repaints the lines that changed.
const ATTENTIVE_POLL_MS = 5000;
let attentiveResponse = null, attentiveSignature = "";
function paintAttentiveChip(element, vid) {   // a status line under the card's title (in the list, next to the name), no box
  const description = describeVideoAttentive(attentiveResponse, vid), isRow = element.classList.contains("lrow");
  let line = element.querySelector(".atv");
  if (!description) { line?.remove(); return; }
  if (!line) {
    line = document.createElement("span"); line.innerHTML = '<i aria-hidden="true"></i><span class="atvT"></span><button type="button" class="atvL" hidden></button>';
    (isRow ? element.querySelector(".lc.nom") : element).appendChild(line);
  }
  line.className = "atv " + description.estado; line.title = description.detalle;
  line.querySelector(".atvT").textContent = description.chip;
  const newVersion = line.querySelector(".atvL"); newVersion.hidden = !description.nueva;
  if (description.nueva) { newVersion.textContent = VIDEO_ATTENTIVE_TEXTS.listo.verVersion; newVersion.onclick = e => { e.preventDefault(); e.stopPropagation(); navigateTo(description.nueva); }; }
}
async function pollAttentive() {
  if (!tok || document.hidden) return;
  let response;
  try { const r = await api("/api/atento"); if (!r.ok) return; response = await r.json(); }
  catch (error) { console.warn("app:pollAttentive GET /api/atento falló", error); return; }
  const videos = response.videos || {}, signature = JSON.stringify(videos);
  if (signature === attentiveSignature) return;
  const finishedNow = !!attentiveResponse && Object.entries(videos).some(([vid, e]) => e.estado === "listo" && attentiveResponse.videos?.[vid]?.estado !== "listo");
  attentiveResponse = response; attentiveSignature = signature;
  document.querySelectorAll(".vc[data-vid], .lrow[data-vid]").forEach(element => paintAttentiveChip(element, element.dataset.vid));
  if (finishedNow) load().catch(error => console.warn("app:pollAttentive no pudo traer la versión nueva a la lista", error));   // the new version shows in the list
}
setInterval(pollAttentive, ATTENTIVE_POLL_MS);
document.addEventListener("visibilitychange", pollAttentive);

// «⋯» menu of a video (the same on the card and on the list row)
const videoMenuItems = (v, anchorButton) => [
  { label: v.pinnedAt ? "Desfijar" : "Fijar arriba", icon: ICONS.pin, fn: () => setPin([v.vid], !v.pinnedAt) },
  { label: "Mover a una carpeta…", icon: ICONS.folderSm, fn: () => menu(anchorButton, moveItems([v.vid])) },
  { label: "Copiar link", icon: ICONS.link, fn: async () => toast(await copy(`${location.origin}/v/${v.vid}`) ? "Link copiado" : "No se pudo copiar") },
  { label: "Seleccionar", icon: ICONS.sel, fn: () => toggleSel(v.vid) },
  { hr: 1 }, { label: "Borrar", icon: ICONS.trash, red: 1, fn: () => delVids([v.vid]) }];

// ---------- list view (like Finder): chosen at the top right and remembered in this browser ----------
// click picks one · Cmd/Ctrl+click adds or removes · Shift+click picks the range · ↑↓ move · Space = preview · Enter or double click = open
let viewMode = (() => { try { return localStorage.getItem("felia_vista") === "lista" ? "lista" : "cuadros"; } catch (e) { return "cuadros"; } })();
let listSort = readJson("felia_vista_orden", { k: "fec", d: -1 }), listCursor = null;
const LIST_PAGE_SIZE = 100, IS_TOUCH = matchMedia("(hover: none)").matches;
const WEEKDAYS = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"], twoDigits = n => String(n).padStart(2, "0");
const formatWeekdayDate = x => { const d = new Date(x); return `${WEEKDAYS[d.getDay()]} ${d.getDate()}/${d.getMonth() + 1} a las ${twoDigits(d.getHours())}:${twoDigits(d.getMinutes())}`; };   // «mar 10/11 a las 19:00»
const formatListDate = x => { const d = new Date(x); return isNaN(d) ? "—" : d.getFullYear() === new Date().getFullYear() ? formatWeekdayDate(d) : `${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()}`; };
const LIST_COLUMNS = [["nom", "Nombre", 1], ["est", "Estado", 1], ["fec", "Fecha", -1], ["dur", "Duración", -1], ["car", "Carpeta", 1], ["com", "Comentarios", -1], ["vis", "Vistas", -1]];
const STATUS_ORDER = { revisar: 1, "hacer de nuevo": 2, rechazado: 3, aprobado: 4 };
const SORT_KEYS = { nom: v => (v.title || "").toLowerCase(), est: v => STATUS_ORDER[v.status] || 0, fec: v => Date.parse(v.created) || 0, dur: v => +v.duration || 0,
  car: v => folderOf(v) ? fName(v.folder).toLowerCase() : "", com: v => +v.comments || 0, vis: v => +v.views || 0 };
function sortForList(items) {   // pinned videos stay on top; Fecha ▼ is the usual order
  const { k, d } = listSort, f = SORT_KEYS[k]; if (!f || (k === "fec" && d < 0)) return items;
  const cmp = (a, b) => { const x = f(a), y = f(b); return (typeof x === "string" ? x.localeCompare(y, "es", { numeric: true }) : x - y) * d || byNew(a, b); };
  return items.filter(v => v.pinnedAt).sort(cmp).concat(items.filter(v => !v.pinnedAt).sort(cmp));
}
function listTable(wrap, key, items, showFolder) {
  const t = document.createElement("div"), h = document.createElement("div"), body = document.createElement("div");
  t.className = "ltab"; t.setAttribute("role", "grid"); h.className = "lhead"; h.setAttribute("role", "row"); body.className = "lbody";
  for (const [k, l, defaultDirection] of LIST_COLUMNS) {
    if (k === "car" && !showFolder) continue;
    if (k === "pub" && !(typeof igHayPub === "function" && igHayPub())) continue;   // «Publicado» only shows if something went out or is scheduled on Instagram
    const c = document.createElement("div"), b = document.createElement("button"), on = listSort.k === k;
    c.className = "lc " + k; c.setAttribute("role", "columnheader"); if (on) c.setAttribute("aria-sort", listSort.d > 0 ? "ascending" : "descending");
    b.type = "button"; b.className = on ? "on" : ""; b.innerHTML = `<span></span>${on ? `<i class="ar">${listSort.d > 0 ? "▲" : "▼"}</i>` : ""}`; b.firstChild.textContent = l;
    b.onclick = () => { listSort = { k, d: on ? -listSort.d : defaultDirection }; writeJson("felia_vista_orden", listSort); render(); };
    c.appendChild(b); h.appendChild(c);
  }
  h.insertAdjacentHTML("beforeend", '<div class="lc mas"></div>');
  const lim = Math.max(shown[key] || 0, LIST_PAGE_SIZE);
  items.slice(0, lim).forEach(v => { order.push(v.vid); body.appendChild(listRow(v, showFolder, items)); });
  t.append(h, body); wrap.appendChild(t);
  if (items.length > lim) { const m = document.createElement("div"); m.className = "more-btn"; m.innerHTML = `<button class="btn-line">Ver más videos (${items.length - lim})</button>`; m.firstChild.onclick = () => { shown[key] = lim + LIST_PAGE_SIZE; render(); }; wrap.appendChild(m); }
}
function listRow(v, showFolder, items) {
  const r = document.createElement("div"), st = STATES.find(s => s[0] === v.status), isVertical = v.w > 0 && v.h > v.w;
  r.className = "lrow" + (sel.has(v.vid) ? " sel" : ""); r.dataset.vid = v.vid; r.draggable = !IS_TOUCH; r.setAttribute("role", "row"); r._items = items;
  r.innerHTML = `<div class="lc nom"><span class="lth${isVertical ? " ve" : ""}"><span><img src="/thumb/${v.vid}" alt="" loading="lazy" draggable="false"></span></span><span class="lnm"></span>${v.pinnedAt ? `<span class="lpin" title="Fijado arriba">${ICONS.pin}</span>` : ""}</div>` +
    `<div class="lc est"><i class="ldot" style="background:${st ? st[2] : "#9d9caa"}"></i><span class="et"></span></div><div class="lc fec"></div><div class="lc dur">${v.duration ? fmt(+v.duration) : "—"}</div>` +
    (showFolder ? '<div class="lc car"></div>' : "") + `<div class="lc com">${+v.comments || 0}</div><div class="lc vis">${+v.views || 0}</div>` +
    `<div class="lc mas"><button class="lmas" title="Más opciones" aria-label="Más opciones">${ICONS.more}</button></div>`;
  r.querySelector(".lnm").textContent = v.title || "Sin título"; r.querySelector(".lnm").title = v.title || "";
  paintAttentiveChip(r, v.vid);
  r.querySelector(".et").textContent = st ? st[1] : v.status || "Sin estado";
  r.querySelector(".fec").textContent = formatListDate(v.created); r.querySelector(".fec").title = v.created ? ago(v.created) : "";
  if (showFolder) r.querySelector(".car").textContent = folderOf(v) ? fName(v.folder) : "—";
  const img = r.querySelector("img"); img.onerror = () => img.remove();
  const moreButton = r.querySelector(".lmas");
  moreButton.onclick = e => { e.stopPropagation(); menu(moreButton, videoMenuItems(v, moreButton)); };
  r.onclick = e => { if (!e.target.closest(".lmas")) clickRow(v.vid, e); };
  r.ondblclick = e => { if (!e.target.closest(".lmas") && !e.shiftKey && !e.metaKey && !e.ctrlKey) openVideo(v.vid, items); };
  r.oncontextmenu = e => { e.preventDefault(); if (!sel.has(v.vid)) { sel.clear(); sel.add(v.vid); lastClick = listCursor = v.vid; paintSel(); } menu(moreButton, videoMenuItems(v, moreButton)); };
  r.ondragstart = e => { if (!sel.has(v.vid)) { sel.clear(); sel.add(v.vid); lastClick = listCursor = v.vid; paintSel(); } dragging = [...sel]; e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", `${location.origin}/v/${v.vid}`); document.querySelectorAll(".lrow.sel").forEach(x => x.classList.add("drag")); };
  r.ondragend = () => { document.querySelectorAll(".lrow.drag").forEach(x => x.classList.remove("drag")); dragging = null; document.querySelectorAll(".drop").forEach(x => x.classList.remove("drop")); };
  return r;
}
const rowRange = (a, b) => { const i = order.indexOf(a), j = order.indexOf(b); return i < 0 || j < 0 ? [b] : order.slice(Math.min(i, j), Math.max(i, j) + 1); };
function clickRow(vid, e) {
  if (IS_TOUCH && !sel.size && !e.shiftKey) return openVideo(vid);   // on the phone: tapping opens (like the cards); with something selected, tapping adds or removes
  if (e.shiftKey) { const a = lastClick && order.includes(lastClick) ? lastClick : vid; if (!e.metaKey && !e.ctrlKey) sel.clear(); rowRange(a, vid).forEach(x => sel.add(x)); lastClick = a; }
  else if (e.metaKey || e.ctrlKey || IS_TOUCH) { if (sel.has(vid)) { sel.delete(vid); if (lastClick === vid) lastClick = order.filter(x => sel.has(x)).pop() || null; } else { sel.add(vid); lastClick = vid; } }
  else { sel.clear(); sel.add(vid); lastClick = vid; }
  listCursor = vid; paintSel();
}
const navigateTo = u => { if (typeof R !== "undefined" && R) window.open(u, "_blank"); else location.href = u; };   // while recording: opens in another tab so the recording is not cut
function openVideo(vid, items) {
  if (!items) items = document.querySelector(`.lrow[data-vid="${CSS.escape(vid)}"]`)?._items;
  if (items) saveBrowseOrder(items);
  navigateTo(`/v/${vid}`);
}
function moveRowCursor(dir, ext) {   // ↑↓ (with Shift, extends the selection)
  if (!order.length) return;
  let i = order.indexOf(listCursor); if (i < 0 || !sel.size) i = dir > 0 ? -1 : order.length;
  const vid = order[Math.max(0, Math.min(order.length - 1, i + dir))];
  if (ext && sel.size && lastClick && order.includes(lastClick)) { sel.clear(); rowRange(lastClick, vid).forEach(x => sel.add(x)); }
  else { sel.clear(); sel.add(vid); lastClick = vid; }
  listCursor = vid; paintSel();
  document.querySelector(`.lrow[data-vid="${CSS.escape(vid)}"]`)?.scrollIntoView({ block: "nearest" });
}
const currentRow = () => sel.has(listCursor) ? listCursor : order.find(x => sel.has(x)) || null;
// preview (Space): the video in large without leaving the list
function openPreview(vid) {
  const v = vidOf(vid); if (!v) return;
  let m = $("#ql");
  if (!m) {
    m = document.createElement("div"); m.id = "ql"; m.className = "modal ql"; m.hidden = true;
    m.innerHTML = '<div class="qlb"><div class="qlh"><span class="qlt"></span><span class="qlk">Espacio cierra · ↑↓ pasan · Enter abre</span><button class="qlx" title="Cerrar" aria-label="Cerrar">×</button></div><video controls playsinline></video></div>';
    m.addEventListener("pointerdown", e => { if (e.target === m) closePreview(); }); m.querySelector(".qlx").onclick = closePreview; document.body.appendChild(m);
  }
  const x = m.querySelector("video"); m.hidden = false; m.dataset.vid = vid; m.querySelector(".qlt").textContent = v.title || "Sin título";
  x.poster = `/thumb/${vid}`; x.src = `/raw/${vid}`; x.play().catch(() => {});
}
function closePreview() { const m = $("#ql"); if (!m || m.hidden) return; const x = m.querySelector("video"); x.pause(); x.removeAttribute("src"); x.load(); m.hidden = true; }
document.addEventListener("keydown", e => {
  if (viewMode !== "lista" || e.metaKey || e.ctrlKey || e.altKey) return;
  const ql = $("#ql") && !$("#ql").hidden, k = e.key;
  if (ql) {
    if (k === " " || k === "Escape") { e.preventDefault(); closePreview(); }
    else if (k === "ArrowDown" || k === "ArrowUp") { e.preventDefault(); moveRowCursor(k === "ArrowDown" ? 1 : -1, false); if (listCursor) openPreview(listCursor); }
    else if (k === "Enter" && listCursor) { e.preventDefault(); openVideo(listCursor); }
    return;
  }
  if (document.querySelector(".modal:not([hidden])") || openMenu || e.target.closest?.("input,textarea,select,button,a,[contenteditable]")) return;
  if ((k === "ArrowDown" || k === "ArrowUp") && order.length) { e.preventDefault(); moveRowCursor(k === "ArrowDown" ? 1 : -1, e.shiftKey); }
  else if (k === " " && currentRow()) { e.preventDefault(); listCursor = currentRow(); openPreview(listCursor); }
  else if (k === "Enter" && currentRow()) { e.preventDefault(); openVideo(currentRow()); }
});
// in the list, a click on an empty spot clears the selection (like Finder)
document.addEventListener("click", e => {
  if (viewMode !== "lista" || !sel.size || !e.target.closest("main") || e.target.closest(".lrow,.lhead,a,button,input,select,textarea,label")) return;
  sel.clear(); paintSel();
});
function setViewMode(m) {
  viewMode = m; try { localStorage.setItem("felia_vista", m); } catch (e) {}
  document.querySelectorAll("#vsel button").forEach(b => { b.classList.toggle("on", b.dataset.v === m); b.setAttribute("aria-pressed", b.dataset.v === m); });
}
document.querySelectorAll("#vsel button").forEach(b => b.onclick = () => { b.blur(); if (b.dataset.v !== viewMode) { setViewMode(b.dataset.v); render(); } });
setViewMode(viewMode);
$("#q").oninput = () => { shown = {}; render(); };

// ---------- selection and bulk actions ----------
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
  const tree = (id, d) => kids(id).flatMap(f => [[f, d], ...tree(f.id, d + 1)]);   // folders with their subfolders, indented
  return [{ ttl: "Mover a" }, { label: "Biblioteca (sin carpeta)", icon: ICONS.home, cur: here(null), fn: () => moveTo(vids, null) },
    ...tree(null, 0).map(([f, d]) => ({ label: " ".repeat(d) + f.name, icon: ICONS.folderSm, cur: here(f.id), fn: () => moveTo(vids, f.id) })),
    { hr: 1 }, { label: "Nueva carpeta…", icon: ICONS.plus, fn: async () => { const f = await newFolder(); if (f) moveTo(vids, f.id); } }];
}
async function optimistic(change, call, undo, ok) {   // shows instantly; if the server fails, it rolls back
  manualChangeCount++; change(); render(); toast(ok);
  try { await call(); saveLocalCopy(); } catch (e) { undo(); render(); toastErr("No se pudo guardar: " + e.message); }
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
 * Notice with a «Deshacer» button that lasts 8 seconds.
 * @param {string} text what happened
 * @param {() => Promise<void>} undo what «Deshacer» does
 */
const toastUndo = (text, undo) => {
  document.querySelectorAll(".toast").forEach(x => x.remove());
  const d = document.createElement("div"), b = document.createElement("button");
  d.className = "toast"; d.style.cssText = "display:flex;align-items:center;gap:16px"; d.setAttribute("role", "status"); d.append(text);
  b.type = "button"; b.textContent = "Deshacer"; b.style.cssText = "font:inherit;font-weight:600;color:#b4a9ff;background:none;border:0;padding:0;cursor:pointer";
  b.onclick = async () => { d.remove(); await undo(); };
  d.appendChild(b); document.body.appendChild(d); setTimeout(() => d.remove(), 8000);
};
// 28/11/2026: deleting is no longer forever: videos go to the trash (30 days) with their comments and come back with «Deshacer» or from «Papelera»
async function delVids(vids) {
  const one = vids.length === 1, t = one ? `“${vidOf(vids[0])?.title || "Video"}”` : `${vids.length} videos`;
  if (!await dialog({ title: `¿Borrar ${t}?`, text: `${one ? "Va" : "Van"} a la papelera, con sus comentarios. Durante 30 días ${one ? "lo" : "los"} podés recuperar desde «Papelera».`, ok: "Borrar", danger: true })) return;
  const prev = all.slice();
  manualChangeCount++; all = all.filter(v => !vids.includes(v.vid)); vids.forEach(id => sel.delete(id)); render();
  try { await bulk("delete", null, vids); saveLocalCopy(); toastUndo(one ? "Video en la papelera" : `${vids.length} videos en la papelera`, () => restoreVids(vids)); }
  catch (e) { all = prev; render(); toastErr("No se pudo borrar: " + e.message); }
  storage(true);
}
/** Takes videos out of the trash and reloads the library. */
async function restoreVids(vids) {
  try { await bulk("restore", null, vids); manualChangeCount++; await load(); render(); toast(vids.length === 1 ? "Video recuperado" : `${vids.length} videos recuperados`); }
  catch (e) { toastErr("No se pudo recuperar: " + e.message); }
}
/** The trash: deleted videos, with «Recuperar» and «Borrar del todo». */
async function openTrash() {
  let data; try { data = await apiJ("/api/papelera"); } catch (e) { return toastErr("No se pudo abrir la papelera: " + e.message); }
  const box = $("#trash"), list = $("#trashList"), retentionDays = data.dias || 30;
  const daysLeft = iso => Math.max(0, Math.ceil((Date.parse(iso) + retentionDays * 864e5 - Date.now()) / 864e5));
  const paintTrash = () => {
    $("#trashP").textContent = data.videos.length ? `Se borran del todo ${retentionDays} días después de ir a la papelera.` : "La papelera está vacía.";
    list.innerHTML = data.videos.map(v => `<li class="flex items-center gap-3" style="padding:10px 0" data-vid="${escapeHtml(v.vid)}">
      <img src="/thumb/${escapeHtml(v.vid)}" alt="" class="flex-none rounded-md bg-line object-cover" style="width:48px;height:48px" onerror="this.style.visibility='hidden'">
      <div class="min-w-0 flex-1"><p class="truncate text-sm font-medium">${escapeHtml(v.title || "Video")}</p><p class="text-xs text-ink-soft">${v.comments ? `${v.comments} comentario${v.comments === 1 ? "" : "s"} · ` : ""}se borra en ${daysLeft(v.papelera)} día${daysLeft(v.papelera) === 1 ? "" : "s"}</p></div>
      <button type="button" class="btn-line px-3 py-1.5 text-xs" data-acc="volver">Recuperar</button>
      <button type="button" class="px-2 py-1.5 text-xs text-rec" data-acc="borrar" aria-label="Borrar del todo">Borrar del todo</button></li>`).join("");
  };
  paintTrash(); box.hidden = false; $("#trashClose").focus();
  const closeTrash = () => { box.hidden = true; list.onclick = null; box.onkeydown = null; box.onpointerdown = null; };
  $("#trashClose").onclick = closeTrash; box.onkeydown = e => { if (e.key === "Escape") closeTrash(); }; box.onpointerdown = e => { if (e.target === box) closeTrash(); };
  list.onclick = async e => {
    const b = e.target.closest("[data-acc]"); if (!b) return; const vid = b.closest("[data-vid]").dataset.vid, v = data.videos.find(x => x.vid === vid);
    if (b.dataset.acc === "volver") { await restoreVids([vid]); }
    else {
      closeTrash();
      const confirmedPurge = await dialog({ title: `¿Borrar del todo “${v?.title || "Video"}”?`, text: "Se borra el video con sus comentarios. Esto no se puede deshacer.", ok: "Borrar del todo", danger: true });
      if (confirmedPurge) { try { await bulk("purge", null, [vid]); toast("Borrado del todo"); storage(true); } catch (err) { toastErr("No se pudo borrar: " + err.message); } }
      return openTrash();
    }
    data.videos = data.videos.filter(x => x.vid !== vid); paintTrash();
  };
}
$("#navTrash").onclick = () => openTrash();
$("#bMove").onclick = e => menu(e.currentTarget, moveItems([...sel]));
$("#bPin").onclick = () => setPin([...sel], !([...sel].every(id => vidOf(id)?.pinnedAt)));
// 29-11 · while Claude atento has one of the chosen videos (pedido or trabajando) the status does not change (the server answers 409 too):
// the options show disabled, with the reason
$("#bState").onclick = e => {
  const chosen = [...sel], busy = busyVideoIds(attentiveResponse, chosen), locked = busy.length > 0;
  menu(e.currentTarget, [{ ttl: "Cambiar estado" }, ...(locked ? [{ note: statusLockedText(busy.length, chosen.length) }] : []), ...STATES.map(([v, l, c]) => ({ label: l, dot: c, disabled: locked, fn: () => setState(chosen, v) })), { hr: 1 }, { label: "Sin estado", disabled: locked, fn: () => setState(chosen, null) }]);
};
$("#bShare").onclick = async () => { const L = [...sel].map(vidOf).filter(Boolean).sort(byNew).map(v => `${v.title || "Video"}: ${location.origin}/v/${v.vid}`); toast(await copy(L.join("\n")) ? `${plural(L.length, "link copiado", "links copiados")}` : "No se pudo copiar"); };
$("#bDel").onclick = () => delVids([...sel]);
$("#bX").onclick = () => { sel.clear(); paintSel(); };
document.addEventListener("keydown", e => { if (e.key === "Escape" && !document.querySelector(".modal:not([hidden])")) { closeMenu(); if (sel.size) { sel.clear(); paintSel(); } } });

// ---------- dragging videos into a folder (like in Drive) ----------
document.addEventListener("dragover", e => { const t = e.target.closest("[data-drop]"); if (!t || !dragging) return; e.preventDefault(); e.dataTransfer.dropEffect = "move"; document.querySelectorAll(".drop").forEach(x => x !== t && x.classList.remove("drop")); t.classList.add("drop"); });
document.addEventListener("dragleave", e => { const t = e.target.closest("[data-drop]"); if (t && !t.contains(e.relatedTarget)) t.classList.remove("drop"); });
document.addEventListener("drop", e => { const t = e.target.closest("[data-drop]"); if (!t || !dragging) return; e.preventDefault(); t.classList.remove("drop"); const vids = dragging; dragging = null; moveTo(vids, t.dataset.drop || null); });

// ---------- folders ----------
function go(id, push = true) { cur = id || null; shown = {}; sel.clear(); $("#q").value = ""; if (push) history.pushState(null, "", qs()); render(); scrollTo(0, 0); }
addEventListener("popstate", () => { const p = new URLSearchParams(location.search); cur = p.get("carpeta") || null; statusFilter = p.get("estado") || ""; shown = {}; render(); });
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
$("#fEsc").onclick = () => { if (cur && window.FeliaProject) FeliaProject.openProject({ carpeta: cur, nombre: fName(cur), desde: "biblioteca" }); };   // 21-11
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

// ---------- own menu and dialog ----------
let openMenu = null;
const outside = e => { if (openMenu && !openMenu.contains(e.target)) closeMenu(); };
function closeMenu() { if (!openMenu) return; openMenu.remove(); openMenu = null; document.removeEventListener("pointerdown", outside, true); }
function menu(anchor, items) {
  closeMenu(); const m = document.createElement("div"); m.className = "menu"; m.setAttribute("role", "menu");
  for (const it of items) {
    if (it.hr) { m.appendChild(document.createElement("hr")); continue; }
    if (it.ttl) { const t = document.createElement("div"); t.className = "ttl"; t.textContent = it.ttl; m.appendChild(t); continue; }
    if (it.note) { const t = document.createElement("p"); t.className = "note"; t.textContent = it.note; m.appendChild(t); continue; }   // 29-11: why the options below are disabled
    const b = document.createElement("button"); b.innerHTML = (it.icon || "") + (it.dot ? `<i class="dot" style="background:${it.dot}"></i>` : ""); const s = document.createElement("span"); s.textContent = it.label; b.appendChild(s);
    if (it.red) b.classList.add("red"); if (it.cur) b.classList.add("cur"); if (it.disabled) b.disabled = true;
    b.onclick = e => { e.preventDefault(); e.stopPropagation(); closeMenu(); it.fn(); }; m.appendChild(b);
  }
  document.body.appendChild(m);
  const r = anchor.getBoundingClientRect(), mw = m.offsetWidth, mh = m.offsetHeight;
  let x = Math.min(innerWidth - mw - 8, Math.max(8, r.right - mw)), y = r.bottom + 6; if (y + mh > innerHeight - 8) y = Math.max(8, r.top - mh - 6);
  m.style.left = x + "px"; m.style.top = y + "px"; openMenu = m; setTimeout(() => document.addEventListener("pointerdown", outside, true));
  m.querySelector("button:not(:disabled)")?.focus({ preventScroll: true });
}
addEventListener("scroll", closeMenu, true); addEventListener("resize", closeMenu);
function dialog({ title, text = "", ok = "OK", danger = false, input = false, value = "", placeholder = "", check = null }) {
  return new Promise(res => {
    const d = $("#dlg"), inputField = $("#dlgIn"), okButton = $("#dlgOk"), cancelButton = $("#dlgNo");
    $("#dlgH").textContent = title; $("#dlgP").textContent = text; $("#dlgP").hidden = !text; $("#dlgErr").textContent = "";
    inputField.hidden = !input; inputField.value = value; inputField.placeholder = placeholder; okButton.textContent = ok; okButton.className = danger ? "btn-rec" : "btn-ink"; okButton.disabled = false;
    d.hidden = false; setTimeout(() => { if (input) { inputField.focus(); inputField.select(); } else okButton.focus(); }, 30);
    const done = v => { d.hidden = true; okButton.onclick = cancelButton.onclick = null; inputField.removeEventListener("keydown", key); d.removeEventListener("pointerdown", back); res(v); };
    const key = e => { if (e.key === "Enter") { e.preventDefault(); okButton.click(); } else if (e.key === "Escape") { e.preventDefault(); cancelButton.click(); } };
    const back = e => { if (e.target === d) cancelButton.click(); };
    okButton.onclick = async () => {
      const v = input ? inputField.value.replace(/\s+/g, " ").trim() : true;
      if (check) { okButton.disabled = true; const err = await check(v); okButton.disabled = false; if (err) { $("#dlgErr").textContent = err; inputField.focus(); return; } }
      done(v);
    };
    cancelButton.onclick = () => done(input ? null : false);
    inputField.addEventListener("keydown", key); d.addEventListener("pointerdown", back);
    if (!input) okButton.onkeydown = e => { if (e.key === "Escape") cancelButton.click(); };
  });
}

// ---------- session and storage ----------
async function storage(forceRefresh) {
  if (window.FELIA_LOCAL) {   // on your computer there is no limit: it shows how much space the videos take
    const { bytes } = await (await api("/api/storage")).json();
    $("#storeBar").parentElement.hidden = true; $("#store").title = "Lo que ocupan tus videos en esta compu";
    $("#storeP").textContent = `${bytes < 1024 ** 3 ? Math.round(bytes / 1024 ** 2) + " MB" : (bytes / 1024 ** 3).toFixed(1) + " GB"} en tu compu`; return;
  }
  const s = readJson(STORAGE_USAGE_KEY, null); if (s) paintStorageUsage(s);
  if (s && !forceRefresh && Date.now() - s.at < 600000) return;   // walking the whole bucket is expensive: every 10 minutes is enough
  const d = await (await api("/api/storage")).json(); writeJson(STORAGE_USAGE_KEY, { ...d, at: Date.now() }); paintStorageUsage(d);
}
function paintStorageUsage({ bytes, limit }) {
  const pct = bytes / limit * 100;
  $("#storeBar").style.width = Math.max(1, pct) + "%"; $("#storeBar").style.background = pct < 75 ? "" : pct < 90 ? "#d97706" : "#e5484d";
  $("#storeP").textContent = `${bytes < 1024 ** 3 ? Math.round(bytes / 1024 ** 2) + " MB" : (bytes / 1024 ** 3).toFixed(1) + " GB"} de 10 GB`;
  $("#store").title = `Almacenamiento: ${(bytes / 1024 ** 3).toFixed(2)} GB de 10 GB gratis (${pct.toFixed(1)}%)`;
}
$("#doLogin").onclick = async () => {
  const r = await fetch("/api/login", { method: "POST", body: JSON.stringify({ email: $("#email").value, password: $("#pass").value }) });
  const d = await r.json(); if (!r.ok) { $("#lerr").textContent = d.error; return; }
  tok = d.token; localStorage.setItem("felia_token", tok); $("#login").hidden = true; boot();
};
$("#pass").addEventListener("keydown", e => { if (e.key === "Enter") $("#doLogin").click(); });
$("#me").onclick = e => menu(e.currentTarget, [{ ttl: me?.name || "Vos" }, { label: "Actualizar", icon: ICONS.home, fn: () => location.reload() }]);
addEventListener("pageshow", e => { if (!e.persisted || !tok) return; if (applyPendingChanges()) render(); load().catch(() => {}); });   // the browser restored the cached page
addEventListener("pagehide", () => { saveLocalCopy(); writeJson(VIEW_STATE_KEY, { u: location.search, shown, y: scrollY }, sessionStorage); });
addEventListener("storage", e => { if (e.key === PENDING_CHANGES_KEY && isLoaded && applyPendingChanges()) render(); });   // the video open in another tab
boot();
