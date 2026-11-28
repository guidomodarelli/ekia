// est-marcas.js · marcar sobre una placa quieta (lo mismo que la Biblioteca de DOOM, sin la parte de video) y el botón de voz.
//
//   EstMarcas.crear(caja, { draw = [], color = "#EF4444", onCambio })  → capa SVG encima de la imagen de la placa
//     .draw()                 copia de las marcas propias (formato de cleanDraw del worker: coordenadas 0–1)
//     .poner(draw)            reemplaza las marcas propias (por ejemplo, al pasar a otra placa)
//     .pintarOtros([{ draw, color }])   comentarios guardados, solo para mirar (debajo de las propias)
//     .activa(herramienta|null)         "rect" | "ellipse" | "arrow" | "pen" | "text" | null · .herramienta (la activa)
//     .color(c?)              cambia o devuelve el color (#EF4444 rojo · #22C55E verde; se recuerda en doom_draw_color como en ver.html)
//     .deshacer() .limpiar() .pintar() .destruir()
//     onCambio(draw, marcas)  se llama cada vez que cambian las marcas propias
//   La caja tiene que tener exactamente la forma de la imagen (por ejemplo un <div> con la <img> adentro a 100 % de ancho):
//   así las coordenadas 0–1 son de la imagen. Si la caja es «static», pasa a «relative».
//
//   EstMarcas.barra(cont, marcas) → la barra «Rectángulo · Círculo · Flecha · Lápiz · Texto · ● rojo ● verde · Deshacer»
//     atajos R E A P T, Esc (suelta la herramienta), ⌘Z / Ctrl+Z (deshacer). Devuelve { el, usar(marcas), destruir() }.
//     Con un campo de texto enfocado o un cuadrito abierto, los atajos no hacen nada.
//
//   EstVoz.boton(cont, { onTexto(texto), onEstado(estado), mostrarUltimo = true }) → el botón grande «Hablale a Claude»
//     tocar = empieza a escuchar (tiempo y nivel) · tocar de nuevo = termina → POST /api/dictate con el audio → onTexto(texto)
//     estados: "listo" | "escuchando" | "pasando" | "error". Sin micrófono aparece un campo para escribir (único plan B). Hasta 60 s.
//     Devuelve { el, estado(), parar(), cancelar(), habilitar(si, motivo, alTocar), destruir() }.
//     habilitar(false, "Prendé el Estudio para hablarle a Claude", () => EST.motor.explicar()) lo deja quieto con ese texto.
(function () {
  "use strict";
  const NS = "http://www.w3.org/2000/svg";
  const COLORES = [["#EF4444", "Rojo: algo para cambiar"], ["#22C55E", "Verde: así queda"]];
  const LS = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} },
  };
  const colorGuardado = () => { const c = LS.get("doom_draw_color"); return COLORES.some(x => x[0] === c) ? c : "#EF4444"; };
  const colorOk = c => /^#[0-9a-fA-F]{6}$/.test(c || "");
  const q = v => +Math.max(0, Math.min(1, v)).toFixed(4);
  const MAX_MARCAS = 200, MAX_PUNTOS = 1500;
  const aviso = t => { if (window.EST && EST.toast) EST.toast(t); };

  // copia limpia de un dibujo (la misma forma que acepta cleanDraw del worker)
  // porDefecto: el color de las marcas que vienen sin color válido (null = dejarlas sin color: las de pintarOtros usan el del comentario)
  function limpiarDraw(d, porDefecto = "#EF4444") {
    if (!Array.isArray(d)) return [];
    return d.slice(0, MAX_MARCAS).map(s => {
      if (!s || !["pen", "rect", "ellipse", "arrow", "text"].includes(s.tool)) return null;
      const color = colorOk(s.color) ? s.color : porDefecto;
      if (s.tool === "pen") { const pts = (s.pts || []).slice(0, MAX_PUNTOS).filter(p => Array.isArray(p) && isFinite(p[0]) && isFinite(p[1])).map(p => [q(p[0]), q(p[1])]); return pts.length ? { tool: "pen", color, pts } : null; }
      const o = { tool: s.tool, color, x1: q(+s.x1 || 0), y1: q(+s.y1 || 0), x2: q(+s.x2 || 0), y2: q(+s.y2 || 0) };
      if (s.tool === "text") { o.text = String(s.text || "").slice(0, 200); if (!o.text.trim()) return null; }
      return o;
    }).filter(Boolean);
  }

  // dibuja una marca (copiado de ver.html: mismo grosor y mismas puntas de flecha)
  function forma(s, w, h) {
    const g = document.createElementNS(NS, "g"), sw = Math.max(2.5, w * 0.004), col = s.color || "#EF4444";
    const add = (tag, at) => { const e = document.createElementNS(NS, tag); for (const k in at) e.setAttribute(k, at[k]); g.appendChild(e); return e; };
    const P = (px, py) => [px * w, py * h];
    if (s.tool === "pen" && s.pts && s.pts.length) add("polyline", { points: s.pts.map(p => P(p[0], p[1]).join(",")).join(" "), fill: "none", stroke: col, "stroke-width": sw, "stroke-linecap": "round", "stroke-linejoin": "round" });
    if (s.tool === "rect") { const [a, b] = P(Math.min(s.x1, s.x2), Math.min(s.y1, s.y2)), [c, d] = P(Math.max(s.x1, s.x2), Math.max(s.y1, s.y2)); add("rect", { x: a, y: b, width: c - a, height: d - b, fill: "none", stroke: col, "stroke-width": sw, rx: 3 }); }
    if (s.tool === "ellipse") { const [a, b] = P(s.x1, s.y1), [c, d] = P(s.x2, s.y2); add("ellipse", { cx: (a + c) / 2, cy: (b + d) / 2, rx: Math.abs(c - a) / 2, ry: Math.abs(d - b) / 2, fill: "none", stroke: col, "stroke-width": sw }); }
    if (s.tool === "arrow") {
      const [a, b] = P(s.x1, s.y1), [c, d] = P(s.x2, s.y2), an = Math.atan2(d - b, c - a), L = Math.max(14, w * 0.022);
      add("line", { x1: a, y1: b, x2: c, y2: d, stroke: col, "stroke-width": sw, "stroke-linecap": "round" });
      add("polygon", { points: `${c},${d} ${c - L * Math.cos(an - 0.45)},${d - L * Math.sin(an - 0.45)} ${c - L * Math.cos(an + 0.45)},${d - L * Math.sin(an + 0.45)}`, fill: col });
    }
    if (s.tool === "text") { const [a, b] = P(s.x1, s.y1), fs = Math.max(14, h * 0.045); const t = add("text", { x: a, y: b, fill: col, "font-size": fs, "font-weight": "700", "font-family": "Geist,sans-serif", stroke: "#000", "stroke-width": fs * 0.08, "paint-order": "stroke" }); t.textContent = s.text || ""; }
    return g;
  }
  // cursor en cruz del color elegido (el de ver.html)
  const cruz = c => { const e = encodeURIComponent(c); return `url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='26' height='26'><g stroke-linecap='round'><path d='M13 3v7M13 16v7M3 13h7M16 13h7' stroke='white' stroke-width='4'/><path d='M13 3v7M13 16v7M3 13h7M16 13h7' stroke='${e}' stroke-width='2'/></g></svg>") 13 13, crosshair`; };

  // ---------------------------------------------------------------- la capa de marcas
  function crear(caja, o = {}) {
    if (!caja) throw new Error("EstMarcas.crear: falta la caja");
    if (getComputedStyle(caja).position === "static") caja.style.position = "relative";
    const svg = document.createElementNS(NS, "svg"); svg.setAttribute("class", "em-ink"); caja.appendChild(svg);
    const S = { draw: limpiarDraw(o.draw), otros: [], tool: null, cur: null, color: colorOk(o.color) ? o.color : colorGuardado(), w: 0, h: 0, campo: null, vivo: true };
    const oyentes = new Set();   // la barra escucha herramienta y color
    const avisarUI = () => oyentes.forEach(f => { try { f(api); } catch (e) { console.error(e); } });
    const cambio = () => { try { o.onCambio && o.onCambio(api.draw(), api); } catch (e) { console.error(e); } avisarUI(); };

    function medir() { const r = caja.getBoundingClientRect(); S.w = r.width; S.h = r.height; svg.setAttribute("viewBox", `0 0 ${S.w || 1} ${S.h || 1}`); pintar(); }
    const ro = new ResizeObserver(medir); ro.observe(caja);
    function pintar() {
      if (!S.w || !S.h) return; svg.replaceChildren();
      S.otros.forEach(c => (c.draw || []).forEach(s => svg.appendChild(forma({ ...s, color: s.color || c.color || "#EF4444" }, S.w, S.h))));
      S.draw.forEach(s => svg.appendChild(forma(s, S.w, S.h)));
    }
    const rel = e => { const r = svg.getBoundingClientRect(); return [q((e.clientX - r.left) / (r.width || 1)), q((e.clientY - r.top) / (r.height || 1))]; };

    svg.addEventListener("pointerdown", e => {
      if (!S.tool || e.button > 0) return;
      e.preventDefault(); cerrarCampo(true);
      if (S.draw.length >= MAX_MARCAS) return aviso("Llegaste al máximo de marcas: deshacé alguna.");
      const [x, y] = rel(e), color = S.color;
      if (S.tool === "text") return abrirCampo(x, y, color);
      S.cur = S.tool === "pen" ? { tool: "pen", color, pts: [[x, y]] } : { tool: S.tool, color, x1: x, y1: y, x2: x, y2: y };
      S.draw.push(S.cur); try { svg.setPointerCapture(e.pointerId); } catch (er) {}
      pintar();
    });
    svg.addEventListener("pointermove", e => {
      if (!S.cur) return; const [x, y] = rel(e);
      if (S.cur.tool === "pen") { if (S.cur.pts.length < MAX_PUNTOS) S.cur.pts.push([x, y]); } else { S.cur.x2 = x; S.cur.y2 = y; }
      pintar();
    });
    const soltar = () => {
      if (!S.cur) return; const c = S.cur; S.cur = null;
      const chico = c.tool === "pen" ? c.pts.length < 2 : Math.abs(c.x2 - c.x1) < 0.01 && Math.abs(c.y2 - c.y1) < 0.01;
      if (chico) S.draw.pop();   // un toque sin arrastrar no deja nada (como en ver.html)
      pintar(); if (!chico) cambio();
    };
    svg.addEventListener("pointerup", soltar);
    svg.addEventListener("pointercancel", soltar);

    // el campito flotante para la herramienta Texto (sin prompt())
    function abrirCampo(x, y, color) {
      const inp = document.createElement("input");
      inp.className = "em-campo"; inp.maxLength = 200; inp.placeholder = "Escribí y Enter"; inp.autocomplete = "off";
      inp.setAttribute("data-lpignore", "true"); inp.setAttribute("data-1p-ignore", "");
      Object.assign(inp.style, { left: Math.min(x, 0.98) * 100 + "%", top: y * 100 + "%", color, borderColor: color });
      caja.appendChild(inp); S.campo = { inp, x, y, color };
      inp.addEventListener("keydown", e => {
        e.stopPropagation();   // las letras no son atajos mientras se escribe
        if (e.key === "Enter") { e.preventDefault(); cerrarCampo(true); }
        else if (e.key === "Escape") { e.preventDefault(); cerrarCampo(false); }
      });
      inp.addEventListener("blur", () => setTimeout(() => cerrarCampo(true), 0));
      setTimeout(() => inp.focus(), 0);
    }
    function cerrarCampo(guardar) {
      const c = S.campo; if (!c) return; S.campo = null;
      const t = c.inp.value.trim().slice(0, 200); c.inp.remove();
      if (guardar && t) { S.draw.push({ tool: "text", color: c.color, x1: c.x, y1: c.y, x2: c.x, y2: c.y, text: t }); pintar(); cambio(); }
    }
    function ponerHerr(t) {
      t = ["rect", "ellipse", "arrow", "pen", "text"].includes(t) ? t : null;
      if (!t) cerrarCampo(true);
      S.tool = t; svg.classList.toggle("on", !!t); svg.style.cursor = t ? cruz(S.color) : ""; avisarUI();
    }

    const api = {
      draw: () => JSON.parse(JSON.stringify(S.draw)),
      poner(d) { cerrarCampo(false); S.draw = limpiarDraw(d); pintar(); avisarUI(); },
      pintarOtros(lista) { S.otros = (Array.isArray(lista) ? lista : []).map(c => ({ draw: limpiarDraw(c && c.draw, null), color: c && colorOk(c.color) ? c.color : null })); pintar(); },
      activa(t) { ponerHerr(t); return S.tool; },
      get herramienta() { return S.tool; },
      get hayMarcas() { return S.draw.length > 0; },
      color(c) {
        if (c === undefined) return S.color;
        if (!colorOk(c)) return S.color;
        S.color = c; LS.set("doom_draw_color", c); svg.style.cursor = S.tool ? cruz(c) : ""; avisarUI(); return c;
      },
      deshacer() { if (S.campo) return cerrarCampo(false); if (!S.draw.length) return false; S.draw.pop(); pintar(); cambio(); return true; },
      limpiar() { cerrarCampo(false); if (!S.draw.length) return; S.draw = []; pintar(); cambio(); },
      pintar: medir,
      destruir() { S.vivo = false; ro.disconnect(); cerrarCampo(false); svg.remove(); oyentes.clear(); },
      _escuchar(fn) { oyentes.add(fn); return () => oyentes.delete(fn); },
    };
    medir();
    return api;
  }

  // ---------------------------------------------------------------- la barra (como la de la Biblioteca y z5 A)
  const SV = a => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${a}</svg>`;
  const HERR = [
    ["rect", "Rectángulo", "R", SV('<rect x="4" y="6" width="16" height="12" rx="1.5"/>')],
    ["ellipse", "Círculo", "E", SV('<ellipse cx="12" cy="12" rx="8.5" ry="6.5"/>')],
    ["arrow", "Flecha", "A", SV('<path d="M5 19 19 5M9 5h10v10"/>')],
    ["pen", "Lápiz", "P", SV('<path d="M4 20h4L19 9l-4-4L4 16z"/>')],
    ["text", "Texto", "T", SV('<path d="M5 6h14M12 6v13"/>')],
  ];
  const ATAJO = { r: "rect", e: "ellipse", a: "arrow", p: "pen", t: "text" };
  const BARRAS = [];   // los atajos los atiende solo la última barra creada (la que está a la vista)
  document.addEventListener("keydown", e => {
    const b = BARRAS[BARRAS.length - 1]; if (!b || !b.marcas || !b.el.isConnected) return;
    const ae = document.activeElement;
    if (ae && (/^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName) || ae.isContentEditable)) return;
    if (document.querySelector(".est-modal, [aria-modal='true']")) return;   // con un cuadrito o el calendario abiertos, nada
    const k = e.key, lk = (k || "").toLowerCase(), M = b.marcas;
    if (k === "Escape") { if (M.herramienta) { e.preventDefault(); e.stopPropagation(); M.activa(null); } return; }
    if ((e.metaKey || e.ctrlKey) && !e.shiftKey && lk === "z") { e.preventDefault(); M.deshacer(); return; }
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (ATAJO[lk]) { e.preventDefault(); M.activa(M.herramienta === ATAJO[lk] ? null : ATAJO[lk]); }
  });
  function barra(cont, marcas) {
    const el = document.createElement("div");
    el.className = "em-barra"; el.setAttribute("role", "toolbar"); el.setAttribute("aria-label", "Herramientas para marcar");
    el.innerHTML = `<span class="em-grupo">${HERR.map(([t, n, k, ic]) => `<button type="button" class="em-tool" data-t="${t}" title="${n} (${k})" aria-pressed="false">${ic}<span class="em-t">${n}</span></button>`).join("")}</span>
      <span class="em-sep"></span>
      <span class="em-grupo">${COLORES.map(([c, n]) => `<button type="button" class="em-sw" data-c="${c}" style="--c:${c}" title="${n}" aria-label="${n}"></button>`).join("")}</span>
      <span class="em-sep"></span>
      <button type="button" class="em-tool" data-deshacer title="Deshacer (⌘Z)">${SV('<path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>')}<span class="em-t">Deshacer</span></button>`;
    cont.appendChild(el);
    const B = { el, marcas: null, quitar: null };
    // en columnas angostas quedan solo los íconos (el nombre sigue en el globito)
    const ro = new ResizeObserver(() => el.classList.toggle("em-compacta", (cont.clientWidth || 9999) < 600)); ro.observe(cont);
    const pintarUI = () => {
      const M = B.marcas;
      el.querySelectorAll("[data-t]").forEach(b => { const on = !!M && M.herramienta === b.dataset.t; b.classList.toggle("is-on", on); b.setAttribute("aria-pressed", on ? "true" : "false"); });
      el.querySelectorAll("[data-c]").forEach(b => b.classList.toggle("is-on", !!M && M.color() === b.dataset.c));
      const d = el.querySelector("[data-deshacer]"); d.disabled = !M || !M.hayMarcas;
      el.classList.toggle("em-sin", !M);
    };
    el.addEventListener("click", e => {
      const M = B.marcas; if (!M) return;
      const t = e.target.closest("[data-t]"), c = e.target.closest("[data-c]"), u = e.target.closest("[data-deshacer]");
      if (t) M.activa(M.herramienta === t.dataset.t ? null : t.dataset.t);
      else if (c) M.color(c.dataset.c);
      else if (u) M.deshacer();
    });
    B.usar = m => { if (B.quitar) B.quitar(); B.marcas = m || null; B.quitar = m ? m._escuchar(pintarUI) : null; pintarUI(); return B; };
    B.destruir = () => { if (B.quitar) B.quitar(); ro.disconnect(); B.marcas = null; el.remove(); const i = BARRAS.indexOf(B); if (i >= 0) BARRAS.splice(i, 1); };
    BARRAS.push(B); B.usar(marcas);
    return B;
  }
  window.EstMarcas = { crear, barra, limpiarDraw, forma };

  // ---------------------------------------------------------------- el botón de voz
  // Graba con MediaRecorder (audio/webm;codecs=opus si se puede; si no audio/mp4, como Lite) y manda el audio crudo a /api/dictate,
  // igual que lite.html y ver.html (sin cabecera de sesión, el cuerpo es el Blob) → { text }.
  const MIC = SV('<path d="M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3Z"/><path d="M19 10.5v1.5a7 7 0 0 1-14 0v-1.5"/><path d="M12 19v2.5"/>');
  const PARAR = '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6.5" y="6.5" width="11" height="11" rx="2.5"/></svg>';
  const MAX_S = 60;
  // lo que el dictado suele entender mal (contrato §5.3)
  const corregir = t => String(t || "")
    .replace(/\b(cloud|claud|clod|clot|cloude|claudio)\b/gi, "Claude")
    .replace(/\b(doom|dum|dumm)\b/gi, "DOOM")
    .replace(/\s+/g, " ").trim();
  const mmss = s => Math.floor(s / 60) + ":" + String(Math.floor(s % 60)).padStart(2, "0");
  function boton(cont, o = {}) {
    const el = document.createElement("div"); el.className = "ev";
    el.innerHTML = `<button type="button" class="ev-boton" data-estado="listo">
        <span class="ev-ic">${MIC}</span>
        <span class="ev-txt"><b>Hablale a Claude</b><small>Tocá y decí qué cambiar</small></span>
        <span class="ev-nivel" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span></button>
      <p class="ev-msg" hidden></p>
      <form class="ev-plan" hidden><textarea rows="2" maxlength="2000" placeholder="Escribile a Claude qué cambiar…"></textarea><button type="submit" class="est-btn est-btn-ink">Mandar</button></form>
      <p class="ev-ultimo" hidden></p>`;
    cont.appendChild(el);
    const btn = el.querySelector(".ev-boton"), txt = el.querySelector(".ev-txt"), msg = el.querySelector(".ev-msg"), plan = el.querySelector(".ev-plan"), ult = el.querySelector(".ev-ultimo");
    const barras = [...el.querySelectorAll(".ev-nivel i")];
    const V = { estado: "listo", stream: null, mr: null, trozos: [], t0: 0, reloj: null, ac: null, raf: 0, cancelado: false, hab: true, motivo: "", alTocar: null };
    const esc = t => String(t ?? "").replace(/[<>&"']/g, c => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&#39;" })[c]);
    const poner = (estado, titulo, sub) => {
      V.estado = estado; btn.dataset.estado = estado;
      txt.innerHTML = `<b>${esc(titulo)}</b>${sub ? `<small>${esc(sub)}</small>` : ""}`;
      el.querySelector(".ev-ic").innerHTML = estado === "escuchando" ? PARAR : MIC;
      try { o.onEstado && o.onEstado(estado); } catch (e) { console.error(e); }
    };
    const decir = (t, err) => { msg.textContent = t || ""; msg.hidden = !t; msg.classList.toggle("ev-err", !!err); };
    const listo = () => V.hab ? poner("listo", "Hablale a Claude", "Tocá y decí qué cambiar") : poner("listo", V.motivo || "Ahora no se puede", "");
    const planB = motivo => { decir(motivo, true); plan.hidden = false; poner("error", "No hay micrófono", "Escribile abajo"); };
    const entregar = t => {
      t = corregir(t); if (!t) return;
      if (o.mostrarUltimo !== false) { ult.textContent = "«" + t + "»"; ult.hidden = false; }
      try { o.onTexto && o.onTexto(t); } catch (e) { console.error(e); }
    };
    function limpiarAudio() {
      clearInterval(V.reloj); cancelAnimationFrame(V.raf);
      if (V.stream) V.stream.getTracks().forEach(t => t.stop()); V.stream = null;
      if (V.ac) { try { V.ac.close(); } catch (e) {} V.ac = null; }
      barras.forEach(b => b.style.transform = "");
    }
    async function empezar() {
      if (V.arrancando) return; V.arrancando = true; V.pararYa = false;
      try { await empezarYa(); } finally { V.arrancando = false; }
      if (V.pararYa && V.estado === "escuchando") parar();   // lo tocaron de nuevo mientras arrancaba
    }
    async function empezarYa() {
      decir("");
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.MediaRecorder) return planB("Este navegador no deja usar el micrófono acá.");
      try { V.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
      catch (e) {
        V.stream = null;
        return planB(e && e.name === "NotFoundError" ? "No encontramos un micrófono en esta compu."
          : window.matchMedia && matchMedia("(max-width:640px)").matches ? "Permití el micrófono (candado → Micrófono)."   // corto en el teléfono
          : "Permití el micrófono para hablarle a Claude (candado al lado de la dirección → Micrófono → Permitir).");
      }
      const tipo = ["audio/webm;codecs=opus", "audio/mp4", "audio/webm"].find(x => MediaRecorder.isTypeSupported(x)) || "";
      try { V.mr = new MediaRecorder(V.stream, tipo ? { mimeType: tipo } : undefined); }
      catch (e) { limpiarAudio(); return planB("Este navegador no puede grabar audio."); }
      V.trozos = []; V.cancelado = false;
      V.mr.ondataavailable = e => { if (e.data && e.data.size) V.trozos.push(e.data); };
      V.mr.onstop = terminar;
      V.mr.start(500); V.t0 = Date.now();
      poner("escuchando", "Te escucho… tocá para terminar", `0:00 · hasta ${mmss(MAX_S)}`);
      V.reloj = setInterval(() => {
        const s = (Date.now() - V.t0) / 1000;
        const sub = txt.querySelector("small"); if (sub) sub.textContent = `${mmss(s)} · hasta ${mmss(MAX_S)}`;
        if (s >= MAX_S) parar();
      }, 250);
      // el nivel: cinco barritas que se mueven con la voz
      try {
        const AC = window.AudioContext || window.webkitAudioContext; V.ac = new AC();
        const an = V.ac.createAnalyser(); an.fftSize = 512; V.ac.createMediaStreamSource(V.stream).connect(an);
        const buf = new Uint8Array(an.fftSize), pesos = [0.55, 0.85, 1, 0.8, 0.6];
        const vuelta = () => {
          an.getByteTimeDomainData(buf); let s = 0; for (let i = 0; i < buf.length; i++) { const v = (buf[i] - 128) / 128; s += v * v; }
          const nivel = Math.min(1, Math.sqrt(s / buf.length) * 4.5);
          barras.forEach((b, i) => { b.style.transform = `scaleY(${(0.18 + 0.82 * nivel * pesos[i]).toFixed(3)})`; });
          V.raf = requestAnimationFrame(vuelta);
        };
        vuelta();
      } catch (e) {}
    }
    function parar() { if (V.mr && V.mr.state !== "inactive") { try { V.mr.stop(); } catch (e) { terminar(); } } }
    async function terminar() {
      const tipo = (V.mr && V.mr.mimeType) || "audio/webm", dur = (Date.now() - V.t0) / 1000;
      limpiarAudio(); V.mr = null;
      if (V.cancelado) return listo();
      const audio = new Blob(V.trozos, { type: tipo }); V.trozos = [];
      if (dur < 0.6 || audio.size < 500) { decir("No se escuchó nada: tocá y hablá un poco más.", true); return listo(); }
      if (audio.size > 3.9 * 1024 * 1024) { decir("El audio quedó muy largo: probá con menos de un minuto.", true); return listo(); }
      poner("pasando", "Pasando a texto…", "");
      try {
        const r = await fetch("/api/dictate", { method: "POST", body: audio });
        const d = await r.json().catch(() => ({}));
        if (!r.ok || d.error) throw new Error(d.error || "dictado");
        const t = corregir(d.text);
        if (!t) { decir("No se entendió: probá de nuevo.", true); return listo(); }
        listo(); entregar(t);
      } catch (e) {
        decir("No se pudo pasar a texto. Probá de nuevo.", true); poner("error", "Hablale a Claude", "Tocá para probar de nuevo");
      }
    }
    btn.addEventListener("click", () => {
      if (!V.hab) { if (typeof V.alTocar === "function") V.alTocar(); else if (V.motivo && window.EST && EST.toast) EST.toast(V.motivo, 3600); return; }
      if (V.arrancando) { V.pararYa = true; return; }
      if (V.estado === "escuchando") return parar();
      if (V.estado === "pasando") return;
      empezar();
    });
    plan.addEventListener("submit", e => {
      e.preventDefault(); const ta = plan.querySelector("textarea"), t = ta.value.trim(); if (!t) return ta.focus();
      if (!V.hab) { if (V.motivo && window.EST && EST.toast) EST.toast(V.motivo, 3600); return; }
      ta.value = ""; decir(""); entregar(t);   // ya escribió: el aviso del micrófono deja de hacer falta
    });
    plan.querySelector("textarea").addEventListener("keydown", e => { e.stopPropagation(); if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); plan.requestSubmit(); } });   // Enter manda (como WhatsApp); Shift+Enter, otro renglón
    const api = {
      el,
      estado: () => V.estado,
      parar,
      cancelar() { V.cancelado = true; parar(); },
      habilitar(si, motivo, alTocar) {
        V.hab = !!si; V.motivo = motivo || ""; V.alTocar = alTocar || null;
        el.classList.toggle("ev-off", !V.hab);
        if (!V.hab && V.estado === "escuchando") api.cancelar();
        if (V.estado !== "escuchando" && V.estado !== "pasando") listo();
        return api;
      },
      destruir() { V.cancelado = true; parar(); limpiarAudio(); el.remove(); },
    };
    return api;
  }
  window.EstVoz = { boton, corregir };
})();
