/**
 * The keyboard help (the ? key and the rail's ? button): the same shortcuts as the new Felia. J K L and I still work,
 * but are not shown. A modal surface: the focus goes to «Listo», Tab does not leave it and Esc closes it (the page's
 * keyboard handles Esc and Tab while it is open).
 */
import { For, onSettled } from "solid-js";
import type { JSX } from "@solidjs/web";
import styles from "./help.module.css";

/** Each shortcut and what it does, in the order of the help. */
const SHORTCUTS: readonly { keys: string; does: string; navigationOnly?: boolean }[] = [
  { keys: "Espacio", does: "Reproducir o pausar" },
  { keys: "A · S · D", does: "Atrás · play o pausa · adelante. Cada toque de A o D va más rápido" },
  { keys: "← →", does: "Un cuadro atrás o adelante" },
  { keys: "Q · E", does: "Entrada y salida: dónde empieza y dónde termina" },
  { keys: "W", does: "Bien o mal: nada → bien → mal" },
  { keys: "C · R · O", does: "Comentario anclado · rectángulo · círculo" },
  { keys: "F · P · T", does: "Flecha · lápiz · texto" },
  { keys: "V", does: "Llenar la ventana con el video (Esc para salir). Doble clic en el video: pantalla completa" },
  { keys: "⌃ Control", does: "Dictar (un toque o mantener)" },
  {
    keys: "[ · ]",
    does: "Video anterior · siguiente de la carpeta (también Shift+← →)",
    navigationOnly: true,
  },
  { keys: "⌘Z", does: "Deshacer el último trazo sin enviar" },
  { keys: "Esc", does: "Soltar la herramienta o cerrar esta ventana" },
  { keys: "?", does: "Ver estos atajos" },
];

/**
 * The help window.
 *
 * @param props whether the video has «Anterior» and «Siguiente», and how to close it.
 * @returns the dialog.
 */
export function ShortcutsDialog(props: { hasNavigation: boolean; onClose: () => void }): JSX.Element {
  let doneButton: HTMLButtonElement | undefined;
  onSettled(() => {
    const returnFocus = document.activeElement as HTMLElement | null;
    doneButton?.focus({ preventScroll: true });
    return () => returnFocus?.focus?.({ preventScroll: true });
  });
  return (
    <div
      class={styles.backdrop}
      data-modal-open
      onClick={(event) => {
        if (event.target === event.currentTarget) props.onClose();
      }}
    >
      <div class={styles.dialog} role="dialog" aria-modal="true" aria-labelledby="video-shortcuts-title">
        <p class="label">Atajos de teclado</p>
        <h2 id="video-shortcuts-title" class={`font-serif ${styles.dialogTitle}`}>
          Más rápido con el teclado
        </h2>
        <dl class={styles.keys}>
          <For each={SHORTCUTS.filter((shortcut) => !shortcut.navigationOnly || props.hasNavigation)}>
            {(shortcut) => (
              <>
                <dt>
                  <kbd>{shortcut.keys}</kbd>
                </dt>
                <dd>{shortcut.does}</dd>
              </>
            )}
          </For>
        </dl>
        <button
          type="button"
          class={`btn-ink ${styles.done}`}
          ref={(element) => (doneButton = element)}
          onClick={() => props.onClose()}
        >
          Listo
        </button>
      </div>
    </div>
  );
}
