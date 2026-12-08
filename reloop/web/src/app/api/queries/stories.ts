/**
 * The stories' API (`/api/stories`, `web/src/server/routes/stories.ts`): short sequences of screens for Instagram stories.
 * Claude saves them with `tools/stories.py`; the page corrects them with a `PATCH` that carries the `updatedAt` it had and
 * uploads the photo or video of each screen. `GET /api/stories?scriptId=…` is the ones that go with a script (what a
 * script's page reads: the script keeps nothing). Plain text: the page shows it as text.
 */
import { queryOptions } from "@tanstack/react-query";
import type { ApiClient } from "../api-client.ts";

// only types: the server's module (with Hono inside) never reaches the page's bundle
export type {
  Feedback,
  Frame,
  FrameInput,
  Sticker,
  Story,
  StoryChanges,
  StoryDraft,
} from "../../../server/storage/stories.ts";
export type { StoryMedia } from "../../../server/storage/story-files.ts";

export const storiesKeys = {
  all: ["stories"] as const,
  list: ["stories", "list"] as const,
  ofScript: (scriptId: string) => ["stories", "script", scriptId] as const,
  one: (id: string) => ["stories", "one", id] as const,
};

/** Every story, newest first. */
export function storiesListQuery(api: ApiClient) {
  return queryOptions({
    queryKey: storiesKeys.list,
    queryFn: async () => (await api.call(api.rpc.api.stories.$get({ query: {} }))).stories,
  });
}

/** The stories that go with one script, newest first. */
export function storiesOfScriptQuery(api: ApiClient, scriptId: string) {
  return queryOptions({
    queryKey: storiesKeys.ofScript(scriptId),
    queryFn: async () => (await api.call(api.rpc.api.stories.$get({ query: { scriptId } }))).stories,
  });
}

/** One story as it is now (what the page asks for when a save is refused because it changed). */
export function storyQuery(api: ApiClient, id: string) {
  return queryOptions({
    queryKey: storiesKeys.one(id),
    queryFn: () => api.call(api.rpc.api.stories[":id"].$get({ param: { id } })),
  });
}

/**
 * Where a screen's photo or video is served from (by ranges, so a video seeks).
 *
 * @param storyId the story.
 * @param fileId the file's id.
 * @param download whether the browser should save it instead of showing it.
 * @returns the path.
 */
export const storyFileUrl = (storyId: string, fileId: string, download = false): string =>
  `/api/stories/${storyId}/files/${fileId}${download ? "?download=1" : ""}`;

/**
 * Uploads a file for a story's screen (the screen still has to name it with an edit of its `media`). A photo uploaded
 * again answers the same file.
 *
 * @param api the client.
 * @param storyId the story it is for.
 * @param file what the person picked.
 * @returns the file as the screen lists it.
 */
export function uploadStoryFile(api: ApiClient, storyId: string, file: File) {
  return api.call(
    api.rpc.api.stories[":id"].files.$post(
      { param: { id: storyId }, query: { name: file.name } },
      { init: { body: file } },
    ),
  );
}
