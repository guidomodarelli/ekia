/**
 * The dialogs Contenido a escala shares with Guiones and the library, from `/proyecto.js` (a classic script Guiones
 * still loads with `<script>`): creating a project and loading its raw videos (`openProject`), and choosing how Claude
 * works it, «Crudo cortado» or «Editado» with a style (`chooseMode`). The page loads it the first time it is needed.
 */
import type { ProjectMode } from "../../api/queries/scale.ts";
import { loadClassicScript } from "../library/load-classic-script.ts";

const PROJECT_SCRIPT = "/proyecto.js";

/** What `openProject` accepts (the same names `/proyecto.js` reads). */
export interface OpenProjectOptions {
  /** Where it comes from: `escala` («+ Nuevo proyecto») or `carpeta` (a library folder). */
  desde?: "escala" | "carpeta";
  grupo?: string;
  /** A library folder whose videos become the raw footage. */
  carpeta?: string;
  nombre?: string;
  /** Load raw videos into this existing project (instead of creating one). */
  proyecto?: string;
  crudosCarpeta?: string | null;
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

/** What `/proyecto.js` puts on the window. */
interface FeliaProjectApi {
  openProject(options: OpenProjectOptions): void;
  chooseMode(options: ChooseModeOptions): Promise<{ modo: ProjectMode; estilo: string | null } | null>;
}

async function feliaProject(): Promise<FeliaProjectApi> {
  await loadClassicScript(PROJECT_SCRIPT);
  const project = (window as { FeliaProject?: FeliaProjectApi }).FeliaProject;
  if (!project) throw new Error(`felia-project: ${PROJECT_SCRIPT} cargó pero no dejó window.FeliaProject`);
  return project;
}

/**
 * Opens the dialog that creates a project (or loads raw videos into one).
 *
 * @param options what to create or load.
 */
export async function openProject(options: OpenProjectOptions): Promise<void> {
  (await feliaProject()).openProject(options);
}

/**
 * Asks how Claude works it: «Crudo cortado» or «Editado» with a style.
 *
 * @param options the dialog's texts and the current choice.
 * @returns the choice, or `null` when the person closed it.
 */
export async function chooseMode(
  options: ChooseModeOptions,
): Promise<{ modo: ProjectMode; estilo: string | null } | null> {
  return (await feliaProject()).chooseMode(options);
}
