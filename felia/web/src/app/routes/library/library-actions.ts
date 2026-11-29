/**
 * What the library changes in Felia: move, pin, status, delete (to the trash) and restore videos (`POST
 * /api/videos/bulk`), and create, rename and delete folders. The bulk changes show at once and go back if Felia
 * refuses them (with its reason, like the 409 while Claude has a video); every outcome reaches the person as a notice.
 */
import { useMutation, useQueryClient } from "@tanstack/solid-query";
import { useApi } from "../../api/api-context.tsx";
import {
  LIBRARY_KEYS,
  type BulkAction,
  type BulkRequest,
  type Folder,
  type LibraryVideo,
  type VideoStatus,
} from "../../api/queries/library.ts";
import { messageForPerson } from "../../components/api-error-notice.tsx";
import type { Dialogs } from "./dialogs.tsx";
import { plural } from "./library-format.ts";
import { folderDeleteText, folderName, newestFirst, parentOf } from "./library-model.ts";
import type { Selection } from "./selection.ts";
import type { Toaster } from "./toaster.tsx";

/** One bulk change: the request, how it looks on the page meanwhile, and what to say when Felia accepts it. */
interface BulkChange {
  request: BulkRequest;
  /** The list as it should look right away (`undefined`: wait for Felia, nothing shows before). */
  optimistic?: (videos: LibraryVideo[]) => LibraryVideo[];
  done: () => void;
  /** What to say when it fails, before Felia's reason. */
  failure: string;
}

/** What the page needs from outside to act. */
export interface LibraryActionsDeps {
  toaster: Toaster;
  dialogs: Dialogs;
  selection: Selection;
  videos: () => LibraryVideo[];
  folders: () => Folder[];
  /** Goes to a folder (or the library's home) after deleting the open one. */
  goToFolder: (folderId: string | null) => void;
}

/** A `POST /api/videos/bulk` body. */
const request = (action: BulkAction, vids: string[], value: string | null = null): BulkRequest => ({
  vids,
  action,
  value,
});

/** A change applied to some videos of the list, the rest as they are. */
const changeEach =
  (vids: readonly string[], change: (video: LibraryVideo) => LibraryVideo) =>
  (videos: LibraryVideo[]): LibraryVideo[] =>
    videos.map((video) => (vids.includes(video.vid) ? change(video) : video));

/** The link the person shares for a video. */
export const videoLink = (vid: string): string => `${location.origin}/v/${vid}`;

/**
 * Copies a text to the clipboard.
 *
 * @param text what to copy.
 * @returns whether the browser let it.
 */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (clipboardError) {
    console.warn("library-actions:copyText el navegador no dejó copiar", clipboardError);
    return false;
  }
}

/**
 * The library's actions. Call it inside the page's component (it uses TanStack Query's client and mutations).
 *
 * @param deps the notices, dialogs, selection, the current data and how to go to a folder.
 * @returns the actions.
 */
