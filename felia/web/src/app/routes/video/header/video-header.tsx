/**
 * The video page's header: the ☰ that opens Felia's sidebar as a panel (owner, with the video's folder marked), the logo,
 * «Descargar», «Copiar link» and the ⋯ menu (owner: show the file in its folder on the computer, delete the video).
 */
import { useQueryClient } from "@tanstack/solid-query";
import { Link, useNavigate } from "@tanstack/solid-router";
import { Show, createSignal, onSettled } from "solid-js";
import { Portal, type JSX } from "@solidjs/web";
import { LIBRARY_KEYS, type LibraryVideo } from "../../../api/queries/library.ts";
import type { RevealStatus } from "../../../api/queries/video.ts";
import { VIDEO_ATTENTIVE_TEXTS } from "../../../../comun/attentive-status.ts";
import { useAttentiveResponse } from "../../../components/claude-attentive-dock.tsx";
import { SidebarMenuButton, SidebarPanel, createSidebarPanel } from "../../../components/sidebar-panel.tsx";
import { listenForDismiss } from "../state/dismiss.ts";
import { personMessage, useReview } from "../state/review-context.ts";
import styles from "./header.module.css";
import { ariaFlag } from "../model/aria.ts";

/** How long «Mostrar en Finder» waits for Claude atento to open the folder, asking once a second. */
const REVEAL_POLL_SECONDS = 25;
/** «Mostrar en Finder» tells the background program to ask more often at most once a minute. */
const REVEAL_FAST_EVERY_MS = 60_000;

const isWindows = (): boolean => /Win/.test(navigator.platform || navigator.userAgent);

/**
 * The header.
 *
 * @returns the header.
 */
