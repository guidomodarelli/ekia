// DOOM · grabador. La pantalla y la cámara se funden en un solo video mientras grabás: la burbuja queda
// en la esquina y con el tamaño que elegís, y el video sale con la forma exacta de lo que grabaste.
const CAN_SCREEN = !!navigator.mediaDevices?.getDisplayMedia && !/Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
const CORNERS = ["bl", "br", "tr", "tl"];
let mode = CAN_SCREEN ? "both" : "cam", camSize = "normal", camCorner = "bl", facing = "user", R = null;   // R = grabación en curso
try { const p = JSON.parse(localStorage.getItem("doom_cam") || "{}"); if (["normal", "small"].includes(p.size)) camSize = p.size; if (CORNERS.includes(p.corner)) camCorner = p.corner; if (["both", "screen", "cam"].includes(p.mode) && CAN_SCREEN) mode = p.mode; } catch (e) {}
const saveCam = () => { try { localStorage.setItem("doom_cam", JSON.stringify({ size: camSize === "hidden" ? "normal" : camSize, corner: camCorner, mode })); } catch (e) {} };
const sleep = ms => new Promise(r => setTimeout(r, ms));
function report(msg) { try { fetch("/api/log", { method: "POST", body: JSON.stringify({ msg, ua: navigator.userAgent, w: screen.width, h: screen.height }) }); } catch (e) {} console.warn(msg); }

// ---------- mezcla en vivo: pantalla + burbuja de cámara → un solo video de tamaño fijo ----------
// Lee los cuadros con MediaStreamTrackProcessor y emite 30 cuadros por segundo desde un reloj en un Worker
// (sigue andando aunque la pestaña quede de fondo). El tamaño se fija al empezar a grabar: si la ventana
// grabada cambia de tamaño, se acomoda adentro sin romper el archivo.
class Compositor {
  constructor(screenTrack, camTrack) {
    this.sT = screenTrack || null; this.cT = camTrack || null; this.camOnly = !this.sT;
    this.W = 0; this.H = 0; this.locked = false; this.paused = false; this.dead = false; this.t0 = performance.now(); this.last = 0; this.cur = null; this.onTick = null; this.onSize = null;
    this.fast = !!(window.MediaStreamTrackProcessor && window.MediaStreamTrackGenerator && window.VideoFrame && window.OffscreenCanvas);
    if (this.fast) {
      this.frames = {}; this.readers = [];
      for (const [k, t] of [["s", this.sT], ["c", this.cT]]) if (t) this.read(k, t);
      this.gen = new MediaStreamTrackGenerator({ kind: "video" }); this.wr = this.gen.writable.getWriter(); this.track = this.gen;
    } else {   // Safari y otros: el mismo dibujo, pero en un <canvas> común
      this.els = {};
      for (const [k, t] of [["s", this.sT], ["c", this.cT]]) if (t) { const v = document.createElement("video"); v.muted = true; v.playsInline = true; v.srcObject = new MediaStream([t]); v.play().catch(() => {}); this.els[k] = v; }
      this.cv = document.createElement("canvas"); this.cv.width = this.cv.height = 2; this.cx = this.cv.getContext("2d", { alpha: false });
      this.track = this.cv.captureStream(30).getVideoTracks()[0];
    }
    this.tk = new Worker(URL.createObjectURL(new Blob(["setInterval(()=>postMessage(0),33)"], { type: "text/javascript" })));
    this.tk.onmessage = () => this.tick();
  }
  read(k, track) {
    const r = new MediaStreamTrackProcessor({ track }).readable.getReader(); this.readers.push(r);
    (async () => { for (;;) { const { value, done } = await r.read(); if (done) break; if (this.dead) { value.close(); break; } const old = this.frames[k]; this.frames[k] = value; if (old) old.close(); } })().catch(() => {});
  }
  src(k) {   // último cuadro de la pantalla (s) o de la cámara (c)
    if (this.fast) { const f = this.frames[k]; return f ? { img: f, w: f.displayWidth, h: f.displayHeight } : null; }
    const v = this.els[k]; return v && v.videoWidth ? { img: v, w: v.videoWidth, h: v.videoHeight } : null;
  }
  size() {   // pantalla: hasta 1920×1080; solo cámara: hasta 1280 de lado; siempre medidas pares
    const s = this.src(this.camOnly ? "c" : "s"); if (!s || !s.w || !s.h) return null;
    const k = this.camOnly ? Math.min(1, 1280 / Math.max(s.w, s.h)) : Math.min(1, 1920 / s.w, 1080 / s.h);
    return [Math.max(2, Math.round(s.w * k / 2) * 2), Math.max(2, Math.round(s.h * k / 2) * 2)];
  }
  setSize(w, h) {
    this.W = w; this.H = h; this.cur = null;
    if (this.fast) { this.cv = new OffscreenCanvas(w, h); this.cx = this.cv.getContext("2d", { alpha: false }); } else { this.cv.width = w; this.cv.height = h; }
    if (this.onSize) this.onSize(w, h);
  }
  tick() {
    if (this.dead || this.paused) return;
    if (!this.locked || !this.W) { const z = this.size(); if (!z) return; if (z[0] !== this.W || z[1] !== this.H) this.setSize(z[0], z[1]); }
    const now = performance.now(); this.draw(now);
    if (this.fast && this.wr.desiredSize > 0) { try { const f = new VideoFrame(this.cv, { timestamp: Math.round((now - this.t0) * 1000) }); this.wr.write(f).catch(() => { try { f.close(); } catch (e) {} }); } catch (e) {} }
    if (this.onTick) this.onTick();
  }
  draw(now) {
    const cx = this.cx, W = this.W, H = this.H, dt = this.last ? Math.min(120, now - this.last) : 0; this.last = now;
    if (this.camOnly) { const c = this.src("c"); if (c) { const k = Math.max(W / c.w, H / c.h), sw = W / k, sh = H / k; cx.drawImage(c.img, (c.w - sw) / 2, (c.h - sh) / 2, sw, sh, 0, 0, W, H); } return; }
    const s = this.src("s"); if (!s) return;
    const k = Math.min(W / s.w, H / s.h), dw = s.w * k, dh = s.h * k;
    if (dw < W - 0.5 || dh < H - 0.5) { cx.fillStyle = "#0f0e0d"; cx.fillRect(0, 0, W, H); }
    cx.drawImage(s.img, (W - dw) / 2, (H - dh) / 2, dw, dh);
    if (this.cT) this.bubble(dt);
  }
  target() {   // dónde y de qué tamaño va la burbuja (centro y diámetro)
    const W = this.W, H = this.H, short = Math.min(W, H), m = Math.round(short * 0.035), d = Math.round(short * (camSize === "small" ? 0.16 : 0.26)), off = camSize === "hidden";
    return { x: camCorner[1] === "l" ? m + d / 2 : W - m - d / 2, y: camCorner[0] === "t" ? m + d / 2 : H - m - d / 2, d: off ? d * 0.55 : d, a: off ? 0 : 1 };
  }
  bubble(dt) {   // se mueve y cambia de tamaño con una transición suave (~0,2 s)
    const t = this.target(); if (!this.cur) this.cur = { ...t };
    const k = dt ? 1 - Math.exp(-dt / 65) : 1; for (const p in t) this.cur[p] += (t[p] - this.cur[p]) * k;
    const c = this.src("c"), { x, y, d, a } = this.cur; if (!c || a < 0.02) return;
    const cx = this.cx, r = d / 2, ring = Math.max(2, d * 0.022), s = Math.min(c.w, c.h);
    cx.save(); cx.globalAlpha = Math.min(1, a);
    cx.shadowColor = "rgba(0,0,0,.32)"; cx.shadowBlur = d * 0.07; cx.shadowOffsetY = d * 0.015;
    cx.beginPath(); cx.arc(x, y, r, 0, Math.PI * 2); cx.fillStyle = "#f7f5f0"; cx.fill();
    cx.shadowColor = "transparent"; cx.shadowBlur = 0; cx.shadowOffsetY = 0;
    cx.beginPath(); cx.arc(x, y, r - ring, 0, Math.PI * 2); cx.clip();
    cx.drawImage(c.img, (c.w - s) / 2, (c.h - s) / 2, s, s, x - r + ring, y - r + ring, d - 2 * ring, d - 2 * ring);
    cx.restore();
  }
  lock() { this.locked = true; }
  resetClock() { this.t0 = performance.now(); this.last = 0; }
  pause() { this.paused = true; }
  resume() { this.paused = false; }
  async snapshot(maxW = 640) {   // miniatura: el cuadro tal cual se grabó (con la cámara)
    if (!this.W || this.dead) return null; const k = Math.min(1, maxW / this.W), c = document.createElement("canvas");
    c.width = Math.round(this.W * k); c.height = Math.round(this.H * k); c.getContext("2d").drawImage(this.cv, 0, 0, c.width, c.height);
    return await new Promise(r => c.toBlob(r, "image/jpeg", 0.82));
  }
  stop() {
    if (this.dead) return; this.dead = true; this.tk.terminate();
    if (this.fast) { this.readers.forEach(r => r.cancel().catch(() => {})); Object.values(this.frames).forEach(f => { try { f.close(); } catch (e) {} }); this.wr.close().catch(() => {}); try { this.gen.stop(); } catch (e) {} }
    else { Object.values(this.els).forEach(v => { v.srcObject = null; }); this.track.stop(); }
  }
}

