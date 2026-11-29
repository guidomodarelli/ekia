/**
 * The list's preview (Space, like Finder's Quick Look): the video big without leaving the list. Space or Escape
 * closes it, ↑↓ go to the next one and Enter opens its page (the page handles the keys).
 */
import { onCleanup } from "solid-js";
import type { JSX } from "@solidjs/web";
import type { LibraryVideo } from "../../api/queries/library.ts";
import styles from "./library.module.css";

/**
 * The preview of one video.
 *
 * @param props the video and what closing does.
 * @returns the layer.
 */
export function VideoPreview(props: { video: LibraryVideo; onClose: () => void }): JSX.Element {
  let player: HTMLVideoElement | undefined;
  onCleanup(() => {
    if (!player) return;
    player.pause();
    player.removeAttribute("src");
    player.load();
  });
  return (
    <div
      class={`modal ${styles.preview}`}
      role="dialog"
      aria-modal="true"
      aria-label={`Vista previa de «${props.video.title || "Sin título"}»`}
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) props.onClose();
      }}
    >
      <div class={styles.previewBox}>
        <div class={styles.previewHead}>
          <span class={styles.previewTitle}>{props.video.title || "Sin título"}</span>
          <span class={styles.previewKeys}>Espacio cierra · ↑↓ pasan · Enter abre</span>
          <button type="button" class={styles.previewClose} aria-label="Cerrar" onClick={() => props.onClose()}>
            ×
          </button>
        </div>
        <video
          ref={(element) => {
            player = element;
          }}
          class={styles.previewVideo}
          autoplay
          src={`/raw/${props.video.vid}`}
          poster={`/thumb/${props.video.vid}`}
          controls
          playsinline
        />
      </div>
    </div>
  );
}
