/**
 * The folders of the library's home (or a folder's subfolders), like Drive but as rows, not cards: each with its
 * name, how many videos it has, when the last one arrived and its three newest thumbnails. Videos can be dropped on a
 * row. Below, «Nueva carpeta» (or «Nueva subcarpeta») and, at the home, «Nuevo proyecto» (Contenido a escala).
 */
import { Link } from "@tanstack/solid-router";
import { For, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import type { Folder, LibraryVideo } from "../../api/queries/library.ts";
import { DROP_FOLDER_ATTRIBUTE } from "../../components/app-sidebar.tsx";
import { FolderIcon, PlusIcon, ScaleIcon } from "../../components/icons.tsx";
import { plural, timeAgo } from "./library-format.ts";
import { newestFirst, videosInside } from "./library-model.ts";
import { SectionHeading } from "./section-heading.tsx";
import styles from "./library.module.css";

/** How many thumbnails each folder row shows. */
const THUMBNAILS_PER_FOLDER = 3;

/**
 * The folders section.
 *
 * @param props the folders to show, whose children they are, all the videos and folders (for the counts) and the
 *   section's actions.
 * @returns the section.
 */
export function FolderRows(props: {
  parentId: string | null;
  list: Folder[];
  videos: readonly LibraryVideo[];
  folders: readonly Folder[];
  onNewFolder: () => void;
  onNewProject: () => void;
}): JSX.Element {
  const title = () => (props.parentId ? "Subcarpetas" : "Carpetas");
  return (
    <section class={styles.section}>
      <SectionHeading title={title()} count={props.list.length} />
      <Show when={props.list.length}>
        <ul class={styles.folderList} aria-label={title()}>
          <For each={props.list} keyed={(folder) => folder.id}>
            {(folder) => {
              const inside = () => newestFirst(videosInside(folder().id, props.videos, props.folders));
              return (
                <li>
                  <Link
                    to="/"
                    search={{ carpeta: folder().id }}
                    class={styles.folderRow}
                    {...{ [DROP_FOLDER_ATTRIBUTE]: folder().id }}
                  >
                    <FolderIcon class={styles.folderIcon} />
                    <span class={styles.folderText}>
                      <span class={styles.folderName}>{folder().name}</span>
                      <span class={styles.folderMeta}>
                        {plural(inside().length, "video", "videos")}
                        {inside()[0] ? ` · ${timeAgo(inside()[0]!.created)}` : ""}
                      </span>
                    </span>
                    <span class={styles.folderStrip} aria-hidden="true">
                      <For each={inside().slice(0, THUMBNAILS_PER_FOLDER)}>
                        {(video) => <span style={{ "background-image": `url('/thumb/${video.vid}')` }} />}
                      </For>
                    </span>
                  </Link>
                </li>
              );
            }}
          </For>
        </ul>
      </Show>
      <div class={styles.folderActions}>
        <button type="button" class={styles.textAction} onClick={() => props.onNewFolder()}>
          <PlusIcon class={styles.smallIcon} />
          {props.parentId ? "Nueva subcarpeta" : "Nueva carpeta"}
        </button>
        <Show when={!props.parentId}>
          <button
            type="button"
            class={styles.textAction}
            title="Cargá el crudo y Claude lo corta en muchos videos (Contenido a escala)"
            onClick={() => props.onNewProject()}
          >
            <ScaleIcon class={styles.smallIcon} />
            Nuevo proyecto
          </button>
        </Show>
      </div>
    </section>
  );
}
