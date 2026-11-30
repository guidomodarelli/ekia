/** A section's heading in the library: its name and how many items it has (space separates it, not a line). */

/**
 * The heading.
 *
 * @param props the section's name and count.
 * @returns the heading.
 */
export function SectionHeading({ title, count }: { title: string; count: number }) {
  return (
    <h2 className="m-0 mb-3.5 text-[12.5px] font-medium text-muted-foreground">
      {title} <span className="ml-1.5 text-[11px] text-muted-foreground">{count}</span>
    </h2>
  );
}