export function VideoHeader(): JSX.Element {
  const review = useReview();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const attentive = useAttentiveResponse();
  const sidebar = createSidebarPanel();
  const [moreOpen, setMoreOpen] = createSignal(false);
  const [revealNotice, setRevealNotice] = createSignal<string | null>(null);
  let revealTimer = 0;
  let lastFastReveal = 0;
  let moreBox: HTMLDivElement | undefined;
  const finderLabel = isWindows() ? "Mostrar en el Explorador" : "Mostrar en Finder";

  const notice = (text: string, durationMs = 60_000): void => {
    setRevealNotice(text);
    clearTimeout(revealTimer);
    revealTimer = window.setTimeout(() => setRevealNotice(null), durationMs);
  };

  /** When the page opens and when the ⋯ menu opens: the background program polls every 2 s for 2 min. */
  const revealSoon = (): void => {
    if (!review.isOwner || Date.now() - lastFastReveal < REVEAL_FAST_EVERY_MS) return;
    lastFastReveal = Date.now();
    review.calls
      .revealFast()
      .catch((revealError: unknown) =>
        console.warn("video-page:revealSoon POST /api/atento/revelar falló", revealError),
      );
  };

  const showInFolder = async (): Promise<void> => {
    setMoreOpen(false);
    const state = attentive();
    if (state && !state.prendido) return notice(VIDEO_ATTENTIVE_TEXTS.carpetaPrendelo, 6000);
    notice("Buscándolo en tu compu…");
    let request;
    try {
      request = await review.calls.reveal();
    } catch (revealError) {
      console.error(`video-page:showInFolder POST /api/atento/revelar falló para el video ${review.vid}`, revealError);
      return notice(`No se pudo pedir la carpeta. ${personMessage(revealError)}`, 6000);
    }
    if (!request.id) return notice(VIDEO_ATTENTIVE_TEXTS.carpetaPrendelo, 6000);
    if (!request.escuchando && !request.trabajando) return notice(VIDEO_ATTENTIVE_TEXTS.carpetaNoResponde, 6000);
    for (let attempt = 0; attempt < REVEAL_POLL_SECONDS; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      const status = await review.calls.revealStatus(request.id).catch((statusError: unknown) => {
        console.warn(`video-page:showInFolder GET /api/atento/revelar?id=${request.id} falló`, statusError);
        return {} as RevealStatus;
      });
      if (status.estado === "abierto")
        return notice(isWindows() ? "Listo: está abierto en el Explorador." : "Listo: está abierto en Finder.", 4000);
      if (status.estado === "no_esta")
        return notice("Este video no está en esta compu (se subió desde otra o lo moviste).", 6000);
      if (status.estado === "vencido") break;
    }
    notice("Claude atento no respondió a tiempo. Probá de nuevo en unos segundos.", 6000);
  };

  const deleteVideo = async (): Promise<void> => {
    setMoreOpen(false);
    const question =
      "¿Borrar este video? Va a la papelera con sus comentarios: lo podés recuperar durante 30 días desde «Papelera», en la biblioteca.";
    if (!confirm(question)) return;
    try {
      await review.calls.deleteVideo();
      // back to the library with the router; the deleted video leaves its list before it asks Felia again
      queryClient.setQueryData<LibraryVideo[]>(LIBRARY_KEYS.videos, (rows) =>
        rows?.filter((row) => row.vid !== review.vid),
      );
      void navigate({ to: "/" });
    } catch (deleteError) {
      console.error(`video-page:deleteVideo DELETE /api/videos/${review.vid} falló`, deleteError);
      review.toast(`No se pudo borrar el video. ${personMessage(deleteError)}`, 6000);
    }
  };

  const copyLink = (): void => {
    const link = location.origin + location.pathname;
    navigator.clipboard?.writeText(link).then(
      () => review.toast("Link copiado"),
      (copyError: unknown) => {
        console.warn("video-page:copyLink el navegador no dejó copiar", copyError);
        review.toast("No se pudo copiar el link");
      },
    );
  };

  onSettled(() => {
    revealSoon();
    const stopDismiss = listenForDismiss(
      () => moreBox,
      () => setMoreOpen(false),
    );
    return () => {
      clearTimeout(revealTimer);
      stopDismiss();
    };
  });

  const downloadHidden = () => !review.isOwner && !review.settings().dl;

  return (
    <header class={styles.header}>
      <div class={styles.bar}>
        <Show when={review.isOwner}>
          <SidebarMenuButton panel={sidebar} mode="always" />
          {/* to <body>: the header's backdrop-filter would hold a fixed panel inside it */}
          <Portal mount={document.body}>
            <SidebarPanel
              panel={sidebar}
              mode="always"
              sidebar={{ active: "library", currentFolderId: review.meta().folder ?? null }}
            />
          </Portal>
        </Show>
        <Link to="/" class={styles.logo} aria-label="Biblioteca">
          <img src="/logo.svg" alt="felia" />
        </Link>
        <Show when={!downloadHidden()}>
          <a
            class={`btn-line ${styles.headerButton}`}
            href={`/raw/${review.vid}?download=1`}
            title={review.isOwner && !review.settings().dl ? "Descargar (oculto para los demás)" : undefined}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
              <path d="M12 4v11m0 0-4-4m4 4 4-4M5 20h14" />
            </svg>
            <span class={styles.wideOnly}>Descargar</span>
            <span class={styles.srOnly}>Descargar el video</span>
          </a>
        </Show>
        <button type="button" class={`btn-ink ${styles.headerButton} ${styles.copy}`} onClick={copyLink}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
            <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />
          </svg>
          Copiar link
        </button>
        <Show when={review.isOwner}>
          <div class={styles.more} ref={(element) => (moreBox = element)}>
            <button
              type="button"
              class={`btn-line ${styles.moreButton}`}
              aria-label="Más opciones"
              aria-haspopup="menu"
              aria-expanded={ariaFlag(moreOpen())}
              onClick={() => {
                setMoreOpen(!moreOpen());
                revealSoon();
              }}
            >
              <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <circle cx="5" cy="12" r="1.8" />
                <circle cx="12" cy="12" r="1.8" />
                <circle cx="19" cy="12" r="1.8" />
              </svg>
            </button>
            <Show when={moreOpen()}>
              <div class={styles.menu} role="menu">
                <button type="button" class={styles.menuItem} role="menuitem" onClick={() => void showInFolder()}>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
                    <path d="M3 7.5A2.5 2.5 0 0 1 5.5 5H9l2 2h7.5A2.5 2.5 0 0 1 21 9.5v7a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 16.5z" />
                  </svg>
                  {finderLabel}
                </button>
                <button
                  type="button"
                  class={`${styles.menuItem} ${styles.menuDanger}`}
                  role="menuitem"
                  onClick={() => void deleteVideo()}
                >
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
                    <path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" />
                  </svg>
                  Borrar video
                </button>
              </div>
            </Show>
          </div>
        </Show>
      </div>
      <Show when={revealNotice()}>
        {(text) => (
          <div class={styles.revealNotice} role="status">
            {text()}
          </div>
        )}
      </Show>
    </header>
  );
}
