/**
 * What the library changes in Reloop: move, pin, status, delete (to the trash) and restore videos (`POST
 * /api/videos/bulk`), and create, rename and delete folders. The bulk changes show at once and go back if Reloop
 * refuses them (with its reason, like the 409 while Claude has a video); every outcome reaches the person as a notice.
 */
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { ConfirmOptions } from "../../../ui/confirm-dialog.tsx";
import { notify } from "../../../ui/toaster.tsx";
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
import { copyText, videoLink } from "../../lib/share.ts";
import { plural } from "./library-format.ts";
import { folderDeleteText, folderName, newestFirst, parentOf, statusLabel } from "./library-model.ts";
import type { AskName } from "../../../ui/prompt-dialog.tsx";
import type { Selection } from "./use-selection.ts";

/** One bulk change: the request, how it looks on the page meanwhile, and what to say when Reloop accepts it. */
interface BulkChange {
  request: BulkRequest;
  /** The list as it should look right away (`undefined`: wait for Reloop, nothing shows before). */
  optimistic?: (videos: LibraryVideo[]) => LibraryVideo[];
  done: () => void;
  /** What to say when it fails, before Reloop's reason. */
  failure: string;
}

/** What the page gives the actions. */
export interface LibraryActionsDeps {
  selection: Selection;
  videos: readonly LibraryVideo[];
  folders: readonly Folder[];
  /** Goes to a folder (or the library's home) after deleting the open one. */
  goToFolder: (folderId: string | null) => void;
  askName: AskName;
  confirm: (options: ConfirmOptions) => Promise<boolean>;
}

/** A `POST /api/videos/bulk` body. */
const bulkRequest = (action: BulkAction, vids: string[], value: string | null = null): BulkRequest => ({
  vids,
  action,
  value,
});

/** A change applied to some videos of the list, the rest as they are. */
const changeEach =
  (vids: readonly string[], change: (video: LibraryVideo) => LibraryVideo) =>
  (videos: LibraryVideo[]): LibraryVideo[] =>
    videos.map((video) => (vids.includes(video.vid) ? change(video) : video));

/** The notice after pinning or unpinning. */
function pinnedText(count: number, pinned: boolean): string {
  if (count > 1) return pinned ? `${count} videos fijados arriba` : `${count} videos desfijados`;
  return pinned ? "Fijado arriba" : "Desfijado";
}

/**
 * The library's actions. Call it inside the page's component (it uses TanStack Query's client and mutations).
 *
 * @param deps the selection, the current data, how to go to a folder and how to ask.
 * @returns the actions.
 */
