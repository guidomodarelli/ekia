/**
 * The ☰ menu that slides in from the left (owner only): Felia's sections, «Volver a la carpeta» when the video is in a
 * folder and, outside the local Felia, «Salir». It closes when tapping outside, with Esc or with the same button; while
 * it is open Tab stays inside and the page's keys do nothing (it marks itself `data-modal-open`).
 */
import { For, Show, createSignal, onSettled } from "solid-js";
import { Portal, type JSX } from "@solidjs/web";
import type { Folder } from "../../../api/queries/video.ts";
import { mediaMatches } from "../model/media-query.ts";
import styles from "./header.module.css";
import { ariaFlag } from "../model/aria.ts";

/** The sections, as links: the library and the other pages are not in the app yet (they reload). */
const SECTIONS = [
  { href: "/", icon: "video", label: "Biblioteca" },
  { href: "/preproduction", icon: "script", label: "Guiones" },
  { href: "/scale", icon: "scale", label: "Contenido a escala" },
] as const;

/** What «Salir» clears: the session and the library's cached list (the same as the library's «Cerrar sesión»). */
const SIGN_OUT_KEYS = ["felia_token", "felia_lista", "felia_cambios", "felia_espacio"];
/** How long the panel takes to slide out before it leaves the page. */
const CLOSE_ANIMATION_MS = 240;

const ICON_PATHS: Record<(typeof SECTIONS)[number]["icon"] | "menu" | "folder" | "out", JSX.Element> = {
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  video: (
    <>
      <rect x="3" y="5" width="13" height="14" rx="2" />
      <path d="m16 10 5-3v10l-5-3" />
    </>
  ),
  script: (
    <>
      <path d="M7 3h7l4 4v13a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z" />
      <path d="M14 3v4h4M9 12h6M9 16h4" />
    </>
  ),
  scale: (
    <>
      <rect x="3" y="3" width="8" height="8" rx="1.5" />
      <rect x="13" y="3" width="8" height="8" rx="1.5" />
      <rect x="3" y="13" width="8" height="8" rx="1.5" />
      <path d="M17 14v6M14 17h6" />
    </>
  ),
  folder: <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" />,
  out: <path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 17l5-5-5-5M15 12H4" />,
};

const Icon = (props: { name: keyof typeof ICON_PATHS }): JSX.Element => (
  <svg viewBox="0 0 24 24" aria-hidden="true" class={styles.menuIcon}>
    {ICON_PATHS[props.name]}
  </svg>
);

/** «Salir»: the same as «Cerrar sesión» in the library (the session and the cached list go). */
function signOut(): void {
  for (const key of SIGN_OUT_KEYS) {
    try {
      localStorage.removeItem(key);
    } catch (removeError) {
      console.warn(`video-page:signOut no pudo borrar ${key}`, removeError);
    }
  }
  location.href = "/";
}

/**
 * The ☰ button and its panel.
 *
 * @param props the video's folder (if any) and whether this is the local Felia (no «Salir»).
 * @returns the button (the panel goes to the end of `<body>`).
 */
