/**
 * The bar at the bottom while videos are selected (like Loom): move, pin, status, copy links, delete, cancel. The
 * status menu shows its options disabled, with the reason, while Claude has one of the chosen videos (the server
 * answers 409 too).
 */
import type { JSX } from "@solidjs/web";
import { busyVideoIds, statusLockedText, type AttentiveResponse } from "../../../comun/attentive-status.ts";
import type { LibraryVideo } from "../../api/queries/library.ts";
import { FolderIcon, LinkIcon, PinIcon, StatusIcon, TrashIcon } from "../../components/icons.tsx";
import { useLibrary } from "./library-context.tsx";
import { plural } from "./library-format.ts";
import { STATUSES } from "./library-model.ts";
import type { MenuEntry } from "./popup-menu.tsx";
import styles from "./library.module.css";

/**
 * The bar.
 *
 * @param props the videos (to know which are pinned), Claude atento's answer (for the lock) and «Mover a»'s entries.
 * @returns the toolbar.
 */
export function BulkBar(props: {
  videos: readonly LibraryVideo[];
  attentive: AttentiveResponse | null;
  moveEntries: (vids: string[]) => MenuEntry[];
}): JSX.Element {
  const library = useLibrary();
  const chosen = () => library.selection.ids();
  const allPinned = () =>
    chosen().length > 0 && chosen().every((vid) => props.videos.find((video) => video.vid === vid)?.pinnedAt);
  const statusMenu = (): MenuEntry[] => {
    const vids = chosen();
    const busy = busyVideoIds(props.attentive, vids);
    const locked = busy.length > 0;
    return [
      { kind: "title", text: "Cambiar estado" },
      ...(locked ? [{ kind: "note", text: statusLockedText(busy.length, vids.length) } as const] : []),
      ...STATUSES.map((status): MenuEntry => ({
        kind: "item",
        label: status.label,
        dot: status.color,
        disabled: locked,
        run: () => void library.actions.setStatus(vids, status.value),
      })),
      { kind: "separator" },
      { kind: "item", label: "Sin estado", disabled: locked, run: () => void library.actions.setStatus(vids, null) },
    ];
  };
  return (
    <div class={styles.bulk} role="toolbar" aria-label="Videos seleccionados">
      <span class={styles.bulkCount}>
        {plural(chosen().length, "video", "videos")} seleccionado{chosen().length === 1 ? "" : "s"}
      </span>
      <button
        type="button"
        aria-label="Mover"
        onClick={(event) => library.menu.open(event.currentTarget, props.moveEntries(chosen()))}
      >
        <FolderIcon />
        <span class={styles.bulkLabel}>Mover</span>
      </button>
      <button
        type="button"
        aria-label={allPinned() ? "Desfijar" : "Fijar"}
        onClick={() => void library.actions.setPinned(chosen(), !allPinned())}
      >
        <PinIcon />
        <span class={styles.bulkLabel}>{allPinned() ? "Desfijar" : "Fijar"}</span>
      </button>
      <button
        type="button"
        aria-label="Estado"
        onClick={(event) => library.menu.open(event.currentTarget, statusMenu())}
      >
        <StatusIcon />
        <span class={styles.bulkLabel}>Estado</span>
      </button>
      <button type="button" aria-label="Copiar links" onClick={() => void library.actions.copyLinks(chosen())}>
        <LinkIcon />
        <span class={styles.bulkLabel}>Copiar links</span>
      </button>
      <button
        type="button"
        class={styles.bulkDelete}
        aria-label="Borrar"
        onClick={() => void library.actions.deleteVideos(chosen())}
      >
        <TrashIcon />
        <span class={styles.bulkLabel}>Borrar</span>
      </button>
      <button type="button" class={styles.bulkCancel} onClick={() => library.selection.clear()}>
        Cancelar
      </button>
    </div>
  );
}
