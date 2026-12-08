/**
 * The state of one series on the page while the person corrects it, with Reloop and Claude saving the same series.
 *
 * - What is on screen (`draft`) is the person's: a typed text stays as typed until the person leaves the field.
 * - Each change goes to a queue; every save starts from the `updatedAt` the one before left, so the saves of the page
 *   never cross each other and the server's check (409) only fires for a change that is not the page's.
 * - A save that is refused (409 because Claude or another tab saved first, or a value Reloop does not take) drops the
 *   changes still waiting and shows what Reloop has, never what the page assumed.
 * - A newer version that arrives by itself (the list asked again) replaces what is on screen only when nothing of this
 *   series is being saved and no text of it is being typed; otherwise it waits.
 */
import { useEffect, useEffectEvent, useRef, useState, type RefObject } from "react";
import { notify } from "../../../ui/toaster.tsx";
import { ApiError } from "../../api/api-client.ts";
import type { Episode, Series, SeriesChanges } from "../../api/queries/series.ts";
import { reasonForPerson } from "../../components/api-error-notice.tsx";

/** What the person edits of a series (the rest is Reloop's). */
export interface SeriesDraft {
  title: string;
  description: string;
  episodes: Episode[];
}

/** What the page sends for one save: the fields that changed (the episodes whole). */
export type SeriesEdit = Partial<SeriesDraft>;

const CONFLICT_NOTICE =
  "Mientras editabas, la serie cambió (la guardó Claude u otra pestaña). Te muestro la de ahora: volvé a hacer tu cambio.";
const CONFLICT_NOTICE_MS = 6000;
const DISCARDED_TEXT_NOTICE =
  "Tu texto sin guardar se descartó porque la serie cambió: mirá la de ahora y volvé a escribirlo.";
const DROPPED_CHANGE_NOTICE = "Lo que cambiaste después tampoco se guardó: mirá cómo quedó la serie y volvé a hacerlo.";

/** Whether two drafts say the same (the title, the description and the episodes), not whether they are the same object. */
const sameContent = (first: SeriesDraft, second: SeriesDraft): boolean =>
  first.title === second.title &&
  first.description === second.description &&
  JSON.stringify(first.episodes) === JSON.stringify(second.episodes);

const draftOf = (series: Series): SeriesDraft => ({
  title: series.title,
  description: series.description,
  episodes: series.episodes,
});

/** Whether a text box of the section is being typed in (a refresh then waits). */
const isTypingIn = (section: HTMLElement | null): boolean => {
  const focused = document.activeElement;
  return (
    !!section &&
    (focused instanceof HTMLInputElement || focused instanceof HTMLTextAreaElement) &&
    section.contains(focused)
  );
};

/** What {@link useSeriesEditor} needs from the page. */
export interface SeriesEditorOptions {
  /** The series as the page's list has it now. */
  series: Series;
  /** Sends one save (`PATCH`); a refusal is thrown as the {@link ApiError} of the call. */
  send: (id: string, changes: SeriesChanges) => Promise<Series>;
  /** Asks Reloop for the series as it is now (after a 409). */
  fetchCurrent: (id: string) => Promise<Series>;
  /** A series came from Reloop (a save, or the current one after a 409): the page's list takes it. */
  onSeries: (series: Series) => void;
  /** The series' section: a refresh waits while a text box in it is being typed in. */
  sectionRef: RefObject<HTMLElement | null>;
}

/**
 * The editor of one series.
 *
 * @param options the series and how to talk to Reloop.
 * @returns what is on screen, how to type and how to save a change.
 */
