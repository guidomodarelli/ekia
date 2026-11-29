/** The library's top bar: the search (every folder), «Nuevo video» and the account button with its menu. */
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "../../../ui/button.tsx";
import { TextInput } from "../../../ui/fields.tsx";
import { Menu, MenuContent, MenuItem, MenuLabel, MenuTrigger } from "../../../ui/popover.tsx";
import { LibraryIcon, SearchIcon } from "../../components/icons.tsx";
import { initials } from "./library-format.ts";

/**
 * The bar's controls (the sidebar layout puts them next to its menu button).
 *
 * @param props the search text and what typing does, what «Nuevo video» does and the owner's name.
 * @returns the controls.
 */
export function LibraryHeader({
  query,
  onQuery,
  onNewVideo,
  ownerName,
}: {
  query: string;
  onQuery: (text: string) => void;
  onNewVideo: () => void;
  ownerName: string | null;
}) {
  const queryClient = useQueryClient();
  return (
    <>
      <label className="relative flex min-w-0 max-w-md flex-1 items-center">
        <SearchIcon className="pointer-events-none absolute left-3 size-[18px] text-ink-mute" />
        <TextInput
          type="search"
          className="h-9 rounded-md pl-9 text-base md:text-sm"
          placeholder="Buscar en todas las carpetas"
          aria-label="Buscar en todas las carpetas"
          value={query}
          onChange={(event) => onQuery(event.currentTarget.value)}
        />
      </label>
      <div className="ml-auto flex flex-none items-center gap-2">
        <Button variant="destructive" className="whitespace-nowrap max-sm:px-3" onClick={onNewVideo}>
          <span className="size-2 rounded-full bg-white" aria-hidden="true" />
          Nuevo video
        </Button>
        <Menu>
          <MenuTrigger asChild>
            <button
              type="button"
              aria-label="Tu cuenta"
              title="Tu cuenta"
              className="flex size-9 flex-none cursor-pointer items-center justify-center rounded-full border border-line bg-white text-xs font-medium text-ink hover:border-ink aria-expanded:border-ink"
            >
              {ownerName ? initials(ownerName) : "··"}
            </button>
          </MenuTrigger>
          <MenuContent align="end">
            <MenuLabel className="max-w-64 truncate">{ownerName ?? "Vos"}</MenuLabel>
            <MenuItem onSelect={() => void queryClient.invalidateQueries()}>
              <LibraryIcon className="size-4" />
              Actualizar
            </MenuItem>
          </MenuContent>
        </Menu>
      </div>
    </>
  );
}
