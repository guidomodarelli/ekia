import { SegmentedControl } from "../../../ui/tabs.tsx";
import type { Story } from "../../api/queries/stories.ts";
import { STORY_FILTERS, countsByFilter, type StoryFilter } from "./stories-model.ts";

/**
 * The same filters in the planner and in Lite, including counts for empty groups.
 *
 * @param props all the stories, the active filter and how to change it.
 * @returns the filter control.
 */
export function StoryFilters({
  stories,
  filter,
  onFilterChange,
}: {
  stories: readonly Story[];
  filter: StoryFilter;
  onFilterChange: (next: StoryFilter) => void;
}) {
  const counts = countsByFilter(stories);
  return (
    <SegmentedControl
      label="Qué historias ver"
      value={filter}
      onValueChange={onFilterChange}
      fill
      className="@container max-sm:[&>button]:flex-auto max-sm:[&>button]:px-1!"
      options={STORY_FILTERS.map((option) => ({
        value: option.value,
        label: (
          <span className="flex flex-col items-center @lg:flex-row @lg:gap-1">
            {option.label}
            <span className="text-muted-foreground tabular-nums">{counts[option.value]}</span>
          </span>
        ),
      }))}
    />
  );
}
