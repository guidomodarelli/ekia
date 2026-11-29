/**
 * «Nuevo proyecto» and «Llevar a Contenido a escala»: the dialog that creates a Contenido a escala project lives in
 * `/proyecto.js`, a classic script Guiones and Contenido a escala share (it goes to `/scale` when done). The library
 * loads it the first time it is needed and calls it; when those pages move to the app, the dialog moves with them.
 */
import { loadClassicScript } from "./load-classic-script.ts";

/** What `/proyecto.js` puts on the window (only what the library calls). */
interface FeliaProjectApi {
  openProject(options: { desde: "biblioteca"; carpeta?: string; nombre?: string }): void;
}

const PROJECT_SCRIPT = "/proyecto.js";

/**
 * Opens the new project dialog: empty («Nuevo proyecto») or with a folder's videos as its raw footage.
 *
 * @param folder the folder to take to Contenido a escala, if any.
 */
export async function openProjectDialog(folder?: { id: string; name: string }): Promise<void> {
  await loadClassicScript(PROJECT_SCRIPT);
  const project = (window as { FeliaProject?: FeliaProjectApi }).FeliaProject;
  if (!project) throw new Error(`project-dialog: ${PROJECT_SCRIPT} cargó pero no dejó window.FeliaProject`);
  project.openProject({ desde: "biblioteca", ...(folder ? { carpeta: folder.id, nombre: folder.name } : {}) });
}
