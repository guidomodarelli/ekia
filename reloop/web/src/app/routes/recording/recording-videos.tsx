/** Shared selector for an existing voice take or a video used as a visual support. */
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, Link2, Unlink } from "lucide-react";
import { useState } from "react";
import { Button, IconButton } from "../../../ui/button.tsx";
import { TextInput } from "../../../ui/fields.tsx";
import { useApi } from "../../api/api-context.tsx";
import { videosQuery } from "../../api/queries/library.ts";
import { ApiErrorNotice } from "../../components/api-error-notice.tsx";
import { durationText } from "../video/model/time.ts";

const PAGE_SIZE = 8;
const searchText = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

/** Use the shared library cache only when a picker or a linked video's name is visible. */
export function useRecordingLibrary(enabled: boolean) {
  return useQuery({ ...videosQuery(useApi()), enabled });
}

interface PickerProps {
  library: ReturnType<typeof useRecordingLibrary>;
  selected: string[];
  disabled: boolean;
  onChoose: (videoId: string) => void;
}

/** Search in the owner's library only. No file content is read until a preview is requested. */
export function RecordingVideoPicker({ library, selected, disabled, onChoose }: PickerProps) {
  const [search, setSearch] = useState("");
  const [limit, setLimit] = useState(PAGE_SIZE);
  if (library.isPending) return <p role="status">Abriendo la biblioteca…</p>;
  if (library.isError)
    return (
      <ApiErrorNotice title="No pude traer los videos." error={library.error} onRetry={() => void library.refetch()} />
    );
  if (!library.data.length) return <p>Todavía no hay videos. Subí el material a tu biblioteca y volvé al guion.</p>;
  const term = searchText(search);
  const available = library.data.filter(
    (item) => !selected.includes(item.vid) && (!term || searchText(item.title ?? "").includes(term)),
  );
  return (
    <div className="grid gap-2">
      <TextInput
        type="search"
        aria-label="Buscar videos"
        placeholder="Buscar videos"
        value={search}
        onChange={(event) => {
          setSearch(event.target.value);
          setLimit(PAGE_SIZE);
        }}
      />
      {available.length ? (
        <ul className="divide-y">
          {available.slice(0, limit).map((video) => {
            const title = video.title || "Video sin título";
            return (
              <li key={video.vid}>
                <Button
                  variant="ghost"
                  className="min-h-11 w-full justify-start"
                  aria-label={`Vincular ${title}`}
                  disabled={disabled}
                  onClick={() => onChoose(video.vid)}
                >
                  <Link2 aria-hidden="true" />
                  <span className="min-w-0 flex-1 truncate text-left">{title}</span>
                  {video.duration ? (
                    <span className="text-xs text-muted-foreground">{durationText(video.duration)}</span>
                  ) : null}
                </Button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p>{term ? "No encontré videos con ese nombre." : "Ya vinculaste todos los videos."}</p>
      )}
      {available.length > limit ? (
        <Button variant="ghost" onClick={() => setLimit(limit + PAGE_SIZE)}>
          <ChevronDown aria-hidden="true" /> Ver más videos
        </Button>
      ) : null}
    </div>
  );
}

/** Only removes the association in this script. */
export function UnlinkVideo({ title, disabled, onRemove }: { title: string; disabled: boolean; onRemove: () => void }) {
  return <IconButton label={`Desvincular ${title}`} disabled={disabled} onClick={onRemove} icon={<Unlink />} />;
}
