/**
 * Where a story that came from Reloop goes in the app's query cache: the list, the stories of its script and the story
 * itself, each keeping a newer version of it if it already has one (an answer that arrives late never goes over a newer
 * one). The Historias page, a script's page and Reloop Lite all read those three, so a save in one is seen in the others.
 */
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
  if (saved.scriptId)
    queryClient.setQueryData<Story[]>(
      storiesKeys.ofScript(saved.scriptId),
      (current) => current && mergeStories(current, saved),
    );
}
