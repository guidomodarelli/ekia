/**
 * The settings tab (owner only): what the others can do with the link (see the transcript, comment, download; saved on
 * the video, everything allowed when missing), and the video's place in the library (its folder, pinned on top).
 */
import { useQuery } from "@tanstack/solid-query";
import { For } from "solid-js";
import type { JSX } from "@solidjs/web";
import { useApi } from "../../../api/api-context.tsx";
import { foldersQuery } from "../../../api/queries/video.ts";
import type { ShareSettings } from "../model/video-meta.ts";
import { useReview } from "../state/review-context.ts";
import styles from "./settings.module.css";

/** Each setting: its switch and what the toast says when it is off and on. */
const SHARE_SETTINGS: readonly { key: keyof ShareSettings; label: string; off: string; on: string }[] = [
  {
    key: "tx",
    label: "Mostrar la transcripción",
    off: "La transcripción queda oculta para los demás",
    on: "Transcripción visible",
  },
  { key: "com", label: "Permitir comentarios", off: "Comentarios cerrados para los demás", on: "Comentarios abiertos" },
  { key: "dl", label: "Permitir descargar", off: "Descargar queda oculto para los demás", on: "Descarga permitida" },
];

/**
 * The pane.
 *
 * @returns the settings.
 */
export function SettingsPane(): JSX.Element {
  const review = useReview();
  const api = useApi();
  const folders = useQuery(() => foldersQuery(api));

  const changeSetting = async (setting: (typeof SHARE_SETTINGS)[number], value: boolean): Promise<void> => {
    const previous = review.meta().settings;
    review.setMeta((meta) => ({ ...meta, settings: { ...review.settings(), [setting.key]: value } }));
    const meta = await review.save(
      () => review.calls.changeMeta({ settings: { [setting.key]: value } }),
      "No se pudo guardar el ajuste.",
    );
    if (meta) review.toast(value ? setting.on : setting.off);
    else review.setMeta((current) => ({ ...current, ...(previous ? { settings: previous } : { settings: {} }) }));
  };

  const moveTo = async (folder: string): Promise<void> => {
    const meta = await review.save(() => review.calls.changeMeta({ folder: folder || null }), "No se pudo mover.");
    if (!meta) return;
    const name = folders.isSuccess ? folders.data?.find((item) => item.id === folder)?.name : undefined;
    review.toast(folder ? `Movido a ${name ?? "la carpeta"}` : "Movido a la Biblioteca");
  };

  const togglePinned = async (): Promise<void> => {
    const meta = await review.save(
      () => review.calls.changeMeta({ pinned: !review.meta().pinnedAt }),
      "No se pudo guardar.",
    );
    if (meta) review.toast(meta.pinnedAt ? "Fijado arriba en la biblioteca" : "Desfijado");
  };

  return (
    <div class={styles.pane}>
      <p class="label">Para los demás</p>
      <For each={SHARE_SETTINGS}>
        {(setting) => (
          <label class={styles.row}>
            <span>{setting.label}</span>
            <span class={`sw ${styles.switch}`}>
              <input
                type="checkbox"
                checked={review.settings()[setting.key]}
                onChange={(event) => void changeSetting(setting, event.currentTarget.checked)}
              />
              <span />
            </span>
          </label>
        )}
      </For>
      <div class={styles.separator} />
      <p class="label">Biblioteca</p>
      <div class={styles.library}>
        <label class={styles.folder}>
          <span class={styles.folderLabel}>Carpeta</span>
          <select onChange={(event) => void moveTo(event.currentTarget.value)}>
            <option value="" selected={!review.meta().folder}>
              Biblioteca (sin carpeta)
            </option>
            <For each={folders.isSuccess ? (folders.data ?? []) : []}>
              {(folder) => (
                <option value={folder.id} selected={folder.id === review.meta().folder}>
                  {folder.name}
                </option>
              )}
            </For>
          </select>
        </label>
        <button type="button" class={`btn-line ${styles.pin}`} onClick={() => void togglePinned()}>
          {review.meta().pinnedAt ? "Desfijar" : "Fijar arriba"}
        </button>
      </div>
    </div>
  );
}
