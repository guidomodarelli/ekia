/**
 * The folders of the library's home (or a folder's subfolders), like Drive but as rows, not cards: each with its
 * name, how many videos it has, when the last one arrived and its three newest thumbnails. Videos can be dropped on a
 * row. Below, «Nueva carpeta» (or «Nueva subcarpeta») and, at the home, «Nuevo proyecto» (Contenido a escala).
 */
import { Link } from "@tanstack/react-router";
import { Button } from "../../../ui/button.tsx";
import type { Folder, LibraryVideo } from "../../api/queries/library.ts";
import { DROP_FOLDER_ATTRIBUTE } from "../../components/app-sidebar.tsx";
import { FolderIcon, PlusIcon, ScaleIcon } from "../../components/icons.tsx";
import { plural, timeAgo } from "./library-format.ts";
import { newestFirst, videosInside } from "./library-model.ts";
import { SectionHeading } from "./section-heading.tsx";

/** How many thumbnails each folder row shows. */
const THUMBNAILS_PER_FOLDER = 3;

/**
 * The folders section.
 *
 * @param props the folders to show, whose children they are, all the videos and folders (for the counts) and the
 *   section's actions.
 * @returns the section.
 */
export function FolderRows({
  parentId,
  list,
  videos,
  folders,
  onNewFolder,
  onNewProject,
}: {
  parentId: string | null;
  list: readonly Folder[];
  videos: readonly LibraryVideo[];
  folders: readonly Folder[];
  onNewFolder: () => void;
  onNewProject: () => void;
}) {
  const title = parentId ? "Subcarpetas" : "Carpetas";
  return (
    <section className="mt-8.5">
      <SectionHeading title={title} count={list.length} />
      {list.length ? (
        <ul className="m-0 list-none border-t border-border p-0" aria-label={title}>
          {list.map((folder) => {
            const inside = newestFirst(videosInside(folder.id, videos, folders));
            const newest = inside[0];
            return (
              <li key={folder.id} className="border-b border-border">
                <Link
                  to="/"
                  search={{ carpeta: folder.id }}
                  {...{ [DROP_FOLDER_ATTRIBUTE]: folder.id }}
                  className="flex min-h-15 items-center gap-3.5 px-2 py-2.5 text-inherit no-underline transition-colors hover:bg-muted data-[drop-active]:bg-primary/10 data-[drop-active]:text-primary motion-reduce:transition-none"
                >
                  <FolderIcon className="size-5 flex-none text-muted-foreground" />
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="truncate text-[15px] font-medium">{folder.name}</span>
                    <span className="text-xs text-muted-foreground">
                      {plural(inside.length, "video", "videos")}
                      {newest ? ` · ${timeAgo(newest.created)}` : ""}
                    </span>
                  </span>
                  <span className="flex flex-none gap-1" aria-hidden="true">
                    {inside.slice(0, THUMBNAILS_PER_FOLDER).map((video) => (
                      <span
                        key={video.vid}
                        className="aspect-[16/10] w-11 rounded bg-muted bg-cover bg-center bg-no-repeat md:w-16"
                        style={{ backgroundImage: `url('/thumb/${video.vid}')` }}
                      />
                    ))}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      ) : null}
      <div className="mt-2.5 flex flex-wrap gap-x-5 gap-y-1">
        <Button variant="ghost" onClick={onNewFolder}>
          <PlusIcon className="size-4" />
          {parentId ? "Nueva subcarpeta" : "Nueva carpeta"}
        </Button>
        {parentId ? null : (
          <Button
            variant="ghost"
            title="Cargá el crudo y Claude lo corta en muchos videos (Contenido a escala)"
            onClick={onNewProject}
          >
            <ScaleIcon className="size-4" />
            Nuevo proyecto
          </Button>
        )}
      </div>
    </section>
  );
}
