/** The library's top bar: the search (every folder), «Subir video», «Nuevo video» (records one) and the owner's initials. */
import { Button } from "../../../ui/button.tsx";
import { TextInput } from "../../../ui/fields.tsx";
import { UploadVideoButton } from "../../components/upload-video-button.tsx";
import { SearchIcon } from "../../components/icons.tsx";
import { initials } from "./library-format.ts";

/**
 * The bar's controls (the sidebar layout puts them next to its menu button).
 *
 * @param props the search text and what typing does, what «Nuevo video» does, the open folder and the owner's name.
 * @returns the controls.
 */
export function LibraryHeader({
  query,
  onQuery,
  onNewVideo,
  folderId,
  ownerName,
}: {
  query: string;
  onQuery: (text: string) => void;
  onNewVideo: () => void;
  folderId: string | null;
  ownerName: string | null;
}) {
  return (
    <>
      <label className="relative flex min-w-0 max-w-md flex-1 items-center">
        <SearchIcon className="pointer-events-none absolute left-3 size-[18px] text-muted-foreground" />
        <TextInput
          type="search"
          className="pl-9"
          placeholder="Buscar en todas las carpetas"
          aria-label="Buscar en todas las carpetas"
          value={query}
          onChange={(event) => onQuery(event.currentTarget.value)}
        />
      </label>
      <div className="ml-auto flex flex-none items-center gap-2">
        <UploadVideoButton folderId={folderId} />
        <Button variant="destructive" className="whitespace-nowrap max-sm:px-3" onClick={onNewVideo}>
          <span className="size-2 rounded-full bg-current" aria-hidden="true" />
          Nuevo video
        </Button>
        {/* the owner, by initials (the list updates by itself, so the old menu with «Actualizar» went, 29/11/2026) */}
        <span
          role="img"
          aria-label={ownerName ?? "Vos"}
          title={ownerName ?? "Vos"}
          className="grid size-8 flex-none place-items-center rounded-full bg-muted text-xs font-medium text-muted-foreground"
        >
          {ownerName ? initials(ownerName) : "··"}
        </span>
      </div>
    </>
  );
}
