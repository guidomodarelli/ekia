/** Keep the list and detail in sync without overwriting a newer story. */
import type { QueryClient } from "@tanstack/react-query";
import { storiesKeys, type Story } from "../../api/queries/stories.ts";
import { mergeStories } from "./stories-model.ts";

/**
 * Puts a story in every cached place that has it.
 *
 * @param queryClient the app's client.
 * @param saved the story as Reloop answered it.
 */
export function putStoryInCaches(queryClient: QueryClient, saved: Story): void {
  queryClient.setQueryData<Story>(storiesKeys.one(saved.id), (current) =>
    current && current.updatedAt > saved.updatedAt ? current : saved,
  );
  queryClient.setQueryData<Story[]>(storiesKeys.list, (current) => current && mergeStories(current, saved));
}