// ---------- paso 1: qué grabamos ----------
function paintModes() {
  document.querySelectorAll("#modes button").forEach(b => b.classList.toggle("on", b.dataset.m === mode));
  $("#modes").hidden = !CAN_SCREEN; $("#sysRow").hidden = mode === "cam"; $("#setupHint").hidden = mode === "cam";
  $("#go").textContent = mode === "cam" ? "Siguiente" : "Elegir qué grabar";
}
document.querySelectorAll("#modes button").forEach(b => b.onclick = () => { mode = b.dataset.m; saveCam(); paintModes(); });
$("#newBtn").onclick = () => {
  if (R) return toast("Ya hay una grabación en curso");
  const d = $("#dest"); d.innerHTML = '<option value="">Biblioteca (sin carpeta)</option>';
  folders.forEach(f => { const o = document.createElement("option"); o.value = f.id; o.textContent = f.name; d.appendChild(o); }); d.value = cur || "";
  $("#title").value = ""; paintModes(); $("#setup").hidden = false; $("#title").focus();
};
$("#cancel").onclick = () => { $("#setup").hidden = true; };
$("#title").addEventListener("keydown", e => { if (e.key === "Enter") $("#go").click(); });
const getCam = () => navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 }, facingMode: facing } });
$("#go").onclick = async () => {
  $("#setup").hidden = true;
  R = { mode, title: $("#title").value.trim(), folder: $("#dest").value || null, streams: [], chV: [], chA: [], acc: 0, segStart: 0 };
  try {
    if (mode !== "cam") {
      const controller = window.CaptureController ? new CaptureController() : undefined;
      const opts = { video: { frameRate: { ideal: 30, max: 30 }, width: { max: 1920 }, height: { max: 1080 } }, audio: $("#sys").checked, selfBrowserSurface: "exclude", ...(controller ? { controller } : {}) };
      try { R.screen = await navigator.mediaDevices.getDisplayMedia(opts); }
      catch (e) { if (e.name === "NotAllowedError") throw e; report("gDM con límites falló: " + e.message); R.screen = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: $("#sys").checked }); }
      try { controller && controller.setFocusBehavior("no-focus-change"); } catch (e) {}   // que no te saque de DOOM
      R.streams.push(R.screen);
      const vt = R.screen.getVideoTracks()[0]; R.surface = vt.getSettings().displaySurface || "monitor";
      vt.addEventListener("ended", () => { if (!R) return; if (R.recV) stop(); else cancelRec(); });   // "Dejar de compartir" de Chrome
    }
    if (mode !== "screen") {
      R.cam = await getCam().catch(e => { report("cámara: " + e.name + " " + e.message); return null; });
      if (R.cam) R.streams.push(R.cam); else if (mode === "cam") throw new Error("no se pudo abrir la cámara"); else toast("No se pudo abrir la cámara: sigue solo la pantalla");
    }
    if ($("#mic").checked) {
      R.mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }).catch(e => { report("micrófono: " + e.message); toast("No se pudo abrir el micrófono: el video va sin tu voz"); return null; });
      if (R.mic) R.streams.push(R.mic);
    }
    R.monCam = R.surface === "monitor" && !!R.cam && mode !== "cam";   // pantalla completa: la cámara va en el círculo pegado a la barrita (se graba con la pantalla)
    R.comp = new Compositor(R.screen?.getVideoTracks()[0], R.monCam ? null : R.cam?.getVideoTracks()[0]);
    window.focus(); showReady();
  } catch (e) { cancelRec(); if (e.name !== "NotAllowedError") { toastErr("No se pudo empezar: " + e.message); report("go: " + e.name + " " + e.message); } }
};

