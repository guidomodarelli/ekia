/**
 * The bar at the bottom while videos are selected (like Loom): move, pin, status, copy links, delete, cancel. The
 * status menu shows its options disabled, with the reason, while Claude has one of the chosen videos (the server
 * answers 409 too). While it is on screen the notices rise above it, and the floating «Claude atento» button climbs
 * over it by itself (it looks for bars fixed at the bottom).
 */
import type { ReactNode } from "react";
import { ImageDown } from "lucide-react";
import { Button, type ButtonProps } from "../../../ui/button.tsx";
import { useRaisedNotices } from "../../../ui/toaster.tsx";
import { StatusDot } from "../../../ui/status.tsx";
import { Menu, MenuContent, MenuItem, MenuLabel, MenuSeparator, MenuTrigger } from "../../../ui/popover.tsx";
import { busyVideoIds, statusLockedText, type AttentiveResponse } from "../../../comun/attentive-status.ts";
import { FolderIcon, LinkIcon, PinIcon, StatusIcon, TrashIcon } from "../../components/icons.tsx";
import { useLibrary } from "./library-context.tsx";
import { plural } from "./library-format.ts";
import { STATUSES } from "./library-model.ts";
import { MoveMenuItems } from "./video-menus.tsx";

/** A button of the bar: ReUI's `ghost`, its label hidden on a phone (the icon and the accessible name stay). */
function BarButton({
  label,
  icon,
  variant = "ghost",
  ...props
}: { label: string; icon: ReactNode } & Omit<ButtonProps, "children" | "size">) {
  return (
    <Button {...props} variant={variant} aria-label={label}>
      {icon}
      <span className="max-sm:hidden">{label}</span>
    </Button>
  );
}

/**
 * The bar.
 *
 * @param props Claude atento's answer (for the status lock).
 * @returns the toolbar.
 */
export function BulkBar({ attentive }: { attentive: AttentiveResponse | null }) {
  const library = useLibrary();
  useRaisedNotices(true);
  const chosen = library.selection.ids;
  const allPinned =
    chosen.length > 0 && chosen.every((vid) => library.videos.find((video) => video.vid === vid)?.pinnedAt);
  const busy = busyVideoIds(attentive, chosen);
  const locked = busy.length > 0;
  return (
    <div
      role="toolbar"
      aria-label="Videos seleccionados"
      className="dark fixed bottom-[max(22px,env(safe-area-inset-bottom))] left-1/2 z-(--layer-bar) flex w-max max-w-[calc(100vw-24px)] -translate-x-1/2 flex-wrap items-center gap-1.5 rounded-lg bg-popover py-2 pr-2 pl-4 text-sm text-popover-foreground shadow-md ring-1 ring-foreground/10 max-sm:bottom-[max(10px,env(safe-area-inset-bottom))] max-sm:p-2 md:left-[calc(50%+128px)] md:max-w-[calc(100vw-280px)]"
    >
      <span className="mr-2 text-sm font-medium whitespace-nowrap max-sm:mx-0 max-sm:mb-1 max-sm:w-full max-sm:text-center">
        {plural(chosen.length, "video", "videos")} seleccionado{chosen.length === 1 ? "" : "s"}
      </span>
      <Menu>
        <MenuTrigger asChild>
          <BarButton label="Mover" icon={<FolderIcon />} />
        </MenuTrigger>
        <MenuContent
          side="top"
          className="max-h-[min(24rem,var(--radix-dropdown-menu-content-available-height))] overflow-y-auto"
        >
          <MoveMenuItems vids={chosen} />
        </MenuContent>
      </Menu>
      <BarButton
        label={allPinned ? "Desfijar" : "Fijar"}
        icon={<PinIcon />}
        onClick={() => void library.actions.setPinned(chosen, !allPinned)}
      />
      <Menu>
        <MenuTrigger asChild>
          <BarButton label="Estado" icon={<StatusIcon />} />
        </MenuTrigger>
        <MenuContent side="top" className="max-w-[18rem]">
          <MenuLabel>Cambiar estado</MenuLabel>
          {locked ? (
            <p className="m-0 px-2.5 pb-1.5 text-xs leading-snug text-muted-foreground">
              {statusLockedText(busy.length, chosen.length)}
            </p>
          ) : null}
          {STATUSES.map((status) => (
            <MenuItem
              key={status.value}
              disabled={locked}
              onSelect={() => void library.actions.setStatus(chosen, status.value)}
            >
              <StatusDot tone={status.value} />
              {status.label}
            </MenuItem>
          ))}
          <MenuSeparator />
          <MenuItem disabled={locked} onSelect={() => void library.actions.setStatus(chosen, null)}>
            Sin estado
          </MenuItem>
        </MenuContent>
      </Menu>
      <BarButton label="Copiar links" icon={<LinkIcon />} onClick={() => void library.actions.copyLinks(chosen)} />
      {library.canShareVideos ? (
        <BarButton
          label="Guardar en Fotos"
          icon={<ImageDown aria-hidden />}
          onClick={() => {
            const selected = new Set(chosen);
            library.openDownloads(library.videos.filter((video) => selected.has(video.vid)));
          }}
        />
      ) : null}
      <BarButton
        label="Borrar"
        icon={<TrashIcon />}
        variant="destructive"
        onClick={() => void library.actions.deleteVideos(chosen)}
      />
      <Button variant="ghost" className="text-muted-foreground" onClick={() => library.selection.clear()}>
        Cancelar
      </Button>
    </div>
  );
}
