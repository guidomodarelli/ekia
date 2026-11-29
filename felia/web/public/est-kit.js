// est-kit.js · the kit's Studio: stories and carousels.
// Your Claude builds the pieces (herramientas/estudio.py) and they live in your Felia (/api/est/*). Here:
//   #/            you ask for a piece (from one of your videos, from a topic or inspired by another creator): the request is copied, you paste it in Claude
//                 and the piece shows up by itself. Below, the ones you already have.
//   #/pieza/<id>  you review it slide by slide: mark on top, comment, «Hacer de nuevo» (Claude redoes it) or «Aprobar» and download.
// No calendar and no Instagram: what is approved is downloaded and published by hand.
(function () {
  "use strict";
  const $ = (s, el = document) => el.querySelector(s);
  const LS = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { if (v == null || v === "") localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) {} },
  };
  const IS_TOUCH = matchMedia("(pointer:coarse)").matches;
  const ownerName = () => LS.get("felia_name") || window.FELIA_OWNER || "Vos";

  function toast(t, ms = 3200, extraClass = "") {
    document.querySelectorAll(".toast.est-toast").forEach(x => x.remove());
    const d = document.createElement("div"); d.className = "toast est-toast " + extraClass; d.setAttribute("role", "status"); d.textContent = t;
    d.onclick = () => d.remove(); document.body.appendChild(d);
    if (ms) setTimeout(() => d.remove(), ms);
  }
  window.StudioKit = window.StudioKit || {}; StudioKit.toast = toast;   // est-marcas.js notifies with this

  async function api(apiPath, o = {}) {
    const headers = { authorization: "Bearer " + (LS.get("felia_token") || "local") };
    let body = o.crudo;
    if (o.body !== undefined) { headers["content-type"] = "application/json"; body = JSON.stringify(o.body); }
    let r;
    try { r = await fetch(apiPath, { method: o.method || "GET", headers: headers, body }); }
    catch (e) { throw new Error("No hay conexión con Felia. Fijate que esté abierta en tu compu."); }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(j.error || `Felia respondió ${r.status}`); e.status = r.status; throw e; }
    return j;
  }
  async function copyText(t) {
    try { await navigator.clipboard.writeText(t); }
    catch (e) { const a = document.createElement("textarea"); a.value = t; document.body.appendChild(a); a.select(); document.execCommand("copy"); a.remove(); }
  }
  const wordCount = t => (String(t || "").trim().match(/\S+/g) || []).length;
  const STATUSES = { revisar: ["Revisar", "#FEF3C7", "#92400E"], hacer_de_nuevo: ["Hacer de nuevo", "#FFEDD5", "#9A3412"], aprobado: ["Aprobado", "#DCFCE7", "#166534"], rechazado: ["Descartado", "#FEE2E2", "#991B1B"] };
  const statusChip = (status, working) => {
    if (working) return `<span class="est-chip" style="background:#FFF7F0;color:#9A3412">Claude trabajando</span>`;
    const e = STATUSES[status] || STATUSES.revisar;
    return `<span class="est-chip" style="background:${e[1]};color:${e[2]}">${e[0]}</span>`;
  };
  const KINDS = { historias: ["Historias", "#8B5CF6"], carrusel: ["Carrusel", "#6c58e6"] };
  const pill = t => `<span class="est-pill" style="--c:${(KINDS[t] || KINDS.carrusel)[1]}">${(KINDS[t] || KINDS.carrusel)[0]}</span>`;
  const rawUrl = id => "/raw/" + encodeURIComponent(id || "");
  const mediaHtml = (slide, extraClass = "") => !slide || !slide.archivo ? `<div class="${extraClass}" style="aspect-ratio:4/5"></div>`
    : slide.mime === "video/mp4" ? `<video class="${extraClass}" src="${rawUrl(slide.archivo)}" muted playsinline preload="metadata" loop></video>`
    : `<img class="${extraClass}" src="${rawUrl(slide.archivo)}" alt="" loading="lazy">`;

  // ---------------------------------------------------------------- browser dictation (Chrome): what you say shows up in the box
  const SpeechRecognitionClass = window.SpeechRecognition || window.webkitSpeechRecognition;
  let activeRecognition = null;
  function dictate(field, onChange, onEnd) {
    if (activeRecognition) { activeRecognition.stop(); return; }
    if (!SpeechRecognitionClass || !window.isSecureContext)
      return toast(IS_TOUCH ? "Dictá con el micrófono del teclado del celu." : "Este navegador no dicta: usá Chrome, o el dictado de tu compu (en Mac, apretá dos veces la tecla fn).", 6000);
    const r = new SpeechRecognitionClass(), base = field.value.trim(); let finalText = "";
    r.lang = "es-AR"; r.continuous = true; r.interimResults = true;
    r.onresult = e => {
      let interimText = ""; for (let i = e.resultIndex; i < e.results.length; i++) { const t = e.results[i][0].transcript; if (e.results[i].isFinal) finalText += t + " "; else interimText += t; }
      field.value = [base, (finalText + interimText).trim()].filter(Boolean).join(" "); onChange && onChange();
    };
    r.onerror = e => { if (e.error === "not-allowed" || e.error === "service-not-allowed") toast("Chrome no nos dejó usar el micrófono. Tocá el candado al lado de la dirección → Micrófono → Permitir.", 7000); };
    r.onend = () => { if (activeRecognition === r) activeRecognition = null; onEnd && onEnd(); };
    activeRecognition = r; onChange && onChange();
    try { r.start(); } catch (e) { activeRecognition = null; }
  }
  const MIC_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><path d="M12 19v3"/></svg>';
  const SEND_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5m0 0-6 6m6-6 6 6"/></svg>';
  const STOP_ICON = '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>';

  // ---------------------------------------------------------------- mode (Historias | Carruseles) and routes
  let MODE = LS.get("est_modo") === "carrusel" ? "carrusel" : "historias";
  function setMode(m) {
    MODE = m === "carrusel" ? "carrusel" : "historias"; LS.set("est_modo", MODE);
    document.querySelectorAll("#estModo button").forEach(b => { const on = b.dataset.modo === MODE; b.classList.toggle("on", on); b.setAttribute("aria-selected", on); });
  }
  document.querySelectorAll("#estModo button").forEach(b => b.onclick = () => { setMode(b.dataset.modo); if (location.hash.startsWith("#/pieza/")) location.hash = "#/"; else mountView(); });

  let mountedView = null;   // the mounted view: { unmount() }
  function mountView() {
    if (mountedView && mountedView.unmount) mountedView.unmount(); mountedView = null;
    const el = $("#vista"), m = /^#\/pieza\/(e[a-f0-9]{10})$/.exec(location.hash || "");
    if (activeRecognition) activeRecognition.stop();
    scrollTo(0, 0);
    mountedView = m ? pieceView(el, m[1]) : homeView(el);
  }
  addEventListener("hashchange", mountView);

  // ---------------------------------------------------------------- home: ask for a piece + the ones you already have
  const ORIGENES = {
    historias: [["video", "De un video tuyo", "Salen de lo que decís en un video que ya está en Felia."],
                ["tema", "De un tema", "Contás de qué querés hablar y Claude arma la secuencia."],
                ["inspirado", "Inspiradas en otro creador", "Arrastrás capturas de historias que te gustaron."]],
    carrusel: [["video", "De un video tuyo", "Las ideas de un video o un podcast que ya está en Felia."],
               ["tema", "Educativo", "Un tema que querés enseñar, una idea por placa."],
               ["inspirado", "Inspirado en otro creador", "Arrastrás capturas de un carrusel que te gustó."]],
  };
  function homeView(el) {
    const view = { alive: true, timer: null };
    const mode = MODE, isCarousel = mode === "carrusel";
    let source = LS.get("est_origen_" + mode) || "video", vid = LS.get("est_vid") || "", captureIds = [];
    try { captureIds = JSON.parse(sessionStorage.getItem("est_caps_" + mode) || "[]").filter(x => /^[a-f0-9]{10}$/.test(x)); } catch (e) {}
    el.innerHTML = `
      <h1 class="est-h1">${isCarousel ? "¿Qué carrusel hacemos?" : "¿Qué historias armamos?"}</h1>
      <p class="ek-cab-sub">Elegí de dónde sale y contale la idea a Claude. Lo que arme aparece acá para que lo revises placa por placa.</p>
      <div class="ek-origenes" role="radiogroup" aria-label="De dónde sale">${ORIGENES[mode].map(([k, t, d]) =>
        `<button type="button" class="ek-or" role="radio" data-or="${k}"><b class="ek-or-title">${escapeHtml(t)}</b><span>${escapeHtml(d)}</span></button>`).join("")}</div>
      <div class="ek-extra" id="extra"></div>
      <p class="ek-nota">Fondos: Claude usa cuadros de tu video o las fotos que pongas en tu carpeta Editar con IA › 1 Referencias › Fondos.</p>
      <section class="ek-sec"><h2>${isCarousel ? "Tus carruseles" : "Tus historias"}</h2><div id="lista"><p class="est-mute">Trayendo lo que ya armaste…</p></div></section>
      <div class="compo-zona">
        <div id="esperando"></div>
        <p class="compo-msg" id="msg" hidden></p>
        <div class="compo">
          <div class="campo"><textarea id="texto" rows="1" aria-label="Tu idea"></textarea></div>
          <button class="redondo" id="mic" type="button"></button>
        </div>
      </div>`;
    const ideaInput = $("#texto"), draftKey = "est_texto_" + mode;
    ideaInput.value = LS.get(draftKey) || "";
    const fitIdeaInput = () => { ideaInput.style.height = "24px"; ideaInput.style.height = Math.min(ideaInput.scrollHeight - 26, innerHeight * .38) + "px"; };
    const showNotice = t => { $("#msg").hidden = !t; $("#msg").textContent = t || ""; };
    function updateMicButton() {
      const b = $("#mic"), hasText = !!ideaInput.value.trim();
      b.classList.toggle("rec", !!activeRecognition); b.innerHTML = activeRecognition ? STOP_ICON : hasText || source === "video" && vid ? SEND_ICON : MIC_ICON;
      const label = activeRecognition ? "Terminar" : hasText || source === "video" && vid ? "Copiar el pedido para Claude" : "Dictar tu idea";
      b.title = label; b.setAttribute("aria-label", label);
      ideaInput.placeholder = source === "video" ? "Qué tomar del video (opcional)…" : source === "inspirado" ? "De qué va el tuyo…" : isCarousel ? "Qué querés enseñar…" : "De qué querés hablar…";
    }
    ideaInput.oninput = () => { LS.set(draftKey, ideaInput.value); fitIdeaInput(); updateMicButton(); showNotice(""); };
    ideaInput.onkeydown = e => { if (e.key === "Enter" && !e.shiftKey && !IS_TOUCH && !e.isComposing) { e.preventDefault(); if (!activeRecognition) copyRequest(); } };
    $("#mic").onclick = () => {
      if (activeRecognition) return activeRecognition.stop();
      if (ideaInput.value.trim() || source === "video" && vid) return copyRequest();
      dictate(ideaInput, () => { LS.set(draftKey, ideaInput.value); fitIdeaInput(); updateMicButton(); showNotice(activeRecognition ? "Contá tu idea. Cuando termines, tocá el cuadrado." : ""); },
        () => { updateMicButton(); showNotice(ideaInput.value.trim() ? "Revisá la idea y tocá la flecha para copiar el pedido." : ""); });
    };

    // where it comes from
    let videoList = null;
    async function renderSourceOptions() {
      document.querySelectorAll(".ek-or").forEach(b => { const on = b.dataset.or === source; b.classList.toggle("on", on); b.setAttribute("aria-checked", on); });
      const x = $("#extra");
      if (source === "video") {
        x.innerHTML = `<select id="vid" aria-label="El video"><option value="">Trayendo tus videos…</option></select>`;
        if (!videoList) try { videoList = (await api("/api/videos")).filter(v => v && v.vid && !v.folderOnly); } catch (e) { videoList = []; }
        if (!view.alive || source !== "video") return;
        const s = $("#vid");
        s.innerHTML = videoList.length ? `<option value="">Elegí el video…</option>` + videoList.map(v => `<option value="${escapeHtml(v.vid)}">${escapeHtml(v.title || v.vid)}</option>`).join("")
          : `<option value="">Todavía no hay videos en Felia: subí uno o elegí otra opción</option>`;
        if (videoList.some(v => v.vid === vid)) s.value = vid;
        s.onchange = () => { vid = s.value; LS.set("est_vid", vid); updateMicButton(); };
      } else if (source === "inspirado") {
        x.innerHTML = `<label class="ek-drop" id="drop"><input type="file" accept="image/jpeg,image/png,image/webp" multiple hidden id="arch">
            <b style="color:var(--est-tinta);font-weight:600">Arrastrá las capturas acá</b><span>o tocá para elegirlas (hasta 10)</span></label>
          <div class="ek-caps" id="caps"></div>
          <input type="text" id="quien" placeholder="De quién es (opcional): @usuario" style="margin-top:10px">`;
        $("#quien").value = LS.get("est_quien") || "";
        $("#quien").oninput = e => LS.set("est_quien", e.target.value);
        const renderCaptures = () => { $("#caps").innerHTML = captureIds.map(id => `<img src="${rawUrl(id)}" alt="">`).join(""); };
        renderCaptures();
        const uploadCaptures = async files => {
          const imageFiles = [...files].filter(f => /^image\/(jpeg|png|webp)$/.test(f.type)).slice(0, 10 - captureIds.length);
          if (!imageFiles.length) return toast("Solo capturas en JPG, PNG o WebP.");
          toast(`Subiendo ${imageFiles.length} captura${imageFiles.length === 1 ? "" : "s"}…`, 0);
          try {
            for (const f of imageFiles) captureIds.push(await uploadFile(f));
            sessionStorage.setItem("est_caps_" + mode, JSON.stringify(captureIds)); renderCaptures(); toast("Listo: Claude las va a mirar.");
          } catch (e) { toast(e.message, 6000, "est-toast-err"); }
        };
        $("#arch").onchange = e => uploadCaptures(e.target.files);
        const d = $("#drop");
        d.ondragover = e => { e.preventDefault(); d.classList.add("sobre"); };
        d.ondragleave = () => d.classList.remove("sobre");
        d.ondrop = e => { e.preventDefault(); d.classList.remove("sobre"); uploadCaptures(e.dataTransfer.files); };
      } else x.innerHTML = "";
      updateMicButton();
    }
    document.querySelectorAll(".ek-or").forEach(b => b.onclick = () => { source = b.dataset.or; LS.set("est_origen_" + mode, source); renderSourceOptions(); ideaInput.focus(); });

    function copyRequest() {
      const t = ideaInput.value.trim().replace(/\s+/g, " "), pieceDescription = isCarousel ? "un carrusel" : "una secuencia de historias";
      let p;
      if (source === "video") {
        const v = (videoList || []).find(x => x.vid === vid); if (!v) return toast("Elegí el video del que sale.");
        p = `Armame ${pieceDescription} en el Estudio de Felia con mi video "${v.title || v.vid}" (Felia ${v.vid}).` + (t ? ` Lo que quiero: ${t}` : "");
      } else if (source === "tema") {
        if (wordCount(t) < 3) { ideaInput.focus(); return toast("Contá un poco más: con una o dos frases alcanza."); }
        p = isCarousel ? `Armame un carrusel educativo en el Estudio de Felia sobre esto: ${t}` : `Armame una secuencia de historias en el Estudio de Felia sobre esto: ${t}`;
      } else {
        if (!captureIds.length) return toast("Arrastrá al menos una captura de lo que te gustó.");
        const author = (LS.get("est_quien") || "").trim();
        p = `Armame ${pieceDescription} en el Estudio de Felia inspirado en otro creador${author ? ` (${author})` : ""}. Mirá las capturas que subí a Felia (${captureIds.join(", ")}): tomá la estructura y el ritmo, no sus textos.` + (t ? ` Mi tema: ${t}` : "");
      }
      copyText(p);
      LS.set("est_pedido", JSON.stringify({ t: Date.now(), modo: mode, p, conocidos: view.pieces ? view.pieces.map(x => x.id) : null }));   // null: the list has not arrived yet (the first one that arrives is taken)
      ideaInput.value = ""; LS.set(draftKey, ""); fitIdeaInput(); updateMicButton(); showNotice("");
      if (source === "inspirado") { captureIds = []; sessionStorage.removeItem("est_caps_" + mode); }
      toast("Copiado: pegalo en el chat de Claude. Lo que arme aparece acá solo.", 6000);
      showWaiting(); refreshPieces();
    }
    function showWaiting() {
      let pendingRequest = null; try { pendingRequest = JSON.parse(LS.get("est_pedido") || "null"); } catch (e) {}
      const box = $("#esperando");
      if (!pendingRequest || Date.now() - pendingRequest.t > 3 * 3600e3) { box.innerHTML = ""; return null; }
      box.innerHTML = `<div class="ek-esperando"><i></i><span>Pegá el pedido en el chat de Claude. Lo que arme aparece acá solo.</span>
        <button type="button" class="est-btn est-btn-chico" id="otraVez">Copiar de nuevo</button><button type="button" class="est-link" id="cancelar">Cancelar</button></div>`;
      $("#otraVez").onclick = () => { copyText(pendingRequest.p); toast("Copiado otra vez."); };
      $("#cancelar").onclick = () => { LS.set("est_pedido", ""); box.innerHTML = ""; };
      return pendingRequest;
    }
    async function refreshPieces() {
      let allPieces;
      try { allPieces = (await api("/api/est/piezas")).piezas || []; }
      catch (e) { if (view.alive) $("#lista").innerHTML = `<div class="est-caja est-caja-err">${escapeHtml(e.message)}</div>`; return; }
      if (!view.alive) return;
      const pendingRequest = showWaiting();
      if (pendingRequest && !Array.isArray(pendingRequest.conocidos)) { pendingRequest.conocidos = allPieces.map(x => x.id); LS.set("est_pedido", JSON.stringify(pendingRequest)); }
      else if (pendingRequest) {
        const newPiece = allPieces.filter(x => !pendingRequest.conocidos.includes(x.id)).pop();
        if (newPiece) { LS.set("est_pedido", ""); setMode(newPiece.tipo); location.hash = "#/pieza/" + newPiece.id; return; }
      }
      view.pieces = allPieces;
      const ownPieces = allPieces.filter(x => x.tipo === mode).reverse(), aspectRatio = isCarousel ? "4/5" : "9/16";
      $("#lista").innerHTML = ownPieces.length ? `<div class="ek-grilla">${ownPieces.map(x => `
        <a class="ek-pz" href="#/pieza/${x.id}"><div class="ek-tapa" style="aspect-ratio:${aspectRatio}">${x.portada ? `<img src="${rawUrl(x.portada)}" alt="" loading="lazy" onerror="this.outerHTML='<video src=&quot;'+this.src+'&quot; muted playsinline preload=&quot;metadata&quot;></video>'">` : ""}</div>
          <b>${escapeHtml(x.titulo || "Sin título")}</b><small>${statusChip(x.estado, x.trabajando)} v${x.version} · ${x.n} placa${x.n === 1 ? "" : "s"}</small></a>`).join("")}</div>`
        : `<div class="est-vacio"><b>Todavía no armaste ${isCarousel ? "carruseles" : "historias"}.</b><br>Elegí de dónde sale, contá la idea abajo y pegale el pedido a Claude.</div>`;
    }
    renderSourceOptions(); fitIdeaInput(); updateMicButton(); showWaiting(); refreshPieces();
    view.timer = setInterval(() => { if (document.visibilityState === "visible") refreshPieces(); }, 5000);
    view.unmount = () => { view.alive = false; clearInterval(view.timer); };
    return view;
  }

  async function uploadFile(f) {   // a capture: it stays in your Felia (hidden: it does not show in the Biblioteca) and Claude downloads it with estudio.py
    const id = [...crypto.getRandomValues(new Uint8Array(5))].map(b => b.toString(16).padStart(2, "0")).join("");
    const { uploadId } = await api(`/api/upload/open?vid=${id}&type=${encodeURIComponent(f.type)}&oculto=1`, { method: "POST", body: {} });
    const r = await api(`/api/upload/part?vid=${id}&uploadId=${encodeURIComponent(uploadId)}&n=1`, { method: "PUT", crudo: f });
    await api("/api/upload/finish", { method: "POST", body: { vid: id, uploadId, parts: [{ partNumber: r.partNumber || 1, etag: r.etag }], kind: "v" } });
    return id;
  }

  // ---------------------------------------------------------------- a piece: slide by slide
  function pieceView(el, pieceId) {
    const view = { alive: true, timer: null, selectedSlide: 1, viewedVersion: null, marks: null, toolbar: null, signature: "" };
    el.innerHTML = `<a class="ek-volver" href="#/">‹ Estudio</a><p class="est-mute">Abriendo la pieza…</p>`;
    const signatureOf = piece => JSON.stringify([piece.version, piece.estado, piece.trabajando, (piece.comentarios || []).length, (piece.comentarios || []).filter(c => c.resuelto).length, piece.titulo]);
    async function load(isFirst) {
      let piece;
      try { piece = (await api("/api/est/pieza/" + pieceId)).pieza; }
      catch (e) { if (view.alive && isFirst) el.innerHTML = `<a class="ek-volver" href="#/">‹ Estudio</a><div class="est-caja est-caja-err">${escapeHtml(e.status === 404 ? "Esa pieza ya no está." : e.message)}</div>`; return; }
      if (!view.alive) return;
      const f = signatureOf(piece);
      if (!isFirst && f === view.signature) return;
      const isBusy = ($("#com") && $("#com").value.trim()) || (view.marks && view.marks.draw().length) || activeRecognition;
      if (!isFirst && isBusy && piece.version === (view.piece && view.piece.version)) { view.piece = piece; view.signature = f; renderFooter(); renderBanner(); return; }   // we do not erase what you are typing
      if (!isFirst && view.piece && piece.version !== view.piece.version) { toast(`Llegó la versión ${piece.version}: revisala.`, 5000); view.selectedSlide = 1; view.viewedVersion = null; }
      view.piece = piece; view.signature = f; setMode(piece.tipo); render();
    }
    function slidesOf(piece) {
      if (view.viewedVersion && view.viewedVersion !== piece.version) { const x = (piece.versiones || []).find(v => v.version === view.viewedVersion); if (x) return x.placas || []; view.viewedVersion = null; }
      return piece.placas || [];
    }
    const commentsOf = (piece, n) => (piece.comentarios || []).filter(c => c.placa === n && (c.version === piece.version || (c.resuelto && c.resuelto_en === piece.version)));
    function render() {
      const piece = view.piece, slides = slidesOf(piece), isOldVersion = view.viewedVersion && view.viewedVersion !== piece.version;
      if (view.selectedSlide > slides.length) view.selectedSlide = 1;
      const slide = slides[view.selectedSlide - 1] || null, aspectRatio = piece.tipo === "carrusel" ? "4/5" : "9/16";
      const versions = (piece.versiones || []).map(v => v.version).filter((v, i, a) => a.indexOf(v) === i).sort((a, b) => b - a);
      el.innerHTML = `
        <a class="ek-volver" href="#/">‹ Estudio</a>
        <h1 class="ek-tit">${escapeHtml(piece.titulo || "Sin título")}</h1>
        <div class="ek-meta">${pill(piece.tipo)} ${statusChip(piece.estado, piece.trabajando)}
          ${versions.length > 1 ? `<select id="vers" aria-label="Versión">${versions.map(v => `<option value="${v}"${v === (view.viewedVersion || piece.version) ? " selected" : ""}>Versión ${v}${v === piece.version ? " (la última)" : ""}</option>`).join("")}</select>` : `<span>Versión ${piece.version}</span>`}
          <span>· ${slides.length} placa${slides.length === 1 ? "" : "s"}</span></div>
        <div id="banner"></div>
        <div class="ek-tira" role="tablist">${slides.map((x, i) => {
          const pendingCount = !isOldVersion && commentsOf(piece, i + 1).some(c => !c.resuelto);
          return `<button type="button" class="ek-mini${i + 1 === view.selectedSlide ? " on" : ""}" data-n="${i + 1}" aria-label="Placa ${i + 1}" style="aspect-ratio:${aspectRatio}">${mediaHtml(x)}<em>${i + 1}</em>${pendingCount ? "<u></u>" : ""}</button>`;
        }).join("")}</div>
        <div class="ek-zona">
          <div class="ek-lienzo">
            <div id="barra" ${isOldVersion ? "hidden" : ""}></div>
            <div class="ek-caja" id="caja">${slide ? mediaHtml(slide).replace(' loading="lazy"', "").replace(" muted", isOldVersion ? " muted" : " muted controls") : ""}</div>
            <p class="est-mute" style="font-size:13px;margin:0;text-align:center">Placa ${view.selectedSlide} de ${slides.length}${slide && slide.a_mano ? ` · en Instagram le sumás: ${escapeHtml(slide.a_mano)}` : ""}</p>
          </div>
          <div class="ek-lado">
            ${isOldVersion ? `<div class="est-card"><h3>Estás viendo la versión ${view.viewedVersion}</h3><p class="est-p est-mute">Si te gustaba más esta, volvé a ella: queda como una versión nueva para revisar.</p>
                <button type="button" class="est-btn est-btn-ink" id="volverA">Volver a la versión ${view.viewedVersion}</button></div>`
              : `<div class="est-card"><h3>Placa ${view.selectedSlide}</h3><p class="est-mute" style="font-size:13px;margin:0">Marcá encima lo que cambiarías y escribilo acá. Claude lo lee cuando toques «Hacer de nuevo».</p>
                <div class="ek-escribir"><textarea id="com" placeholder="¿Qué cambiarías en esta placa?"></textarea>
                  <div><button type="button" class="est-btn" id="dictar">${MIC_ICON.replace("<svg ", '<svg width="15" height="15" ')}Dictar</button><button type="button" class="est-btn est-btn-ink" id="guardar" style="margin-left:auto">Guardar comentario</button></div></div>
                <div class="ek-coms" id="coms"></div></div>`}
            ${piece.copy ? `<div class="est-card" style="margin-top:12px"><h3>Texto de la publicación</h3><p class="ek-copy">${escapeHtml(piece.copy)}</p><button type="button" class="est-btn est-btn-chico" id="copyBtn">Copiar el texto</button></div>` : ""}
          </div>
        </div>
        <div class="ek-pie" id="pie"></div>`;
      el.querySelectorAll(".ek-mini").forEach(b => b.onclick = () => { if (hasUnsavedComment()) return; view.selectedSlide = +b.dataset.n; render(); });
      if ($("#vers")) $("#vers").onchange = e => { const v = +e.target.value; view.viewedVersion = v === piece.version ? null : v; view.selectedSlide = 1; render(); };
      if ($("#volverA")) $("#volverA").onclick = async () => {
        try { view.piece = (await api(`/api/est/pieza/${pieceId}/volver`, { method: "POST", body: { version: view.viewedVersion } })).pieza; view.signature = signatureOf(view.piece); view.viewedVersion = null; view.selectedSlide = 1; render(); toast("Listo: volviste a esa versión."); }
        catch (e) { toast(e.message, 5000, "est-toast-err"); }
      };
      if ($("#copyBtn")) $("#copyBtn").onclick = () => { copyText(piece.copy); toast("Texto copiado."); };
      // the marks over the slide (the same tools as in Felia's videos)
      if (view.toolbar) { view.toolbar.destroy(); view.toolbar = null; } if (view.marks) { view.marks.destroy(); view.marks = null; }
      if (!isOldVersion && slide && window.StudioMarks) {
        view.marks = StudioMarks.createMarksLayer($("#caja"), {});
        view.toolbar = StudioMarks.createToolbar($("#barra"), view.marks);
        view.marks.paintOthers(commentsOf(piece, view.selectedSlide).filter(c => !c.resuelto).map(c => ({ draw: c.draw, color: c.color })));
      }
      if (!isOldVersion) {
        renderComments();
        $("#guardar").onclick = saveComment;
        $("#dictar").onclick = () => dictate($("#com"), () => { $("#dictar").lastChild.textContent = activeRecognition ? "Terminar" : "Dictar"; }, () => { $("#dictar").lastChild.textContent = "Dictar"; });
      }
      renderBanner(); renderFooter();
    }
    function hasUnsavedComment() {
      if ((view.marks && view.marks.draw().length) || ($("#com") && $("#com").value.trim())) { toast("Guardá el comentario de esta placa antes de pasar a otra (o borralo).", 4000); return true; }
      return false;
    }
    function renderComments() {
      const piece = view.piece, slideComments = commentsOf(piece, view.selectedSlide).sort((a, b) => (a.resuelto ? 1 : 0) - (b.resuelto ? 1 : 0));
      $("#coms").innerHTML = slideComments.length ? slideComments.map(c => `<div class="ek-com${c.resuelto ? " res" : ""}"><header><i style="background:${escapeHtml(c.color || "#22C55E")}"></i>${escapeHtml(c.name || "")}${c.resuelto ? " · lo arregló Claude" : ""}${(c.draw || []).length ? ` · ${c.draw.length} marca${c.draw.length === 1 ? "" : "s"}` : ""}
          ${c.resuelto ? "" : `<button type="button" class="est-link est-rojo" data-borrar="${escapeHtml(c.id)}" style="min-height:0;font-size:12px">Borrar</button>`}</header>${escapeHtml(c.text || "(solo marcas)")}</div>`).join("")
        : `<p class="est-mute" style="font-size:13px;margin:0">Sin comentarios en esta placa.</p>`;
      $("#coms").querySelectorAll("[data-borrar]").forEach(b => b.onclick = async () => {
        try { view.piece = (await api(`/api/est/pieza/${pieceId}/comentario?cid=${encodeURIComponent(b.dataset.borrar)}`, { method: "DELETE" })).pieza; view.signature = signatureOf(view.piece); render(); }
        catch (e) { toast(e.message, 5000, "est-toast-err"); }
      });
    }
    async function saveComment() {
      const text = $("#com").value.trim(), draw = view.marks ? view.marks.draw() : [];
      if (!text && !draw.length) { $("#com").focus(); return toast("Escribí qué cambiarías o marcá la placa."); }
      if (activeRecognition) activeRecognition.stop();
      try {
        const r = await api(`/api/est/pieza/${pieceId}/comentario`, { method: "POST", body: { placa: view.selectedSlide, text, draw, name: ownerName() } });
        view.piece = r.pieza; view.signature = signatureOf(view.piece); $("#com").value = ""; if (view.marks) view.marks.clear(); render(); toast("Comentario guardado.");
      } catch (e) { toast(e.message, 5000, "est-toast-err"); }
    }
    function redoRequest() { return `Hacé de nuevo la pieza ${pieceId} del Estudio ("${view.piece.titulo || "sin título"}") con mis comentarios.`; }
    function renderBanner() {
      const piece = view.piece, b = $("#banner"); if (!b) return;
      b.innerHTML = piece.trabajando ? `<div class="est-trabaja" style="margin-top:14px"><span><b>Claude está trabajando.</b> ${escapeHtml(piece.trabajando.que || "")}</span></div>` : "";
    }
    function renderFooter() {
      const piece = view.piece, footer = $("#pie"); if (!footer) return;
      const pendingCount = (piece.comentarios || []).filter(c => c.version === piece.version && !c.resuelto).length;
      if (piece.estado === "hacer_de_nuevo") {
        footer.innerHTML = `<p>Le pediste a Claude que la haga de nuevo. Si está mirando Felia, arranca solo. Si no, pegale el pedido en el chat.</p>
          <button type="button" class="est-btn" id="aRevisar">Volver a Revisar</button><button type="button" class="est-btn est-btn-pri" id="copiarP">Copiar el pedido</button>`;
        $("#copiarP").onclick = () => { copyText(redoRequest()); toast("Copiado: pegalo en el chat de Claude."); };
      } else if (piece.estado === "aprobado") {
        footer.innerHTML = `<p>Aprobada. Descargá las placas y publicalas desde Instagram. También están en tu carpeta 3 Editados › Estudio.</p>
          <button type="button" class="est-btn" id="aRevisar">Volver a Revisar</button><button type="button" class="est-btn est-btn-pri" id="bajar">Descargar todo</button>`;
        $("#bajar").onclick = downloadAll;
      } else {
        footer.innerHTML = `<p>${pendingCount ? `${pendingCount} comentario${pendingCount === 1 ? "" : "s"} para Claude.` : "Marcá y comentá lo que cambiarías, o aprobala si ya está."}</p>
          <button type="button" class="est-btn" id="rehacer">Hacer de nuevo</button><button type="button" class="est-btn est-btn-pri" id="aprobar">Aprobar</button>`;
        $("#rehacer").onclick = async () => {
          if (hasUnsavedComment()) return;
          if (!pendingCount) return toast("Dejá al menos un comentario, así Claude sabe qué cambiar.", 4000);
          await setStatus("hacer_de_nuevo"); copyText(redoRequest());
          toast("Listo. Si Claude está mirando Felia, arranca solo. Si no, pegale el pedido (ya está copiado).", 7000);
        };
        $("#aprobar").onclick = async () => { if (hasUnsavedComment()) return; await setStatus("aprobado"); toast("Aprobada. Ya la podés descargar."); };
      }
      if ($("#aRevisar")) $("#aRevisar").onclick = () => setStatus("revisar");
      document.body.style.setProperty("--est-pie", footer.offsetHeight + "px");
    }
    async function setStatus(e) {
      try { view.piece = (await api("/api/est/pieza/" + pieceId, { method: "PATCH", body: { estado: e } })).pieza; view.signature = signatureOf(view.piece); render(); }
      catch (x) { toast(x.message, 5000, "est-toast-err"); }
    }
    async function downloadAll() {
      const piece = view.piece, slides = piece.placas || [], base = (piece.titulo || "pieza").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "pieza";
      toast(`Descargando ${slides.length} placa${slides.length === 1 ? "" : "s"}…`, 0);
      try {
        for (const [i, slide] of slides.entries()) {
          if (!slide.archivo) continue;
          const r = await fetch(rawUrl(slide.archivo)); if (!r.ok) throw new Error("No pude bajar la placa " + (i + 1));
          const u = URL.createObjectURL(await r.blob()), a = document.createElement("a");
          a.href = u; a.download = `${base}-${String(i + 1).padStart(2, "0")}.${slide.mime === "video/mp4" ? "mp4" : "jpg"}`; document.body.appendChild(a); a.click(); a.remove();
          setTimeout(() => URL.revokeObjectURL(u), 4000);
          await new Promise(resolve => setTimeout(resolve, 450));
        }
        toast("Listo: están en tu carpeta de descargas. Si el navegador pregunta, permití descargar varios archivos.", 6000);
      } catch (e) { toast(e.message, 6000, "est-toast-err"); }
    }
    load(true);
    view.timer = setInterval(() => { if (document.visibilityState === "visible") load(false); }, 5000);
    view.unmount = () => { view.alive = false; clearInterval(view.timer); if (view.toolbar) view.toolbar.destroy(); if (view.marks) view.marks.destroy(); document.body.style.removeProperty("--est-pie"); };
    return view;
  }

  setMode(MODE);
  mountView();
})();