export function useLibraryActions(deps: LibraryActionsDeps) {
  const api = useApi();
  const queryClient = useQueryClient();
  const setVideos = (change: (videos: LibraryVideo[]) => LibraryVideo[]) =>
    queryClient.setQueryData<LibraryVideo[]>(LIBRARY_KEYS.videos, (videos) => (videos ? change(videos) : videos));
  const bulk = useMutation({
    mutationKey: ["library", "bulk"],
    mutationFn: (body: BulkRequest) => api.call(api.rpc.api.videos.bulk.$post({ json: body })),
  });
  // Closing a prompt does not cancel a submitted PATCH. Apply renames in order, even after reopening the dialog.
  const rename = useMutation({
    mutationKey: ["library", "rename"],
    scope: { id: "library-rename" },
    mutationFn: ({ vid, title }: { vid: string; title: string }) =>
      api.call(api.rpc.api.meta[":vid"].$patch({ param: { vid }, json: { title } })),
    onSuccess: async (_, { vid, title }) => {
      await queryClient.cancelQueries({ queryKey: LIBRARY_KEYS.videos });
      setVideos((current) => current.map((item) => (item.vid === vid ? { ...item, title } : item)));
    },
  });

  /**
   * Shows the change at once, sends it, and puts the list back if Reloop refuses it.
   *
   * @returns whether Reloop accepted it.
   */
  async function run(change: BulkChange): Promise<boolean> {
    let previous: LibraryVideo[] | undefined;
    if (change.optimistic) {
      await queryClient.cancelQueries({ queryKey: LIBRARY_KEYS.videos }); // a list fetched before this is already old
      previous = queryClient.getQueryData<LibraryVideo[]>(LIBRARY_KEYS.videos);
      setVideos(change.optimistic);
    }
    try {
      await bulk.mutateAsync(change.request);
    } catch (bulkError) {
      console.error(`useLibraryActions:${change.request.action} failed`, change.request.vids, bulkError);
      if (previous) queryClient.setQueryData(LIBRARY_KEYS.videos, previous);
      notify.error(`${change.failure}: ${messageForPerson(bulkError)}`);
      return false;
    }
    change.done();
    return true;
  }
  const refreshAfterTrash = () => {
    void queryClient.resetQueries({ queryKey: LIBRARY_KEYS.storage });
    void queryClient.invalidateQueries({ queryKey: LIBRARY_KEYS.trash });
  };

  async function restoreVideos(vids: string[]): Promise<void> {
    const restored = await run({
      request: bulkRequest("restore", vids),
      failure: "No se pudo recuperar",
      done: () => notify.info(vids.length === 1 ? "Video recuperado" : `${vids.length} videos recuperados`),
    });
    if (restored) {
      await queryClient.invalidateQueries({ queryKey: LIBRARY_KEYS.videos });
      refreshAfterTrash();
    }
  }

  return {
    move(vids: string[], folderId: string | null) {
      deps.selection.clear();
      const where = folderId ? folderName(folderId, deps.folders) : "la Biblioteca";
      return run({
        request: bulkRequest("move", vids, folderId),
        optimistic: changeEach(vids, (video) => ({ ...video, folder: folderId })),
        failure: "No se pudo guardar",
        done: () => notify.info(`${plural(vids.length, "video movido", "videos movidos")} a ${where}`),
      });
    },
    setPinned(vids: string[], pinned: boolean) {
      if (vids.length > 1) deps.selection.clear();
      const now = new Date().toISOString();
      return run({
        request: bulkRequest(pinned ? "pin" : "unpin", vids),
        optimistic: changeEach(vids, (video) => ({ ...video, pinnedAt: pinned ? video.pinnedAt || now : null })),
        failure: "No se pudo guardar",
        done: () => notify.info(pinnedText(vids.length, pinned)),
      });
    },
    setStatus(vids: string[], status: VideoStatus | null) {
      deps.selection.clear();
      return run({
        request: bulkRequest("status", vids, status),
        optimistic: changeEach(vids, (video) => ({ ...video, status })),
        failure: "No se pudo guardar",
        done: () => notify.info(status ? `Estado: ${statusLabel(status)}` : "Sin estado"),
      });
    },
    /** Asks, then sends the videos to the trash (30 days), with «Deshacer». */
    async deleteVideos(vids: string[]): Promise<void> {
      const one = vids.length === 1;
      const what = one
        ? `“${deps.videos.find((video) => video.vid === vids[0])?.title || "Video"}”`
        : `${vids.length} videos`;
      const confirmed = await deps.confirm({
        title: `¿Borrar ${what}?`,
        description: `${one ? "Va" : "Van"} a la papelera, con sus comentarios. Durante 30 días ${one ? "lo" : "los"} podés recuperar desde «Papelera».`,
        confirmLabel: "Borrar",
      });
      if (!confirmed) return;
      deps.selection.clear();
      await run({
        request: bulkRequest("delete", vids),
        optimistic: (videos) => videos.filter((video) => !vids.includes(video.vid)),
        failure: "No se pudo borrar",
        done: () =>
          notify.undoable(one ? "Video en la papelera" : `${vids.length} videos en la papelera`, () =>
            restoreVideos(vids),
          ),
      });
      refreshAfterTrash();
    },
    restoreVideos,
    /** Deletes for good a video that is already in the trash. */
    async purgeVideo(video: LibraryVideo): Promise<boolean> {
      const confirmed = await deps.confirm({
        title: `¿Borrar del todo “${video.title || "Video"}”?`,
        description: "Se borra el video con sus comentarios. Esto no se puede deshacer.",
        confirmLabel: "Borrar del todo",
      });
      if (!confirmed) return false;
      const purged = await run({
        request: bulkRequest("purge", [video.vid]),
        failure: "No se pudo borrar",
        done: () => notify.info("Borrado del todo"),
      });
      refreshAfterTrash();
      return purged;
    },
    /** Copies the links of these videos, newest first, one per line with its title. */
    async copyLinks(vids: string[]) {
      const lines = newestFirst(deps.videos.filter((video) => vids.includes(video.vid))).map(
        (video) => `${video.title || "Video"}: ${videoLink(video.vid)}`,
      );
      notify.info(
        (await copyText(lines.join("\n")))
          ? plural(lines.length, "link copiado", "links copiados")
          : "No se pudo copiar",
      );
    },
    async copyLink(vid: string) {
      notify.info((await copyText(videoLink(vid))) ? "Link copiado" : "No se pudo copiar");
    },
    /** Asks for a name and creates the folder (inside `parentId`, if given). Resolves the folder, or null. */
    async createFolder(parentId: string | null = null): Promise<Folder | null> {
      let made: Folder | null = null;
      await deps.askName({
        title: parentId ? `Nueva subcarpeta en “${folderName(parentId, deps.folders)}”` : "Nueva carpeta",
        text: "Para separar los videos por tema, cliente o proyecto.",
        placeholder: "Por ejemplo: Clientes",
        confirmLabel: "Crear carpeta",
        check: async (name) => {
          if (!name) return "Poné un nombre";
          try {
            made = await api.call(api.rpc.api.folders.$post({ json: { name, parent: parentId } }));
            return null;
          } catch (createError) {
            console.error("useLibraryActions:createFolder failed", { parentId }, createError);
            return messageForPerson(createError);
          }
        },
      });
      if (!made) return null;
      const folder: Folder = made;
      queryClient.setQueryData<Folder[]>(LIBRARY_KEYS.folders, (folders) => [...(folders ?? []), folder]);
      notify.info(`Carpeta “${folder.name}” creada`);
      return folder;
    },
    /** La misma edición desde el menú y el deslizamiento en pantalla táctil. */
    async renameVideo(video: LibraryVideo): Promise<void> {
      await deps.askName({
        title: "Cambiar el nombre",
        value: video.title ?? "",
        confirmLabel: "Guardar",
        check: async (name) => {
          const title = name.trim();
          if (!title) return "Poné un nombre";
          if (title === video.title && !rename.isPending) return null;
          try {
            await rename.mutateAsync({ vid: video.vid, title });
            return null;
          } catch (error) {
            console.error("useLibraryActions:renameVideo falló PATCH /api/meta/:vid", { vid: video.vid }, error);
            return messageForPerson(error);
          }
        },
      });
    },
    async renameFolder(folder: Folder): Promise<void> {
      await deps.askName({
        title: "Renombrar carpeta",
        value: folder.name,
        confirmLabel: "Guardar",
        check: async (name) => {
          if (!name) return "Poné un nombre";
          try {
            const renamed: Folder = await api.call(
              api.rpc.api.folders[":folder"].$patch({ param: { folder: folder.id }, json: { name } }),
            );
            queryClient.setQueryData<Folder[]>(LIBRARY_KEYS.folders, (folders) =>
              (folders ?? []).map((item) => (item.id === folder.id ? { ...item, ...renamed } : item)),
            );
            return null;
          } catch (renameError) {
            console.error("useLibraryActions:renameFolder failed", { folderId: folder.id }, renameError);
            return messageForPerson(renameError);
          }
        },
      });
    },
    /** Asks, deletes the folder (its videos and subfolders go up a level) and goes to where they went. */
    async deleteFolder(folder: Folder): Promise<void> {
      const { folders } = deps;
      const confirmed = await deps.confirm({
        title: `¿Borrar la carpeta “${folder.name}”?`,
        description: folderDeleteText(folder, deps.videos, folders),
        confirmLabel: "Borrar carpeta",
      });
      if (!confirmed) return;
      try {
        await api.call(api.rpc.api.folders[":folder"].$delete({ param: { folder: folder.id } }));
      } catch (deleteError) {
        console.error("useLibraryActions:deleteFolder failed", { folderId: folder.id }, deleteError);
        notify.error(`No se pudo borrar la carpeta: ${messageForPerson(deleteError)}`);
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
      notify.info("Carpeta borrada");
    },
  };
}

/** The library's actions, as {@link useLibraryActions} returns them. */
export type LibraryActions = ReturnType<typeof useLibraryActions>;
