// est-kit.js · el Estudio del kit: historias y carruseles.
// Las piezas las arma tu Claude (herramientas/estudio.py) y viven en tu DOOM (/api/est/*). Acá:
//   #/            pedís una pieza (de un video tuyo, de un tema o inspirada en otro creador): se copia el pedido, lo pegás en Claude
//                 y la pieza aparece sola. Abajo, las que ya tenés.
//   #/pieza/<id>  la revisás placa por placa: marcás encima, comentás, «Hacer de nuevo» (Claude la rehace) o «Aprobar» y descargar.
// Sin calendario y sin Instagram: lo aprobado se descarga y se publica a mano.
(function () {
  "use strict";
  const $ = (s, el = document) => el.querySelector(s);
  const LS = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { if (v == null || v === "") localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) {} },
  };
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const MOVIL = matchMedia("(pointer:coarse)").matches;
  const yo = () => LS.get("doom_name") || window.DOOM_OWNER || "Vos";

  function toast(t, ms = 3200, clase = "") {
    document.querySelectorAll(".toast.est-toast").forEach(x => x.remove());
    const d = document.createElement("div"); d.className = "toast est-toast " + clase; d.setAttribute("role", "status"); d.textContent = t;
    d.onclick = () => d.remove(); document.body.appendChild(d);
    if (ms) setTimeout(() => d.remove(), ms);
  }
  window.EST = window.EST || {}; EST.toast = toast;   // est-marcas.js avisa con esto

  async function api(ruta, o = {}) {
    const h = { authorization: "Bearer " + (LS.get("doom_token") || "local") };
    let body = o.crudo;
    if (o.body !== undefined) { h["content-type"] = "application/json"; body = JSON.stringify(o.body); }
    let r;
    try { r = await fetch(ruta, { method: o.method || "GET", headers: h, body }); }
    catch (e) { throw new Error("No hay conexión con DOOM. Fijate que esté abierto en tu compu."); }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(j.error || `DOOM respondió ${r.status}`); e.status = r.status; throw e; }
    return j;
  }
  async function copiar(t) {
    try { await navigator.clipboard.writeText(t); }
    catch (e) { const a = document.createElement("textarea"); a.value = t; document.body.appendChild(a); a.select(); document.execCommand("copy"); a.remove(); }
  }
  const palabras = t => (String(t || "").trim().match(/\S+/g) || []).length;
  const ESTADOS = { revisar: ["Revisar", "#FEF3C7", "#92400E"], hacer_de_nuevo: ["Hacer de nuevo", "#FFEDD5", "#9A3412"], aprobado: ["Aprobado", "#DCFCE7", "#166534"], rechazado: ["Descartado", "#FEE2E2", "#991B1B"] };
  const chip = (estado, trabajando) => {
    if (trabajando) return `<span class="est-chip" style="background:#FFF7F0;color:#9A3412">Claude trabajando</span>`;
    const e = ESTADOS[estado] || ESTADOS.revisar;
    return `<span class="est-chip" style="background:${e[1]};color:${e[2]}">${e[0]}</span>`;
  };
  const TIPO = { historias: ["Historias", "#8B5CF6"], carrusel: ["Carrusel", "#2a3fd8"] };
  const pill = t => `<span class="est-pill" style="--c:${(TIPO[t] || TIPO.carrusel)[1]}">${(TIPO[t] || TIPO.carrusel)[0]}</span>`;
  const raw = id => "/raw/" + encodeURIComponent(id || "");
  const medio = (pl, clase = "") => !pl || !pl.archivo ? `<div class="${clase}" style="aspect-ratio:4/5"></div>`
    : pl.mime === "video/mp4" ? `<video class="${clase}" src="${raw(pl.archivo)}" muted playsinline preload="metadata" loop></video>`
    : `<img class="${clase}" src="${raw(pl.archivo)}" alt="" loading="lazy">`;

  // ---------------------------------------------------------------- dictado del navegador (Chrome): lo que decís aparece en la caja
  const Dictado = window.SpeechRecognition || window.webkitSpeechRecognition;
  let REC = null;
  function dictar(campo, alCambiar, alTerminar) {
    if (REC) { REC.stop(); return; }
    if (!Dictado || !window.isSecureContext)
      return toast(MOVIL ? "Dictá con el micrófono del teclado del celu." : "Este navegador no dicta: usá Chrome, o el dictado de tu compu (en Mac, apretá dos veces la tecla fn).", 6000);
    const r = new Dictado(), base = campo.value.trim(); let final = "";
    r.lang = "es-AR"; r.continuous = true; r.interimResults = true;
    r.onresult = e => {
      let parcial = ""; for (let i = e.resultIndex; i < e.results.length; i++) { const t = e.results[i][0].transcript; if (e.results[i].isFinal) final += t + " "; else parcial += t; }
      campo.value = [base, (final + parcial).trim()].filter(Boolean).join(" "); alCambiar && alCambiar();
    };
    r.onerror = e => { if (e.error === "not-allowed" || e.error === "service-not-allowed") toast("Chrome no nos dejó usar el micrófono. Tocá el candado al lado de la dirección → Micrófono → Permitir.", 7000); };
    r.onend = () => { if (REC === r) REC = null; alTerminar && alTerminar(); };
    REC = r; alCambiar && alCambiar();
    try { r.start(); } catch (e) { REC = null; }
  }
  const MIC = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><path d="M12 19v3"/></svg>';
  const ENVIAR = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5m0 0-6 6m6-6 6 6"/></svg>';
  const STOP = '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>';

  // ---------------------------------------------------------------- modo (Historias | Carruseles) y rutas
  let MODO = LS.get("est_modo") === "carrusel" ? "carrusel" : "historias";
  function ponerModo(m) {
    MODO = m === "carrusel" ? "carrusel" : "historias"; LS.set("est_modo", MODO);
    document.querySelectorAll("#estModo button").forEach(b => { const on = b.dataset.modo === MODO; b.classList.toggle("on", on); b.setAttribute("aria-selected", on); });
  }
  document.querySelectorAll("#estModo button").forEach(b => b.onclick = () => { ponerModo(b.dataset.modo); if (location.hash.startsWith("#/pieza/")) location.hash = "#/"; else montar(); });

  let VIVA = null;   // la vista montada: { quitar() }
  function montar() {
    if (VIVA && VIVA.quitar) VIVA.quitar(); VIVA = null;
    const el = $("#vista"), m = /^#\/pieza\/(e[a-f0-9]{10})$/.exec(location.hash || "");
    if (REC) REC.stop();
    scrollTo(0, 0);
    VIVA = m ? vistaPieza(el, m[1]) : vistaInicio(el);
  }
  addEventListener("hashchange", montar);

  // ---------------------------------------------------------------- inicio: pedir una pieza + las que ya tenés
  const ORIGENES = {
    historias: [["video", "De un video tuyo", "Salen de lo que decís en un video que ya está en DOOM."],
                ["tema", "De un tema", "Contás de qué querés hablar y Claude arma la secuencia."],
                ["inspirado", "Inspiradas en otro creador", "Arrastrás capturas de historias que te gustaron."]],
    carrusel: [["video", "De un video tuyo", "Las ideas de un video o un podcast que ya está en DOOM."],
               ["tema", "Educativo", "Un tema que querés enseñar, una idea por placa."],
               ["inspirado", "Inspirado en otro creador", "Arrastrás capturas de un carrusel que te gustó."]],
  };
  function vistaInicio(el) {
    const V = { vivo: true, timer: null };
    const modo = MODO, carr = modo === "carrusel";
    let origen = LS.get("est_origen_" + modo) || "video", vid = LS.get("est_vid") || "", caps = [];
    try { caps = JSON.parse(sessionStorage.getItem("est_caps_" + modo) || "[]").filter(x => /^[a-f0-9]{10}$/.test(x)); } catch (e) {}
    el.innerHTML = `
      <h1 class="est-h1">${carr ? "¿Qué carrusel hacemos?" : "¿Qué historias armamos?"}</h1>
      <p class="ek-cab-sub">Elegí de dónde sale y contale la idea a Claude. Lo que arme aparece acá para que lo revises placa por placa.</p>
      <div class="ek-origenes" role="radiogroup" aria-label="De dónde sale">${ORIGENES[modo].map(([k, t, d]) =>
        `<button type="button" class="ek-or" role="radio" data-or="${k}"><b>${esc(t)}</b><span>${esc(d)}</span></button>`).join("")}</div>
      <div class="ek-extra" id="extra"></div>
      <p class="ek-nota">Fondos: Claude usa cuadros de tu video o las fotos que pongas en tu carpeta Editar con IA › 1 Referencias › Fondos.</p>
      <section class="ek-sec"><h2>${carr ? "Tus carruseles" : "Tus historias"}</h2><div id="lista"><p class="est-mute">Trayendo lo que ya armaste…</p></div></section>
      <div class="compo-zona">
        <div id="esperando"></div>
        <p class="compo-msg" id="msg" hidden></p>
        <div class="compo">
          <div class="campo"><textarea id="texto" rows="1" aria-label="Tu idea"></textarea></div>
          <button class="redondo" id="mic" type="button"></button>
        </div>
      </div>`;
    const texto = $("#texto"), clave = "est_texto_" + modo;
    texto.value = LS.get(clave) || "";
    const alto = () => { texto.style.height = "24px"; texto.style.height = Math.min(texto.scrollHeight - 26, innerHeight * .38) + "px"; };
    const aviso = t => { $("#msg").hidden = !t; $("#msg").textContent = t || ""; };
    function boton() {
      const b = $("#mic"), hay = !!texto.value.trim();
      b.classList.toggle("rec", !!REC); b.innerHTML = REC ? STOP : hay || origen === "video" && vid ? ENVIAR : MIC;
      const et = REC ? "Terminar" : hay || origen === "video" && vid ? "Copiar el pedido para Claude" : "Dictar tu idea";
      b.title = et; b.setAttribute("aria-label", et);
      texto.placeholder = origen === "video" ? "Qué tomar del video (opcional)…" : origen === "inspirado" ? "De qué va el tuyo…" : carr ? "Qué querés enseñar…" : "De qué querés hablar…";
    }
    texto.oninput = () => { LS.set(clave, texto.value); alto(); boton(); aviso(""); };
    texto.onkeydown = e => { if (e.key === "Enter" && !e.shiftKey && !MOVIL && !e.isComposing) { e.preventDefault(); if (!REC) pedir(); } };
    $("#mic").onclick = () => {
      if (REC) return REC.stop();
      if (texto.value.trim() || origen === "video" && vid) return pedir();
      dictar(texto, () => { LS.set(clave, texto.value); alto(); boton(); aviso(REC ? "Contá tu idea. Cuando termines, tocá el cuadrado." : ""); },
        () => { boton(); aviso(texto.value.trim() ? "Revisá la idea y tocá la flecha para copiar el pedido." : ""); });
    };

    // de dónde sale
    let VIDEOS = null;
    async function extra() {
      document.querySelectorAll(".ek-or").forEach(b => { const on = b.dataset.or === origen; b.classList.toggle("on", on); b.setAttribute("aria-checked", on); });
      const x = $("#extra");
      if (origen === "video") {
        x.innerHTML = `<select id="vid" aria-label="El video"><option value="">Trayendo tus videos…</option></select>`;
        if (!VIDEOS) try { VIDEOS = (await api("/api/videos")).filter(v => v && v.vid && !v.folderOnly); } catch (e) { VIDEOS = []; }
        if (!V.vivo || origen !== "video") return;
        const s = $("#vid");
        s.innerHTML = VIDEOS.length ? `<option value="">Elegí el video…</option>` + VIDEOS.map(v => `<option value="${esc(v.vid)}">${esc(v.title || v.vid)}</option>`).join("")
          : `<option value="">Todavía no hay videos en DOOM: subí uno o elegí otra opción</option>`;
        if (VIDEOS.some(v => v.vid === vid)) s.value = vid;
        s.onchange = () => { vid = s.value; LS.set("est_vid", vid); boton(); };
      } else if (origen === "inspirado") {
        x.innerHTML = `<label class="ek-drop" id="drop"><input type="file" accept="image/jpeg,image/png,image/webp" multiple hidden id="arch">
            <b style="color:var(--est-tinta);font-weight:600">Arrastrá las capturas acá</b><span>o tocá para elegirlas (hasta 10)</span></label>
          <div class="ek-caps" id="caps"></div>
          <input type="text" id="quien" placeholder="De quién es (opcional): @usuario" style="margin-top:10px">`;
        $("#quien").value = LS.get("est_quien") || "";
        $("#quien").oninput = e => LS.set("est_quien", e.target.value);
        const pintarCaps = () => { $("#caps").innerHTML = caps.map(id => `<img src="${raw(id)}" alt="">`).join(""); };
        pintarCaps();
        const subir = async files => {
          const fs = [...files].filter(f => /^image\/(jpeg|png|webp)$/.test(f.type)).slice(0, 10 - caps.length);
          if (!fs.length) return toast("Solo capturas en JPG, PNG o WebP.");
          toast(`Subiendo ${fs.length} captura${fs.length === 1 ? "" : "s"}…`, 0);
          try {
            for (const f of fs) caps.push(await subirArchivo(f));
            sessionStorage.setItem("est_caps_" + modo, JSON.stringify(caps)); pintarCaps(); toast("Listo: Claude las va a mirar.");
          } catch (e) { toast(e.message, 6000, "est-toast-err"); }
        };
        $("#arch").onchange = e => subir(e.target.files);
        const d = $("#drop");
        d.ondragover = e => { e.preventDefault(); d.classList.add("sobre"); };
        d.ondragleave = () => d.classList.remove("sobre");
        d.ondrop = e => { e.preventDefault(); d.classList.remove("sobre"); subir(e.dataTransfer.files); };
      } else x.innerHTML = "";
      boton();
    }
    document.querySelectorAll(".ek-or").forEach(b => b.onclick = () => { origen = b.dataset.or; LS.set("est_origen_" + modo, origen); extra(); texto.focus(); });

    function pedir() {
      const t = texto.value.trim().replace(/\s+/g, " "), que = carr ? "un carrusel" : "una secuencia de historias";
      let p;
      if (origen === "video") {
        const v = (VIDEOS || []).find(x => x.vid === vid); if (!v) return toast("Elegí el video del que sale.");
        p = `Armame ${que} en el Estudio de DOOM con mi video "${v.title || v.vid}" (DOOM ${v.vid}).` + (t ? ` Lo que quiero: ${t}` : "");
      } else if (origen === "tema") {
        if (palabras(t) < 3) { texto.focus(); return toast("Contá un poco más: con una o dos frases alcanza."); }
        p = carr ? `Armame un carrusel educativo en el Estudio de DOOM sobre esto: ${t}` : `Armame una secuencia de historias en el Estudio de DOOM sobre esto: ${t}`;
      } else {
        if (!caps.length) return toast("Arrastrá al menos una captura de lo que te gustó.");
        const quien = (LS.get("est_quien") || "").trim();
        p = `Armame ${que} en el Estudio de DOOM inspirado en otro creador${quien ? ` (${quien})` : ""}. Mirá las capturas que subí a DOOM (${caps.join(", ")}): tomá la estructura y el ritmo, no sus textos.` + (t ? ` Mi tema: ${t}` : "");
      }
      copiar(p);
      LS.set("est_pedido", JSON.stringify({ t: Date.now(), modo, p, conocidos: V.piezas ? V.piezas.map(x => x.id) : null }));   // null: todavía no llegó la lista (se toma la primera que llegue)
      texto.value = ""; LS.set(clave, ""); alto(); boton(); aviso("");
      if (origen === "inspirado") { caps = []; sessionStorage.removeItem("est_caps_" + modo); }
      toast("Copiado: pegalo en el chat de Claude. Lo que arme aparece acá solo.", 6000);
      esperando(); revisar();
    }
    function esperando() {
      let P = null; try { P = JSON.parse(LS.get("est_pedido") || "null"); } catch (e) {}
      const caja = $("#esperando");
      if (!P || Date.now() - P.t > 3 * 3600e3) { caja.innerHTML = ""; return null; }
      caja.innerHTML = `<div class="ek-esperando"><i></i><span>Pegá el pedido en el chat de Claude. Lo que arme aparece acá solo.</span>
        <button type="button" class="est-btn est-btn-chico" id="otraVez">Copiar de nuevo</button><button type="button" class="est-link" id="cancelar">Cancelar</button></div>`;
      $("#otraVez").onclick = () => { copiar(P.p); toast("Copiado otra vez."); };
      $("#cancelar").onclick = () => { LS.set("est_pedido", ""); caja.innerHTML = ""; };
      return P;
    }
    async function revisar() {
      let todas;
      try { todas = (await api("/api/est/piezas")).piezas || []; }
      catch (e) { if (V.vivo) $("#lista").innerHTML = `<div class="est-caja est-caja-err">${esc(e.message)}</div>`; return; }
      if (!V.vivo) return;
      const P = esperando();
      if (P && !Array.isArray(P.conocidos)) { P.conocidos = todas.map(x => x.id); LS.set("est_pedido", JSON.stringify(P)); }
      else if (P) {
        const nueva = todas.filter(x => !P.conocidos.includes(x.id)).pop();
        if (nueva) { LS.set("est_pedido", ""); ponerModo(nueva.tipo); location.hash = "#/pieza/" + nueva.id; return; }
      }
      V.piezas = todas;
      const mias = todas.filter(x => x.tipo === modo).reverse(), ar = carr ? "4/5" : "9/16";
      $("#lista").innerHTML = mias.length ? `<div class="ek-grilla">${mias.map(x => `
        <a class="ek-pz" href="#/pieza/${x.id}"><div class="ek-tapa" style="aspect-ratio:${ar}">${x.portada ? `<img src="${raw(x.portada)}" alt="" loading="lazy" onerror="this.outerHTML='<video src=&quot;'+this.src+'&quot; muted playsinline preload=&quot;metadata&quot;></video>'">` : ""}</div>
          <b>${esc(x.titulo || "Sin título")}</b><small>${chip(x.estado, x.trabajando)} v${x.version} · ${x.n} placa${x.n === 1 ? "" : "s"}</small></a>`).join("")}</div>`
        : `<div class="est-vacio"><b>Todavía no armaste ${carr ? "carruseles" : "historias"}.</b><br>Elegí de dónde sale, contá la idea abajo y pegale el pedido a Claude.</div>`;
    }
    extra(); alto(); boton(); esperando(); revisar();
    V.timer = setInterval(() => { if (document.visibilityState === "visible") revisar(); }, 5000);
    V.quitar = () => { V.vivo = false; clearInterval(V.timer); };
    return V;
  }

  async function subirArchivo(f) {   // una captura: queda en tu DOOM (oculta: no sale en la Biblioteca) y Claude la baja con estudio.py
    const id = [...crypto.getRandomValues(new Uint8Array(5))].map(b => b.toString(16).padStart(2, "0")).join("");
    const { uploadId } = await api(`/api/upload/open?vid=${id}&type=${encodeURIComponent(f.type)}&oculto=1`, { method: "POST", body: {} });
    const r = await api(`/api/upload/part?vid=${id}&uploadId=${encodeURIComponent(uploadId)}&n=1`, { method: "PUT", crudo: f });
    await api("/api/upload/finish", { method: "POST", body: { vid: id, uploadId, parts: [{ partNumber: r.partNumber || 1, etag: r.etag }], kind: "v" } });
    return id;
  }

  // ---------------------------------------------------------------- una pieza: placa por placa
  function vistaPieza(el, eid) {
    const V = { vivo: true, timer: null, sel: 1, ver: null, M: null, B: null, firma: "" };
    el.innerHTML = `<a class="ek-volver" href="#/">‹ Estudio</a><p class="est-mute">Abriendo la pieza…</p>`;
    const firma = P => JSON.stringify([P.version, P.estado, P.trabajando, (P.comentarios || []).length, (P.comentarios || []).filter(c => c.resuelto).length, P.titulo]);
    async function cargar(primera) {
      let P;
      try { P = (await api("/api/est/pieza/" + eid)).pieza; }
      catch (e) { if (V.vivo && primera) el.innerHTML = `<a class="ek-volver" href="#/">‹ Estudio</a><div class="est-caja est-caja-err">${esc(e.status === 404 ? "Esa pieza ya no está." : e.message)}</div>`; return; }
      if (!V.vivo) return;
      const f = firma(P);
      if (!primera && f === V.firma) return;
      const ocupado = ($("#com") && $("#com").value.trim()) || (V.M && V.M.draw().length) || REC;
      if (!primera && ocupado && P.version === (V.P && V.P.version)) { V.P = P; V.firma = f; pintarPie(); pintarBanner(); return; }   // no te borramos lo que estás escribiendo
      if (!primera && V.P && P.version !== V.P.version) { toast(`Llegó la versión ${P.version}: revisala.`, 5000); V.sel = 1; V.ver = null; }
      V.P = P; V.firma = f; ponerModo(P.tipo); pintar();
    }
    function placasDe(P) {
      if (V.ver && V.ver !== P.version) { const x = (P.versiones || []).find(v => v.version === V.ver); if (x) return x.placas || []; V.ver = null; }
      return P.placas || [];
    }
    const comsDe = (P, n) => (P.comentarios || []).filter(c => c.placa === n && (c.version === P.version || (c.resuelto && c.resuelto_en === P.version)));
    function pintar() {
      const P = V.P, pls = placasDe(P), vieja = V.ver && V.ver !== P.version;
      if (V.sel > pls.length) V.sel = 1;
      const pl = pls[V.sel - 1] || null, ar = P.tipo === "carrusel" ? "4/5" : "9/16";
      const vers = (P.versiones || []).map(v => v.version).filter((v, i, a) => a.indexOf(v) === i).sort((a, b) => b - a);
      el.innerHTML = `
        <a class="ek-volver" href="#/">‹ Estudio</a>
        <h1 class="ek-tit">${esc(P.titulo || "Sin título")}</h1>
        <div class="ek-meta">${pill(P.tipo)} ${chip(P.estado, P.trabajando)}
          ${vers.length > 1 ? `<select id="vers" aria-label="Versión">${vers.map(v => `<option value="${v}"${v === (V.ver || P.version) ? " selected" : ""}>Versión ${v}${v === P.version ? " (la última)" : ""}</option>`).join("")}</select>` : `<span>Versión ${P.version}</span>`}
          <span>· ${pls.length} placa${pls.length === 1 ? "" : "s"}</span></div>
        <div id="banner"></div>
        <div class="ek-tira" role="tablist">${pls.map((x, i) => {
          const pend = !vieja && comsDe(P, i + 1).some(c => !c.resuelto);
          return `<button type="button" class="ek-mini${i + 1 === V.sel ? " on" : ""}" data-n="${i + 1}" aria-label="Placa ${i + 1}" style="aspect-ratio:${ar}">${medio(x)}<em>${i + 1}</em>${pend ? "<u></u>" : ""}</button>`;
        }).join("")}</div>
        <div class="ek-zona">
          <div class="ek-lienzo">
            <div id="barra" ${vieja ? "hidden" : ""}></div>
            <div class="ek-caja" id="caja">${pl ? medio(pl).replace(' loading="lazy"', "").replace(" muted", vieja ? " muted" : " muted controls") : ""}</div>
            <p class="est-mute" style="font-size:13px;margin:0;text-align:center">Placa ${V.sel} de ${pls.length}${pl && pl.a_mano ? ` · en Instagram le sumás: ${esc(pl.a_mano)}` : ""}</p>
          </div>
          <div class="ek-lado">
            ${vieja ? `<div class="est-card"><h3>Estás viendo la versión ${V.ver}</h3><p class="est-p est-mute">Si te gustaba más esta, volvé a ella: queda como una versión nueva para revisar.</p>
                <button type="button" class="est-btn est-btn-ink" id="volverA">Volver a la versión ${V.ver}</button></div>`
              : `<div class="est-card"><h3>Placa ${V.sel}</h3><p class="est-mute" style="font-size:13px;margin:0">Marcá encima lo que cambiarías y escribilo acá. Claude lo lee cuando toques «Hacer de nuevo».</p>
                <div class="ek-escribir"><textarea id="com" placeholder="¿Qué cambiarías en esta placa?"></textarea>
                  <div><button type="button" class="est-btn" id="dictar">${MIC.replace("<svg ", '<svg width="15" height="15" ')}Dictar</button><button type="button" class="est-btn est-btn-ink" id="guardar" style="margin-left:auto">Guardar comentario</button></div></div>
                <div class="ek-coms" id="coms"></div></div>`}
            ${P.copy ? `<div class="est-card" style="margin-top:12px"><h3>Texto de la publicación</h3><p class="ek-copy">${esc(P.copy)}</p><button type="button" class="est-btn est-btn-chico" id="copyBtn">Copiar el texto</button></div>` : ""}
          </div>
        </div>
        <div class="ek-pie" id="pie"></div>`;
      el.querySelectorAll(".ek-mini").forEach(b => b.onclick = () => { if (marcasSinGuardar()) return; V.sel = +b.dataset.n; pintar(); });
      if ($("#vers")) $("#vers").onchange = e => { const v = +e.target.value; V.ver = v === P.version ? null : v; V.sel = 1; pintar(); };
      if ($("#volverA")) $("#volverA").onclick = async () => {
        try { V.P = (await api(`/api/est/pieza/${eid}/volver`, { method: "POST", body: { version: V.ver } })).pieza; V.firma = firma(V.P); V.ver = null; V.sel = 1; pintar(); toast("Listo: volviste a esa versión."); }
        catch (e) { toast(e.message, 5000, "est-toast-err"); }
      };
      if ($("#copyBtn")) $("#copyBtn").onclick = () => { copiar(P.copy); toast("Texto copiado."); };
      // las marcas encima de la placa (las mismas herramientas que en los videos de DOOM)
      if (V.B) { V.B.destruir(); V.B = null; } if (V.M) { V.M.destruir(); V.M = null; }
      if (!vieja && pl && window.EstMarcas) {
        V.M = EstMarcas.crear($("#caja"), {});
        V.B = EstMarcas.barra($("#barra"), V.M);
        V.M.pintarOtros(comsDe(P, V.sel).filter(c => !c.resuelto).map(c => ({ draw: c.draw, color: c.color })));
      }
      if (!vieja) {
        pintarComs();
        $("#guardar").onclick = guardar;
        $("#dictar").onclick = () => dictar($("#com"), () => { $("#dictar").lastChild.textContent = REC ? "Terminar" : "Dictar"; }, () => { $("#dictar").lastChild.textContent = "Dictar"; });
      }
      pintarBanner(); pintarPie();
    }
    function marcasSinGuardar() {
      if ((V.M && V.M.draw().length) || ($("#com") && $("#com").value.trim())) { toast("Guardá el comentario de esta placa antes de pasar a otra (o borralo).", 4000); return true; }
      return false;
    }
    function pintarComs() {
      const P = V.P, cs = comsDe(P, V.sel).sort((a, b) => (a.resuelto ? 1 : 0) - (b.resuelto ? 1 : 0));
      $("#coms").innerHTML = cs.length ? cs.map(c => `<div class="ek-com${c.resuelto ? " res" : ""}"><header><i style="background:${esc(c.color || "#22C55E")}"></i>${esc(c.name || "")}${c.resuelto ? " · lo arregló Claude" : ""}${(c.draw || []).length ? ` · ${c.draw.length} marca${c.draw.length === 1 ? "" : "s"}` : ""}
          ${c.resuelto ? "" : `<button type="button" class="est-link est-rojo" data-borrar="${esc(c.id)}" style="min-height:0;font-size:12px">Borrar</button>`}</header>${esc(c.text || "(solo marcas)")}</div>`).join("")
        : `<p class="est-mute" style="font-size:13px;margin:0">Sin comentarios en esta placa.</p>`;
      $("#coms").querySelectorAll("[data-borrar]").forEach(b => b.onclick = async () => {
        try { V.P = (await api(`/api/est/pieza/${eid}/comentario?cid=${encodeURIComponent(b.dataset.borrar)}`, { method: "DELETE" })).pieza; V.firma = firma(V.P); pintar(); }
        catch (e) { toast(e.message, 5000, "est-toast-err"); }
      });
    }
    async function guardar() {
      const text = $("#com").value.trim(), draw = V.M ? V.M.draw() : [];
      if (!text && !draw.length) { $("#com").focus(); return toast("Escribí qué cambiarías o marcá la placa."); }
      if (REC) REC.stop();
      try {
        const r = await api(`/api/est/pieza/${eid}/comentario`, { method: "POST", body: { placa: V.sel, text, draw, name: yo() } });
        V.P = r.pieza; V.firma = firma(V.P); $("#com").value = ""; if (V.M) V.M.limpiar(); pintar(); toast("Comentario guardado.");
      } catch (e) { toast(e.message, 5000, "est-toast-err"); }
    }
    function pedidoRehacer() { return `Hacé de nuevo la pieza ${eid} del Estudio ("${V.P.titulo || "sin título"}") con mis comentarios.`; }
    function pintarBanner() {
      const P = V.P, b = $("#banner"); if (!b) return;
      b.innerHTML = P.trabajando ? `<div class="est-trabaja" style="margin-top:14px"><span><b>Claude está trabajando.</b> ${esc(P.trabajando.que || "")}</span></div>` : "";
    }
    function pintarPie() {
      const P = V.P, pie = $("#pie"); if (!pie) return;
      const pend = (P.comentarios || []).filter(c => c.version === P.version && !c.resuelto).length;
      if (P.estado === "hacer_de_nuevo") {
        pie.innerHTML = `<p>Le pediste a Claude que la haga de nuevo. Si está mirando DOOM, arranca solo. Si no, pegale el pedido en el chat.</p>
          <button type="button" class="est-btn" id="aRevisar">Volver a Revisar</button><button type="button" class="est-btn est-btn-pri" id="copiarP">Copiar el pedido</button>`;
        $("#copiarP").onclick = () => { copiar(pedidoRehacer()); toast("Copiado: pegalo en el chat de Claude."); };
      } else if (P.estado === "aprobado") {
        pie.innerHTML = `<p>Aprobada. Descargá las placas y publicalas desde Instagram. También están en tu carpeta 3 Editados › Estudio.</p>
          <button type="button" class="est-btn" id="aRevisar">Volver a Revisar</button><button type="button" class="est-btn est-btn-pri" id="bajar">Descargar todo</button>`;
        $("#bajar").onclick = descargar;
      } else {
        pie.innerHTML = `<p>${pend ? `${pend} comentario${pend === 1 ? "" : "s"} para Claude.` : "Marcá y comentá lo que cambiarías, o aprobala si ya está."}</p>
          <button type="button" class="est-btn" id="rehacer">Hacer de nuevo</button><button type="button" class="est-btn est-btn-pri" id="aprobar">Aprobar</button>`;
        $("#rehacer").onclick = async () => {
          if (marcasSinGuardar()) return;
          if (!pend) return toast("Dejá al menos un comentario, así Claude sabe qué cambiar.", 4000);
          await estado("hacer_de_nuevo"); copiar(pedidoRehacer());
          toast("Listo. Si Claude está mirando DOOM, arranca solo. Si no, pegale el pedido (ya está copiado).", 7000);
        };
        $("#aprobar").onclick = async () => { if (marcasSinGuardar()) return; await estado("aprobado"); toast("Aprobada. Ya la podés descargar."); };
      }
      if ($("#aRevisar")) $("#aRevisar").onclick = () => estado("revisar");
      document.body.style.setProperty("--est-pie", pie.offsetHeight + "px");
    }
    async function estado(e) {
      try { V.P = (await api("/api/est/pieza/" + eid, { method: "PATCH", body: { estado: e } })).pieza; V.firma = firma(V.P); pintar(); }
      catch (x) { toast(x.message, 5000, "est-toast-err"); }
    }
    async function descargar() {
      const P = V.P, pls = P.placas || [], base = (P.titulo || "pieza").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "pieza";
      toast(`Descargando ${pls.length} placa${pls.length === 1 ? "" : "s"}…`, 0);
      try {
        for (const [i, pl] of pls.entries()) {
          if (!pl.archivo) continue;
          const r = await fetch(raw(pl.archivo)); if (!r.ok) throw new Error("No pude bajar la placa " + (i + 1));
          const u = URL.createObjectURL(await r.blob()), a = document.createElement("a");
          a.href = u; a.download = `${base}-${String(i + 1).padStart(2, "0")}.${pl.mime === "video/mp4" ? "mp4" : "jpg"}`; document.body.appendChild(a); a.click(); a.remove();
          setTimeout(() => URL.revokeObjectURL(u), 4000);
          await new Promise(res => setTimeout(res, 450));
        }
        toast("Listo: están en tu carpeta de descargas. Si el navegador pregunta, permití descargar varios archivos.", 6000);
      } catch (e) { toast(e.message, 6000, "est-toast-err"); }
    }
    cargar(true);
    V.timer = setInterval(() => { if (document.visibilityState === "visible") cargar(false); }, 5000);
    V.quitar = () => { V.vivo = false; clearInterval(V.timer); if (V.B) V.B.destruir(); if (V.M) V.M.destruir(); document.body.style.removeProperty("--est-pie"); };
    return V;
  }

  ponerModo(MODO);
  montar();
})();
