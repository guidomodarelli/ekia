/**
 * The library's menus over videos: «Mover a» (the folders, with ✓ where the videos already are, and «Nueva carpeta…»)
 * and a video's «⋯» (pin, move, copy link, results, select, delete). They are the shared `Menu` (Radix): arrows, Enter and
 * Escape work, and «Mover a una carpeta…» opens as a submenu.
 */
import type { ReactNode } from "react";
import { ChartNoAxesCombined, Check, Download, ImageDown, Pencil, Share } from "lucide-react";
import { videoLink } from "../../lib/share.ts";
import { notify } from "../../../ui/toaster.tsx";
import { videoDownloadUrl } from "../../lib/video-download.ts";
import {
  Menu,
  MenuContent,
  MenuItem,
  MenuLabel,
  MenuSeparator,
  MenuSub,
  MenuSubContent,
  MenuSubTrigger,
  MenuTrigger,
} from "../../../ui/popover.tsx";
import type { LibraryVideo } from "../../api/queries/library.ts";
import {
  FolderIcon,
  LibraryIcon,
  LinkIcon,
  PinIcon,
  PlusIcon,
  SelectIcon,
  TrashIcon,
} from "../../components/icons.tsx";
import { useLibrary } from "./library-context.tsx";
import { moveTargets } from "./library-model.ts";

/** The indentation of each subfolder level in «Mover a», and the item's own padding. */
const DEPTH_INDENT_PX = 14;
const ITEM_PADDING_PX = 6; // ReUI's `px-1.5`

/**
 * The «Mover a» entries for some videos: the library and each folder, then «Nueva carpeta…» (it moves them there).
 *
 * @param props the videos to move.
 * @returns the menu's items.
 */
export function MoveMenuItems({ vids }: { vids: string[] }) {
  const library = useLibrary();
  const targets = moveTargets(vids, library.videos, library.folders);
  return (
    <>
      <MenuLabel>Mover a</MenuLabel>
      {targets.map((target) => (
        <MenuItem
          key={target.folderId ?? ""}
          data-current={target.current ? "" : undefined}
          style={target.depth ? { paddingLeft: `${ITEM_PADDING_PX + target.depth * DEPTH_INDENT_PX}px` } : undefined}
          onSelect={() => void library.actions.move(vids, target.folderId)}
        >
          {target.folderId ? <FolderIcon className="size-4" /> : <LibraryIcon className="size-4" />}
          <span className="min-w-0 truncate">{target.name}</span>
          {target.current ? <Check aria-hidden="true" className="ml-auto size-4 text-primary" /> : null}
        </MenuItem>
      ))}
      <MenuSeparator />
      <MenuItem
        onSelect={() => {
          void (async () => {
            const made = await library.actions.createFolder();
            if (made) await library.actions.move(vids, made.id);
          })();
        }}
      >
        <PlusIcon className="size-4" />
        Nueva carpeta…
      </MenuItem>
    </>
  );
}

/**
 * A video's «⋯» menu around its button.
 *
 * @param props the video, the button that opens it and, for the list's right click, its controlled state.
 * @returns the menu.
 */
export function VideoMenu({
  video,
  trigger,
  open,
  onOpenChange,
}: {
  video: LibraryVideo;
  trigger: ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const library = useLibrary();
  return (
    <Menu {...(open === undefined ? {} : { open })} {...(onOpenChange ? { onOpenChange } : {})}>
      <MenuTrigger asChild>{trigger}</MenuTrigger>
      <MenuContent align="end" onCloseAutoFocus={(event) => event.preventDefault()}>
        <MenuItem onSelect={() => void library.actions.setPinned([video.vid], !video.pinnedAt)}>
          <PinIcon className="size-4" />
          {video.pinnedAt ? "Desfijar" : "Fijar arriba"}
        </MenuItem>
        <MenuSub>
          <MenuSubTrigger>
            <FolderIcon className="size-4" />
            Mover a una carpeta…
          </MenuSubTrigger>
          <MenuSubContent className="max-h-[min(24rem,var(--radix-dropdown-menu-content-available-height))] overflow-y-auto">
            <MoveMenuItems vids={[video.vid]} />
          </MenuSubContent>
        </MenuSub>
        <MenuItem onSelect={() => void library.actions.copyLink(video.vid)}>
          <LinkIcon className="size-4" />
          Copiar link
        </MenuItem>
        {typeof navigator.share === "function" ? (
          <MenuItem
            onSelect={async () => {
              try {
                await navigator.share({ url: videoLink(video.vid), title: video.title || "Video" });
              } catch (error) {
                if (error instanceof Error && error.name === "AbortError") return;
                console.error("VideoMenu:share no se pudo compartir el enlace", { vid: video.vid }, error);
                notify.error("No se pudo compartir. Probá con «Copiar link».");
              }
            }}
          >
            <Share aria-hidden />
            Compartir link
          </MenuItem>
        ) : null}
        <MenuItem onSelect={() => void library.actions.renameVideo(video)}>
          <Pencil aria-hidden />
          Cambiar el nombre
        </MenuItem>
        {library.canShareVideos ? (
          <MenuItem onSelect={() => library.openDownloads([video])}>
            <ImageDown aria-hidden className="size-4" />
            Guardar en Fotos
          </MenuItem>
        ) : (
          <MenuItem asChild>
            <a href={videoDownloadUrl(video.vid)} target="_blank" rel="noopener noreferrer">
              <Download aria-hidden className="size-4" />
              Descargar video
            </a>
          </MenuItem>
        )}
        <MenuItem onSelect={() => library.openResults(video.vid)}>
          <ChartNoAxesCombined aria-hidden="true" className="size-4" />
          Resultados
        </MenuItem>
        <MenuItem onSelect={() => library.selection.toggle(video.vid)}>
          <SelectIcon className="size-4" />
          Seleccionar
        </MenuItem>
        <MenuSeparator />
        <MenuItem variant="destructive" onSelect={() => void library.actions.deleteVideos([video.vid])}>
          <TrashIcon className="size-4" />
          Borrar
        </MenuItem>
      </MenuContent>
    </Menu>
  );
}
