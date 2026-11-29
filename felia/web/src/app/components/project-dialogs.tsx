/**
 * The Contenido a escala project dialogs the library, Guiones and Contenido a escala share: creating a project and
 * loading its raw videos ({@link NewProjectDialog}: the library's «Nuevo proyecto» and «Llevar a Contenido a escala»,
 * Guiones' «Editar a escala», the «+» of each group and «Cargar el crudo» in Contenido a escala), and choosing how
 * Claude works it ({@link ChooseModeDialog}). The pages reach them only with {@link useProjectDialogs};
 * {@link ProjectDialogsProvider} goes once in the layout and renders the open one.
 *
 * A new project opens in Contenido a escala, which asks how Claude works it (`/scale?p=<id>&elegir=1`); with
 * `stayOnPage` (loading raw videos into the project already open) the page stays where it is. Either way, the lists
 * that changed (the projects, the board, the library's folders and videos) are read again.
 */
import { createContext, useContext, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useApi } from "../api/api-context.tsx";
import { LIBRARY_KEYS } from "../api/queries/library.ts";
import { SCALE_KEYS, stylesQuery, type VideoStyle } from "../api/queries/scale.ts";
import { ChooseModeDialog, type ChooseModeOptions, type ModeChoice } from "./choose-mode-dialog.tsx";
import { NewProjectDialog, type OpenProjectOptions, type ProjectLoaded } from "./new-project-dialog.tsx";

export type { ChooseModeOptions, ModeChoice } from "./choose-mode-dialog.tsx";
export type { OpenProjectOptions, ProjectOrigin, ProjectScript } from "./new-project-dialog.tsx";

/** The dialogs the pages open. */
export interface ProjectDialogs {
  /** Creates a project (or loads raw videos into one, with `projectId`); `stayOnPage` keeps the page where it is. */
  openProject(options: OpenProjectOptions & { stayOnPage?: boolean }): void;
  /** Asks how Claude works it; `null` when the person closed it. */
  chooseMode(options: ChooseModeOptions): Promise<ModeChoice | null>;
}

/** The dialog that is open, and who waits for its answer. */
type OpenDialog =
  | { kind: "project"; options: OpenProjectOptions & { stayOnPage?: boolean } }
  | {
      kind: "mode";
      options: ChooseModeOptions;
      styles: readonly VideoStyle[];
      answer: (choice: ModeChoice | null) => void;
    };

const ProjectDialogsContext = createContext<ProjectDialogs | null>(null);

/**
 * Makes the project dialogs available to every page under it, and shows the open one.
 *
 * @param props the app.
 * @returns the provider.
 */
export function ProjectDialogsProvider({ children }: { children: ReactNode }) {
  const api = useApi();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [open, setOpen] = useState<OpenDialog | null>(null);

  /** Replaces the open dialog: a mode question still waiting is answered `null`. */
  const show = (next: OpenDialog | null) =>
    setOpen((current) => {
      if (current?.kind === "mode") current.answer(null);
      return next;
    });

  const projectDone = (stayOnPage: boolean, loaded: ProjectLoaded | null) => {
    setOpen(null);
    if (!loaded) return;
    for (const queryKey of [
      SCALE_KEYS.projects,
      SCALE_KEYS.board(loaded.id),
      LIBRARY_KEYS.folders,
      LIBRARY_KEYS.videos,
    ])
      void queryClient.invalidateQueries({ queryKey });
    if (!stayOnPage) void navigate({ to: "/scale", search: { p: loaded.id, elegir: true } });
  };

  const dialogs: ProjectDialogs = {
    openProject: (options) => show({ kind: "project", options }),
    chooseMode: async (options) => {
      let styles: readonly VideoStyle[] = [];
      try {
        styles = await queryClient.fetchQuery(stylesQuery(api));
      } catch (stylesError) {
        // without the styles only «Crudo cortado» is offered (the old dialog did the same)
        console.warn(
          "ProjectDialogs:chooseMode no pudo leer GET /api/styles: solo ofrece el crudo cortado",
          stylesError,
        );
      }
      return new Promise<ModeChoice | null>((answer) => show({ kind: "mode", options, styles, answer }));
    },
  };

  return (
    <ProjectDialogsContext value={dialogs}>
      {children}
      {open?.kind === "project" ? (
        <NewProjectDialog
          options={open.options}
          onDone={(loaded) => projectDone(open.options.stayOnPage ?? false, loaded)}
        />
      ) : null}
      {open?.kind === "mode" ? (
        <ChooseModeDialog
          options={open.options}
          styles={open.styles}
          onDone={(choice) => {
            open.answer(choice);
            setOpen(null);
          }}
        />
      ) : null}
    </ProjectDialogsContext>
  );
}

/**
 * The project dialogs, for a page.
 *
 * @returns how to open each one.
 * @throws when used outside {@link ProjectDialogsProvider}.
 */
export function useProjectDialogs(): ProjectDialogs {
  const dialogs = useContext(ProjectDialogsContext);
  if (!dialogs) throw new Error("useProjectDialogs: falta <ProjectDialogsProvider> (lo pone AppLayout)");
  return dialogs;
}