export function useLibraryActions(deps: LibraryActionsDeps) {
  const api = useApi();
  const queryClient = useQueryClient();
  const setVideos = (change: (videos: LibraryVideo[]) => LibraryVideo[]) =>
    queryClient.setQueryData<LibraryVideo[]>(LIBRARY_KEYS.videos, (videos) => (videos ? change(videos) : videos));
  const bulk = useMutation(() => ({
    mutationKey: ["library", "bulk"],
    mutationFn: (body: BulkRequest) => api.send<{ ok: boolean }>("POST", "/api/videos/bulk", body),
  }));
  /**
   * Shows the change at once, sends it, and puts the list back if Felia refuses it. The snapshot and the rollback
   * live here and not in `onMutate`/`onError`: this TanStack Query rc does not pass `onMutate`'s result to `onError`.
   *
   * @returns whether Felia accepted it.
   */
  async function run(change: BulkChange): Promise<boolean> {
    let previous: LibraryVideo[] | undefined;
    if (change.optimistic) {
      await queryClient.cancelQueries({ queryKey: LIBRARY_KEYS.videos }); // a list fetched before this is already old
      previous = queryClient.getQueryData<LibraryVideo[]>(LIBRARY_KEYS.videos);
      setVideos(change.optimistic);
    }
    try {
      await bulk.mutate(change.request);
    } catch (bulkError) {
      if (previous) queryClient.setQueryData(LIBRARY_KEYS.videos, previous);
      deps.toaster.error(`${change.failure}: ${messageForPerson(bulkError)}`);
      return false;
    }
    change.done();
    return true;
  }
  const refreshAfterTrash = () => {
    void queryClient.invalidateQueries({ queryKey: LIBRARY_KEYS.storage });
    void queryClient.invalidateQueries({ queryKey: LIBRARY_KEYS.trash });
  };

  async function restoreVideos(vids: string[]): Promise<void> {
    const restored = await run({
      request: request("restore", vids),
      failure: "No se pudo recuperar",
      done: () => deps.toaster.show(vids.length === 1 ? "Video recuperado" : `${vids.length} videos recuperados`),
    });
    if (restored) {
      await queryClient.invalidateQueries({ queryKey: LIBRARY_KEYS.videos });
      refreshAfterTrash();
    }
  }

  return {
    move(vids: string[], folderId: string | null) {
      deps.selection.clear();
      const where = folderId ? folderName(folderId, deps.folders()) : "la Biblioteca";
      return run({
        request: request("move", vids, folderId),
        optimistic: changeEach(vids, (video) => ({ ...video, folder: folderId })),
        failure: "No se pudo guardar",
        done: () => deps.toaster.show(`${plural(vids.length, "video movido", "videos movidos")} a ${where}`),
      });
    },
    setPinned(vids: string[], pinned: boolean) {
      const many = vids.length > 1;
      if (many) deps.selection.clear();
      const now = new Date().toISOString();
      const text = pinned
        ? many
          ? `${vids.length} videos fijados arriba`
          : "Fijado arriba"
        : many
          ? `${vids.length} videos desfijados`
          : "Desfijado";
      return run({
        request: request(pinned ? "pin" : "unpin", vids),
        optimistic: changeEach(vids, (video) => ({ ...video, pinnedAt: pinned ? video.pinnedAt || now : null })),
        failure: "No se pudo guardar",
        done: () => deps.toaster.show(text),
      });
    },
    setStatus(vids: string[], status: VideoStatus | null) {
      deps.selection.clear();
      return run({
        request: request("status", vids, status),
        optimistic: changeEach(vids, (video) => ({ ...video, status })),
        failure: "No se pudo guardar",
        done: () => deps.toaster.show(status ? `Estado: ${status}` : "Sin estado"),
      });
    },
    /** Asks, then sends the videos to the trash (30 days), with «Deshacer». */
    async deleteVideos(vids: string[]): Promise<void> {
      const one = vids.length === 1;
      const what = one
        ? `“${deps.videos().find((video) => video.vid === vids[0])?.title || "Video"}”`
        : `${vids.length} videos`;
      const confirmed = await deps.dialogs.confirm({
        title: `¿Borrar ${what}?`,
        text: `${one ? "Va" : "Van"} a la papelera, con sus comentarios. Durante 30 días ${one ? "lo" : "los"} podés recuperar desde «Papelera».`,
        ok: "Borrar",
        danger: true,
      });
      if (!confirmed) return;
      deps.selection.clear();
      await run({
        request: request("delete", vids),
        optimistic: (videos) => videos.filter((video) => !vids.includes(video.vid)),
        failure: "No se pudo borrar",
        done: () =>
          deps.toaster.undoable(one ? "Video en la papelera" : `${vids.length} videos en la papelera`, () => {
            void restoreVideos(vids);
          }),
      });
      refreshAfterTrash();
    },
    restoreVideos,
    /** Deletes for good a video that is already in the trash. */
    async purgeVideo(video: LibraryVideo): Promise<boolean> {
      const confirmed = await deps.dialogs.confirm({
        title: `¿Borrar del todo “${video.title || "Video"}”?`,
        text: "Se borra el video con sus comentarios. Esto no se puede deshacer.",
        ok: "Borrar del todo",
        danger: true,
      });
      if (!confirmed) return false;
      const purged = await run({
        request: request("purge", [video.vid]),
        failure: "No se pudo borrar",
        done: () => deps.toaster.show("Borrado del todo"),
      });
      refreshAfterTrash();
      return purged;
    },
    /** Copies the links of these videos, newest first, one per line with its title. */
    async copyLinks(vids: string[]) {
      const lines = newestFirst(deps.videos().filter((video) => vids.includes(video.vid))).map(
        (video) => `${video.title || "Video"}: ${videoLink(video.vid)}`,
      );
      deps.toaster.show(
        (await copyText(lines.join("\n")))
          ? plural(lines.length, "link copiado", "links copiados")
          : "No se pudo copiar",
      );
    },
    async copyLink(vid: string) {
      deps.toaster.show((await copyText(videoLink(vid))) ? "Link copiado" : "No se pudo copiar");
    },
    /** Asks for a name and creates the folder (inside `parentId`, if given). Resolves the folder, or null. */
    async createFolder(parentId: string | null = null): Promise<Folder | null> {
      let made: Folder | null = null;
      await deps.dialogs.prompt({
        title: parentId ? `Nueva subcarpeta en “${folderName(parentId, deps.folders())}”` : "Nueva carpeta",
        text: "Para separar los videos por tema, cliente o proyecto.",
        placeholder: "Por ejemplo: Clientes",
        ok: "Crear carpeta",
        check: async (name) => {
          if (!name) return "Poné un nombre";
          try {
            made = await api.send<Folder>("POST", "/api/folders", { name, parent: parentId });
            return null;
          } catch (createError) {
            return messageForPerson(createError);
          }
        },
      });
      if (made) {
        const folder: Folder = made;
        queryClient.setQueryData<Folder[]>(LIBRARY_KEYS.folders, (folders) => [...(folders ?? []), folder]);
        deps.toaster.show(`Carpeta “${folder.name}” creada`);
      }
      return made;
    },
    async renameFolder(folder: Folder): Promise<void> {
      await deps.dialogs.prompt({
        title: "Renombrar carpeta",
        value: folder.name,
        ok: "Guardar",
        check: async (name) => {
          if (!name) return "Poné un nombre";
          try {
            const renamed = await api.send<Folder>("PATCH", `/api/folders/${folder.id}`, { name });
            queryClient.setQueryData<Folder[]>(LIBRARY_KEYS.folders, (folders) =>
              (folders ?? []).map((item) => (item.id === folder.id ? { ...item, ...renamed } : item)),
            );
            return null;
          } catch (renameError) {
            return messageForPerson(renameError);
          }
        },
      });
    },
    /** Asks, deletes the folder (its videos and subfolders go up a level) and goes to where they went. */
    async deleteFolder(folder: Folder): Promise<void> {
      const folders = deps.folders();
      const confirmed = await deps.dialogs.confirm({
        title: `¿Borrar la carpeta “${folder.name}”?`,
        text: folderDeleteText(folder, deps.videos(), folders),
        ok: "Borrar carpeta",
        danger: true,
      });
      if (!confirmed) return;
      try {
        await api.send("DELETE", `/api/folders/${folder.id}`);
      } catch (deleteError) {
        deps.toaster.error(`No se pudo borrar la carpeta: ${messageForPerson(deleteError)}`);
        return;
      }
      const parentId = parentOf(folder, folders);
      queryClient.setQueryData<Folder[]>(LIBRARY_KEYS.folders, (list) =>
        (list ?? [])
          .filter((item) => item.id !== folder.id)
          .map((item) => (item.parent === folder.id ? { ...item, parent: parentId } : item)),
      );
      setVideos((videos) =>
        videos.map((video) => (video.folder === folder.id ? { ...video, folder: parentId } : video)),
      );
      deps.goToFolder(parentId);
      deps.toaster.show("Carpeta borrada");
    },
  };
}

/** The library's actions, as {@link useLibraryActions} returns them. */
export type LibraryActions = ReturnType<typeof useLibraryActions>;
