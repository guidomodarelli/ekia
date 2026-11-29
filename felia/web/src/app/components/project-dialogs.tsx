/**
 * The Contenido a escala project dialogs the library, Guiones and Contenido a escala share: creating a project and
 * loading its raw videos (the library's «Nuevo proyecto» and «Llevar a Contenido a escala», Guiones' «Editar a escala»,
 * the «+» of each group in Contenido a escala), and choosing how Claude works it, «Crudo cortado» or «Editado» with a
 * style. The pages reach them only with {@link useProjectDialogs}; {@link ProjectDialogsProvider} goes once in the
 * layout.
 *
 * For now they still live in `/proyecto.js` (a classic script with its own DOM, loaded the first time it is needed);
 * when they move to React, only this file changes: the provider renders them and the hook keeps its shape.
 */
import { createContext, useContext, type ReactNode } from "react";
import type { ProjectMode } from "../api/queries/scale.ts";
import { loadClassicScript } from "../lib/load-classic-script.ts";

/** A script taken to Contenido a escala: its lines (hook, body and final question) and its extra hooks, plain text. */
export interface ProjectScript {
  id: string;
  title: string;
  lines: string[];
  hooks: string[];
}

/** What `openProject` accepts (the same names `/proyecto.js` reads). */
export interface OpenProjectOptions {
  /** Where it comes from: `escala` («+ Nuevo proyecto»), `carpeta` (a library folder), `biblioteca`, `guiones`. */
  desde?: "escala" | "carpeta" | "biblioteca" | "guiones";
  grupo?: string;
  /** A library folder whose videos become the raw footage. */
  carpeta?: string;
  nombre?: string;
  /** Load raw videos into this existing project (instead of creating one). */
  proyecto?: string;
  crudosCarpeta?: string | null;
  /** The script the project comes from (Guiones). */
  guion?: { id: string; titulo: string; lineas: string[]; ganchos: string[] };
  /** Called when the raw videos were loaded (otherwise it goes to `/scale?p=<id>&elegir=1`). */
  listo?: (result: { id: string; vids: string[] }) => void;
}

/** What `chooseMode` accepts. */
export interface ChooseModeOptions {
  titulo: string;
  texto: string;
  boton: string;
  actual: { modo?: ProjectMode | null; estilo?: string | null };
  /** The descriptions of each option, when they say something else. */
  cortes?: string;
  editado?: string;
}

/** The dialogs the pages open. */
export interface ProjectDialogs {
  /** Creates a project (or loads raw videos into one). */
  openProject(options: OpenProjectOptions): Promise<void>;
  /** «Nuevo proyecto» from the library: empty, or with a folder's videos as its raw footage. */
  openLibraryProject(folder?: { id: string; name: string }): Promise<void>;
  /** Guiones' «Editar a escala»: the project is created with the script. */
  openScriptProject(script: ProjectScript): Promise<void>;
  /** Asks how Claude works it; `null` when the person closed it. */
  chooseMode(options: ChooseModeOptions): Promise<{ modo: ProjectMode; estilo: string | null } | null>;
}

const PROJECT_SCRIPT = "/proyecto.js";

/** What `/proyecto.js` puts on the window. */
interface FeliaProjectApi {
  openProject(options: OpenProjectOptions): void;
  chooseMode(options: ChooseModeOptions): Promise<{ modo: ProjectMode; estilo: string | null } | null>;
}

async function feliaProject(): Promise<FeliaProjectApi> {
  await loadClassicScript(PROJECT_SCRIPT);
  const project = (window as { FeliaProject?: FeliaProjectApi }).FeliaProject;
  if (!project) throw new Error(`project-dialogs: ${PROJECT_SCRIPT} cargó pero no dejó window.FeliaProject`);
  return project;
}

const classicProjectDialogs: ProjectDialogs = {
  openProject: async (options) => (await feliaProject()).openProject(options),
  openLibraryProject: async (folder) =>
    (await feliaProject()).openProject({
      desde: "biblioteca",
      ...(folder ? { carpeta: folder.id, nombre: folder.name } : {}),
    }),
  openScriptProject: async (script) =>
    (await feliaProject()).openProject({
      nombre: script.title,
      desde: "guiones",
      guion: { id: script.id, titulo: script.title, lineas: script.lines, ganchos: script.hooks },
    }),
  chooseMode: async (options) => (await feliaProject()).chooseMode(options),
};

const ProjectDialogsContext = createContext<ProjectDialogs | null>(null);

/**
 * Makes the project dialogs available to every page under it.
 *
 * @param props the app.
 * @returns the provider.
 */
export function ProjectDialogsProvider({ children }: { children: ReactNode }) {
  return <ProjectDialogsContext value={classicProjectDialogs}>{children}</ProjectDialogsContext>;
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
