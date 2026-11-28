// Menú ☰ que entra desde la izquierda, para la página de revisión (/v/<id>). Copia el del DOOM nuevo, con el look de este DOOM.
// - Las secciones: Biblioteca, Enlaces, Guiones y Contenido a escala.
// - Abajo, "Volver a la carpeta: <nombre>" si el video está en una carpeta.
// - Al pie, Salir (en el DOOM local, sin login, no aparece).
// Se cierra tocando afuera, con Esc o con el mismo botón. Mientras está abierto, Tab no se sale del menú
// y las teclas del reproductor (espacio, A S D, ⌃ para dictar…) no hacen nada.
//
// Uso (script común, sin módulos):
//   const m = window.montarMenu(boton);      // boton: el <button> vacío del encabezado
//   m.carpeta(idCarpeta, listaDeCarpetas);   // la lista es opcional: si no está, se pide a /api/folders
(function () {
  "use strict";
  const ICON = {
    menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
    vid: '<rect x="3" y="5" width="13" height="14" rx="2"/><path d="m16 10 5-3v10l-5-3"/>',
    link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
    guion: '<path d="M7 3h7l4 4v13a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z"/><path d="M14 3v4h4M9 12h6M9 16h4"/>',
    escala: '<rect x="3" y="3" width="8" height="8" rx="1.5"/><rect x="13" y="3" width="8" height="8" rx="1.5"/><rect x="3" y="13" width="8" height="8" rx="1.5"/><path d="M17 14v6M14 17h6"/>',
    folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/>',
    out: '<path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 17l5-5-5-5M15 12H4"/>',
  };
  const ic = n => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[n]}</svg>`;
  const SECCIONES = [
    ["/", "vid", "Biblioteca"],
    ["/enlaces", "link", "Enlaces"],
    ["/preproduccion", "guion", "Guiones"],
    ["/escala", "escala", "Contenido a escala"],
  ];
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const reducido = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  const token = () => { try { return localStorage.getItem("doom_token") || ""; } catch (e) { return ""; } };

  const CSS = `
  .mlBtn{display:inline-flex;align-items:center;justify-content:center;flex:none;width:40px;height:40px;margin-left:-8px;padding:0;border:0;border-radius:10px;background:none;color:#151412;cursor:pointer;transition:background .12s}
  .mlBtn[hidden]{display:none}
  .mlBtn svg{width:22px;height:22px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round}
  .mlBtn:hover{background:#ebe7de}
  .mlBtn:focus{outline:none}.mlBtn:focus-visible{outline:2px solid #2a3fd8;outline-offset:2px}
  .mlFondo{position:fixed;inset:0;z-index:84;background:rgba(21,20,18,.38);opacity:0;transition:opacity .22s ease}
  .mlFondo.on{opacity:1}
  .mlPanel{position:fixed;top:0;bottom:0;left:0;z-index:85;display:flex;flex-direction:column;width:min(300px,86vw);padding:0 14px calc(18px + env(safe-area-inset-bottom));
    box-sizing:border-box;background:#fff;border-right:1px solid #e4e0d6;box-shadow:0 1px 0 rgba(21,20,18,.04),18px 0 50px -20px rgba(21,20,18,.45);
    font-family:Geist,system-ui,sans-serif;transform:translateX(-102%);transition:transform .24s cubic-bezier(.2,.7,.3,1);overflow-y:auto;overscroll-behavior:contain}
  .mlPanel.on{transform:none}
  .mlFondo[hidden],.mlPanel[hidden]{display:none}
  /* la barra de arriba del menú repite la del encabezado: el ☰ queda en el mismo lugar (abrir() la acomoda al encabezado real) */
  .mlTop{display:flex;align-items:center;gap:8px;height:64px;flex:none;margin:0 -14px;padding:0 14px 0 20px;box-sizing:border-box;border-bottom:1px solid #e4e0d6}
  .mlTop a{display:flex;align-items:center}.mlTop img{height:24px}
  .mlCuerpo{display:flex;flex-direction:column;flex:1;min-height:0;padding-top:12px}
  .mlNav,.mlPie{display:flex;flex-direction:column;gap:2px}
  .mlPie{margin-top:auto;padding-top:14px;border-top:1px solid #e4e0d6}
  .mlPie:empty{display:none}
  .mlIt{display:flex;align-items:center;gap:12px;width:100%;min-height:44px;padding:0 12px;box-sizing:border-box;border:0;border-radius:10px;background:none;color:#151412;
    text-align:left;text-decoration:none;font:500 15px/1.25 Geist,system-ui,sans-serif;cursor:pointer;transition:background .12s}
  .mlIt svg{flex:none;width:20px;height:20px;color:#57534c;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}
  .mlIt:hover,.mlIt:focus-visible{background:#f7f5f0}
  .mlIt:focus{outline:none}.mlIt:focus-visible{outline:2px solid #2a3fd8;outline-offset:-2px}
  .mlCarpeta:not(:empty){margin:12px 0 0;padding-top:12px;border-top:1px solid #e4e0d6}
  .mlVolver{min-height:48px;padding:8px 12px;font-size:14px;color:#57534c}
  .mlVolver span{min-width:0;overflow-wrap:anywhere}
  .mlVolver b{color:#151412;font-weight:600}
  html.mlAbierto{overflow:hidden}
  @media (max-width:640px){.mlBtn{width:38px;height:38px}}
  @media (prefers-reduced-motion:reduce){.mlPanel,.mlFondo{transition:none}}`;

  window.montarMenu = function (boton) {
    if (!boton) return { carpeta() {}, cerrar() {} };
    if (!document.getElementById("mlCss")) { const st = document.createElement("style"); st.id = "mlCss"; st.textContent = CSS; document.head.appendChild(st); }
    boton.classList.add("mlBtn");
    boton.type = "button";
    boton.innerHTML = ic("menu");
    boton.setAttribute("aria-label", "Abrir el menú");
    boton.setAttribute("aria-expanded", "false");
    boton.setAttribute("aria-controls", "menuLateral");
    boton.title = "Menú";
    boton.hidden = false;

    const fondo = document.createElement("div");
    fondo.className = "mlFondo";
    fondo.hidden = true;
    const panel = document.createElement("div");
    panel.className = "mlPanel";
    panel.id = "menuLateral";
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-modal", "true");
    panel.setAttribute("aria-label", "Menú");
    panel.hidden = true;
    const link = (href, icon, label) => `<a class="mlIt" href="${href}">${ic(icon)}<span>${esc(label)}</span></a>`;
    panel.innerHTML = `<div class="mlTop"><button class="mlBtn mlCerrar" type="button" aria-label="Cerrar el menú" aria-expanded="true" aria-controls="menuLateral">${ic("menu")}</button>
      <a href="/" aria-label="Biblioteca"><img src="/logo.svg" alt="doom"></a></div>
      <div class="mlCuerpo">
        <nav class="mlNav" aria-label="Secciones">${SECCIONES.map(s => link(...s)).join("")}</nav>
        <div class="mlCarpeta"></div>
        <div class="mlPie">${window.DOOM_LOCAL ? "" : `<button class="mlIt" type="button" data-salir>${ic("out")}<span>Salir</span></button>`}</div>
      </div>`;
    document.body.append(fondo, panel);
    const caja = panel.querySelector(".mlCarpeta"), salir = panel.querySelector("[data-salir]");
    // Salir: lo mismo que "Cerrar sesión" en la biblioteca (se borra la sesión y lo guardado de la lista)
    if (salir) salir.onclick = () => { ["doom_token", "doom_lista", "doom_cambios", "doom_espacio"].forEach(k => { try { localStorage.removeItem(k); } catch (e) {} }); location.href = "/"; };

    let abierto = false, timer = null, carpetas = null, pedidas = null;
    const enfocables = () => [...panel.querySelectorAll("a[href], button:not([disabled])")].filter(x => x.offsetParent !== null);
    function abrir() {
      if (abierto) return;
      abierto = true;
      clearTimeout(timer);
      // el ☰ de adentro, justo encima del de afuera; la barra, del mismo alto que el encabezado
      const r = boton.getBoundingClientRect(), enc = boton.closest("header"), top = panel.querySelector(".mlTop");
      if (r.width) top.style.paddingLeft = Math.max(8, Math.round(r.left - parseFloat(getComputedStyle(boton).marginLeft || 0))) + "px";
      if (enc && enc.offsetHeight) top.style.height = enc.offsetHeight + "px";
      fondo.hidden = false; panel.hidden = false;
      void panel.offsetWidth;   // para que la entrada se anime
      fondo.classList.add("on"); panel.classList.add("on");
      boton.setAttribute("aria-expanded", "true");
      document.documentElement.classList.add("mlAbierto");
      (panel.querySelector(".mlNav .mlIt") || panel.querySelector(".mlCerrar")).focus({ preventScroll: true });
    }
    function cerrar(volverFoco = true) {
      if (!abierto) return;
      abierto = false;
      fondo.classList.remove("on"); panel.classList.remove("on");
      boton.setAttribute("aria-expanded", "false");
      document.documentElement.classList.remove("mlAbierto");
      timer = setTimeout(() => { fondo.hidden = true; panel.hidden = true; }, reducido() ? 0 : 240);
      if (volverFoco) boton.focus({ preventScroll: true });
    }
    boton.addEventListener("click", () => { abierto ? cerrar() : abrir(); });
    panel.querySelector(".mlCerrar").addEventListener("click", () => cerrar());
    fondo.addEventListener("click", () => cerrar());
    // Esc cierra; Tab y Shift+Tab dan la vuelta adentro del menú. Va en window y antes que todo (fase de captura):
    // con el menú abierto, los atajos de la página no se disparan.
    addEventListener("keydown", e => {
      if (!abierto) return;
      e.stopImmediatePropagation();
      if (e.key === "Escape") { e.preventDefault(); cerrar(); return; }
      if (e.key === "Tab") {
        const f = enfocables();
        if (!f.length) return;
        const i = f.indexOf(document.activeElement);
        if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); }
        else if (!e.shiftKey && (i === -1 || i === f.length - 1)) { e.preventDefault(); f[0].focus(); }
      }
    }, true);
    addEventListener("keyup", e => { if (abierto) e.stopImmediatePropagation(); }, true);
    // al tocar un link del menú se cierra (por si la página no cambia)
    panel.addEventListener("click", e => { if (e.target.closest("a[href]")) cerrar(false); });

    function pintarCarpeta(id) {
      const f = id && Array.isArray(carpetas) ? carpetas.find(x => x.id === id) : null;
      caja.innerHTML = f ? `<a class="mlIt mlVolver" href="/?carpeta=${encodeURIComponent(f.id)}">${ic("folder")}<span>Volver a la carpeta: <b>${esc(f.name)}</b></span></a>` : "";
    }
    return {
      // la carpeta del video: aparece "Volver a la carpeta: <nombre>" (sin carpeta, no aparece nada)
      async carpeta(id, lista) {
        if (Array.isArray(lista)) carpetas = lista;
        if (!id) return pintarCarpeta(null);
        if (!carpetas) {
          try {
            pedidas = pedidas || fetch("/api/folders", { headers: { authorization: "Bearer " + token() } }).then(r => (r.ok ? r.json() : null));
            const F = await pedidas;
            if (Array.isArray(F)) carpetas = F;
          } catch (e) { /* sin la lista, no se muestra */ }
          pedidas = null;
        }
        pintarCarpeta(id);
      },
      cerrar,
    };
  };
})();
