/* Contenido a escala projects (21-11): a single dialog to create a project and load its raw videos, from Guiones («Editar a escala»),
   the Biblioteca («Nuevo proyecto») or Contenido a escala (the «+» of each group). And the dialog to choose how Claude works on it:
   «Crudo cortado» (cuts only) or «Editado» with a style (a skill). Used by scale.html, preproduction.html and the library (the Solid app loads it on demand).

   FeliaProject.openProject({ nombre, grupo, guion, desde, proyecto, carpeta, ir })   → creates it (or loads raw videos into `proyecto`) and goes to /scale?p=<id>&elegir=1
   FeliaProject.chooseMode({ titulo, actual: {modo, estilo}, boton, texto })        → Promise<{modo, estilo} | null>
   FeliaProject.loadStyles()                                                        → Promise<[{v, n}]> (the video skills)
   FeliaProject.modeLabel({modo, estilo}, estilos)                                → HTML of the «Crudo cortado» / «Editado · …» label
   The raw videos are uploaded to the project's «Crudos» folder (they show in the Biblioteca). If they are too heavy, you can paste where they are on the computer. */
(function () {
  if (window.FeliaProject) return;
  const token = () => { try { return localStorage.getItem("felia_token") || ""; } catch (e) { return ""; } };
  const H = (extra = {}) => ({ authorization: "Bearer " + token(), ...extra });
  async function request(path, opt = {}) {
    const r = await fetch(path, { ...opt, headers: H(opt.body && !(opt.body instanceof Blob) ? { "content-type": "application/json" } : {}) });
    if (r.status === 401) { location.href = "/"; throw new Error("Tu sesión venció"); }
    const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error || "No se pudo"); return d;
  }
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const formatSize = b => b > 1e9 ? (b / 1e9).toFixed(1).replace(".", ",") + " GB" : Math.max(1, Math.round(b / 1e6)) + " MB";
  const prefersReducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  // the groups of the projects panel (the kit changes this list)
  const GROUPS = window.FELIA_GROUPS || [["tus", "Tus videos"], ["clientes", "Clientes"]];

  // ---------------------------------------------------------------- styles
  let stylesPromise = null;
  async function loadStyles() {
    if (!stylesPromise) stylesPromise = request("/api/estilos").then(d => d.estilos || []).catch(() => { stylesPromise = null; return []; });
    return stylesPromise;
  }
  const styleName = (v, l) => ((l || []).find(e => e.v === v) || {}).n || v;
  function modeLabel(x, l, extra = "") {
    if (!x || !x.modo) return "";
    if (x.modo === "cortes") return `<span class="dp-etq cortes" title="Solo cortes: cada pieza tal cual se grabó, sin zoom, sin subtítulos ni retoques">Crudo cortado${extra}</span>`;
    if (!x.estilo) return `<span class="dp-etq estilo" title="Editado por Claude">Editado${extra}</span>`;
    return `<span class="dp-etq estilo" title="Editado por Claude con la skill ${escapeHtml(x.estilo)}">Editado · ${escapeHtml(styleName(x.estilo, l))}${extra}</span>`;
  }

  // ---------------------------------------------------------------- dialog styles (only once)
  const css = `
  .dp-bg{position:fixed;inset:0;z-index:80;background:rgba(18,18,21,.42);display:grid;place-items:center;padding:16px;opacity:0;transition:opacity .18s}
  .dp-bg.on{opacity:1}
  .dp{width:min(560px,100%);max-height:calc(100svh - 32px);overflow:auto;background:#fff;border-radius:18px;box-shadow:0 30px 80px -20px rgba(18,18,21,.45);padding:26px 26px 20px;font-family:'Bricolage Grotesque',system-ui,sans-serif;color:#121215;transform:translateY(10px) scale(.985);transition:transform .2s cubic-bezier(.2,.8,.3,1)}
  .dp-bg.on .dp{transform:none}
  @media (prefers-reduced-motion:reduce){.dp-bg,.dp{transition:none}}
  .dp .lbl{font:500 11px 'Bricolage Grotesque',system-ui,sans-serif;letter-spacing:.06em;text-transform:uppercase;color:#7b798e}
  .dp h2{margin:6px 0 0;font:400 34px/1.05 Shrikhand,Georgia,serif;letter-spacing:-.01em}
  .dp .tx{margin:10px 0 0;font-size:14.5px;line-height:1.55;color:#4b4a59}
  .dp [hidden]{display:none!important}   /* 21-11: the display:block of .fld beat hidden and the path field was always visible */
  .dp .fld{display:block;margin-top:20px}
  .dp .fld>span{display:block;font-size:13px;font-weight:500;color:#4b4a59;margin-bottom:7px}
  .dp input[type=text]{width:100%;box-sizing:border-box;border:1px solid #d7d6e4;border-radius:10px;padding:11px 13px;font:inherit;font-size:15px;color:#121215;background:#fff;outline:none}
  .dp input[type=text]:focus{border-color:#121215;box-shadow:0 0 0 3px rgba(18,18,21,.08)}
  .dp .grp{display:flex;flex-wrap:wrap;gap:8px}
  .dp .grp button{border:1px solid #d7d6e4;background:#fff;border-radius:999px;padding:7px 14px;font:inherit;font-size:13.5px;font-weight:500;color:#4b4a59;cursor:pointer}
  .dp .grp button.on{border-color:#121215;background:#121215;color:#fff}
  .dp .zona{margin-top:20px;border:1.5px dashed #c4c2d6;border-radius:14px;padding:22px 16px;text-align:center;cursor:pointer;background:#f8f7fb;transition:border-color .15s,background .15s}
  .dp .zona:hover,.dp .zona.sobre{border-color:#D97706;background:#fffbef}
  .dp .zona b{display:block;font-size:15px;font-weight:600}
  .dp .zona small{display:block;margin-top:4px;font-size:13px;color:#7b798e}
  .dp .zona svg{width:26px;height:26px;color:#9795aa;margin:0 auto 8px;display:block}
  .dp .zona.lista{border-style:solid;border-color:#86EFAC;background:#F0FDF4}
  .dp .zona.lista svg{color:#16A34A}
  .dp .zona.lista b{color:#15803D}
  .dp .zona.lista small{color:#4D7C5B}
  .dp .arch{list-style:none;margin:12px 0 0;padding:0;display:flex;flex-direction:column;gap:8px}
  .dp .arch li{display:grid;grid-template-columns:1fr auto auto;align-items:center;gap:10px;border:1px solid #e4e3ee;border-radius:10px;padding:9px 12px;font-size:13.5px}
  .dp .arch .nm{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:500}
  .dp .arch .sz{font:400 12px 'Bricolage Grotesque',system-ui,sans-serif;color:#7b798e}
  .dp .arch .x{border:0;background:none;color:#7b798e;font-size:18px;line-height:1;cursor:pointer;padding:0 2px}
  .dp .arch .bar{grid-column:1/-1;height:4px;border-radius:999px;background:#e4e3ee;overflow:hidden}
  .dp .arch .bar i{display:block;height:100%;width:0;background:#16A34A;transition:width .25s}
  .dp .arch li.mal{border-color:#fecaca;background:#fef2f2}
  .dp .arch .donde{grid-column:1/-1;font:400 12px 'Bricolage Grotesque',system-ui,sans-serif;color:#7b798e;overflow-wrap:anywhere;line-height:1.45}
  .dp .arch .donde.si{color:#15803D}
  .dp .arch li.local .bar{display:none}
  .dp .ruta-l{margin-top:12px;border:0;background:none;padding:0;font:inherit;font-size:13px;color:#7b798e;text-decoration:underline;text-underline-offset:3px;cursor:pointer}
  .dp .pie{display:flex;justify-content:flex-end;align-items:center;gap:10px;margin-top:26px}
  .dp .pie .izq{margin-right:auto;font-size:12.5px;color:#7b798e}
  .dp .btn{border:1px solid #d7d6e4;background:#fff;border-radius:10px;padding:10px 16px;font:inherit;font-size:14px;font-weight:500;color:#121215;cursor:pointer}
  .dp .btn.ink{background:#121215;border-color:#121215;color:#fff}
  .dp .btn:disabled{opacity:.45;cursor:default}
  .dp .err{margin-top:12px;font-size:13.5px;color:#b42318}
  .dp .guion{margin-top:14px;border-left:3px solid #D97706;background:#fffbef;border-radius:0 10px 10px 0;padding:10px 14px;font-size:13.5px;line-height:1.5;color:#4b4a59;max-height:120px;overflow:auto}
  .dp .guion b{color:#92400E}
  /* choose: raw cut or edited */
  .dp .ops{display:grid;gap:12px;margin-top:20px}
  .dp .op{display:block;text-align:left;width:100%;border:1.5px solid #d7d6e4;border-radius:14px;background:#fff;padding:16px 18px;font:inherit;color:#121215;cursor:pointer;transition:border-color .15s,box-shadow .15s}
  .dp .op:hover{border-color:#b4b2c9}
  .dp .op.on{border-color:#121215;box-shadow:0 0 0 3px rgba(18,18,21,.07)}
  .dp .op .t{display:flex;align-items:center;gap:9px;font-size:16px;font-weight:600}
  .dp .op .d{margin-top:6px;font-size:13.5px;line-height:1.5;color:#5e5c6e}
  .dp .op select{margin-top:12px;width:100%;border:1px solid #d7d6e4;border-radius:10px;padding:10px 12px;font:inherit;font-size:14px;background:#fff;color:#121215}
  .dp .op .rad{width:18px;height:18px;border-radius:50%;border:1.5px solid #b4b2c9;flex:none;display:grid;place-items:center}
  .dp .op.on .rad{border-color:#121215}
  .dp .op.on .rad::after{content:"";width:9px;height:9px;border-radius:50%;background:#121215}
  /* the labels (Contenido a escala uses them too) */
  .dp-etq{display:inline-flex;align-items:center;gap:5px;border-radius:999px;padding:2px 9px;font:500 11.5px/18px 'Bricolage Grotesque',system-ui,sans-serif;white-space:nowrap}
  .dp-etq.cortes{background:#e8e7f1;color:#4b4a59;border:1px dashed #b4b2c9}
  .dp-etq.estilo{background:linear-gradient(180deg,#fffbef,#fdf0cf);color:#5c4100;border:1px solid #e9cf86}
  `;
  function injectStyles() { if (document.getElementById("dp-css")) return; const s = document.createElement("style"); s.id = "dp-css"; s.textContent = css; document.head.append(s); }
  injectStyles();

  // ---------------------------------------------------------------- base dialog
  function openDialog(html) {
    injectStyles();
    const bg = document.createElement("div"); bg.className = "dp-bg"; bg.innerHTML = `<div class="dp" role="dialog" aria-modal="true">${html}</div>`;
    document.body.append(bg); void bg.offsetWidth; bg.classList.add("on");
    const previousFocus = document.activeElement;
    let closable = true, onClose = null;
    const closeDialog = () => { bg.classList.remove("on"); setTimeout(() => bg.remove(), prefersReducedMotion() ? 0 : 180); document.removeEventListener("keydown", onKeydown, true); try { previousFocus && previousFocus.focus && previousFocus.focus(); } catch (e) {} onClose && onClose(); };
    const onKeydown = e => {
      if (e.key === "Escape" && closable) { e.preventDefault(); e.stopPropagation(); closeDialog(); return; }
      if (e.key === "Tab") {   // focus does not leave the dialog
        const f = [...bg.querySelectorAll("button,input,select,a[href]")].filter(x => !x.disabled && x.offsetParent); if (!f.length) return;
        if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
        else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
      }
      e.stopPropagation();   // the page shortcuts do not fire while the dialog is open
    };
    document.addEventListener("keydown", onKeydown, true);
    bg.addEventListener("mousedown", e => { if (e.target === bg && closable) closeDialog(); });
    return { bg, box: bg.firstElementChild, cerrar: closeDialog, set cerrable(v) { closable = v; }, set alCerrar(f) { onClose = f; } };
  }

  // ---------------------------------------------------------------- upload a file (the same routes as the recorder)
  function probeVideo(file) {   // duration, size and a thumbnail (if the browser can open the video; HEVC .mov files sometimes cannot)
    return new Promise(res => {
      const v = document.createElement("video"), url = URL.createObjectURL(file); let done = false;
      const finish = x => { if (done) return; done = true; URL.revokeObjectURL(url); res(x); };
      v.muted = true; v.preload = "metadata"; v.src = url;
      v.onloadedmetadata = () => { const d = isFinite(v.duration) ? v.duration : 0; v.currentTime = Math.min(1, d / 3); v.onseeked = () => {
        let thumb = null; try { const c = document.createElement("canvas"), k = 480 / Math.max(v.videoWidth, v.videoHeight, 1); c.width = Math.round(v.videoWidth * k); c.height = Math.round(v.videoHeight * k); c.getContext("2d").drawImage(v, 0, 0, c.width, c.height); thumb = c; } catch (e) {}
        const meta = { d, w: v.videoWidth, h: v.videoHeight };
        if (thumb) thumb.toBlob(b => finish({ ...meta, thumb: b }), "image/jpeg", 0.8); else finish(meta);
      }; };
      v.onerror = () => finish({ d: 0, w: 0, h: 0 });
      setTimeout(() => finish({ d: 0, w: 0, h: 0 }), 8000);
    });
  }
  async function uploadFile(file, folder, onProgress) {
    const m = await probeVideo(file), mimeType = file.type || (/\.mov$/i.test(file.name) ? "video/quicktime" : "video/mp4");
    const { vid } = await request("/api/upload/start", { method: "POST", body: JSON.stringify({ title: file.name.replace(/\.[^.]+$/, ""), type: mimeType, duration: m.d || 0, w: m.w || 0, h: m.h || 0, fps: 30, folder: folder || null }) });
    const { uploadId } = await request(`/api/upload/open?vid=${vid}&kind=v&type=${encodeURIComponent(mimeType)}`, { method: "POST" });
    const PART_SIZE = 10 * 1024 * 1024, n = Math.max(1, Math.ceil(file.size / PART_SIZE)), parts = [];
    for (let i = 0; i < n; i++) {
      let r = null;
      for (let t = 0; !r; t++) {
        try { r = await request(`/api/upload/part?vid=${vid}&kind=v&uploadId=${encodeURIComponent(uploadId)}&n=${i + 1}`, { method: "PUT", body: file.slice(i * PART_SIZE, (i + 1) * PART_SIZE) }); }
        catch (e) { if (t >= 4) throw e; await sleep(1500 * (t + 1)); }
      }
      parts.push({ partNumber: r.partNumber || i + 1, etag: r.etag }); onProgress((i + 1) / n);
    }
    await request("/api/upload/finish", { method: "POST", body: JSON.stringify({ vid, kind: "v", uploadId, parts }) });
    if (m.thumb) await fetch(`/api/thumb/${vid}`, { method: "PUT", headers: H(), body: m.thumb }).catch(() => {});
    return vid;
  }

  // ---------------------------------------------------------------- new project / load raw videos
  const ICON_CHECK = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9.5"/><path d="m7.5 12.4 3 3 6-6.4"/></svg>`;
  const ICON_UPLOAD = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 16V4m0 0-4.5 4.5M12 4l4.5 4.5"/><path d="M4 15v3a3 3 0 0 0 3 3h10a3 3 0 0 0 3-3v-3"/></svg>`;
  // ---------------------------------------------------------------- drag = take the path (21-11)
  // The browser never gives a file's path, only name, size and date. Felia's engine on the computer (127.0.0.1:4322)
  // looks it up (Spotlight on Mac) and returns where it is: the raw video is not uploaded, Claude cuts it from there.
  // If the engine is not running or does not find it, that file is uploaded as before.
  const engineBaseUrl = () => { let b = null; try { b = localStorage.getItem("est_motor"); } catch (e) {} return location.port === "4322" ? "" : String(b || "http://127.0.0.1:4322").replace(/\/+$/, ""); };
  let engineKeyPromise = null;
  const engineKey = () => engineKeyPromise || (engineKeyPromise = fetch(engineBaseUrl() + "/api/hola", { cache: "no-store" }).then(r => r.ok ? r.json() : null).then(j => (j && j.clave) || null).catch(() => null).then(k => { if (!k) engineKeyPromise = null; return k; }));
  async function locateFile(f) {
    return null;   // the kit has no engine that looks up files: the raw video is uploaded, or the path is pasted
    const k = await engineKey(); if (!k) return null;
    try {
      const q = new URLSearchParams({ nombre: f.name, tam: String(f.size), mod: String(f.lastModified || 0) });
      const r = await fetch(engineBaseUrl() + "/api/buscar-archivo?" + q, { cache: "no-store", headers: { "X-Estudio-Clave": k } });
      if (!r.ok) return null;
      return ((await r.json()).rutas || [])[0] || null;
    } catch (e) { return null; }
  }
  // Several paths in a single text for Claude: same folder → "carpeta/ (a.mp4, b.mp4)"
  function joinedPaths(l) {
    if (!l.length) return "";
    if (l.length === 1) return l[0];
    const dir = p => p.replace(/[\\/][^\\/]*$/, ""), d = dir(l[0]);
    const t = l.every(p => dir(p) === d) ? `${d}/ (${l.map(p => p.slice(d.length + 1)).join(", ")})` : l.join(" · ");
    return t.length <= 300 ? t : d;
  }

  function openProject(o = {}) {
    const rawOnly = !!o.proyecto, fromFolder = !!o.carpeta, g = o.guion;
    const title = rawOnly ? "Cargá el crudo" : g ? "Llevá tu guion a Contenido a escala" : fromFolder ? "Llevar esta carpeta a Contenido a escala" : "Nuevo proyecto";
    const text = rawOnly ? "Soltá acá el video que grabaste. Si lo grabaste en varias partes, soltalas todas juntas."
      : g ? "Cargá el video que grabaste con este guion (o los videos, si lo grabaste en varias partes). Claude lo corta en piezas: cada gancho con el cuerpo y el cierre."
      : fromFolder ? "Los videos de esa carpeta pasan a ser los crudos del proyecto. Después elegís cómo los trabaja Claude."
      : "Un proyecto es un crudo (o varios) del que salen muchos videos: un video por gancho, y todas las variantes que armes.";
    let group = GROUPS.some(([k]) => k === o.grupo) ? o.grupo : GROUPS[0][0];
    const W = openDialog(`<p class="lbl">Contenido a escala</p><h2>${escapeHtml(title)}</h2><p class="tx">${escapeHtml(text)}</p>
      ${g && g.lineas && g.lineas.length ? `<div class="guion"><b>${escapeHtml(g.titulo || "Tu guion")}</b><br>${g.lineas.slice(0, 3).map(escapeHtml).join("<br>")}${g.lineas.length > 3 ? "<br>…" : ""}</div>` : ""}
      ${rawOnly ? "" : `<label class="fld"><span>Nombre del proyecto</span><input type="text" data-nombre maxlength="80" value="${escapeHtml(o.nombre || "")}" placeholder="Ej: Anuncios del viernes"></label>
      ${GROUPS.length > 1 ? `<div class="fld"><span>Dónde va</span><div class="grp">${GROUPS.map(([k, n]) => `<button type="button" data-g="${k}" class="${k === group ? "on" : ""}">${escapeHtml(n)}</button>`).join("")}</div></div>` : ""}`}
      ${fromFolder ? "" : `<div class="zona" data-zona tabindex="0" role="button" aria-label="Elegir los videos">${ICON_UPLOAD}<b>Arrastrá acá el video que grabaste</b><small>o tocá para elegirlo · si son varios, soltalos todos</small></div>
      <input type="file" accept="video/*,.mov,.mp4,.m4v" multiple hidden data-file>
      <ul class="arch" data-arch></ul>
      <button type="button" class="ruta-l" data-ruta-l hidden>¿Pesa mucho? Pegá dónde está en tu compu</button>
      <label class="fld" data-ruta-f hidden><span>Dónde está el crudo en tu compu</span><input type="text" data-ruta placeholder="Ej: /Users/vos/Movies/Guion del viernes"></label>`}
      <p class="err" data-err hidden></p>
      <div class="pie"><span class="izq" data-izq></span><button type="button" class="btn" data-cancelar>Cancelar</button><button type="button" class="btn ink" data-ok>Seguir</button></div>`);
    const b = W.box, $ = s => b.querySelector(s), files = [], locations = new Map();   // locations: File → path | null (not found) | undefined (searching)
    const filesToUpload = () => files.filter(f => locations.get(f) === null), localPaths = () => files.map(f => locations.get(f)).filter(x => typeof x === "string");
    const isSearching = () => files.some(f => !locations.has(f));
    const ok = $("[data-ok]"), err = m => { $("[data-err]").hidden = !m; $("[data-err]").textContent = m || ""; };
    const renderOkButton = () => {
      const n = files.length, uploadCount = filesToUpload().length, path = (($("[data-ruta]") || {}).value || "") || joinedPaths(localPaths()), hasName = rawOnly || ($("[data-nombre]").value || "").trim();
      ok.disabled = !hasName || (rawOnly && !n && !path.trim()) || isSearching();
      ok.textContent = fromFolder ? "Crear proyecto" : isSearching() ? "Buscando en tu compu…" : uploadCount ? (uploadCount > 1 ? `Subir ${uploadCount} videos y seguir` : "Subir y seguir") : path.trim() ? "Seguir" : rawOnly ? "Subir y seguir" : "Crear sin crudo por ahora";
      const pathLink = $("[data-ruta-l]"); if (pathLink && $("[data-ruta-f]").hidden) pathLink.hidden = !uploadCount;   // paste the path: only if something was not found
      $("[data-izq]").textContent = n ? `${n} video${n > 1 ? "s" : ""} · ${formatSize(files.reduce((s, f) => s + f.size, 0))}` : "";
    };
    const renderDropZone = () => {   // 21-11: if we found all the videos on the computer, the box turns green with a check mark
      const z = $("[data-zona]"); if (!z) return;
      const n = files.length, allFound = n && !isSearching() && !filesToUpload().length;
      z.classList.toggle("lista", !!allFound);
      z.innerHTML = allFound ? `${ICON_CHECK}<b>Excelente, ya tenemos tu video${n > 1 ? `s (${n})` : ""}</b><small>Claude lo${n > 1 ? "s" : ""} toma de tu compu, no hace falta subir${n > 1 ? "los" : "lo"} · si falta uno, soltalo acá</small>`
        : n && isSearching() ? `${ICON_UPLOAD}<b>Buscando tu video en la compu…</b><small>un segundo</small>`
        : `${ICON_UPLOAD}<b>Arrastrá acá el video que grabaste</b><small>o tocá para elegirlo · si son varios, soltalos todos</small>`;
    };
    const renderFiles = () => { renderDropZone(); const ul = $("[data-arch]"); if (!ul) return; ul.innerHTML = files.map((f, i) => { const d = locations.get(f); return `<li data-i="${i}" class="${typeof d === "string" ? "local" : ""}"><span class="nm" title="${escapeHtml(f.name)}">${escapeHtml(f.name)}</span><span class="sz">${formatSize(f.size)}</span><button type="button" class="x" data-x="${i}" aria-label="Sacar ${escapeHtml(f.name)}">×</button><span class="donde ${typeof d === "string" ? "si" : ""}">${d === undefined && !locations.has(f) ? "Buscando dónde está en tu compu…" : typeof d === "string" ? "✓ " + escapeHtml(d) : "No lo encontré en tu compu: se sube a Felia"}</span><span class="bar"><i></i></span></li>`; }).join(""); renderOkButton(); };
    const addFiles = l => {
      for (const f of l) if (/^video\//.test(f.type) || /\.(mov|mp4|m4v|mkv|webm)$/i.test(f.name)) {
        if (!files.some(x => x.name === f.name && x.size === f.size)) { files.push(f); locateFile(f).then(r => { locations.set(f, r); renderFiles(); }); }
      } else err(`"${f.name}" no es un video`);
      renderFiles();
    };
    b.addEventListener("click", e => {
      const x = e.target.closest("[data-x]"); if (x) { locations.delete(files[+x.dataset.x]); files.splice(+x.dataset.x, 1); renderFiles(); return; }
      const groupButton = e.target.closest("[data-g]"); if (groupButton) { group = groupButton.dataset.g; b.querySelectorAll("[data-g]").forEach(y => y.classList.toggle("on", y === groupButton)); return; }
      if (e.target.closest("[data-zona]")) $("[data-file]").click();
      if (e.target.closest("[data-ruta-l]")) { $("[data-ruta-f]").hidden = false; $("[data-ruta-l]").hidden = true; $("[data-ruta]").focus(); }
    });
    const dropZone = $("[data-zona]");
    if (dropZone) {
      dropZone.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); $("[data-file]").click(); } });
      $("[data-file]").onchange = e => { addFiles([...e.target.files]); e.target.value = ""; };
      ["dragenter", "dragover"].forEach(t => dropZone.addEventListener(t, e => { e.preventDefault(); dropZone.classList.add("sobre"); }));
      ["dragleave", "drop"].forEach(t => dropZone.addEventListener(t, e => { e.preventDefault(); dropZone.classList.remove("sobre"); }));
      dropZone.addEventListener("drop", e => addFiles([...(e.dataTransfer.files || [])]));
      // dropping the file anywhere in the dialog also works
      b.addEventListener("dragover", e => e.preventDefault()); b.addEventListener("drop", e => { if (!e.target.closest("[data-zona]")) { e.preventDefault(); addFiles([...(e.dataTransfer.files || [])]); } });
    }
    b.addEventListener("input", renderOkButton);
    $("[data-cancelar]").onclick = () => W.cerrar();
    if ($("[data-nombre]")) $("[data-nombre]").addEventListener("keydown", e => { if (e.key === "Enter" && !ok.disabled) ok.click(); });
    renderOkButton();
    setTimeout(() => (($("[data-nombre]") && !o.nombre) ? $("[data-nombre]") : ok).focus(), 60);

    ok.onclick = async () => {
      err(""); ok.disabled = true; $("[data-cancelar]").disabled = true; W.cerrable = false;
      const path = ((($("[data-ruta]") || {}).value || "").trim() || joinedPaths(localPaths())).slice(0, 300), pendingUploads = filesToUpload();
      try {
        let id = o.proyecto, rawFolder = o.crudosCarpeta || null;
        if (!id) {
          ok.textContent = "Creando el proyecto…";
          const r = await request("/api/escala", { method: "POST", body: JSON.stringify({ nombre: $("[data-nombre]").value.trim(), grupo: group, desde: o.desde || (g ? "guiones" : fromFolder ? "carpeta" : "escala"), ...(fromFolder ? { carpeta: o.carpeta } : {}), ...(g ? { guion: g } : {}), ...(path ? { ruta: path } : {}), subiendo: pendingUploads.length > 0 }) });
          id = r.id; rawFolder = r.crudosCarpeta || r.carpeta;
        } else if (!rawFolder) { const E = await request("/api/escala/" + id); rawFolder = E.crudosCarpeta || E.carpeta || null; }
        const vids = [];
        if (pendingUploads.length) {
          window.addEventListener("beforeunload", warnBeforeLeaving);
          for (let i = 0; i < pendingUploads.length; i++) {
            const li = b.querySelector(`.arch li[data-i="${files.indexOf(pendingUploads[i])}"]`), bar = li && li.querySelector(".bar i"); li && li.querySelector(".x") && (li.querySelector(".x").hidden = true);
            ok.textContent = `Subiendo ${i + 1} de ${pendingUploads.length}… no cierres esta pestaña`;
            try { vids.push(await uploadFile(pendingUploads[i], rawFolder, p => { if (bar) bar.style.width = Math.round(p * 100) + "%"; })); }
            catch (e) { li && li.classList.add("mal"); throw new Error(`No se pudo subir "${pendingUploads[i].name}": ${e.message}`); }
          }
          window.removeEventListener("beforeunload", warnBeforeLeaving);
        }
        if (o.proyecto || pendingUploads.length || path) await request("/api/escala/" + id, { method: "PATCH", body: JSON.stringify({ ...(vids.length ? { crudos: vids } : {}), ...(path ? { ruta: path } : {}), subido: true }) });
        W.cerrable = true; W.cerrar();
        if (typeof o.listo === "function") o.listo({ id, vids }); else location.href = `/scale?p=${encodeURIComponent(id)}&elegir=1`;
      } catch (e) {
        window.removeEventListener("beforeunload", warnBeforeLeaving);
        err(e.message || "No se pudo"); ok.disabled = false; $("[data-cancelar]").disabled = false; W.cerrable = true; renderOkButton();
      }
    };
    return W;
  }
  function warnBeforeLeaving(e) { e.preventDefault(); e.returnValue = ""; }

  // ---------------------------------------------------------------- choose: raw cut or edited with a style
  async function chooseMode(o = {}) {
    const l = await loadStyles(), currentChoice = o.actual || {};
    return new Promise(res => {
      let lastStyle = ""; try { lastStyle = localStorage.getItem("felia_ultimo_estilo") || ""; } catch (e) {}
      const isAvailable = v => v && l.some(e => e.v === v);   // the last one you used or, otherwise, Reel
      let mode = currentChoice.modo || "", selectedStyle = isAvailable(currentChoice.estilo) ? currentChoice.estilo : isAvailable(lastStyle) ? lastStyle : isAvailable("reel") ? "reel" : (l[0] || {}).v || "";
      const W = openDialog(`<p class="lbl">${escapeHtml(o.lbl || "Contenido a escala")}</p><h2>${escapeHtml(o.titulo || "¿Cómo lo trabaja Claude?")}</h2>
        <p class="tx">${escapeHtml(o.texto || "Podés empezar con los cortes y, cuando te guste, pedir el mismo video editado con el estilo que quieras.")}</p>
        <div class="ops" role="radiogroup">
          <button type="button" class="op" role="radio" data-m="cortes"><span class="t"><span class="rad"></span>Crudo cortado</span>
            <span class="d">${escapeHtml(o.cortes || "Claude se queda con la mejor toma de cada parte del guion (cada gancho, cada cuerpo, cada oferta y cada cierre) y las deja en orden. Solo cortes: no arma videos ni edita nada. Las variantes las armás vos.")}</span></button>
          <div class="op" role="radio" tabindex="0" data-m="estilo"><span class="t"><span class="rad"></span>Editado con un estilo</span>
            <span class="d">${escapeHtml(o.editado || "Además de cortarlo, Claude arma los videos (uno por gancho) editados con la skill que elijas: subtítulos, zooms, cortes con ritmo.")}</span>
            <select data-est aria-label="Estilo">${l.map(e => `<option value="${escapeHtml(e.v)}"${e.v === selectedStyle ? " selected" : ""}>${escapeHtml(e.n)}</option>`).join("")}</select></div>
        </div>
        <div class="pie"><button type="button" class="btn" data-cancelar>${escapeHtml(o.cancelar || "Después")}</button><button type="button" class="btn ink" data-ok disabled>${escapeHtml(o.boton || "Listo")}</button></div>`);
      const b = W.box, renderChoice = () => { b.querySelectorAll("[data-m]").forEach(x => { x.classList.toggle("on", x.dataset.m === mode); x.setAttribute("aria-checked", x.dataset.m === mode); }); b.querySelector("[data-ok]").disabled = !mode || (mode === "estilo" && !selectedStyle); };
      let settled = false; const settle = v => { if (settled) return; settled = true; res(v); };
      W.alCerrar = () => settle(null);
      b.addEventListener("click", e => { const m = e.target.closest("[data-m]"); if (m && !e.target.closest("select")) { mode = m.dataset.m; renderChoice(); } });
      b.addEventListener("keydown", e => { const m = e.target.closest("[data-m]"); if (m && (e.key === "Enter" || e.key === " ") && e.target === m) { e.preventDefault(); mode = m.dataset.m; renderChoice(); } });
      b.querySelector("[data-est]").addEventListener("change", e => { selectedStyle = e.target.value; mode = "estilo"; renderChoice(); });
      b.querySelector("[data-est]").addEventListener("focus", () => { mode = "estilo"; renderChoice(); });
      b.querySelector("[data-cancelar]").onclick = () => W.cerrar();
      b.querySelector("[data-ok]").onclick = () => { if (mode === "estilo") { try { localStorage.setItem("felia_ultimo_estilo", selectedStyle); } catch (e) {} } settle({ modo: mode, estilo: mode === "estilo" ? selectedStyle : null }); W.cerrar(); };
      if (!l.length) { b.querySelector('[data-m="estilo"]').hidden = true; }
      renderChoice(); setTimeout(() => (b.querySelector(".op.on") || b.querySelector(".op")).focus(), 60);
    });
  }

  window.FeliaProject = { openProject, chooseMode, loadStyles, modeLabel, styleName, GROUPS };
})();
