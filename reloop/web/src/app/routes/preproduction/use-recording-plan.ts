/**
 * The state of «Para grabar» while the script is open: what the person sees is what they typed, and it saves by itself
 * (right away for a menu, a list row added or removed or a field left; after a pause in typing otherwise) through the
 * editor's save queue, which sends the version it had and stops on a 409. Each version of the script mounts its own
 * editor, so a newer version from the server starts the plan again from it.
 */
import { useEffect, useRef, useState } from "react";
import type { RecordingPlan, ScriptEdit } from "../../api/queries/scripts.ts";
import { AUTOSAVE_DELAY_MS } from "./preproduction-constants.ts";

/** What the section needs: the plan on screen, how it changes and how to save it now. */
export interface RecordingPlanState {
  plan: RecordingPlan;
  /** Shows `next` and saves it, right away or after the pause. */
  change: (next: RecordingPlan, save: "now" | "later") => void;
  /** Saves the plan on screen if it changed since the last save (a field was left). */
  flush: () => void;
  /** The plan as it is now (what the editor reads when it saves something else together with it). */
  current: () => RecordingPlan;
  /** Shows `next` without saving it: another save carries it (removing a hook moves the recommendation in the same change). */
  adopt: (next: RecordingPlan) => void;
  /** That other save went through: `next` counts as saved (if it failed, the next save of the plan sends it). */
  markSaved: (next: RecordingPlan) => void;
}

/**
 * @param initial the plan the script came with.
 * @param save the editor's queued save.
 */
export function useRecordingPlan(
  initial: RecordingPlan,
  save: (edit: ScriptEdit, report?: (saved: boolean) => void) => Promise<void>,
): RecordingPlanState {
  const [plan, setPlan] = useState(initial);
  const latest = useRef({
    plan: initial,
    saved: JSON.stringify(initial),
    /** The last save failed: going back to what is saved is sent too, so its notice goes. */
    failed: false,
    timer: undefined as ReturnType<typeof setTimeout> | undefined,
  });

  function flush(): void {
    clearTimeout(latest.current.timer);
    const key = JSON.stringify(latest.current.plan);
    if (key === latest.current.saved && !latest.current.failed) return;
    const before = latest.current.saved;
    latest.current.saved = key;
    // a save that fails leaves the plan unsaved: leaving the field again (or the next change) sends it again
    void save({ para_grabar: latest.current.plan }, (saved) => {
      latest.current.failed = !saved;
      if (!saved && latest.current.saved === key) latest.current.saved = before;
    });
  }

  function change(next: RecordingPlan, when: "now" | "later"): void {
    latest.current.plan = next;
    setPlan(next);
    clearTimeout(latest.current.timer);
    if (when === "now") flush();
    else latest.current.timer = setTimeout(flush, AUTOSAVE_DELAY_MS);
  }

  function adopt(next: RecordingPlan): void {
    clearTimeout(latest.current.timer);
    latest.current.plan = next;
    setPlan(next);
  }

  function markSaved(next: RecordingPlan): void {
    latest.current.saved = JSON.stringify(next);
  }

  useEffect(() => {
    const current = latest.current;
    return () => clearTimeout(current.timer);
  }, []);

  return { plan, change, flush, current: () => latest.current.plan, adopt, markSaved };
}
