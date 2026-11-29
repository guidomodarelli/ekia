/**
 * The trash (28/11/2026): deleted videos stay 30 days, with «Recuperar» and «Borrar del todo». Read when opened.
 */
import { useQuery, useQueryClient } from "@tanstack/solid-query";
import { For, Match, Show, Switch, createUniqueId, onSettled } from "solid-js";
import type { JSX } from "@solidjs/web";
import { useApi } from "../../api/api-context.tsx";
import { LIBRARY_KEYS, trashQuery, type TrashListing } from "../../api/queries/library.ts";
import { ApiErrorNotice } from "../../components/api-error-notice.tsx";
import { useLibrary } from "./library-context.tsx";
import styles from "./library.module.css";

const DAY_MS = 864e5;

/** Days until a deleted video is deleted for good. */
const daysLeft = (deletedAt: string, keptDays: number): number =>
  Math.max(0, Math.ceil((Date.parse(deletedAt) + keptDays * DAY_MS - Date.now()) / DAY_MS));

/**
 * The trash's dialog.
 *
 * @param props what closing does.
 * @returns the dialog.
 */
export function TrashDialog(props: { onClose: () => void }): JSX.Element {
  const api = useApi();
  const queryClient = useQueryClient();
  const library = useLibrary();
  const trash = useQuery(() => ({ ...trashQuery(api), staleTime: 0 }));
  const titleId = createUniqueId();
  let closeButton: HTMLButtonElement | undefined;
  const dropFromList = (vid: string) =>
    queryClient.setQueryData<TrashListing>(LIBRARY_KEYS.trash, (listing) =>
      listing ? { ...listing, videos: listing.videos.filter((video) => video.vid !== vid) } : listing,
    );
  onSettled(() => {
    closeButton?.focus();
  });
  return (
    <div
      class="modal"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) props.onClose();
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") props.onClose();
      }}
    >
      <div class={`sheet ${styles.trashSheet}`} role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <div class={styles.trashHead}>
          <h2 id={titleId} class={`font-serif ${styles.trashTitle}`}>
            Papelera
          </h2>
          <button
            type="button"
            ref={(element) => {
              closeButton = element;
            }}
            class="btn-line"
            onClick={() => props.onClose()}
          >
            Cerrar
          </button>
        </div>
        <Switch>
          <Match when={trash.isPending}>
            <p class={styles.trashText}>Leyendo la papelera…</p>
          </Match>
          <Match when={trash.isError}>
            <ApiErrorNotice title="No se pudo abrir la papelera." error={trash.error} onRetry={() => trash.refetch()} />
          </Match>
          <Match when={trash.isSuccess && trash.data}>
            {(listing) => (
              <>
                <p class={styles.trashText}>
                  {listing().videos.length
                    ? `Se borran del todo ${listing().days} días después de ir a la papelera.`
                    : "La papelera está vacía."}
                </p>
                <Show when={listing().videos.length}>
                  <ul class={styles.trashList}>
                    <For each={listing().videos} keyed={(video) => video.vid}>
                      {(video) => {
                        const left = () => daysLeft(video().trashedAt, listing().days);
                        return (
                          <li class={styles.trashItem}>
                            <img
                              src={`/thumb/${video().vid}`}
                              alt=""
                              class={styles.trashThumb}
                              onError={(event) => (event.currentTarget.style.visibility = "hidden")}
                            />
                            <div class={styles.trashInfo}>
                              <p class={styles.trashName}>{video().title || "Video"}</p>
                              <p class={styles.trashMeta}>
                                {video().comments
                                  ? `${video().comments} comentario${video().comments === 1 ? "" : "s"} · `
                                  : ""}
                                se borra en {left()} día{left() === 1 ? "" : "s"}
                              </p>
                            </div>
                            <button
                              type="button"
                              class={`btn-line ${styles.trashAction}`}
                              onClick={async () => {
                                await library.actions.restoreVideos([video().vid]);
                                dropFromList(video().vid);
                              }}
                            >
                              Recuperar
                            </button>
                            <button
                              type="button"
                              class={styles.trashPurge}
                              onClick={async () => {
                                if (await library.actions.purgeVideo(video())) dropFromList(video().vid);
                              }}
                            >
                              Borrar del todo
                            </button>
                          </li>
                        );
                      }}
                    </For>
                  </ul>
                </Show>
              </>
            )}
          </Match>
        </Switch>
      </div>
    </div>
  );
}
