/**
 * A story screen's photo or video as the phone hands it on: whether this browser's share sheet takes files (detected, not
 * assumed: Chromium on a computer has none, Safari on the iPhone has it) and the file itself, read from Reloop as a real
 * `File` with its name and type. Plain functions, so the component that uses them stays to what it shows.
 */
import type { ApiClient } from "../../api/api-client.ts";
import { storyFileUrl, type StoryMedia } from "../../api/queries/stories.ts";

/**
 * Whether the browser's share sheet takes this file. It asks with an empty file of the same name and type: the browser
 * answers by type, and nothing is downloaded to find out.
 *
 * @param media the screen's file.
 * @returns true when «Compartir» can open the share sheet with it.
 */
export function canShareStoryFile(media: StoryMedia): boolean {
  if (typeof navigator.share !== "function" || typeof navigator.canShare !== "function") return false;
  if (typeof File === "undefined") return false;
  return navigator.canShare({ files: [new File([], media.name, { type: media.type })] });
}

/**
 * Reads the file from Reloop (the phone's session cookie goes with the request).
 *
 * @param api the client (it knows where Reloop is).
 * @param storyId the story.
 * @param media the screen's file.
 * @returns the file, as a `File` the share sheet takes.
 * @throws when Reloop does not answer the file (the status is in the message).
 */
export async function fetchStoryFile(api: ApiClient, storyId: string, media: StoryMedia): Promise<File> {
  const url = `${api.baseUrl.replace(/\/+$/, "")}${storyFileUrl(storyId, media.id)}`;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Reloop respondió ${response.status} al pedir ${url}`);
  return new File([await response.arrayBuffer()], media.name, { type: media.type });
}

/**
 * Whether an error is the person closing the share sheet without choosing (it is not a failure).
 *
 * @param shareError what `navigator.share` threw.
 */
export const isShareDismissed = (shareError: unknown): boolean =>
  shareError instanceof Error && shareError.name === "AbortError";
