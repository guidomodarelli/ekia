/**
 * What goes with a script on the phone, above its lines in one row of buttons and out of the way until it is asked for:
 * «Para grabar», «Para compartir» and, last, its stories, with the names and icons they have on the computer
 * (`script-panel-model.ts`). Each opens a sheet from the bottom. A button shows only when there is something behind it: a
 * script saved before them opens as it always did. The only mark that stands out is the missing resource.
 */
import { useQuery } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { Button } from "../../../ui/button.tsx";
import { Sheet } from "../../../ui/dialog.tsx";
import { StatusBadge } from "../../../ui/status.tsx";
import { useApi } from "../../api/api-context.tsx";
import { storiesOfScriptQuery } from "../../api/queries/stories.ts";
import { isPlanEmpty, planOf, promisesResources, resourcesOf } from "../preproduction/recording-model.ts";
import { MISSING_RESOURCE_MARK, SCRIPT_PANELS, type ScriptPanelId } from "../preproduction/script-panel-model.ts";
import { PHONE_SHEET } from "./action-sheet.tsx";
import type { Script } from "./lite-queries.ts";
import { PlanNotes, ResourceNotes } from "./recording-notes.tsx";
import { ScriptStories } from "./script-stories.tsx";

/** The parts the phone shows: the idea and the request are edited on the computer. */
type PhonePanelId = Exclude<ScriptPanelId, "settings">;

/**
 * The row and its sheet.
 *
 * @param props the script as the phone read it.
 * @returns the buttons of what the script has, or nothing.
 */
export function ScriptExtras({ script }: { script: Script }) {
  const api = useApi();
  const stories = useQuery(storiesOfScriptQuery(api, script.id));
  const [open, setOpen] = useState<PhonePanelId | null>(null);
  const resources = resourcesOf(script);
  const storyCount = stories.data?.length ?? 0;
  const marks: Partial<Record<PhonePanelId, ReactNode>> = {
    resources: resources.archivos.length ? null : <StatusBadge tone="review">{MISSING_RESOURCE_MARK}</StatusBadge>,
    stories: storyCount ? <span className="text-muted-foreground tabular-nums">{storyCount}</span> : null,
  };
  const shown: PhonePanelId[] = [];
  if (!isPlanEmpty(planOf(script))) shown.push("recording");
  if (promisesResources(script.pedido?.tipo ?? "", resources)) shown.push("resources");
  // a list that did not load may have stories: its sheet says what happened
  if (storyCount || stories.isError) shown.push("stories");
  return (
    <>
      {shown.length ? (
        <div role="group" aria-label="Más del guion" className="flex flex-wrap gap-x-1 px-2.5 pb-3">
          {shown.map((panel) => {
            const { label, Icon } = SCRIPT_PANELS[panel];
            return (
              <Button
                key={panel}
                variant="ghost"
                size="sm"
                className="h-10 px-1.5"
                aria-haspopup="dialog"
                onClick={() => setOpen(panel)}
              >
                <Icon aria-hidden="true" />
                {label}
                {marks[panel]}
              </Button>
            );
          })}
        </div>
      ) : null}
      {open ? (
        <Sheet
          open
          onOpenChange={(stillOpen) => {
            if (!stillOpen) setOpen(null);
          }}
          side="bottom"
          title={SCRIPT_PANELS[open].label}
          hideCloseButton
          // it opens to read: the focus stays on the sheet instead of scrolling to its first button
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            (event.currentTarget as HTMLElement | null)?.focus();
          }}
          className={`${PHONE_SHEET} max-h-[85svh] outline-none`}
        >
          <div className="min-h-0 overflow-y-auto overscroll-contain select-text">
            {open === "recording" ? (
              <PlanNotes script={script} />
            ) : open === "resources" ? (
              <ResourceNotes script={script} />
            ) : (
              <ScriptStories stories={stories} />
            )}
          </div>
          <Button size="lg" variant="outline" className="w-full shrink-0" onClick={() => setOpen(null)}>
            Cerrar
          </Button>
        </Sheet>
      ) : null}
    </>
  );
}