// ---------- paso 2: así va a quedar ----------
const SURF = { monitor: "Pantalla completa", window: "Ventana", browser: "Pestaña" };
function showReady() {
  const c = R.comp, camOnly = R.mode === "cam", pv = $("#pv");
  $("#pvV").srcObject = new MediaStream([c.track]); $("#pvV").style.transform = camOnly && facing === "user" ? "scaleX(-1)" : "";
  $("#pvWait").hidden = !!c.W; pv.classList.toggle("cam", camOnly);
  const shape = () => { if (!c.W) return; pv.style.aspectRatio = `${c.W} / ${c.H}`; pv.style.maxWidth = Math.round(innerHeight * 0.52 * c.W / c.H) + "px"; pv.style.margin = "16px auto 0"; $("#pvWait").hidden = true;
    $("#srcInfo").textContent = `${camOnly ? "Cámara" : SURF[R.surface] || "Pantalla"} · ${c.W}×${c.H}`; };
  c.onSize = shape; shape();
  const bubble = !!R.cam && !camOnly && !R.monCam;
  $("#camRow").hidden = !bubble && !(camOnly && !CAN_SCREEN); $("#sizes").hidden = !bubble; $("#camRow > span").hidden = !bubble;
  $("#flip").hidden = !(camOnly && !CAN_SCREEN);
  pv.querySelectorAll(".hit").forEach(h => h.hidden = !bubble); $("#pvHint").hidden = !bubble;
  $("#readyNote").textContent = camOnly ? "Mirá a la cámara y tocá Grabar." : !R.screen ? "" : R.surface === "monitor"
    ? (R.monCam ? "Tu cámara va en un círculo pegado a la barrita. Salen los dos en el video: movelos juntos a un costado." : "La barrita para pausar y terminar sale en el video: llevala a un costado.")
    : "Una ventanita flotante te deja pausar y terminar. No sale en el video.";
  paintCam(); $("#ready").hidden = false;
}
document.querySelectorAll("#sizes button").forEach(b => b.onclick = () => setCam(b.dataset.s));
document.querySelectorAll("#pv .hit").forEach(h => h.onclick = () => setCorner(h.dataset.c));
$("#recCancel").onclick = () => cancelRec();
$("#flip").onclick = async () => {
  if (!R) return; facing = facing === "user" ? "environment" : "user";
  try { const cam = await getCam(), old = R.cam; old && old.getTracks().forEach(t => t.stop()); R.streams = R.streams.filter(s => s !== old); R.cam = cam; R.streams.push(cam); R.comp.stop(); R.comp = new Compositor(null, cam.getVideoTracks()[0]); showReady(); }
  catch (e) { facing = facing === "user" ? "environment" : "user"; toast("No se pudo cambiar de cámara"); }
};
function setCam(s) { if (s !== "hidden") R && (R.lastSize = s); camSize = s; saveCam(); paintCam(); }
function setCorner(c) { camCorner = c; saveCam(); paintCam(); }
function paintCam() {
  document.querySelectorAll("#sizes button").forEach(b => b.classList.toggle("on", b.dataset.s === camSize));
  bars().forEach(paintBar);
}