export function VideoMenu(props: { folder: Folder | undefined; isLocal: boolean }): JSX.Element {
  const [open, setOpen] = createSignal(false);
  const [shown, setShown] = createSignal(false);
  let button: HTMLButtonElement | undefined;
  let panel: HTMLDivElement | undefined;
  let hideTimer = 0;

  const openMenu = (): void => {
    clearTimeout(hideTimer);
    setShown(true);
    requestAnimationFrame(() => {
      setOpen(true);
      panel?.querySelector<HTMLElement>("a,button")?.focus({ preventScroll: true });
    });
    document.documentElement.classList.add(styles.menuLocked ?? "");
  };

  const closeMenu = (restoreFocus = true): void => {
    if (!shown()) return;
    setOpen(false);
    document.documentElement.classList.remove(styles.menuLocked ?? "");
    const reducedMotion = mediaMatches("(prefers-reduced-motion: reduce)");
    hideTimer = window.setTimeout(() => setShown(false), reducedMotion ? 0 : CLOSE_ANIMATION_MS);
    if (restoreFocus) button?.focus({ preventScroll: true });
  };

  /** While it is open, Esc closes it and Tab goes around inside it; the page's keys do not fire. */
  const onKey = (event: KeyboardEvent): void => {
    if (!open()) return;
    event.stopImmediatePropagation();
    if (event.key === "Escape") {
      event.preventDefault();
      closeMenu();
      return;
    }
    if (event.key !== "Tab" || !panel) return;
    const focusable = [...panel.querySelectorAll<HTMLElement>("a[href],button:not([disabled])")];
    const index = focusable.indexOf(document.activeElement as HTMLElement);
    if (event.shiftKey && index <= 0) {
      event.preventDefault();
      focusable.at(-1)?.focus();
    } else if (!event.shiftKey && (index === -1 || index === focusable.length - 1)) {
      event.preventDefault();
      focusable[0]?.focus();
    }
  };

  onSettled(() => {
    addEventListener("keydown", onKey, true);
    return () => {
      removeEventListener("keydown", onKey, true);
      clearTimeout(hideTimer);
      document.documentElement.classList.remove(styles.menuLocked ?? "");
    };
  });

  return (
    <>
      <button
        type="button"
        class={styles.menuButton}
        ref={(element) => (button = element)}
        aria-label="Abrir el menú"
        aria-expanded={ariaFlag(open())}
        aria-controls="video-side-menu"
        title="Menú"
        onClick={() => (open() ? closeMenu() : openMenu())}
      >
        <Icon name="menu" />
      </button>
      <Show when={shown()}>
        <Portal mount={document.body}>
          <div class={[styles.menuBackdrop, { [styles.menuOn ?? ""]: open() }]} onClick={() => closeMenu()} />
          <div
            id="video-side-menu"
            class={[styles.menuPanel, { [styles.menuOn ?? ""]: open() }]}
            ref={(element) => (panel = element)}
            role="dialog"
            aria-modal="true"
            aria-label="Menú"
            data-modal-open
            onClick={(event) => {
              if ((event.target as HTMLElement).closest("a[href]")) closeMenu(false);
            }}
          >
            <div class={styles.menuTop}>
              <button
                type="button"
                class={styles.menuButton}
                aria-label="Cerrar el menú"
                aria-expanded="true"
                aria-controls="video-side-menu"
                onClick={() => closeMenu()}
              >
                <Icon name="menu" />
              </button>
              <a href="/" aria-label="Biblioteca">
                <img src="/logo.svg" alt="felia" class={styles.menuLogo} />
              </a>
            </div>
            <div class={styles.menuBody}>
              <nav class={styles.menuNav} aria-label="Secciones">
                <For each={SECTIONS}>
                  {(section) => (
                    <a class={styles.menuLink} href={section.href}>
                      <Icon name={section.icon} />
                      <span>{section.label}</span>
                    </a>
                  )}
                </For>
              </nav>
              <Show when={props.folder}>
                {(folder) => (
                  <div class={styles.menuFolder}>
                    <a
                      class={`${styles.menuLink} ${styles.menuBack}`}
                      href={`/?carpeta=${encodeURIComponent(folder().id)}`}
                    >
                      <Icon name="folder" />
                      <span>
                        Volver a la carpeta: <b>{folder().name}</b>
                      </span>
                    </a>
                  </div>
                )}
              </Show>
              <Show when={!props.isLocal}>
                <div class={styles.menuFooter}>
                  <button type="button" class={styles.menuLink} onClick={signOut}>
                    <Icon name="out" />
                    <span>Salir</span>
                  </button>
                </div>
              </Show>
            </div>
          </div>
        </Portal>
      </Show>
    </>
  );
}
