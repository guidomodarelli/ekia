/**
 * «Nuevo proyecto», «Llevar a Contenido a escala» and Guiones' «Editar a escala»: the dialog that creates a Contenido a
 * escala project lives in `/proyecto.js`, a classic script Contenido a escala shares (it goes to `/scale` when done).
 * The app loads it the first time it is needed and calls it; when Contenido a escala moves to the app, the dialog moves
 * with it.
 */
import { loadClassicScript } from "./load-classic-script.ts";

/** A script taken to Contenido a escala: its lines (hook, body and final question) and its extra hooks, plain text. */
interface ProjectScript {
  id: string;
  titulo: string;
  lineas: string[];
  ganchos: string[];
}

/** What `/proyecto.js` puts on the window (only what the app calls). */
interface FeliaProjectApi {
  openProject(
    options:
      | { desde: "biblioteca"; carpeta?: string; nombre?: string }
      | { desde: "guiones"; nombre: string; guion: ProjectScript },
  ): void;
}

const PROJECT_SCRIPT = "/proyecto.js";

async function projectApi(): Promise<FeliaProjectApi> {
  await loadClassicScript(PROJECT_SCRIPT);
  const project = (window as { FeliaProject?: FeliaProjectApi }).FeliaProject;
  if (!project) throw new Error(`project-dialog: ${PROJECT_SCRIPT} cargó pero no dejó window.FeliaProject`);
  return project;
}

/**
 * Opens the new project dialog: empty («Nuevo proyecto») or with a folder's videos as its raw footage.
 *
 * @param folder the folder to take to Contenido a escala, if any.
 */
export async function openProjectDialog(folder?: { id: string; name: string }): Promise<void> {
  (await projectApi()).openProject({
    desde: "biblioteca",
    ...(folder ? { carpeta: folder.id, nombre: folder.name } : {}),
  });
}

/**
 * Opens the dialog to load what the person recorded from a script: the project is created with the script, and there
 * the person picks «Crudo cortado» or «Editado».
 *
 * @param script the script's id, title, lines and extra hooks, in plain text.
 */
export async function openScriptProjectDialog(script: {
  id: string;
  title: string;
  lines: string[];
  hooks: string[];
}): Promise<void> {
  (await projectApi()).openProject({
    nombre: script.title,
    desde: "guiones",
    guion: { id: script.id, titulo: script.title, lineas: script.lines, ganchos: script.hooks },
  });
}
