/** Read-only script tabs in Lite. The idea and request are edited on the computer. */
import { useState, type ReactNode } from "react";
import { isPlanEmpty, planOf, promisesResources, resourcesOf } from "../preproduction/recording-model.ts";
import type { ScriptPanelId } from "../preproduction/script-panel-model.ts";
import { ScriptTabs } from "../preproduction/script-panels.tsx";
import type { Script } from "./lite-queries.ts";
import { PlanNotes, ResourceNotes } from "./recording-notes.tsx";

type PhonePanelId = Exclude<ScriptPanelId, "settings">;

/**
 * Shows only the sections this script has.
 *
 * @param props The script and its spoken lines.
 * @returns The script with its available tabs.
 */
export function ScriptExtras({ script, children }: { script: Script; children: ReactNode }) {
  const [open, setOpen] = useState<PhonePanelId | null>(null);
  const resources = resourcesOf(script);
  const shown: PhonePanelId[] = [];
  if (!isPlanEmpty(planOf(script))) shown.push("recording");
  if (promisesResources(script.pedido?.tipo ?? "", resources)) shown.push("resources");
  return (
    <ScriptTabs
      lite
      panels={shown}
      missingResource={!resources.archivos.length}
      open={open}
      onChange={setOpen}
      content={{
        recording: <PlanNotes script={script} />,
        resources: <ResourceNotes script={script} />,
      }}
    >
      {children}
    </ScriptTabs>
  );
}
