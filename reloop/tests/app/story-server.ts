/**
 * What the real server does with a `PATCH` of a story, for the fake Reloop of the page tests: the same check
 * (`editedStory`), so a text over its limit is refused with the server's own words and a saved one comes back clean.
 */
import type { Story } from "../../web/src/app/api/queries/stories.ts";
import { ApiFailure } from "../../web/src/server/http.ts";
import { editedStory } from "../../web/src/server/storage/stories.ts";
import type { FakeAnswer } from "./fake-reloop.ts";

/**
 * The answer to a `PATCH`, and the story to keep when it was taken. The screens' ids of the tests are not real ones: they
 * are left out of the check and put back.
 *
 * @param existing the story as it is stored.
 * @param changes the body of the request.
 */
export function patchStory(existing: Story, changes: Partial<Story>): { answer: FakeAnswer; saved: Story | null } {
  const files = [...existing.frames, ...(changes.frames ?? [])].flatMap((frame) => (frame.media ? [frame.media] : []));
  const body = {
    ...changes,
    ...(changes.frames ? { frames: changes.frames.map((frame) => ({ ...frame, id: undefined })) } : {}),
  };
  try {
    const checked = editedStory(
      existing,
      body,
      new Date().toISOString(),
      new Map(files.map((media) => [media.id, media])),
    );
    const saved: Story = {
      ...checked,
      frames: checked.frames.map((frame, index) => ({ ...frame, id: (changes.frames ?? existing.frames)[index]!.id })),
    };
    return { answer: { status: 200, body: saved }, saved };
  } catch (caught) {
    if (!(caught instanceof ApiFailure)) throw caught;
    return { answer: { status: caught.status, body: caught.body }, saved: null };
  }
}
