/**
 * Where you drop files or tap to pick them (the captures of another creator, a reference photo): a form control, so it
 * keeps its own surface, a dashed line that turns the brand's color while something is dragged over it. The picker is
 * the label's own input: tapping anywhere opens it, and its accessible name is the zone's text. ReUI's File Upload is a
 * pattern of its «base» style, not an item of the `radix-nova` registry Felia installs from, so this one is Felia's.
 */
import { useState, type ReactNode } from "react";
import { cn } from "cn";

/**
 * The zone.
 *
 * @param props the files it takes (`accept`, `multiple`), what to do with the dropped or picked ones, its title and the
 *   line under it (the hint, or the progress).
 * @returns the zone.
 */
export function FileDropZone({
  accept,
  multiple = false,
  onFiles,
  title,
  hint,
  className,
}: {
  accept: string;
  multiple?: boolean;
  onFiles: (files: File[]) => void;
  title: ReactNode;
  hint?: ReactNode;
  className?: string;
}) {
  const [dragOver, setDragOver] = useState(false);
  return (
    <label
      data-drag-over={dragOver ? "" : undefined}
      className={cn(
        "flex min-h-[110px] cursor-pointer flex-col items-center justify-center gap-1.5 rounded-[14px] border-[1.5px] border-dashed border-ink-mute/50 bg-white/50 p-4 text-center text-sm text-ink-soft transition-colors",
        "hover:border-ink-mute has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-brand",
        "data-drag-over:border-brand data-drag-over:bg-brand-soft",
        className,
      )}
      onDragOver={(event) => {
        event.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(event) => {
        event.preventDefault();
        setDragOver(false);
        onFiles([...event.dataTransfer.files]);
      }}
    >
      <input
        type="file"
        accept={accept}
        multiple={multiple}
        className="sr-only"
        onChange={(event) => {
          const picked = [...(event.currentTarget.files ?? [])];
          event.currentTarget.value = ""; // the same file can be picked again
          onFiles(picked);
        }}
      />
      <b className="font-semibold text-ink">{title}</b>
      {hint ? <span>{hint}</span> : null}
    </label>
  );
}
