/**
 * Where you drop files or tap to pick them (the captures of another creator, a reference photo): a form control, so it
 * keeps its own surface, a dashed line like ReUI's File Upload (its `input` line, `accent` while something is dragged
 * over it, ReUI's focus ring). The picker is the label's own input: tapping anywhere opens it, and its accessible name
 * is the zone's text. ReUI's File Upload is a pattern of its «base» style, not an item of the `radix-nova` registry
 * Reloop installs from, so this one is Reloop's, with ReUI's tokens.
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
        "flex min-h-[110px] cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-input p-4 text-center text-sm text-muted-foreground transition-colors",
        "hover:bg-accent/50 has-focus-visible:border-ring has-focus-visible:ring-3 has-focus-visible:ring-ring/50",
        "data-drag-over:border-primary/70 data-drag-over:bg-accent/50",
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
      <b className="font-medium text-foreground">{title}</b>
      {hint ? <span>{hint}</span> : null}
    </label>
  );
}