export function useSeriesEditor({ series, send, fetchCurrent, onSeries, sectionRef }: SeriesEditorOptions) {
  const [shown, setShown] = useState<SeriesDraft>(() => draftOf(series));
  const [settledSaves, setSettledSaves] = useState(0);
  /** Read right away by the handlers: what is on screen, what was last sent, and the save queue. */
  const state = useRef({
    draft: shown,
    committed: shown,
    saved: series,
    base: series.updatedAt,
    pending: 0,
    epoch: 0,
    queue: Promise.resolve(),
    /** Whether the notice of dropped changes was already shown for the last refusal. */
    droppedNoticed: false,
  });

  /** Puts what Reloop has on screen and as the point everything starts from. */
  function adopt(current: Series): void {
    const draft = draftOf(current);
    Object.assign(state.current, { draft, committed: draft, saved: current, base: current.updatedAt });
    setShown(draft);
  }

  // a newer version of the series that nobody here is saving or typing
  const adoptNewer = useEffectEvent(() => {
    const own = state.current;
    if (series.updatedAt <= own.base || own.pending > 0 || isTypingIn(sectionRef.current)) return;
    adopt(series);
  });
  useEffect(() => adoptNewer(), [series.updatedAt, settledSaves]);

  /** Puts a text on screen without saving it (the person is typing). */
  function type(changes: SeriesEdit): void {
    state.current.draft = { ...state.current.draft, ...changes };
    setShown(state.current.draft);
  }

  /**
   * Shows the change and sends it, after the saves already waiting.
   *
   * @param changes the fields that changed (the episodes whole).
   */
  function change(changes: SeriesEdit): void {
    const own = state.current;
    own.draft = { ...own.draft, ...changes };
    own.committed = { ...own.committed, ...changes };
    setShown(own.draft);
    own.pending++;
    const epoch = own.epoch;
    own.queue = own.queue.then(async () => {
      // after a refusal, what was waiting (and what was done while Reloop's version was fetched) is not sent over what
      // Reloop has
      if (epoch !== own.epoch && !own.droppedNoticed) {
        own.droppedNoticed = true;
        notify.info(DROPPED_CHANGE_NOTICE, CONFLICT_NOTICE_MS);
      }
      if (epoch === own.epoch) {
        try {
          const saved = await send(series.id, { ...changes, baseUpdatedAt: own.base });
          own.base = saved.updatedAt;
          own.saved = saved;
          onSeries(saved);
        } catch (saveError) {
          if (epoch === own.epoch) {
            own.epoch++;
            own.droppedNoticed = false;
            await showWhatReloopHas(saveError);
          }
        }
      }
      own.pending--;
      setSettledSaves((count) => count + 1);
    });
  }

  /**
   * After a refused save: Reloop's own words, and the series as Reloop has it. On screen is always what is saved, never
   * what the person did meanwhile, and `epoch` moves again at the end: a change made while the current version was being
   * fetched is dropped, not sent over it with the new base.
   */
  async function showWhatReloopHas(saveError: unknown): Promise<void> {
    if (saveError instanceof ApiError && saveError.status === 409) {
      notify.info(CONFLICT_NOTICE, CONFLICT_NOTICE_MS);
      try {
        const current = await fetchCurrent(series.id);
        // a text that was being typed goes with the rest: the person is told
        if (isTypingIn(sectionRef.current) && !sameContent(state.current.draft, state.current.committed))
          notify.info(DISCARDED_TEXT_NOTICE, CONFLICT_NOTICE_MS);
        adopt(current);
        onSeries(current);
      } catch (fetchError) {
        console.error(`series:showWhatReloopHas no se pudo traer la serie ${series.id} después del 409`, fetchError);
        notify.error(`No se pudo traer la versión de ahora: ${reasonForPerson(fetchError)}`);
        adopt(state.current.saved);
      }
      state.current.epoch++;
      return;
    }
    console.error(`series:save no se pudo guardar la serie ${series.id}`, saveError);
    notify.error(`No se pudo guardar: ${reasonForPerson(saveError)}`);
    adopt(state.current.saved);
  }

  return {
    /** What is on screen. */
    shown,
    /**
     * Waits for every save of this series that is going or waiting, and says whether all of them went through (a
     * refused one already told the person why).
     */
    settled: async (): Promise<boolean> => {
      const epochBefore = state.current.epoch;
      let queue: Promise<void>;
      do {
        queue = state.current.queue;
        await queue;
      } while (queue !== state.current.queue);
      return state.current.epoch === epochBefore;
    },
    /** What is on screen right now (not as of the render a handler was made in): for a handler that runs later. */
    draft: () => state.current.draft,
    /** The last text of each field that was sent (a field left as it is does not save again). */
    committed: () => state.current.committed,
    type,
    change,
    /** Tells the editor a text box lost the focus: a version that waited can come now. */
    leftField: () => setSettledSaves((count) => count + 1),
  };
}
