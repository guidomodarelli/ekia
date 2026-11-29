// est-marcas.js · marking on a still slide (the same as Felia's Biblioteca, without the video part) and the voice button.
//
//   StudioMarks.createMarksLayer(box, { draw = [], color = "#EF4444", onChange })  → SVG layer over the slide image
//     .draw()                 copy of the own marks (worker cleanDraw format: 0–1 coordinates)
//     .setDraw(draw)          replaces the own marks (for example, when moving to another slide)
//     .paintOthers([{ draw, color }])   saved comments, only to look at (under the own marks)
//     .setActiveTool(tool|null)         "rect" | "ellipse" | "arrow" | "pen" | "text" | null · .tool (the active one)
//     .color(c?)              changes or returns the color (#EF4444 red · #22C55E green; remembered in felia_draw_color as on the video page)
//     .undo() .clear() .repaint() .destroy()
//     onChange(draw, marks)   called every time the own marks change
//   The box must have exactly the image's shape (for example a <div> with the <img> inside at 100 % width):
//   that way the 0–1 coordinates are the image's. If the box is «static», it becomes «relative».
//
//   StudioMarks.createToolbar(container, marks) → the bar «Rectángulo · Círculo · Flecha · Lápiz · Texto · ● rojo ● verde · Deshacer»
//     shortcuts R E A P T, Esc (drops the tool), ⌘Z / Ctrl+Z (undo). Returns { el, use(marks), destroy() }.
//     With a text field focused or a dialog open, the shortcuts do nothing.
//
//   StudioVoice.createVoiceButton(container, { onText(text), onStateChange(state), showLast = true }) → the big «Hablale a Claude» button
//     tap = starts listening (time and level) · tap again = finishes → POST /api/dictate with the audio → onText(text)
//     states: "listo" | "escuchando" | "pasando" | "error". Without a microphone a field to type shows up (the only fallback). Up to 60 s.
//     Returns { el, state(), stop(), cancel(), setEnabled(enabled, reason, onDisabledClick), destroy() }.
//     setEnabled(false, "Prendé el Estudio para hablarle a Claude", () => …) leaves it still with that text.
(function () {
  "use strict";
  const NS = "http://www.w3.org/2000/svg";
  const COLORS = [["#EF4444", "Rojo: algo para cambiar"], ["#22C55E", "Verde: así queda"]];
  const LS = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} },
  };
  const savedColor = () => { const c = LS.get("felia_draw_color"); return COLORS.some(x => x[0] === c) ? c : "#EF4444"; };
  const isValidColor = c => /^#[0-9a-fA-F]{6}$/.test(c || "");
  const roundCoordinate = v => +Math.max(0, Math.min(1, v)).toFixed(4);
  const MAX_MARKS = 200, MAX_POINTS = 1500;
  const notify = t => { if (window.StudioKit && StudioKit.toast) StudioKit.toast(t); };

  // clean copy of a drawing (the same shape the worker's cleanDraw accepts)
  // defaultColor: the color of the marks that come without a valid color (null = leave them without color: the paintOthers ones use the comment's)
  function cleanDraw(d, defaultColor = "#EF4444") {
    if (!Array.isArray(d)) return [];
    return d.slice(0, MAX_MARKS).map(s => {
      if (!s || !["pen", "rect", "ellipse", "arrow", "text"].includes(s.tool)) return null;
      const color = isValidColor(s.color) ? s.color : defaultColor;
      if (s.tool === "pen") { const points = (s.pts || []).slice(0, MAX_POINTS).filter(p => Array.isArray(p) && isFinite(p[0]) && isFinite(p[1])).map(p => [roundCoordinate(p[0]), roundCoordinate(p[1])]); return points.length ? { tool: "pen", color, pts: points } : null; }
      const o = { tool: s.tool, color, x1: roundCoordinate(+s.x1 || 0), y1: roundCoordinate(+s.y1 || 0), x2: roundCoordinate(+s.x2 || 0), y2: roundCoordinate(+s.y2 || 0) };
      if (s.tool === "text") { o.text = String(s.text || "").slice(0, 200); if (!o.text.trim()) return null; }
      return o;
    }).filter(Boolean);
  }

  // draws a mark (the same as the video page: same stroke width and same arrowheads)
  function drawShape(s, w, h) {
    const g = document.createElementNS(NS, "g"), strokeWidth = Math.max(2.5, w * 0.004), strokeColor = s.color || "#EF4444";
    const add = (tag, attributes) => { const e = document.createElementNS(NS, tag); for (const k in attributes) e.setAttribute(k, attributes[k]); g.appendChild(e); return e; };
    const toPixels = (px, py) => [px * w, py * h];
    if (s.tool === "pen" && s.pts && s.pts.length) add("polyline", { points: s.pts.map(p => toPixels(p[0], p[1]).join(",")).join(" "), fill: "none", stroke: strokeColor, "stroke-width": strokeWidth, "stroke-linecap": "round", "stroke-linejoin": "round" });
    if (s.tool === "rect") { const [a, b] = toPixels(Math.min(s.x1, s.x2), Math.min(s.y1, s.y2)), [c, d] = toPixels(Math.max(s.x1, s.x2), Math.max(s.y1, s.y2)); add("rect", { x: a, y: b, width: c - a, height: d - b, fill: "none", stroke: strokeColor, "stroke-width": strokeWidth, rx: 3 }); }
    if (s.tool === "ellipse") { const [a, b] = toPixels(s.x1, s.y1), [c, d] = toPixels(s.x2, s.y2); add("ellipse", { cx: (a + c) / 2, cy: (b + d) / 2, rx: Math.abs(c - a) / 2, ry: Math.abs(d - b) / 2, fill: "none", stroke: strokeColor, "stroke-width": strokeWidth }); }
    if (s.tool === "arrow") {
      const [a, b] = toPixels(s.x1, s.y1), [c, d] = toPixels(s.x2, s.y2), analyser = Math.atan2(d - b, c - a), arrowHeadLength = Math.max(14, w * 0.022);
      add("line", { x1: a, y1: b, x2: c, y2: d, stroke: strokeColor, "stroke-width": strokeWidth, "stroke-linecap": "round" });
      add("polygon", { points: `${c},${d} ${c - arrowHeadLength * Math.cos(analyser - 0.45)},${d - arrowHeadLength * Math.sin(analyser - 0.45)} ${c - arrowHeadLength * Math.cos(analyser + 0.45)},${d - arrowHeadLength * Math.sin(analyser + 0.45)}`, fill: strokeColor });
    }
    if (s.tool === "text") { const [a, b] = toPixels(s.x1, s.y1), fontSize = Math.max(14, h * 0.045); const t = add("text", { x: a, y: b, fill: strokeColor, "font-size": fontSize, "font-weight": "700", "font-family": "'Bricolage Grotesque',sans-serif", stroke: "#000", "stroke-width": fontSize * 0.08, "paint-order": "stroke" }); t.textContent = s.text || ""; }
    return g;
  }
  // crosshair cursor in the chosen color (the one on the video page)
  const crosshairCursor = c => { const e = encodeURIComponent(c); return `url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='26' height='26'><g stroke-linecap='round'><path d='M13 3v7M13 16v7M3 13h7M16 13h7' stroke='white' stroke-width='4'/><path d='M13 3v7M13 16v7M3 13h7M16 13h7' stroke='${e}' stroke-width='2'/></g></svg>") 13 13, crosshair`; };

  // ---------------------------------------------------------------- the marks layer
  function createMarksLayer(box, o = {}) {
    if (!box) throw new Error("StudioMarks.createMarksLayer: falta la caja");
    if (getComputedStyle(box).position === "static") box.style.position = "relative";
    const svg = document.createElementNS(NS, "svg"); svg.setAttribute("class", "em-ink"); box.appendChild(svg);
    const layerState = { draw: cleanDraw(o.draw), others: [], tool: null, cur: null, color: isValidColor(o.color) ? o.color : savedColor(), w: 0, h: 0, textField: null, alive: true };
    const listeners = new Set();   // the toolbar listens to tool and color
    const notifyListeners = () => listeners.forEach(f => { try { f(api); } catch (e) { console.error(e); } });
    const emitChange = () => { try { o.onChange && o.onChange(api.draw(), api); } catch (e) { console.error(e); } notifyListeners(); };

    function measure() { const r = box.getBoundingClientRect(); layerState.w = r.width; layerState.h = r.height; svg.setAttribute("viewBox", `0 0 ${layerState.w || 1} ${layerState.h || 1}`); repaint(); }
    const resizeObserver = new ResizeObserver(measure); resizeObserver.observe(box);
    function repaint() {
      if (!layerState.w || !layerState.h) return; svg.replaceChildren();
      layerState.others.forEach(c => (c.draw || []).forEach(s => svg.appendChild(drawShape({ ...s, color: s.color || c.color || "#EF4444" }, layerState.w, layerState.h))));
      layerState.draw.forEach(s => svg.appendChild(drawShape(s, layerState.w, layerState.h)));
    }
    const relativePoint = e => { const r = svg.getBoundingClientRect(); return [roundCoordinate((e.clientX - r.left) / (r.width || 1)), roundCoordinate((e.clientY - r.top) / (r.height || 1))]; };

    svg.addEventListener("pointerdown", e => {
      if (!layerState.tool || e.button > 0) return;
      e.preventDefault(); closeTextField(true);
      if (layerState.draw.length >= MAX_MARKS) return notify("Llegaste al máximo de marcas: deshacé alguna.");
      const [x, y] = relativePoint(e), color = layerState.color;
      if (layerState.tool === "text") return openTextField(x, y, color);
      layerState.cur = layerState.tool === "pen" ? { tool: "pen", color, pts: [[x, y]] } : { tool: layerState.tool, color, x1: x, y1: y, x2: x, y2: y };
      layerState.draw.push(layerState.cur); try { svg.setPointerCapture(e.pointerId); } catch (captureError) {}
      repaint();
    });
    svg.addEventListener("pointermove", e => {
      if (!layerState.cur) return; const [x, y] = relativePoint(e);
      if (layerState.cur.tool === "pen") { if (layerState.cur.pts.length < MAX_POINTS) layerState.cur.pts.push([x, y]); } else { layerState.cur.x2 = x; layerState.cur.y2 = y; }
      repaint();
    });
    const release = () => {
      if (!layerState.cur) return; const c = layerState.cur; layerState.cur = null;
      const tooSmall = c.tool === "pen" ? c.pts.length < 2 : Math.abs(c.x2 - c.x1) < 0.01 && Math.abs(c.y2 - c.y1) < 0.01;
      if (tooSmall) layerState.draw.pop();   // a tap without dragging leaves nothing (as on the video page)
      repaint(); if (!tooSmall) emitChange();
    };
    svg.addEventListener("pointerup", release);
    svg.addEventListener("pointercancel", release);

    // the small floating field for the Text tool (no prompt())
    function openTextField(x, y, color) {
      const input = document.createElement("input");
      input.className = "em-campo"; input.maxLength = 200; input.placeholder = "Escribí y Enter"; input.autocomplete = "off";
      input.setAttribute("data-lpignore", "true"); input.setAttribute("data-1p-ignore", "");
      Object.assign(input.style, { left: Math.min(x, 0.98) * 100 + "%", top: y * 100 + "%", color, borderColor: color });
      box.appendChild(input); layerState.textField = { input, x, y, color };
      input.addEventListener("keydown", e => {
        e.stopPropagation();   // letters are not shortcuts while typing
        if (e.key === "Enter") { e.preventDefault(); closeTextField(true); }
        else if (e.key === "Escape") { e.preventDefault(); closeTextField(false); }
      });
      input.addEventListener("blur", () => setTimeout(() => closeTextField(true), 0));
      setTimeout(() => input.focus(), 0);
    }
    function closeTextField(save) {
      const c = layerState.textField; if (!c) return; layerState.textField = null;
      const t = c.input.value.trim().slice(0, 200); c.input.remove();
      if (save && t) { layerState.draw.push({ tool: "text", color: c.color, x1: c.x, y1: c.y, x2: c.x, y2: c.y, text: t }); repaint(); emitChange(); }
    }
    function setTool(t) {
      t = ["rect", "ellipse", "arrow", "pen", "text"].includes(t) ? t : null;
      if (!t) closeTextField(true);
      layerState.tool = t; svg.classList.toggle("on", !!t); svg.style.cursor = t ? crosshairCursor(layerState.color) : ""; notifyListeners();
    }

    const api = {
      draw: () => JSON.parse(JSON.stringify(layerState.draw)),
      setDraw(d) { closeTextField(false); layerState.draw = cleanDraw(d); repaint(); notifyListeners(); },
      paintOthers(commentList) { layerState.others = (Array.isArray(commentList) ? commentList : []).map(c => ({ draw: cleanDraw(c && c.draw, null), color: c && isValidColor(c.color) ? c.color : null })); repaint(); },
      setActiveTool(t) { setTool(t); return layerState.tool; },
      get tool() { return layerState.tool; },
      get hasMarks() { return layerState.draw.length > 0; },
      color(c) {
        if (c === undefined) return layerState.color;
        if (!isValidColor(c)) return layerState.color;
        layerState.color = c; LS.set("felia_draw_color", c); svg.style.cursor = layerState.tool ? crosshairCursor(c) : ""; notifyListeners(); return c;
      },
      undo() { if (layerState.textField) return closeTextField(false); if (!layerState.draw.length) return false; layerState.draw.pop(); repaint(); emitChange(); return true; },
      clear() { closeTextField(false); if (!layerState.draw.length) return; layerState.draw = []; repaint(); emitChange(); },
      repaint: measure,
      destroy() { layerState.alive = false; resizeObserver.disconnect(); closeTextField(false); svg.remove(); listeners.clear(); },
      _listen(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    };
    measure();
    return api;
  }

  // ---------------------------------------------------------------- the toolbar (like the Biblioteca one and z5 A)
  const svgIcon = a => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${a}</svg>`;
  const TOOLS = [
    ["rect", "Rectángulo", "R", svgIcon('<rect x="4" y="6" width="16" height="12" rx="1.5"/>')],
    ["ellipse", "Círculo", "E", svgIcon('<ellipse cx="12" cy="12" rx="8.5" ry="6.5"/>')],
    ["arrow", "Flecha", "A", svgIcon('<path d="M5 19 19 5M9 5h10v10"/>')],
    ["pen", "Lápiz", "P", svgIcon('<path d="M4 20h4L19 9l-4-4L4 16z"/>')],
    ["text", "Texto", "T", svgIcon('<path d="M5 6h14M12 6v13"/>')],
  ];
  const SHORTCUTS = { r: "rect", e: "ellipse", a: "arrow", p: "pen", t: "text" };
  const TOOLBARS = [];   // only the last toolbar created (the visible one) handles the shortcuts
  document.addEventListener("keydown", e => {
    const b = TOOLBARS[TOOLBARS.length - 1]; if (!b || !b.marks || !b.el.isConnected) return;
    const activeElement = document.activeElement;
    if (activeElement && (/^(INPUT|TEXTAREA|SELECT)$/.test(activeElement.tagName) || activeElement.isContentEditable)) return;
    if (document.querySelector(".est-modal, [aria-modal='true']")) return;   // with a dialog or the calendar open, nothing
    const k = e.key, lowerKey = (k || "").toLowerCase(), activeMarks = b.marks;
    if (k === "Escape") { if (activeMarks.tool) { e.preventDefault(); e.stopPropagation(); activeMarks.setActiveTool(null); } return; }
    if ((e.metaKey || e.ctrlKey) && !e.shiftKey && lowerKey === "z") { e.preventDefault(); activeMarks.undo(); return; }
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (SHORTCUTS[lowerKey]) { e.preventDefault(); activeMarks.setActiveTool(activeMarks.tool === SHORTCUTS[lowerKey] ? null : SHORTCUTS[lowerKey]); }
  });
  function createToolbar(container, marks) {
    const el = document.createElement("div");
    el.className = "em-barra"; el.setAttribute("role", "toolbar"); el.setAttribute("aria-label", "Herramientas para marcar");
    el.innerHTML = `<span class="em-grupo">${TOOLS.map(([t, n, k, ic]) => `<button type="button" class="em-tool" data-t="${t}" title="${n} (${k})" aria-pressed="false">${ic}<span class="em-t">${n}</span></button>`).join("")}</span>
      <span class="em-sep"></span>
      <span class="em-grupo">${COLORS.map(([c, n]) => `<button type="button" class="em-sw" data-c="${c}" style="--c:${c}" title="${n}" aria-label="${n}"></button>`).join("")}</span>
      <span class="em-sep"></span>
      <button type="button" class="em-tool" data-deshacer title="Deshacer (⌘Z)">${svgIcon('<path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>')}<span class="em-t">Deshacer</span></button>`;
    container.appendChild(el);
    const toolbar = { el, marks: null, unsubscribe: null };
    // in narrow columns only the icons stay (the name is still in the tooltip)
    const resizeObserver = new ResizeObserver(() => el.classList.toggle("em-compacta", (container.clientWidth || 9999) < 600)); resizeObserver.observe(container);
    const paintToolbar = () => {
      const activeMarks = toolbar.marks;
      el.querySelectorAll("[data-t]").forEach(b => { const on = !!activeMarks && activeMarks.tool === b.dataset.t; b.classList.toggle("is-on", on); b.setAttribute("aria-pressed", on ? "true" : "false"); });
      el.querySelectorAll("[data-c]").forEach(b => b.classList.toggle("is-on", !!activeMarks && activeMarks.color() === b.dataset.c));
      const d = el.querySelector("[data-deshacer]"); d.disabled = !activeMarks || !activeMarks.hasMarks;
      el.classList.toggle("em-sin", !activeMarks);
    };
    el.addEventListener("click", e => {
      const activeMarks = toolbar.marks; if (!activeMarks) return;
      const t = e.target.closest("[data-t]"), c = e.target.closest("[data-c]"), u = e.target.closest("[data-deshacer]");
      if (t) activeMarks.setActiveTool(activeMarks.tool === t.dataset.t ? null : t.dataset.t);
      else if (c) activeMarks.color(c.dataset.c);
      else if (u) activeMarks.undo();
    });
    toolbar.use = m => { if (toolbar.unsubscribe) toolbar.unsubscribe(); toolbar.marks = m || null; toolbar.unsubscribe = m ? m._listen(paintToolbar) : null; paintToolbar(); return toolbar; };
    toolbar.destroy = () => { if (toolbar.unsubscribe) toolbar.unsubscribe(); resizeObserver.disconnect(); toolbar.marks = null; el.remove(); const i = TOOLBARS.indexOf(toolbar); if (i >= 0) TOOLBARS.splice(i, 1); };
    TOOLBARS.push(toolbar); toolbar.use(marks);
    return toolbar;
  }
  window.StudioMarks = { createMarksLayer, createToolbar, cleanDraw, drawShape };

  // ---------------------------------------------------------------- the voice button
  // Records with MediaRecorder (audio/webm;codecs=opus when possible; otherwise audio/mp4, like Lite) and sends the raw audio to /api/dictate,
  // like lite.html and the video page (no session header, the body is the Blob) → { text }.
  const MIC = svgIcon('<path d="M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3Z"/><path d="M19 10.5v1.5a7 7 0 0 1-14 0v-1.5"/><path d="M12 19v2.5"/>');
  const STOP_ICON = '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6.5" y="6.5" width="11" height="11" rx="2.5"/></svg>';
  const MAX_SECONDS = 60;
  // what dictation usually gets wrong (contract §5.3)
  const fixTranscript = t => String(t || "")
    .replace(/\b(cloud|claud|clod|clot|cloude|claudio)\b/gi, "Claude")
    .replace(/\b(felia|dum|dumm)\b/gi, "Felia")
    .replace(/\s+/g, " ").trim();
  const formatMinutesSeconds = s => Math.floor(s / 60) + ":" + String(Math.floor(s % 60)).padStart(2, "0");
  function createVoiceButton(container, o = {}) {
    const el = document.createElement("div"); el.className = "ev";
    el.innerHTML = `<button type="button" class="ev-boton" data-estado="listo">
        <span class="ev-ic">${MIC}</span>
        <span class="ev-txt"><b>Hablale a Claude</b><small>Tocá y decí qué cambiar</small></span>
        <span class="ev-nivel" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span></button>
      <p class="ev-msg" hidden></p>
      <form class="ev-plan" hidden><textarea rows="2" maxlength="2000" placeholder="Escribile a Claude qué cambiar…"></textarea><button type="submit" class="est-btn est-btn-ink">Mandar</button></form>
      <p class="ev-ultimo" hidden></p>`;
    container.appendChild(el);
    const btn = el.querySelector(".ev-boton"), textBox = el.querySelector(".ev-txt"), msg = el.querySelector(".ev-msg"), fallbackForm = el.querySelector(".ev-plan"), lastText = el.querySelector(".ev-ultimo");
    const levelBars = [...el.querySelectorAll(".ev-nivel i")];
    const voiceState = { state: "listo", stream: null, mr: null, chunks: [], t0: 0, timer: null, ac: null, raf: 0, cancelled: false, enabled: true, reason: "", onDisabledClick: null };
    const setButtonState = (state, title, subtitle) => {
      voiceState.state = state; btn.dataset.estado = state;
      textBox.innerHTML = `<b>${escapeHtml(title)}</b>${subtitle ? `<small>${escapeHtml(subtitle)}</small>` : ""}`;
      el.querySelector(".ev-ic").innerHTML = state === "escuchando" ? STOP_ICON : MIC;
      try { o.onStateChange && o.onStateChange(state); } catch (e) { console.error(e); }
    };
    const showMessage = (t, isError) => { msg.textContent = t || ""; msg.hidden = !t; msg.classList.toggle("ev-err", !!isError); };
    const showReady = () => voiceState.enabled ? setButtonState("listo", "Hablale a Claude", "Tocá y decí qué cambiar") : setButtonState("listo", voiceState.reason || "Ahora no se puede", "");
    const showFallback = reason => { showMessage(reason, true); fallbackForm.hidden = false; setButtonState("error", "No hay micrófono", "Escribile abajo"); };
    const deliverText = t => {
      t = fixTranscript(t); if (!t) return;
      if (o.showLast !== false) { lastText.textContent = "«" + t + "»"; lastText.hidden = false; }
      try { o.onText && o.onText(t); } catch (e) { console.error(e); }
    };
    function cleanupAudio() {
      clearInterval(voiceState.timer); cancelAnimationFrame(voiceState.raf);
      if (voiceState.stream) voiceState.stream.getTracks().forEach(t => t.stop()); voiceState.stream = null;
      if (voiceState.ac) { try { voiceState.ac.close(); } catch (e) {} voiceState.ac = null; }
      levelBars.forEach(b => b.style.transform = "");
    }
    async function startListening() {
      if (voiceState.starting) return; voiceState.starting = true; voiceState.stopRequested = false;
      try { await startListeningNow(); } finally { voiceState.starting = false; }
      if (voiceState.stopRequested && voiceState.state === "escuchando") stopRecording();   // it was tapped again while starting
    }
    async function startListeningNow() {
      showMessage("");
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.MediaRecorder) return showFallback("Este navegador no deja usar el micrófono acá.");
      try { voiceState.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
      catch (e) {
        voiceState.stream = null;
        return showFallback(e && e.name === "NotFoundError" ? "No encontramos un micrófono en esta compu."
          : window.matchMedia && matchMedia("(max-width:640px)").matches ? "Permití el micrófono (candado → Micrófono)."   // short on the phone
          : "Permití el micrófono para hablarle a Claude (candado al lado de la dirección → Micrófono → Permitir).");
      }
      const mimeType = ["audio/webm;codecs=opus", "audio/mp4", "audio/webm"].find(x => MediaRecorder.isTypeSupported(x)) || "";
      try { voiceState.mr = new MediaRecorder(voiceState.stream, mimeType ? { mimeType } : undefined); }
      catch (e) { cleanupAudio(); return showFallback("Este navegador no puede grabar audio."); }
      voiceState.chunks = []; voiceState.cancelled = false;
      voiceState.mr.ondataavailable = e => { if (e.data && e.data.size) voiceState.chunks.push(e.data); };
      voiceState.mr.onstop = finishRecording;
      voiceState.mr.start(500); voiceState.t0 = Date.now();
      setButtonState("escuchando", "Te escucho… tocá para terminar", `0:00 · hasta ${formatMinutesSeconds(MAX_SECONDS)}`);
      voiceState.timer = setInterval(() => {
        const s = (Date.now() - voiceState.t0) / 1000;
        const subtitle = textBox.querySelector("small"); if (subtitle) subtitle.textContent = `${formatMinutesSeconds(s)} · hasta ${formatMinutesSeconds(MAX_SECONDS)}`;
        if (s >= MAX_SECONDS) stopRecording();
      }, 250);
      // the level: five small bars that move with the voice
      try {
        const AudioContextClass = window.AudioContext || window.webkitAudioContext; voiceState.ac = new AudioContextClass();
        const analyser = voiceState.ac.createAnalyser(); analyser.fftSize = 512; voiceState.ac.createMediaStreamSource(voiceState.stream).connect(analyser);
        const buf = new Uint8Array(analyser.fftSize), barWeights = [0.55, 0.85, 1, 0.8, 0.6];
        const animateLevel = () => {
          analyser.getByteTimeDomainData(buf); let s = 0; for (let i = 0; i < buf.length; i++) { const v = (buf[i] - 128) / 128; s += v * v; }
          const level = Math.min(1, Math.sqrt(s / buf.length) * 4.5);
          levelBars.forEach((b, i) => { b.style.transform = `scaleY(${(0.18 + 0.82 * level * barWeights[i]).toFixed(3)})`; });
          voiceState.raf = requestAnimationFrame(animateLevel);
        };
        animateLevel();
      } catch (e) {}
    }
    function stopRecording() { if (voiceState.mr && voiceState.mr.state !== "inactive") { try { voiceState.mr.stop(); } catch (e) { finishRecording(); } } }
    async function finishRecording() {
      const mimeType = (voiceState.mr && voiceState.mr.mimeType) || "audio/webm", durationSeconds = (Date.now() - voiceState.t0) / 1000;
      cleanupAudio(); voiceState.mr = null;
      if (voiceState.cancelled) return showReady();
      const audio = new Blob(voiceState.chunks, { type: mimeType }); voiceState.chunks = [];
      if (durationSeconds < 0.6 || audio.size < 500) { showMessage("No se escuchó nada: tocá y hablá un poco más.", true); return showReady(); }
      if (audio.size > 3.9 * 1024 * 1024) { showMessage("El audio quedó muy largo: probá con menos de un minuto.", true); return showReady(); }
      setButtonState("pasando", "Pasando a texto…", "");
      try {
        const r = await fetch("/api/dictate", { method: "POST", body: audio });
        const d = await r.json().catch(() => ({}));
        if (!r.ok || d.error) throw new Error(d.error || "dictado");
        const t = fixTranscript(d.text);
        if (!t) { showMessage("No se entendió: probá de nuevo.", true); return showReady(); }
        showReady(); deliverText(t);
      } catch (e) {
        showMessage("No se pudo pasar a texto. Probá de nuevo.", true); setButtonState("error", "Hablale a Claude", "Tocá para probar de nuevo");
      }
    }
    btn.addEventListener("click", () => {
      if (!voiceState.enabled) { if (typeof voiceState.onDisabledClick === "function") voiceState.onDisabledClick(); else if (voiceState.reason && window.StudioKit && StudioKit.toast) StudioKit.toast(voiceState.reason, 3600); return; }
      if (voiceState.starting) { voiceState.stopRequested = true; return; }
      if (voiceState.state === "escuchando") return stopRecording();
      if (voiceState.state === "pasando") return;
      startListening();
    });
    fallbackForm.addEventListener("submit", e => {
      e.preventDefault(); const textArea = fallbackForm.querySelector("textarea"), t = textArea.value.trim(); if (!t) return textArea.focus();
      if (!voiceState.enabled) { if (voiceState.reason && window.StudioKit && StudioKit.toast) StudioKit.toast(voiceState.reason, 3600); return; }
      textArea.value = ""; showMessage(""); deliverText(t);   // the person already typed: the microphone notice is no longer needed
    });
    fallbackForm.querySelector("textarea").addEventListener("keydown", e => { e.stopPropagation(); if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); fallbackForm.requestSubmit(); } });   // Enter sends (like WhatsApp); Shift+Enter, a new line
    const api = {
      el,
      state: () => voiceState.state,
      stop: stopRecording,
      cancel() { voiceState.cancelled = true; stopRecording(); },
      setEnabled(enabled, reason, onDisabledClick) {
        voiceState.enabled = !!enabled; voiceState.reason = reason || ""; voiceState.onDisabledClick = onDisabledClick || null;
        el.classList.toggle("ev-off", !voiceState.enabled);
        if (!voiceState.enabled && voiceState.state === "escuchando") api.cancel();
        if (voiceState.state !== "escuchando" && voiceState.state !== "pasando") showReady();
        return api;
      },
      destroy() { voiceState.cancelled = true; stopRecording(); cleanupAudio(); el.remove(); },
    };
    return api;
  }
  window.StudioVoice = { createVoiceButton, fixTranscript };
})();
