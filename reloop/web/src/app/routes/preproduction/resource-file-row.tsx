/**
 * A file of the script's resources: a small preview (the image itself, or a page icon for a PDF), its name and what it
 * is, and what can be done with it: see it (opens in a new tab), download it (the browser saves it with its name, also on
 * the phone) and remove it from the script. The files are served by Reloop (`scriptFileUrl`), never from a path of the
 * computer.
 */
import { Download, Eye, FileText, Trash2 } from "lucide-react";
import { Button, IconButton } from "../../../ui/button.tsx";
import { scriptFileUrl, type ResourceFile } from "../../api/queries/scripts.ts";
import { formatFileSize } from "./recording-model.ts";

/** What the file is, for the line under its name. */
const KIND_LABELS: Record<string, string> = {
  "application/pdf": "PDF",
  "image/png": "Imagen PNG",
  "image/jpeg": "Imagen JPG",
  "image/webp": "Imagen WEBP",
  "image/gif": "Imagen GIF",
};

/**
 * The row.
 *
 * @param props the script, the file and what to do to remove it (`onRemove`; without it the row only shows the file, as
 *   on the phone).
 * @returns the row.
 */
export function ResourceFileRow({
  scriptId,
  file,
  onRemove,
  disabled = false,
}: {
  scriptId: string;
  file: ResourceFile;
  onRemove?: () => void;
  disabled?: boolean;
}) {
  const isImage = file.tipo.startsWith("image/");
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-border py-2.5 first:border-t">
      <a
        href={scriptFileUrl(scriptId, file.id)}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`Ver ${file.nombre}`}
        className="grid size-11 shrink-0 place-items-center overflow-hidden rounded-md bg-muted text-muted-foreground"
      >
        {isImage ? (
          <img src={scriptFileUrl(scriptId, file.id)} alt="" loading="lazy" className="size-full object-cover" />
        ) : (
          <FileText aria-hidden="true" className="size-5" />
        )}
      </a>
      <div className="min-w-0 flex-1 basis-40">
        <p className="m-0 text-[15px] leading-snug font-medium [overflow-wrap:anywhere]">{file.nombre}</p>
        <p className="m-0 text-[13px] text-muted-foreground">
          {KIND_LABELS[file.tipo] ?? file.tipo} · {formatFileSize(file.bytes)}
        </p>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-1.5">
        <Button asChild variant="outline" size="sm">
          <a href={scriptFileUrl(scriptId, file.id)} target="_blank" rel="noopener noreferrer">
            <Eye aria-hidden="true" />
            Ver
          </a>
        </Button>
        <Button asChild variant="outline" size="sm">
          <a href={scriptFileUrl(scriptId, file.id, true)} download={file.nombre}>
            <Download aria-hidden="true" />
            Descargar
          </a>
        </Button>
        {onRemove ? (
          <IconButton
            label={`Quitar ${file.nombre}`}
            icon={<Trash2 />}
            size="icon-sm"
            disabled={disabled}
            onClick={onRemove}
          />
        ) : null}
      </div>
    </li>
  );
}