// ---------- grabando ----------
$("#recNow").onclick = async () => {
  $("#ready").hidden = true; if (!R) return;
  try {
    if (R.screen && window.documentPictureInPicture) { try { await openPip(); } catch (e) { report("pip: " + e.message); } }   // necesita este mismo click
    const tracks = [...(R.screen?.getAudioTracks() || []), ...(R.mic?.getAudioTracks() || [])];   // voz + sonido de la pantalla en una pista
    if (tracks.length) { R.ctx = new AudioContext(); const dest = R.ctx.createMediaStreamDestination(); tracks.forEach(t => R.ctx.createMediaStreamSource(new MediaStream([t])).connect(dest)); R.audio = dest.stream.getAudioTracks()[0]; }
    showRecUi(); await countdown(); if (!R) return;
    R.comp.lock(); startRec(); document.title = "● Grabando · Doom";
  } catch (e) { cancelRec(); toastErr("No se pudo empezar: " + e.message); report("recNow: " + e.name + " " + e.message + " | " + (e.stack || "").split("\n").slice(0, 3).join(" / ")); }
};
function countdown() {
  return new Promise(res => {
    let n = 3; const show = () => { $("#count").textContent = n; pipCount(n); }; $("#count").hidden = false; show();
    const i = setInterval(() => { n--; if (n <= 0 || !R) { clearInterval(i); $("#count").hidden = true; pipCount(0); res(); } else show(); }, 1000);
  });
}
const VTYPES = ["video/mp4;codecs=avc1.640028,mp4a.40.2", "video/mp4;codecs=avc1.4d0028,mp4a.40.2", "video/mp4;codecs=avc1,mp4a.40.2", "video/mp4;codecs=avc1,opus", "video/mp4", "video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"];
function makeRec(stream, types, bps, sink, onstop) {   // crea Y arranca; si un formato falla, prueba el siguiente
  const errs = [];
  for (const t of [...new Set(types)].filter(t => MediaRecorder.isTypeSupported(t))) {
    try {
      const r = new MediaRecorder(stream, { mimeType: t, ...(bps ? { videoBitsPerSecond: bps, audioBitsPerSecond: 128000 } : { audioBitsPerSecond: 48000 }), videoKeyFrameIntervalDuration: 2000 });
      r.ondataavailable = e => e.data.size && sink.push(e.data); r.onstop = onstop || null;
      r.onerror = e => report("recorder onerror " + t + ": " + (e.error?.message || e.error?.name || "?"));
      r.start(1000); return r;
    } catch (e) { errs.push(t + " → " + e.message); }
  }
  try { const r = new MediaRecorder(stream); r.ondataavailable = e => e.data.size && sink.push(e.data); r.onstop = onstop || null; r.start(1000); return r; } catch (e) { errs.push("default → " + e.message); }
  report("makeRec falló: " + errs.join(" | ")); throw new Error("Chrome no pudo arrancar el grabador");
}
const elapsed = () => R ? R.acc + (R.recV && R.recV.state === "recording" ? (Date.now() - R.segStart) / 1000 : 0) : 0;
function startRec() {
  R.acc = 0; R.discarded = false; R.thumb = null; R.thumbBusy = false; R.comp.resetClock(); R.comp.resume();
  const main = new MediaStream([R.comp.track, ...(R.audio ? [R.audio] : [])]);
  const myV = R.chV = []; R.recV = makeRec(main, VTYPES, R.mode === "cam" ? 4_000_000 : 5_000_000, myV, finish);
  R.recA = null;
  if (R.audio) { const myA = R.chA = []; try { R.recA = makeRec(new MediaStream([R.audio]), ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"], 0, myA); } catch (e) { R.recA = null; } }   // audio liviano para transcribir
  R.segStart = Date.now();
  R.comp.onTick = () => {   // reloj de los controles y miniatura a los 2,5 s
    if (!R) return; const t = fmt(elapsed()); if (t !== R.clk) { R.clk = t; bars().forEach(b => b.querySelector(".t").textContent = t); }
    if (R.recV && !R.thumb && !R.thumbBusy && elapsed() > 2.5) { R.thumbBusy = true; R.comp.snapshot().then(b => { if (R) R.thumb = b; }).catch(() => {}); }
  };
  R.clk = ""; paintCam(); paintRec();
}
function togglePause() {
  if (!R?.recV) return; const recs = [R.recV, R.recA].filter(Boolean);
  if (R.recV.state === "recording") { recs.forEach(r => r.pause()); R.comp.pause(); R.acc += (Date.now() - R.segStart) / 1000; }
  else if (R.recV.state === "paused") { R.comp.resume(); recs.forEach(r => r.resume()); R.segStart = Date.now(); }
  paintRec();
}
function restart() { if (!R?.recV) return; [R.recV, R.recA].filter(Boolean).forEach(r => { r.onstop = null; r.ondataavailable = null; try { r.stop(); } catch (e) {} }); startRec(); toast("Empezamos de nuevo"); }
function stop() { if (!R?.recV || R.recV.state === "inactive") return; R.finalDur = elapsed(); const recs = [R.recV, R.recA].filter(Boolean); if (R.recV.state === "paused") recs.forEach(r => r.state === "paused" && r.resume()); recs.forEach(r => r.state !== "inactive" && r.stop()); }
function discard() { if (!R) return; if (!R.recV) return cancelRec(); R.discarded = true; stop(); }
function cancelRec() { cleanup(); R = null; }
function cleanup() {
  if (!R) return; const r = R;
  try { r.comp && r.comp.stop(); } catch (e) {}
  r.streams.forEach(s => s.getTracks().forEach(t => t.stop())); try { r.ctx && r.ctx.close(); } catch (e) {}
  if (r.pip) { try { r.pip.close(); } catch (e) {} r.pip = null; }
  $("#recui").hidden = true; $("#count").hidden = true; $("#ready").hidden = true; $("#pvV").srcObject = null; $("#recV").srcObject = null; document.title = "Videos | Doom";
}
document.addEventListener("click", e => {
  if (!R || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey) return; const a = e.target.closest("a[href]");
  if (!a || a.target === "_blank" || a.hasAttribute("data-go") || a.getAttribute("href").startsWith("#")) return;
  e.preventDefault(); window.open(a.href, "_blank");
}, true);
addEventListener("beforeunload", e => { if (R?.recV || uploading) { e.preventDefault(); e.returnValue = ""; } });

// ---------- controles: los mismos en esta pestaña y en la ventanita flotante ----------
const RIC = {
  pause: '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>',
  play: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 5v14l12-7z"/></svg>',
  restart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>',
  trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/></svg>',
  big: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5" fill="currentColor"/></svg>',
  small: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4.5" fill="currentColor"/></svg>',
  cam: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><rect x="3" y="6.5" width="12.5" height="11" rx="2.5"/><path d="m15.5 10.5 5-3v9l-5-3z"/></svg>',
  off: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M15.5 9.5 19 7v10l-3.5-2.5M3 7h9a2 2 0 0 1 2 2v6M14 17H5a2 2 0 0 1-2-2V7M2 2l20 20"/></svg>',
  corner: c => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="2.5" y="4.5" width="19" height="15" rx="2.5"/><circle cx="${c[1] === "l" ? 7.5 : 16.5}" cy="${c[0] === "t" ? 9.5 : 14.5}" r="2.6" fill="currentColor" stroke="none"/></svg>`,
};
const REC_CSS = `.rb{display:inline-flex;align-items:center;gap:4px;padding:6px;border-radius:999px;background:#1c1b19;color:#f7f5f0;box-shadow:0 0 0 1px rgba(247,245,240,.08);font:500 13px Geist,system-ui,sans-serif;user-select:none;-webkit-user-select:none;white-space:nowrap}
.rb button{display:flex;align-items:center;justify-content:center;gap:6px;width:32px;height:32px;flex:none;padding:0;border:0;border-radius:999px;background:transparent;color:rgba(247,245,240,.82);font:inherit;cursor:pointer;transition:background .12s,color .12s}
.rb button:hover{background:rgba(247,245,240,.14);color:#f7f5f0}.rb button svg{width:17px;height:17px;flex:none}
.rb .stop{width:auto;height:32px;padding:0 12px 0 11px;gap:8px;background:#e5484d;color:#fff;font:500 13px "Geist Mono",ui-monospace,monospace}.rb .stop:hover{background:#ef5f63;color:#fff}
.rb .stop i{display:block;width:10px;height:10px;border-radius:2.5px;background:#fff}.rb .stop .t{min-width:34px;text-align:left}
.rb.paused .stop .t{animation:rbblink 1.2s infinite}.rb.paused [data-a=pause]{background:#f7f5f0;color:#151412}
.rb .sep{width:1px;height:18px;margin:0 3px;background:rgba(247,245,240,.16);flex:none}
.rb [data-a=cam]{color:#fff}.rb [data-a=cam].on{background:rgba(229,72,77,.24);color:#ff7477}.rb [data-a=cam].on:hover{background:rgba(229,72,77,.36)}
.rb button.warn{width:auto;padding:0 12px;background:#e5484d;color:#fff}.rb .lb2{display:none}.rb button.warn .lb2{display:inline}
.rb:has(.warn) button:not(.warn):not(.stop),.rb:has(.warn) .sep{display:none}
@keyframes rbblink{50%{opacity:.3}}`;
const PIP_CSS = `[hidden]{display:none!important}html,body{margin:0;height:100%;background:#1c1b19;color:#f7f5f0;overflow:hidden;font-family:Geist,system-ui,sans-serif}
body{display:flex;flex-direction:column}body.pill{align-items:center;justify-content:center}
.mv{position:relative;flex:1;min-height:0;background:#000}.mv video{display:block;width:100%;height:100%;object-fit:contain}
.mv .hit{position:absolute;width:26px;height:26px;padding:0;border:2px dashed rgba(247,245,240,.85);border-radius:50%;background:rgba(21,20,18,.35);cursor:pointer;opacity:0;transition:opacity .15s}
.mv:hover .hit{opacity:1}.mv .hit:hover{background:rgba(247,245,240,.35)}
.mv .hit[data-c=tl]{left:8px;top:8px}.mv .hit[data-c=tr]{right:8px;top:8px}.mv .hit[data-c=bl]{left:8px;bottom:8px}.mv .hit[data-c=br]{right:8px;bottom:8px}
.mv .hit.on{display:none}
.cd{position:absolute;inset:0;z-index:5;display:flex;align-items:center;justify-content:center;background:rgba(28,27,25,.82);font:400 72px "Instrument Serif",Georgia,serif}
body.pill .cd{font-size:28px;background:#1c1b19}
body.pill{justify-content:flex-start;align-items:flex-start;gap:10px;padding:10px 10px 0;box-sizing:border-box}
.bub{width:150px;height:150px;flex:none;margin-left:auto;margin-right:2px;border-radius:50%;overflow:hidden;background:#000;box-shadow:0 0 0 3px #f7f5f0}
.bub video{width:100%;height:100%;object-fit:cover;transform:scaleX(-1)}
.rb{transition:opacity .25s,filter .25s}html:not(:hover) .rb{opacity:.72;filter:grayscale(.55)}
.foot{flex:none;display:flex;justify-content:center;padding:6px}.foot .rb,body.pill .rb{box-shadow:none;background:transparent;padding:0}`;
document.head.insertAdjacentHTML("beforeend", `<style>${REC_CSS}</style>`);
function barHtml(withCam, corner = true) {   // como Loom: terminar (con el reloj adentro), pausa, de nuevo, descartar y, si hay cámara, un solo botón de cámara + esquina
  return `<div class="rb">
    <button class="stop" data-a="stop" title="Terminar y subir"><i></i><span class="t">0:00</span></button>
    <button data-a="pause" title="Pausar"></button>
    <button data-a="restart" title="Empezar de nuevo">${RIC.restart}<span class="lb2">¿Empezar de nuevo?</span></button>
    <button data-a="discard" title="Descartar la grabación">${RIC.trash}<span class="lb2">¿Descartar?</span></button>
    ${withCam ? `<span class="sep"></span><button data-a="cam"></button>${corner ? `<button data-a="corner" title="Mover la cámara a otra esquina"></button>` : ""}` : ""}
  </div>`;
}
function wireBar(el) {
  el.addEventListener("click", e => {
    const b = e.target.closest("button"); if (!b || !R) return; const a = b.dataset.a, s = b.dataset.s;
    if (s) { if (s === "hidden" && camSize === "hidden") setCam(R.lastSize || "normal"); else setCam(s); return; }   // oculta: tocarla la vuelve a mostrar
    if (a === "cam") { setCam(camSize === "hidden" ? (R.lastSize || "normal") : "hidden"); pipCamFit(); return; }   // prende / apaga la cámara
    if (a === "stop") stop(); else if (a === "pause") togglePause();
    else if (a === "corner") setCorner(CORNERS[(CORNERS.indexOf(camCorner) + 1) % 4]);
    else if (a === "restart" || a === "discard") {   // dos toques para no perder la toma sin querer
      if (b.classList.contains("warn")) { b.classList.remove("warn"); a === "restart" ? restart() : discard(); return; }
      b.classList.add("warn"); clearTimeout(b._t); b._t = setTimeout(() => b.classList.remove("warn"), 3000);
    }
  });
}

const bars = () => [...document.querySelectorAll("#barHost .rb"), ...(R?.pip ? [...R.pip.document.querySelectorAll(".rb")] : [])];
function paintBar(b) {
  const paused = R?.recV?.state === "paused", pb = b.querySelector("[data-a=pause]");
  b.classList.toggle("paused", paused); pb.innerHTML = paused ? RIC.play : RIC.pause; pb.title = paused ? "Seguir grabando" : "Pausar";
  const cam = b.querySelector("[data-a=cam]"); if (cam) { const on = camSize !== "hidden"; cam.innerHTML = on ? RIC.cam : RIC.off; cam.title = on ? "Cámara prendida · tocá para apagarla" : "Cámara apagada · tocá para prenderla"; cam.classList.toggle("on", on); const k = b.querySelector("[data-a=corner]"); if (k) { k.innerHTML = RIC.corner(camCorner); k.hidden = !on; } }
  const bub = b.ownerDocument.querySelector(".bub"); if (bub) bub.hidden = camSize === "hidden";
  if (R?.clk) b.querySelector(".t").textContent = R.clk;
}
function paintRec() {
  bars().forEach(paintBar);
  const d = R?.pip?.document; if (d) d.querySelectorAll(".hit").forEach(h => h.classList.toggle("on", h.dataset.c === camCorner));
  if (!R) return;
  if (R.mode !== "cam" && R.recV !== undefined) $("#recui").hidden = !!R.pip;   // con la ventanita abierta, DOOM se ve y se usa normal
  const msg = $("#recMsg"), bubble = !!R.cam && R.mode !== "cam";
  const tt = $("#recTtl"); if (tt) tt.textContent = R.mode === "cam" ? "Grabando" : R.surface === "monitor" ? "Grabando tu pantalla" : R.surface === "window" ? "Grabando la ventana" : "Grabando la pestaña";
  if (R.mode === "cam") msg.textContent = "Tocá el botón rojo para terminar.";
  else if (R.pip) msg.innerHTML = R.surface === "monitor" ? "La barrita flotante <b>sale en el video</b>. Llevala a un costado." : "La ventanita flotante <b>no sale en el video</b>.";
  else if (window.documentPictureInPicture) { msg.innerHTML = `Cerraste la barrita flotante. <button class="lnk" id="pipAgain">Abrirla de nuevo</button>`; $("#pipAgain").onclick = () => openPip().catch(e => toast("No se pudo abrir: " + e.message)); }
  else msg.textContent = "Volvé a esta pestaña para pausar o terminar.";
}
function showRecUi() {
  $("#barHost").innerHTML = barHtml(!!R.cam && R.mode !== "cam"); wireBar($("#barHost .rb"));
  const mirror = R.surface === "monitor" && R.mode !== "cam";   // pantalla completa: sin vista en vivo acá, si no el video se graba a sí mismo (efecto espejo)
  $("#recui").classList.toggle("mon", mirror); $("#recV").srcObject = mirror ? null : new MediaStream([R.comp.track]); $("#recV").style.transform = R.mode === "cam" && facing === "user" ? "scaleX(-1)" : "";
  $("#recui").hidden = R.mode !== "cam" && !!R.pip; paintRec();
}
async function openPip() {   // ventana/pestaña: miniatura en vivo + barrita; pantalla completa: solo la barrita (esa sí sale en el video)
  if (!R || R.pip || !window.documentPictureInPicture) return;
  const mon = R.surface !== "monitor", withCam = !!R.cam, ar = R.comp.W ? R.comp.H / R.comp.W : 9 / 16;
  const bub = !mon && R.monCam, barW = withCam && !bub ? 280 : bub ? 262 : 240, w = mon ? Math.max(barW + 20, 340) : barW, h = mon ? Math.round(w * ar) + 48 : bub ? PIP_BUB_H : 52;
  // preferInitialWindowPlacement: que Chrome no reuse el tamaño de una ventanita vieja (por eso quedaba una caja grande)
  const pip = await documentPictureInPicture.requestWindow({ width: w, height: h, preferInitialWindowPlacement: true });
  R.pip = pip; const d = pip.document;
  d.head.innerHTML = `<meta charset="utf-8"><title>Grabando · Doom</title><link href="https://fonts.googleapis.com/css2?family=Geist:wght@500&family=Geist+Mono:wght@500&family=Instrument+Serif&display=swap" rel="stylesheet"><style>${REC_CSS}${PIP_CSS}</style>`;
  d.body.className = mon ? "mon" : "pill";
  d.body.innerHTML = mon
    ? `<div class="mv"><video autoplay muted playsinline></video>${withCam ? CORNERS.map(c => `<button class="hit" data-c="${c}" title="Mover la cámara acá"></button>`).join("") : ""}<div class="cd" hidden></div></div><div class="foot">${barHtml(withCam)}</div>`
    : `<div class="cd" hidden></div>${barHtml(withCam, !bub)}${bub ? `<div class="bub"><video autoplay muted playsinline></video></div>` : ""}`;   // la cámara cuelga debajo del botón de cámara
  pipFit(pip, w, h);
  if (mon) d.querySelector("video").srcObject = new MediaStream([R.comp.track]);
  if (bub) d.querySelector(".bub video").srcObject = new MediaStream(R.cam.getVideoTracks());
  pip.addEventListener("resize", () => { if (pip._fijo) return; pip._fijo = 1; setTimeout(() => { pip._fijo = 0; pipCamFit(); }, 400); });   // tamaño fijo: si la agrandan sin querer, vuelve (cuando Chrome lo permite)
  wireBar(d.querySelector(".rb")); d.querySelectorAll(".hit").forEach(h => h.onclick = () => setCorner(h.dataset.c));
  pip.addEventListener("pagehide", () => { if (R && R.pip === pip) { R.pip = null; paintRec(); } });
  paintRec();
}
function pipFit(pip, w, h) {   // si DOOM tiene zoom en Chrome (ej. 125 %), la ventanita también: lo anulamos para que la barrita quede chica y prolija
  try {
    const z = pip.outerWidth && pip.innerWidth ? pip.outerWidth / pip.innerWidth : 1;
    if (z > 1.04 || z < 0.96) pip.document.documentElement.style.zoom = String(1 / z);
    const iw = pip.innerWidth * (z > 1.04 || z < 0.96 ? z : 1), ih = pip.innerHeight * (z > 1.04 || z < 0.96 ? z : 1);
    if (Math.abs(iw - w) > 6 || Math.abs(ih - h) > 6) pip.resizeTo(Math.round(pip.outerWidth - iw + w), Math.round(pip.outerHeight - ih + h));
  } catch (e) { report("pipFit: " + e.message); }
}
const PIP_BUB_H = 222;
function pipCamFit() {   // la ventanita mide justo lo que muestra: barrita sola o círculo + barrita
  const pip = R?.pip; if (!pip || !R.monCam) { if (pip && R.surface === "monitor") try { const w = 240 + (R.cam ? 22 : 0); if (Math.abs(pip.innerWidth - w) > 4 || Math.abs(pip.innerHeight - 52) > 4) pip.resizeTo(pip.outerWidth - pip.innerWidth + w, pip.outerHeight - pip.innerHeight + 52); } catch (e) {} return; }
  const h = camSize === "hidden" ? 52 : PIP_BUB_H, w = 262;
  try { const dh = pip.innerHeight - h; if (Math.abs(pip.innerWidth - w) > 4 || Math.abs(dh) > 4) { pip.resizeTo(pip.outerWidth - pip.innerWidth + w, pip.outerHeight - pip.innerHeight + h); } } catch (e) {}   // la barrita queda arriba, quieta: el círculo aparece o se va por debajo
}
function pipCount(n) { const c = R?.pip?.document.querySelector(".cd"); if (!c) return; c.hidden = !n; c.textContent = n || ""; }

// ---------- al terminar: ordenar el MP4, subir y abrir el link ----------
const flushed = r => !r || r.state === "inactive" ? Promise.resolve() : new Promise(res => { r.addEventListener("stop", () => setTimeout(res, 50), { once: true }); setTimeout(res, 4000); });
let uploading = false;
async function finish() {
  const r = R; if (!r) return;
  const duration = r.finalDur || elapsed(); await flushed(r.recA); await sleep(200);
  if (!r.thumb && !r.discarded) r.thumb = await r.comp.snapshot().catch(() => null);
  const w = r.comp.W, h = r.comp.H; cleanup(); R = null;
  if (r.discarded) { toast("Grabación descartada"); return; }
  const type = (r.recV.mimeType || "video/webm").split(";")[0];
  let blob = new Blob(r.chV, { type });
  if (!blob.size) { toastErr("La grabación salió vacía (Chrome no generó video). Probá de nuevo; si se repite, avisale a Claude."); report("blob vacío " + type); return; }
  uploading = true; upUi("Preparando", "Un momento…", 0, "Terminando el video…");
  blob = await finalize(blob);
  await upload({ title: r.title || `Video del ${new Date().toLocaleDateString("es-AR")}`, folder: r.folder, duration, w, h, camIn: !!r.cam, blob,
    audio: r.chA.length ? new Blob(r.chA, { type: (r.recA?.mimeType || "audio/webm").split(";")[0] }) : null, thumb: r.thumb });
}
async function finalize(blob) {   // MP4 con índice al principio: duración desde el arranque, se adelanta al instante, anda en iPhone
  if (!/mp4/.test(blob.type) || !window.fmp4ToMp4) return blob;
  try { const x = await fmp4ToMp4(blob); if (x && x.blob.size > 1000 && await playable(x.blob, x.duration)) return x.blob; if (x) report("mp4fix: no pasó la prueba"); }
  catch (e) { report("mp4fix: " + e.message); }
  return blob;
}
function playable(b, d) {   // prueba que el archivo nuevo abra y se pueda adelantar hasta el final
  return new Promise(res => {
    const v = document.createElement("video"), u = URL.createObjectURL(b); let done = false;
    const end = ok => { if (done) return; done = true; v.removeAttribute("src"); v.load(); URL.revokeObjectURL(u); res(ok); };
    v.muted = true; v.preload = "auto"; v.onerror = () => end(false);
    v.onloadedmetadata = () => { if (!isFinite(v.duration) || Math.abs(v.duration - d) > 1.5) return end(false); v.currentTime = Math.max(0, v.duration - 0.5); };
    v.onseeked = () => end(!v.error); setTimeout(() => end(false), 10000); v.src = u;
  });
}
function upUi(label, head, pct, txt, fail) {
  $("#up").hidden = false; $("#upL").textContent = label; $("#upH").textContent = head; $("#upBar").style.width = pct + "%"; $("#upP").textContent = txt;
  $("#upFail").classList.toggle("hidden", !fail); $("#upFail").classList.toggle("flex", !!fail);
}
async function upFile(vid, kind, blob, label) {
  const { uploadId } = await apiJ(`/api/upload/open?vid=${vid}&kind=${kind}&type=${encodeURIComponent(blob.type)}`, { method: "POST" });
  const PART = 10 * 1024 * 1024, n = Math.max(1, Math.ceil(blob.size / PART)), parts = [];
  for (let i = 0; i < n; i++) {
    let res = null;
    for (let t = 0; !res; t++) { try { res = await apiJ(`/api/upload/part?vid=${vid}&kind=${kind}&uploadId=${encodeURIComponent(uploadId)}&n=${i + 1}`, { method: "PUT", body: blob.slice(i * PART, (i + 1) * PART) }); } catch (e) { if (t >= 3) throw e; await sleep(1500 * (t + 1)); } }
    parts.push(res); const pc = Math.round((i + 1) / n * 100); upUi("Subiendo", "Un momento…", pc, `${label.toUpperCase()} · ${pc}%`);
  }
  await apiJ("/api/upload/finish", { method: "POST", body: JSON.stringify({ vid, kind, uploadId, parts }) });
}
async function upload(job) {
  uploading = true; upUi("Subiendo", "Un momento…", 0, "Empezando…");
  try {
    if (!job.vid) job.vid = (await apiJ("/api/upload/start", { method: "POST", body: JSON.stringify({ title: job.title, type: job.blob.type, duration: job.duration, camIn: job.camIn, w: job.w, h: job.h, fps: 30, folder: job.folder }) })).vid;
    if (job.thumb && !job.thumbOk) { await api(`/api/thumb/${job.vid}`, { method: "PUT", body: job.thumb }); job.thumbOk = true; }
    if (!job.vOk) { await upFile(job.vid, "v", job.blob, "Video"); job.vOk = true; }
    if (job.audio && !job.aOk && !window.DOOM_LOCAL) { await upFile(job.vid, "a", job.audio, "Audio para transcribir").then(() => { job.aOk = true; api(`/api/transcribe/${job.vid}`, { method: "POST", keepalive: true }).catch(() => {}); }).catch(e => report("audio: " + e.message)); }
    uploading = false; await copy(`${location.origin}/v/${job.vid}`); location.href = `/v/${job.vid}?nuevo=1`;
  } catch (e) {
    report("subida: " + e.message);
    upUi("Subiendo", "No se pudo subir", 0, `${e.message}. Tu video sigue acá: reintentá o guardalo en tu compu.`, true);
    $("#upRetry").onclick = () => upload(job);
    $("#upSave").onclick = () => { const a = document.createElement("a"); a.href = URL.createObjectURL(job.blob); a.download = `${job.title.replace(/[\\/:*?"<>|]+/g, "-")}.${/mp4/.test(job.blob.type) ? "mp4" : "webm"}`; document.body.appendChild(a); a.click(); a.remove(); };
    $("#upClose").onclick = async () => { if (await dialog({ title: "¿Cerrar sin subir?", text: "Si cerrás, esta grabación se pierde. Guardala en tu compu antes.", ok: "Cerrar igual", danger: true })) { uploading = false; $("#up").hidden = true; } };
  }
}
paintModes();
