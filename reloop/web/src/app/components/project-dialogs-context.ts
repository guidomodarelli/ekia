/** A stable context shared by the editor and its provider across React Fast Refresh updates. */
import { createContext, useContext } from "react";
import type { ChooseModeOptions, ModeChoice } from "./choose-mode-dialog.tsx";
import type { OpenProjectOptions } from "./new-project-dialog.tsx";

/** The dialogs the pages open. */
export interface ProjectDialogs {
  /** Creates a project (or loads raw videos into one, with `projectId`); `stayOnPage` keeps the page where it is. */
  openProject(options: OpenProjectOptions & { stayOnPage?: boolean }): void;
  /** Asks how Claude works it; `null` when the person closed it. */
  chooseMode(options: ChooseModeOptions): Promise<ModeChoice | null>;
}

export const ProjectDialogsContext = createContext<ProjectDialogs | null>(null);

/**
 * The project dialogs, for a page.
 *
 * @returns how to open each one.
 * @throws when used outside the project dialogs provider.
 */
export function useProjectDialogs(): ProjectDialogs {
  const dialogs = useContext(ProjectDialogsContext);
  if (!dialogs) throw new Error("useProjectDialogs: falta <ProjectDialogsProvider> (lo pone AppLayout)");
  return dialogs;
}
