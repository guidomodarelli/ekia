// ☰ menu that slides in from the left, for the review page (/v/<id>). It copies the one in the new Felia, with this Felia's look.
// - The sections: Biblioteca, Guiones and Contenido a escala.
// - Below, "Volver a la carpeta: <nombre>" when the video is in a folder.
// - At the bottom, Salir (hidden in local Felia, which has no login).
// It closes when tapping outside, with Esc or with the same button. While it is open, Tab stays inside the menu
// and the player keys (space, A S D, ⌃ to dictate…) do nothing.
//
// Usage (classic script, no modules):
//   const menu = window.mountMenu(button);      // button: the empty <button> in the header
//   menu.showFolder(folderId, folderList);      // the list is optional: without it, it is fetched from /api/folders
(function () {
  "use strict";
  const ICON = {
    menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
    vid: '<rect x="3" y="5" width="13" height="14" rx="2"/><path d="m16 10 5-3v10l-5-3"/>',
    guion: '<path d="M7 3h7l4 4v13a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z"/><path d="M14 3v4h4M9 12h6M9 16h4"/>',
    escala: '<rect x="3" y="3" width="8" height="8" rx="1.5"/><rect x="13" y="3" width="8" height="8" rx="1.5"/><rect x="3" y="13" width="8" height="8" rx="1.5"/><path d="M17 14v6M14 17h6"/>',
    folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/>',
    out: '<path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 17l5-5-5-5M15 12H4"/>',
  };
  const iconSvg = n => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[n]}</svg>`;
  const SECTIONS = [
    ["/", "vid", "Biblioteca"],
    ["/preproduction", "guion", "Guiones"],
    ["/scale", "escala", "Contenido a escala"],
  ];
  const prefersReducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  const token = () => { try { return localStorage.getItem("felia_token") || ""; } catch (e) { return ""; } };

  const CSS = `
  .mlBtn{display:inline-flex;align-items:center;justify-content:center;flex:none;width:40px;height:40px;margin-left:-8px;padding:0;border:0;border-radius:10px;background:none;color:#121215;cursor:pointer;transition:background .12s}
  .mlBtn[hidden]{display:none}
  .mlBtn svg{width:22px;height:22px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round}
  .mlBtn:hover{background:#e0dfea}
  .mlBtn:focus{outline:none}.mlBtn:focus-visible{outline:2px solid #6c58e6;outline-offset:2px}
  .mlFondo{position:fixed;inset:0;z-index:84;background:rgba(18,18,21,.38);opacity:0;transition:opacity .22s ease}
  .mlFondo.on{opacity:1}
  .mlPanel{position:fixed;top:0;bottom:0;left:0;z-index:85;display:flex;flex-direction:column;width:min(300px,86vw);padding:0 14px calc(18px + env(safe-area-inset-bottom));
    box-sizing:border-box;background:#fff;border-right:1px solid #d7d6e4;box-shadow:0 1px 0 rgba(18,18,21,.04),18px 0 50px -20px rgba(18,18,21,.45);
    font-family:'Bricolage Grotesque',system-ui,sans-serif;transform:translateX(-102%);transition:transform .24s cubic-bezier(.2,.7,.3,1);overflow-y:auto;overscroll-behavior:contain}
  .mlPanel.on{transform:none}
  .mlFondo[hidden],.mlPanel[hidden]{display:none}
  /* the bar at the top of the menu repeats the header one: the ☰ stays in the same place (openMenu() fits it to the real header) */
  .mlTop{display:flex;align-items:center;gap:8px;height:64px;flex:none;margin:0 -14px;padding:0 14px 0 20px;box-sizing:border-box;border-bottom:1px solid #d7d6e4}
  .mlTop a{display:flex;align-items:center}.mlTop img{height:24px}
  .mlCuerpo{display:flex;flex-direction:column;flex:1;min-height:0;padding-top:12px}
  .mlNav,.mlPie{display:flex;flex-direction:column;gap:2px}
  .mlPie{margin-top:auto;padding-top:14px;border-top:1px solid #d7d6e4}
  .mlPie:empty{display:none}
  .mlIt{display:flex;align-items:center;gap:12px;width:100%;min-height:44px;padding:0 12px;box-sizing:border-box;border:0;border-radius:10px;background:none;color:#121215;
    text-align:left;text-decoration:none;font:500 15px/1.25 'Bricolage Grotesque',system-ui,sans-serif;cursor:pointer;transition:background .12s}
  .mlIt svg{flex:none;width:20px;height:20px;color:#4b4a59;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}
  .mlIt:hover,.mlIt:focus-visible{background:#f1f0f7}
  .mlIt:focus{outline:none}.mlIt:focus-visible{outline:2px solid #6c58e6;outline-offset:-2px}
  .mlCarpeta:not(:empty){margin:12px 0 0;padding-top:12px;border-top:1px solid #d7d6e4}
  .mlVolver{min-height:48px;padding:8px 12px;font-size:14px;color:#4b4a59}
  .mlVolver span{min-width:0;overflow-wrap:anywhere}
  .mlVolver b{color:#121215;font-weight:600}
  html.mlAbierto{overflow:hidden}
  @media (max-width:640px){.mlBtn{width:38px;height:38px}}
  @media (prefers-reduced-motion:reduce){.mlPanel,.mlFondo{transition:none}}`;

  window.mountMenu = function (button) {
    if (!button) return { showFolder() {}, close() {} };
    if (!document.getElementById("mlCss")) { const st = document.createElement("style"); st.id = "mlCss"; st.textContent = CSS; document.head.appendChild(st); }
    button.classList.add("mlBtn");
    button.type = "button";
    button.innerHTML = iconSvg("menu");
    button.setAttribute("aria-label", "Abrir el menú");
    button.setAttribute("aria-expanded", "false");
    button.setAttribute("aria-controls", "menuLateral");
    button.title = "Menú";
    button.hidden = false;

    const backdrop = document.createElement("div");
    backdrop.className = "mlFondo";
    backdrop.hidden = true;
    const panel = document.createElement("div");
    panel.className = "mlPanel";
    panel.id = "menuLateral";
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-modal", "true");
    panel.setAttribute("aria-label", "Menú");
    panel.hidden = true;
    const link = (href, icon, label) => `<a class="mlIt" href="${href}">${iconSvg(icon)}<span>${escapeHtml(label)}</span></a>`;
    panel.innerHTML = `<div class="mlTop"><button class="mlBtn mlCerrar" type="button" aria-label="Cerrar el menú" aria-expanded="true" aria-controls="menuLateral">${iconSvg("menu")}</button>
      <a href="/" aria-label="Biblioteca"><img src="/logo.svg" alt="felia"></a></div>
      <div class="mlCuerpo">
        <nav class="mlNav" aria-label="Secciones">${SECTIONS.map(s => link(...s)).join("")}</nav>
        <div class="mlCarpeta"></div>
        <div class="mlPie">${window.FELIA_LOCAL ? "" : `<button class="mlIt" type="button" data-salir>${iconSvg("out")}<span>Salir</span></button>`}</div>
      </div>`;
    document.body.append(backdrop, panel);
    const folderBox = panel.querySelector(".mlCarpeta"), logoutButton = panel.querySelector("[data-salir]");
    // Salir: the same as "Cerrar sesión" in the library (clears the session and the cached list)
    if (logoutButton) logoutButton.onclick = () => { ["felia_token", "felia_lista", "felia_cambios", "felia_espacio"].forEach(k => { try { localStorage.removeItem(k); } catch (e) {} }); location.href = "/"; };

    let isOpen = false, timer = null, folders = null, foldersRequest = null;
    const focusableElements = () => [...panel.querySelectorAll("a[href], button:not([disabled])")].filter(x => x.offsetParent !== null);
    function openMenu() {
      if (isOpen) return;
      isOpen = true;
      clearTimeout(timer);
      // the inner ☰ sits right over the outer one; the bar is as tall as the header
      const r = button.getBoundingClientRect(), header = button.closest("header"), menuTop = panel.querySelector(".mlTop");
      if (r.width) menuTop.style.paddingLeft = Math.max(8, Math.round(r.left - parseFloat(getComputedStyle(button).marginLeft || 0))) + "px";
      if (header && header.offsetHeight) menuTop.style.height = header.offsetHeight + "px";
      backdrop.hidden = false; panel.hidden = false;
      void panel.offsetWidth;   // so the entrance animates
      backdrop.classList.add("on"); panel.classList.add("on");
      button.setAttribute("aria-expanded", "true");
      document.documentElement.classList.add("mlAbierto");
      (panel.querySelector(".mlNav .mlIt") || panel.querySelector(".mlCerrar")).focus({ preventScroll: true });
    }
    function closeMenu(restoreFocus = true) {
      if (!isOpen) return;
      isOpen = false;
      backdrop.classList.remove("on"); panel.classList.remove("on");
      button.setAttribute("aria-expanded", "false");
      document.documentElement.classList.remove("mlAbierto");
      timer = setTimeout(() => { backdrop.hidden = true; panel.hidden = true; }, prefersReducedMotion() ? 0 : 240);
      if (restoreFocus) button.focus({ preventScroll: true });
    }
    button.addEventListener("click", () => { isOpen ? closeMenu() : openMenu(); });
    panel.querySelector(".mlCerrar").addEventListener("click", () => closeMenu());
    backdrop.addEventListener("click", () => closeMenu());
    // Esc closes; Tab and Shift+Tab wrap around inside the menu. It listens on window and before everything (capture phase):
    // with the menu open, the page shortcuts do not fire.
    addEventListener("keydown", e => {
      if (!isOpen) return;
      e.stopImmediatePropagation();
      if (e.key === "Escape") { e.preventDefault(); closeMenu(); return; }
      if (e.key === "Tab") {
        const f = focusableElements();
        if (!f.length) return;
        const i = f.indexOf(document.activeElement);
        if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); }
        else if (!e.shiftKey && (i === -1 || i === f.length - 1)) { e.preventDefault(); f[0].focus(); }
      }
    }, true);
    addEventListener("keyup", e => { if (isOpen) e.stopImmediatePropagation(); }, true);
    // tapping a menu link closes it (in case the page does not change)
    panel.addEventListener("click", e => { if (e.target.closest("a[href]")) closeMenu(false); });

    function renderFolderLink(id) {
      const f = id && Array.isArray(folders) ? folders.find(x => x.id === id) : null;
      folderBox.innerHTML = f ? `<a class="mlIt mlVolver" href="/?carpeta=${encodeURIComponent(f.id)}">${iconSvg("folder")}<span>Volver a la carpeta: <b>${escapeHtml(f.name)}</b></span></a>` : "";
    }
    return {
      // the video's folder: shows "Volver a la carpeta: <nombre>" (without a folder, nothing shows)
      async showFolder(id, folderList) {
        if (Array.isArray(folderList)) folders = folderList;
        if (!id) return renderFolderLink(null);
        if (!folders) {
          try {
            foldersRequest = foldersRequest || fetch("/api/folders", { headers: { authorization: "Bearer " + token() } }).then(r => (r.ok ? r.json() : null));
            const fetchedFolders = await foldersRequest;
            if (Array.isArray(fetchedFolders)) folders = fetchedFolders;
          } catch (e) { /* without the list, nothing is shown */ }
          foldersRequest = null;
        }
        renderFolderLink(id);
      },
      close: closeMenu,
    };
  };
})();
