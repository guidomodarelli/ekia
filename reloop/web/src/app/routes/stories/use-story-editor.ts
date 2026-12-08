/**
 * The state of one story on the page while the person corrects it: the shared editor of a versioned document
 * (`../../lib/use-versioned-editor.ts`) with the stories' own words. Unlike Series, a save that Reloop does not take
 * (offline, an error) keeps what the person wrote on screen, says it is not saved and sends it again on `retry()`: a
 * sequence of screens written by hand is not lost.
 */
import type { RefObject } from "react";
import type { Feedback, Frame, Story, StoryChanges } from "../../api/queries/stories.ts";
import { useVersionedEditor, type EditorWords } from "../../lib/use-versioned-editor.ts";

/** What the person edits of a story (the rest is Reloop's). */
export interface StoryDraftOnScreen {
  title: string;
  purpose: string;
  kind: string;
  status: string;
  why: string;
  frames: Frame[];
  feedback: Feedback;
}

const STORY_WORDS: EditorWords = {
  conflict:
    "Mientras editabas, la historia cambió (la guardó Claude u otra pestaña). Te muestro la de ahora: volvé a hacer tu cambio.",
  discardedText: "Tu texto sin guardar se descartó porque la historia cambió: mirá la de ahora y volvé a escribirlo.",
  droppedChange: "Lo que cambiaste después tampoco se guardó: mirá cómo quedó la historia y volvé a hacerlo.",
  logName: "stories",
};

const draftOf = (story: Story): StoryDraftOnScreen => ({
  title: story.title,
  purpose: story.purpose,
  kind: story.kind,
  status: story.status,
  why: story.why,
  frames: story.frames,
  feedback: story.feedback,
});

/** What {@link useStoryEditor} needs from the page. */
export interface StoryEditorOptions {
  story: Story;
  send: (id: string, changes: StoryChanges) => Promise<Story>;
  fetchCurrent: (id: string) => Promise<Story>;
  onStory: (story: Story) => void;
  sectionRef: RefObject<HTMLElement | null>;
}

/**
 * The editor of one story.
 *
 * @param options the story and how to talk to Reloop.
 * @returns what is on screen, how to type and how to save a change.
 */
export function useStoryEditor({ story, send, fetchCurrent, onStory, sectionRef }: StoryEditorOptions) {
  return useVersionedEditor<Story, StoryDraftOnScreen>({
    document: story,
    draftOf,
    send,
    fetchCurrent,
    onDocument: onStory,
    sectionRef,
    words: STORY_WORDS,
    onFailure: "keep",
  });
}
