/** Read-only script tabs in Lite. The idea and request are edited on the computer. */
import { useQuery } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { useApi } from "../../api/api-context.tsx";
import { storiesOfScriptQuery } from "../../api/queries/stories.ts";
import { isPlanEmpty, planOf, promisesResources, resourcesOf } from "../preproduction/recording-model.ts";
import type { ScriptPanelId } from "../preproduction/script-panel-model.ts";
import { ScriptTabs } from "../preproduction/script-panels.tsx";
import type { Script } from "./lite-queries.ts";
import { PlanNotes, ResourceNotes } from "./recording-notes.tsx";
import { ScriptStories } from "./script-stories.tsx";

type PhonePanelId = Exclude<ScriptPanelId, "settings">;

/**
 * Shows only the sections this script has. A failed story lookup still offers a tab with a retry.
 *
 * @param props The script and its spoken lines.
 * @returns The script with its available tabs.
 */
export function ScriptExtras({ script, children }: { script: Script; children: ReactNode }) {
  const api = useApi();
  const stories = useQuery(storiesOfScriptQuery(api, script.id));
  const [open, setOpen] = useState<PhonePanelId | null>(null);
  const resources = resourcesOf(script);
  const storyCount = stories.data?.length ?? 0;
  const shown: PhonePanelId[] = [];
  if (!isPlanEmpty(planOf(script))) shown.push("recording");
  if (promisesResources(script.pedido?.tipo ?? "", resources)) shown.push("resources");
  if (storyCount || stories.isError || (open === "stories" && stories.isFetching)) shown.push("stories");
  return (
    <ScriptTabs
      lite
      panels={shown}
      storyCount={storyCount}
      missingResource={!resources.archivos.length}
      open={open}
      onChange={setOpen}
      content={{
        recording: <PlanNotes script={script} />,
        resources: <ResourceNotes script={script} />,
        stories: <ScriptStories stories={stories} />,
      }}
    >
      {children}
    </ScriptTabs>
  );
}
