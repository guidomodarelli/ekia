/** A section's heading in the library: its name, how many items it has and a thin line to the right. */

/**
 * The heading.
 *
 * @param props the section's name and count.
 * @returns the heading.
 */
export function SectionHeading({ title, count }: { title: string; count: number }) {
  return (
    <div className="mb-3.5 flex items-center gap-2.5">
      <h2 className="m-0 text-[12.5px] font-medium text-ink-mute">
        {title} <span className="ml-1.5 text-[11px] text-ink-mute">{count}</span>
      </h2>
      <span className="h-px flex-1 bg-line" aria-hidden="true" />
    </div>
  );
}
