/* Proyectos de Contenido a escala (21-11): una sola ventana para crear un proyecto y cargar sus crudos, desde Guiones («Editar a escala»),
   la Biblioteca («Nuevo proyecto») o Contenido a escala (el «+» de cada grupo). Y la ventana para elegir cómo lo trabaja Claude:
   «Crudo cortado» (solo cortes) o «Editado» con un estilo (una skill). Lo usan escala.html, preproduccion.html e index.html.

   DoomProyecto.abrir({ nombre, grupo, guion, desde, proyecto, carpeta, ir })   → crea (o carga crudos en `proyecto`) y va a /escala?p=<id>&elegir=1
   DoomProyecto.elegir({ titulo, actual: {modo, estilo}, boton, texto })        → Promise<{modo, estilo} | null>
   DoomProyecto.estilos()                                                        → Promise<[{v, n}]> (las skills de video)
   DoomProyecto.etiqueta({modo, estilo}, estilos)                                → HTML de la etiqueta «Crudo cortado» / «Editado · …»
   Los crudos se suben a la carpeta «Crudos» del proyecto (se ven en la Biblioteca). Si pesan mucho, se puede pegar dónde están en la compu. */
(function () {
  if (window.DoomProyecto) return;
  const tok = () => { try { return localStorage.getItem("doom_token") || ""; } catch (e) { return ""; } };
  const esc = t => String(t ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const H = (extra = {}) => ({ authorization: "Bearer " + tok(), ...extra });
  async function pedir(ruta, opt = {}) {
    const r = await fetch(ruta, { ...opt, headers: H(opt.body && !(opt.body instanceof Blob) ? { "content-type": "application/json" } : {}) });
    if (r.status === 401) { location.href = "/"; throw new Error("Tu sesión venció"); }
    const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error || "No se pudo"); return d;
  }
  const dormir = ms => new Promise(r => setTimeout(r, ms));
  const mb = b => b > 1e9 ? (b / 1e9).toFixed(1).replace(".", ",") + " GB" : Math.max(1, Math.round(b / 1e6)) + " MB";
  const reducido = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  // los grupos del panel de proyectos (el kit cambia esta lista)
  const GRUPOS = window.DOOM_GRUPOS || [["tus", "Tus videos"], ["clientes", "Clientes"]];

  // ---------------------------------------------------------------- estilos
  let EST = null;
  async function estilos() {
    if (!EST) EST = pedir("/api/estilos").then(d => d.estilos || []).catch(() => { EST = null; return []; });
    return EST;
  }
  const nombreEstilo = (v, l) => ((l || []).find(e => e.v === v) || {}).n || v;
  function etiqueta(x, l, extra = "") {
    if (!x || !x.modo) return "";
    if (x.modo === "cortes") return `<span class="dp-etq cortes" title="Solo cortes: cada pieza tal cual se grabó, sin zoom, sin subtítulos ni retoques">Crudo cortado${extra}</span>`;
    if (!x.estilo) return `<span class="dp-etq estilo" title="Editado por Claude">Editado${extra}</span>`;
    return `<span class="dp-etq estilo" title="Editado por Claude con la skill ${esc(x.estilo)}">Editado · ${esc(nombreEstilo(x.estilo, l))}${extra}</span>`;
  }

  // ---------------------------------------------------------------- estilos de la ventana (una sola vez)
  const css = `
  .dp-bg{position:fixed;inset:0;z-index:80;background:rgba(21,20,18,.42);display:grid;place-items:center;padding:16px;opacity:0;transition:opacity .18s}
  .dp-bg.on{opacity:1}
  .dp{width:min(560px,100%);max-height:calc(100vh - 32px);overflow:auto;background:#fff;border-radius:18px;box-shadow:0 30px 80px -20px rgba(21,20,18,.45);padding:26px 26px 20px;font-family:Geist,system-ui,sans-serif;color:#151412;transform:translateY(10px) scale(.985);transition:transform .2s cubic-bezier(.2,.8,.3,1)}
  .dp-bg.on .dp{transform:none}
  @media (prefers-reduced-motion:reduce){.dp-bg,.dp{transition:none}}
  .dp .lbl{font:500 11px "Geist Mono",monospace;letter-spacing:.06em;text-transform:uppercase;color:#8b867c}
  .dp h2{margin:6px 0 0;font:400 34px/1.05 "Instrument Serif",Georgia,serif;letter-spacing:-.01em}
  .dp .tx{margin:10px 0 0;font-size:14.5px;line-height:1.55;color:#57534c}
  .dp [hidden]{display:none!important}   /* 21-11: el display:block de .fld le ganaba a hidden y el campo de la ruta se veía siempre */
  .dp .fld{display:block;margin-top:20px}
  .dp .fld>span{display:block;font-size:13px;font-weight:500;color:#57534c;margin-bottom:7px}
  .dp input[type=text]{width:100%;box-sizing:border-box;border:1px solid #e4e0d6;border-radius:10px;padding:11px 13px;font:inherit;font-size:15px;color:#151412;background:#fff;outline:none}
  .dp input[type=text]:focus{border-color:#151412;box-shadow:0 0 0 3px rgba(21,20,18,.08)}
  .dp .grp{display:flex;flex-wrap:wrap;gap:8px}
  .dp .grp button{border:1px solid #e4e0d6;background:#fff;border-radius:999px;padding:7px 14px;font:inherit;font-size:13.5px;font-weight:500;color:#57534c;cursor:pointer}
  .dp .grp button.on{border-color:#151412;background:#151412;color:#fff}
  .dp .zona{margin-top:20px;border:1.5px dashed #d6d0c2;border-radius:14px;padding:22px 16px;text-align:center;cursor:pointer;background:#fbfaf7;transition:border-color .15s,background .15s}
  .dp .zona:hover,.dp .zona.sobre{border-color:#D97706;background:#fffbef}
  .dp .zona b{display:block;font-size:15px;font-weight:600}
  .dp .zona small{display:block;margin-top:4px;font-size:13px;color:#8b867c}
  .dp .zona svg{width:26px;height:26px;color:#a8a397;margin:0 auto 8px;display:block}
  .dp .zona.lista{border-style:solid;border-color:#86EFAC;background:#F0FDF4}
  .dp .zona.lista svg{color:#16A34A}
  .dp .zona.lista b{color:#15803D}
  .dp .zona.lista small{color:#4D7C5B}
  .dp .arch{list-style:none;margin:12px 0 0;padding:0;display:flex;flex-direction:column;gap:8px}
  .dp .arch li{display:grid;grid-template-columns:1fr auto auto;align-items:center;gap:10px;border:1px solid #efebe2;border-radius:10px;padding:9px 12px;font-size:13.5px}
  .dp .arch .nm{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:500}
  .dp .arch .sz{font:400 12px "Geist Mono",monospace;color:#8b867c}
  .dp .arch .x{border:0;background:none;color:#8b867c;font-size:18px;line-height:1;cursor:pointer;padding:0 2px}
  .dp .arch .bar{grid-column:1/-1;height:4px;border-radius:999px;background:#efebe2;overflow:hidden}
  .dp .arch .bar i{display:block;height:100%;width:0;background:#16A34A;transition:width .25s}
  .dp .arch li.mal{border-color:#fecaca;background:#fef2f2}
  .dp .arch .donde{grid-column:1/-1;font:400 12px "Geist Mono",monospace;color:#8b867c;overflow-wrap:anywhere;line-height:1.45}
  .dp .arch .donde.si{color:#15803D}
  .dp .arch li.local .bar{display:none}
  .dp .ruta-l{margin-top:12px;border:0;background:none;padding:0;font:inherit;font-size:13px;color:#8b867c;text-decoration:underline;text-underline-offset:3px;cursor:pointer}
  .dp .pie{display:flex;justify-content:flex-end;align-items:center;gap:10px;margin-top:26px}
  .dp .pie .izq{margin-right:auto;font-size:12.5px;color:#8b867c}
  .dp .btn{border:1px solid #e4e0d6;background:#fff;border-radius:10px;padding:10px 16px;font:inherit;font-size:14px;font-weight:500;color:#151412;cursor:pointer}
  .dp .btn.ink{background:#151412;border-color:#151412;color:#fff}
  .dp .btn:disabled{opacity:.45;cursor:default}
  .dp .err{margin-top:12px;font-size:13.5px;color:#b42318}
  .dp .guion{margin-top:14px;border-left:3px solid #D97706;background:#fffbef;border-radius:0 10px 10px 0;padding:10px 14px;font-size:13.5px;line-height:1.5;color:#57534c;max-height:120px;overflow:auto}
  .dp .guion b{color:#92400E}
  /* elegir: crudo cortado o editado */
  .dp .ops{display:grid;gap:12px;margin-top:20px}
  .dp .op{display:block;text-align:left;width:100%;border:1.5px solid #e4e0d6;border-radius:14px;background:#fff;padding:16px 18px;font:inherit;color:#151412;cursor:pointer;transition:border-color .15s,box-shadow .15s}
  .dp .op:hover{border-color:#c9c2b2}
  .dp .op.on{border-color:#151412;box-shadow:0 0 0 3px rgba(21,20,18,.07)}
  .dp .op .t{display:flex;align-items:center;gap:9px;font-size:16px;font-weight:600}
  .dp .op .d{margin-top:6px;font-size:13.5px;line-height:1.5;color:#6b675f}
  .dp .op select{margin-top:12px;width:100%;border:1px solid #e4e0d6;border-radius:10px;padding:10px 12px;font:inherit;font-size:14px;background:#fff;color:#151412}
  .dp .op .rad{width:18px;height:18px;border-radius:50%;border:1.5px solid #c9c2b2;flex:none;display:grid;place-items:center}
  .dp .op.on .rad{border-color:#151412}
  .dp .op.on .rad::after{content:"";width:9px;height:9px;border-radius:50%;background:#151412}
  /* las etiquetas (también las usa Contenido a escala) */
  .dp-etq{display:inline-flex;align-items:center;gap:5px;border-radius:999px;padding:2px 9px;font:500 11.5px/18px Geist,system-ui,sans-serif;white-space:nowrap}
  .dp-etq.cortes{background:#f1eee7;color:#57534c;border:1px dashed #c9c2b2}
  .dp-etq.estilo{background:linear-gradient(180deg,#fffbef,#fdf0cf);color:#5c4100;border:1px solid #e9cf86}
  `;
  function estilo() { if (document.getElementById("dp-css")) return; const s = document.createElement("style"); s.id = "dp-css"; s.textContent = css; document.head.append(s); }
  estilo();

  // ---------------------------------------------------------------- ventana base
  function ventana(html) {
    estilo();
    const bg = document.createElement("div"); bg.className = "dp-bg"; bg.innerHTML = `<div class="dp" role="dialog" aria-modal="true">${html}</div>`;
    document.body.append(bg); void bg.offsetWidth; bg.classList.add("on");
    const antes = document.activeElement;
    let cerrable = true, alCerrar = null;
    const cerrar = () => { bg.classList.remove("on"); setTimeout(() => bg.remove(), reducido() ? 0 : 180); document.removeEventListener("keydown", tecla, true); try { antes && antes.focus && antes.focus(); } catch (e) {} alCerrar && alCerrar(); };
    const tecla = e => {
      if (e.key === "Escape" && cerrable) { e.preventDefault(); e.stopPropagation(); cerrar(); return; }
      if (e.key === "Tab") {   // el foco no se sale de la ventana
        const f = [...bg.querySelectorAll("button,input,select,a[href]")].filter(x => !x.disabled && x.offsetParent); if (!f.length) return;
        if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
        else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
      }
      e.stopPropagation();   // los atajos de la página no se disparan con la ventana abierta
    };
    document.addEventListener("keydown", tecla, true);
    bg.addEventListener("mousedown", e => { if (e.target === bg && cerrable) cerrar(); });
    return { bg, box: bg.firstElementChild, cerrar, set cerrable(v) { cerrable = v; }, set alCerrar(f) { alCerrar = f; } };
  }

  // ---------------------------------------------------------------- subir un archivo (las mismas rutas que el grabador)
  function medir(file) {   // duración, tamaño y una miniatura (si el navegador puede abrir el video; los .mov HEVC a veces no)
    return new Promise(res => {
      const v = document.createElement("video"), url = URL.createObjectURL(file); let listo = false;
      const fin = x => { if (listo) return; listo = true; URL.revokeObjectURL(url); res(x); };
      v.muted = true; v.preload = "metadata"; v.src = url;
      v.onloadedmetadata = () => { const d = isFinite(v.duration) ? v.duration : 0; v.currentTime = Math.min(1, d / 3); v.onseeked = () => {
        let thumb = null; try { const c = document.createElement("canvas"), k = 480 / Math.max(v.videoWidth, v.videoHeight, 1); c.width = Math.round(v.videoWidth * k); c.height = Math.round(v.videoHeight * k); c.getContext("2d").drawImage(v, 0, 0, c.width, c.height); thumb = c; } catch (e) {}
        const meta = { d, w: v.videoWidth, h: v.videoHeight };
        if (thumb) thumb.toBlob(b => fin({ ...meta, thumb: b }), "image/jpeg", 0.8); else fin(meta);
      }; };
      v.onerror = () => fin({ d: 0, w: 0, h: 0 });
      setTimeout(() => fin({ d: 0, w: 0, h: 0 }), 8000);
    });
  }
  async function subir(file, carpeta, avance) {
    const m = await medir(file), tipo = file.type || (/\.mov$/i.test(file.name) ? "video/quicktime" : "video/mp4");
    const { vid } = await pedir("/api/upload/start", { method: "POST", body: JSON.stringify({ title: file.name.replace(/\.[^.]+$/, ""), type: tipo, duration: m.d || 0, w: m.w || 0, h: m.h || 0, fps: 30, folder: carpeta || null }) });
    const { uploadId } = await pedir(`/api/upload/open?vid=${vid}&kind=v&type=${encodeURIComponent(tipo)}`, { method: "POST" });
    const PARTE = 10 * 1024 * 1024, n = Math.max(1, Math.ceil(file.size / PARTE)), partes = [];
    for (let i = 0; i < n; i++) {
      let r = null;
      for (let t = 0; !r; t++) {
        try { r = await pedir(`/api/upload/part?vid=${vid}&kind=v&uploadId=${encodeURIComponent(uploadId)}&n=${i + 1}`, { method: "PUT", body: file.slice(i * PARTE, (i + 1) * PARTE) }); }
        catch (e) { if (t >= 4) throw e; await dormir(1500 * (t + 1)); }
      }
      partes.push({ partNumber: r.partNumber || i + 1, etag: r.etag }); avance((i + 1) / n);
    }
    await pedir("/api/upload/finish", { method: "POST", body: JSON.stringify({ vid, kind: "v", uploadId, parts: partes }) });
    if (m.thumb) await fetch(`/api/thumb/${vid}`, { method: "PUT", headers: H(), body: m.thumb }).catch(() => {});
    return vid;
  }

  // ---------------------------------------------------------------- nuevo proyecto / cargar crudos
  const ICO_OK = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9.5"/><path d="m7.5 12.4 3 3 6-6.4"/></svg>`;
  const ICO_SUBIR = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 16V4m0 0-4.5 4.5M12 4l4.5 4.5"/><path d="M4 15v3a3 3 0 0 0 3 3h10a3 3 0 0 0 3-3v-3"/></svg>`;
  // ---------------------------------------------------------------- arrastrar = tomar la ruta (21-11)
  // El navegador nunca da la ruta de un archivo, solo nombre, tamaño y fecha. El motor de DOOM en la compu (127.0.0.1:4322)
  // lo busca (Spotlight en Mac) y devuelve dónde está: el crudo no se sube, Claude lo corta desde ahí.
  // Si el motor no está prendido o no lo encuentra, ese archivo se sube como antes.
  const motorBase = () => { let b = null; try { b = localStorage.getItem("est_motor"); } catch (e) {} return location.port === "4322" ? "" : String(b || "http://127.0.0.1:4322").replace(/\/+$/, ""); };
  let claveMotor = null;
  const clave = () => claveMotor || (claveMotor = fetch(motorBase() + "/api/hola", { cache: "no-store" }).then(r => r.ok ? r.json() : null).then(j => (j && j.clave) || null).catch(() => null).then(k => { if (!k) claveMotor = null; return k; }));
  async function ubicar(f) {
    return null;   // en el kit no hay motor que busque archivos: el crudo se sube, o se pega la ruta
    const k = await clave(); if (!k) return null;
    try {
      const q = new URLSearchParams({ nombre: f.name, tam: String(f.size), mod: String(f.lastModified || 0) });
      const r = await fetch(motorBase() + "/api/buscar-archivo?" + q, { cache: "no-store", headers: { "X-Estudio-Clave": k } });
      if (!r.ok) return null;
      return ((await r.json()).rutas || [])[0] || null;
    } catch (e) { return null; }
  }
  // Varias rutas en un solo texto para Claude: misma carpeta → "carpeta/ (a.mp4, b.mp4)"
  function rutaJunta(l) {
    if (!l.length) return "";
    if (l.length === 1) return l[0];
    const dir = p => p.replace(/[\\/][^\\/]*$/, ""), d = dir(l[0]);
    const t = l.every(p => dir(p) === d) ? `${d}/ (${l.map(p => p.slice(d.length + 1)).join(", ")})` : l.join(" · ");
    return t.length <= 300 ? t : d;
  }

  function abrir(o = {}) {
    const soloCrudos = !!o.proyecto, desdeCarpeta = !!o.carpeta, g = o.guion;
    const titulo = soloCrudos ? "Cargá el crudo" : g ? "Llevá tu guion a Contenido a escala" : desdeCarpeta ? "Llevar esta carpeta a Contenido a escala" : "Nuevo proyecto";
    const texto = soloCrudos ? "Soltá acá el video que grabaste. Si lo grabaste en varias partes, soltalas todas juntas."
      : g ? "Cargá el video que grabaste con este guion (o los videos, si lo grabaste en varias partes). Claude lo corta en piezas: cada gancho con el cuerpo y el cierre."
      : desdeCarpeta ? "Los videos de esa carpeta pasan a ser los crudos del proyecto. Después elegís cómo los trabaja Claude."
      : "Un proyecto es un crudo (o varios) del que salen muchos videos: un video por gancho, y todas las variantes que armes.";
    let grupo = GRUPOS.some(([k]) => k === o.grupo) ? o.grupo : GRUPOS[0][0];
    const W = ventana(`<p class="lbl">Contenido a escala</p><h2>${esc(titulo)}</h2><p class="tx">${esc(texto)}</p>
      ${g && g.lineas && g.lineas.length ? `<div class="guion"><b>${esc(g.titulo || "Tu guion")}</b><br>${g.lineas.slice(0, 3).map(esc).join("<br>")}${g.lineas.length > 3 ? "<br>…" : ""}</div>` : ""}
      ${soloCrudos ? "" : `<label class="fld"><span>Nombre del proyecto</span><input type="text" data-nombre maxlength="80" value="${esc(o.nombre || "")}" placeholder="Ej: Anuncios del viernes"></label>
      ${GRUPOS.length > 1 ? `<div class="fld"><span>Dónde va</span><div class="grp">${GRUPOS.map(([k, n]) => `<button type="button" data-g="${k}" class="${k === grupo ? "on" : ""}">${esc(n)}</button>`).join("")}</div></div>` : ""}`}
      ${desdeCarpeta ? "" : `<div class="zona" data-zona tabindex="0" role="button" aria-label="Elegir los videos">${ICO_SUBIR}<b>Arrastrá acá el video que grabaste</b><small>o tocá para elegirlo · si son varios, soltalos todos</small></div>
      <input type="file" accept="video/*,.mov,.mp4,.m4v" multiple hidden data-file>
      <ul class="arch" data-arch></ul>
      <button type="button" class="ruta-l" data-ruta-l hidden>¿Pesa mucho? Pegá dónde está en tu compu</button>
      <label class="fld" data-ruta-f hidden><span>Dónde está el crudo en tu compu</span><input type="text" data-ruta placeholder="Ej: /Users/vos/Movies/Guion del viernes"></label>`}
      <p class="err" data-err hidden></p>
      <div class="pie"><span class="izq" data-izq></span><button type="button" class="btn" data-cancelar>Cancelar</button><button type="button" class="btn ink" data-ok>Seguir</button></div>`);
    const b = W.box, $ = s => b.querySelector(s), archivos = [], donde = new Map();   // donde: File → ruta | null (no está) | undefined (buscando)
    const aSubir = () => archivos.filter(f => donde.get(f) === null), rutasLocales = () => archivos.map(f => donde.get(f)).filter(x => typeof x === "string");
    const buscando = () => archivos.some(f => !donde.has(f));
    const ok = $("[data-ok]"), err = m => { $("[data-err]").hidden = !m; $("[data-err]").textContent = m || ""; };
    const pintarOk = () => {
      const n = archivos.length, sub = aSubir().length, ruta = (($("[data-ruta]") || {}).value || "") || rutaJunta(rutasLocales()), nom = soloCrudos || ($("[data-nombre]").value || "").trim();
      ok.disabled = !nom || (soloCrudos && !n && !ruta.trim()) || buscando();
      ok.textContent = desdeCarpeta ? "Crear proyecto" : buscando() ? "Buscando en tu compu…" : sub ? (sub > 1 ? `Subir ${sub} videos y seguir` : "Subir y seguir") : ruta.trim() ? "Seguir" : soloCrudos ? "Subir y seguir" : "Crear sin crudo por ahora";
      const rl = $("[data-ruta-l]"); if (rl && $("[data-ruta-f]").hidden) rl.hidden = !sub;   // pegar la ruta: solo si algo no se encontró
      $("[data-izq]").textContent = n ? `${n} video${n > 1 ? "s" : ""} · ${mb(archivos.reduce((s, f) => s + f.size, 0))}` : "";
    };
    const pintarZona = () => {   // 21-11: si encontramos todos los videos en la compu, el recuadro se pone verde con un tilde
      const z = $("[data-zona]"); if (!z) return;
      const n = archivos.length, todos = n && !buscando() && !aSubir().length;
      z.classList.toggle("lista", !!todos);
      z.innerHTML = todos ? `${ICO_OK}<b>Excelente, ya tenemos tu video${n > 1 ? `s (${n})` : ""}</b><small>Claude lo${n > 1 ? "s" : ""} toma de tu compu, no hace falta subir${n > 1 ? "los" : "lo"} · si falta uno, soltalo acá</small>`
        : n && buscando() ? `${ICO_SUBIR}<b>Buscando tu video en la compu…</b><small>un segundo</small>`
        : `${ICO_SUBIR}<b>Arrastrá acá el video que grabaste</b><small>o tocá para elegirlo · si son varios, soltalos todos</small>`;
    };
    const pintarArch = () => { pintarZona(); const ul = $("[data-arch]"); if (!ul) return; ul.innerHTML = archivos.map((f, i) => { const d = donde.get(f); return `<li data-i="${i}" class="${typeof d === "string" ? "local" : ""}"><span class="nm" title="${esc(f.name)}">${esc(f.name)}</span><span class="sz">${mb(f.size)}</span><button type="button" class="x" data-x="${i}" aria-label="Sacar ${esc(f.name)}">×</button><span class="donde ${typeof d === "string" ? "si" : ""}">${d === undefined && !donde.has(f) ? "Buscando dónde está en tu compu…" : typeof d === "string" ? "✓ " + esc(d) : "No lo encontré en tu compu: se sube a DOOM"}</span><span class="bar"><i></i></span></li>`; }).join(""); pintarOk(); };
    const sumar = l => {
      for (const f of l) if (/^video\//.test(f.type) || /\.(mov|mp4|m4v|mkv|webm)$/i.test(f.name)) {
        if (!archivos.some(x => x.name === f.name && x.size === f.size)) { archivos.push(f); ubicar(f).then(r => { donde.set(f, r); pintarArch(); }); }
      } else err(`"${f.name}" no es un video`);
      pintarArch();
    };
    b.addEventListener("click", e => {
      const x = e.target.closest("[data-x]"); if (x) { donde.delete(archivos[+x.dataset.x]); archivos.splice(+x.dataset.x, 1); pintarArch(); return; }
      const gb = e.target.closest("[data-g]"); if (gb) { grupo = gb.dataset.g; b.querySelectorAll("[data-g]").forEach(y => y.classList.toggle("on", y === gb)); return; }
      if (e.target.closest("[data-zona]")) $("[data-file]").click();
      if (e.target.closest("[data-ruta-l]")) { $("[data-ruta-f]").hidden = false; $("[data-ruta-l]").hidden = true; $("[data-ruta]").focus(); }
    });
    const zona = $("[data-zona]");
    if (zona) {
      zona.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); $("[data-file]").click(); } });
      $("[data-file]").onchange = e => { sumar([...e.target.files]); e.target.value = ""; };
      ["dragenter", "dragover"].forEach(t => zona.addEventListener(t, e => { e.preventDefault(); zona.classList.add("sobre"); }));
      ["dragleave", "drop"].forEach(t => zona.addEventListener(t, e => { e.preventDefault(); zona.classList.remove("sobre"); }));
      zona.addEventListener("drop", e => sumar([...(e.dataTransfer.files || [])]));
      // soltar el archivo en cualquier lugar de la ventana también sirve
      b.addEventListener("dragover", e => e.preventDefault()); b.addEventListener("drop", e => { if (!e.target.closest("[data-zona]")) { e.preventDefault(); sumar([...(e.dataTransfer.files || [])]); } });
    }
    b.addEventListener("input", pintarOk);
    $("[data-cancelar]").onclick = () => W.cerrar();
    if ($("[data-nombre]")) $("[data-nombre]").addEventListener("keydown", e => { if (e.key === "Enter" && !ok.disabled) ok.click(); });
    pintarOk();
    setTimeout(() => (($("[data-nombre]") && !o.nombre) ? $("[data-nombre]") : ok).focus(), 60);

    ok.onclick = async () => {
      err(""); ok.disabled = true; $("[data-cancelar]").disabled = true; W.cerrable = false;
      const ruta = ((($("[data-ruta]") || {}).value || "").trim() || rutaJunta(rutasLocales())).slice(0, 300), subir_ = aSubir();
      try {
        let id = o.proyecto, carpetaCrudos = o.crudosCarpeta || null;
        if (!id) {
          ok.textContent = "Creando el proyecto…";
          const r = await pedir("/api/escala", { method: "POST", body: JSON.stringify({ nombre: $("[data-nombre]").value.trim(), grupo, desde: o.desde || (g ? "guiones" : desdeCarpeta ? "carpeta" : "escala"), ...(desdeCarpeta ? { carpeta: o.carpeta } : {}), ...(g ? { guion: g } : {}), ...(ruta ? { ruta } : {}), subiendo: subir_.length > 0 }) });
          id = r.id; carpetaCrudos = r.crudosCarpeta || r.carpeta;
        } else if (!carpetaCrudos) { const E = await pedir("/api/escala/" + id); carpetaCrudos = E.crudosCarpeta || E.carpeta || null; }
        const vids = [];
        if (subir_.length) {
          window.addEventListener("beforeunload", avisoSalir);
          for (let i = 0; i < subir_.length; i++) {
            const li = b.querySelector(`.arch li[data-i="${archivos.indexOf(subir_[i])}"]`), bar = li && li.querySelector(".bar i"); li && li.querySelector(".x") && (li.querySelector(".x").hidden = true);
            ok.textContent = `Subiendo ${i + 1} de ${subir_.length}… no cierres esta pestaña`;
            try { vids.push(await subir(subir_[i], carpetaCrudos, p => { if (bar) bar.style.width = Math.round(p * 100) + "%"; })); }
            catch (e) { li && li.classList.add("mal"); throw new Error(`No se pudo subir "${subir_[i].name}": ${e.message}`); }
          }
          window.removeEventListener("beforeunload", avisoSalir);
        }
        if (o.proyecto || subir_.length || ruta) await pedir("/api/escala/" + id, { method: "PATCH", body: JSON.stringify({ ...(vids.length ? { crudos: vids } : {}), ...(ruta ? { ruta } : {}), subido: true }) });
        W.cerrable = true; W.cerrar();
        if (typeof o.listo === "function") o.listo({ id, vids }); else location.href = `/escala?p=${encodeURIComponent(id)}&elegir=1`;
      } catch (e) {
        window.removeEventListener("beforeunload", avisoSalir);
        err(e.message || "No se pudo"); ok.disabled = false; $("[data-cancelar]").disabled = false; W.cerrable = true; pintarOk();
      }
    };
    return W;
  }
  function avisoSalir(e) { e.preventDefault(); e.returnValue = ""; }

  // ---------------------------------------------------------------- elegir: crudo cortado o editado con un estilo
  async function elegir(o = {}) {
    const l = await estilos(), act = o.actual || {};
    return new Promise(res => {
      let ult = ""; try { ult = localStorage.getItem("doom_ultimo_estilo") || ""; } catch (e) {}
      const hay = v => v && l.some(e => e.v === v);   // el último que usaste o, si no, Reel
      let modo = act.modo || "", est = hay(act.estilo) ? act.estilo : hay(ult) ? ult : hay("reel") ? "reel" : (l[0] || {}).v || "";
      const W = ventana(`<p class="lbl">${esc(o.lbl || "Contenido a escala")}</p><h2>${esc(o.titulo || "¿Cómo lo trabaja Claude?")}</h2>
        <p class="tx">${esc(o.texto || "Podés empezar con los cortes y, cuando te guste, pedir el mismo video editado con el estilo que quieras.")}</p>
        <div class="ops" role="radiogroup">
          <button type="button" class="op" role="radio" data-m="cortes"><span class="t"><span class="rad"></span>Crudo cortado</span>
            <span class="d">${esc(o.cortes || "Claude se queda con la mejor toma de cada parte del guion (cada gancho, cada cuerpo, cada oferta y cada cierre) y las deja en orden. Solo cortes: no arma videos ni edita nada. Las variantes las armás vos.")}</span></button>
          <div class="op" role="radio" tabindex="0" data-m="estilo"><span class="t"><span class="rad"></span>Editado con un estilo</span>
            <span class="d">${esc(o.editado || "Además de cortarlo, Claude arma los videos (uno por gancho) editados con la skill que elijas: subtítulos, zooms, cortes con ritmo.")}</span>
            <select data-est aria-label="Estilo">${l.map(e => `<option value="${esc(e.v)}"${e.v === est ? " selected" : ""}>${esc(e.n)}</option>`).join("")}</select></div>
        </div>
        <div class="pie"><button type="button" class="btn" data-cancelar>${esc(o.cancelar || "Después")}</button><button type="button" class="btn ink" data-ok disabled>${esc(o.boton || "Listo")}</button></div>`);
      const b = W.box, pintar = () => { b.querySelectorAll("[data-m]").forEach(x => { x.classList.toggle("on", x.dataset.m === modo); x.setAttribute("aria-checked", x.dataset.m === modo); }); b.querySelector("[data-ok]").disabled = !modo || (modo === "estilo" && !est); };
      let dado = false; const dar = v => { if (dado) return; dado = true; res(v); };
      W.alCerrar = () => dar(null);
      b.addEventListener("click", e => { const m = e.target.closest("[data-m]"); if (m && !e.target.closest("select")) { modo = m.dataset.m; pintar(); } });
      b.addEventListener("keydown", e => { const m = e.target.closest("[data-m]"); if (m && (e.key === "Enter" || e.key === " ") && e.target === m) { e.preventDefault(); modo = m.dataset.m; pintar(); } });
      b.querySelector("[data-est]").addEventListener("change", e => { est = e.target.value; modo = "estilo"; pintar(); });
      b.querySelector("[data-est]").addEventListener("focus", () => { modo = "estilo"; pintar(); });
      b.querySelector("[data-cancelar]").onclick = () => W.cerrar();
      b.querySelector("[data-ok]").onclick = () => { if (modo === "estilo") { try { localStorage.setItem("doom_ultimo_estilo", est); } catch (e) {} } dar({ modo, estilo: modo === "estilo" ? est : null }); W.cerrar(); };
      if (!l.length) { b.querySelector('[data-m="estilo"]').hidden = true; }
      pintar(); setTimeout(() => (b.querySelector(".op.on") || b.querySelector(".op")).focus(), 60);
    });
  }

  window.DoomProyecto = { abrir, elegir, estilos, etiqueta, nombreEstilo, GRUPOS };
})();
