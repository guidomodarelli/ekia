/** A section's heading in the library: its name, how many items it has and a thin line to the right. */
import { Separator } from "../../../ui/feedback.tsx";

/**
 * The heading.
 *
 * @param props the section's name and count.
 * @returns the heading.
 */
export function SectionHeading({ title, count }: { title: string; count: number }) {
  return (
    <div className="mb-3.5 flex items-center gap-2.5">
      <h2 className="m-0 text-[12.5px] font-medium text-muted-foreground">
        {title} <span className="ml-1.5 text-[11px] text-muted-foreground">{count}</span>
      </h2>
      <Separator className="flex-1" />
    </div>
  );
}
