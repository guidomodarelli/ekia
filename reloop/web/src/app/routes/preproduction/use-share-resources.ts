/**
 * The state of «Recursos para compartir» while the script is open: the message and the question (they save by
 * themselves after a pause or when the box is left), and the files (picked from the computer or the phone, checked
 * against what the server keeps before anything goes up, uploaded one by one, listed in the script and removed after
 * asking). Every save goes through the editor's queue, which sends the version it had and stops on a 409. Each version of
 * the script mounts its own editor, so a newer version from the server starts again from it.
 */
import { useEffect, useRef, useState } from "react";
import {
  MAX_RESOURCE_FILES,
  MAX_RESOURCE_FILE_BYTES,
  RESOURCE_FILE_TYPES,
} from "../../../server/storage/recording-limits.ts";
import { notify } from "../../../ui/toaster.tsx";
import { useConfirm } from "../../../ui/confirm-dialog.tsx";
import { useApi } from "../../api/api-context.tsx";
import {
  uploadScriptFile,
  type ResourceFile,
  type ScriptEdit,
  type ShareResources,
} from "../../api/queries/scripts.ts";
import { reasonForPerson } from "../../components/api-error-notice.tsx";
import { copyText } from "../../lib/share.ts";
import { AUTOSAVE_DELAY_MS } from "./preproduction-constants.ts";
import { formatFileSize } from "./recording-model.ts";

/** What the section needs. */
export interface ShareResourcesState {
  resources: ShareResources;
  uploading: boolean;
  setMessage: (message: string) => void;
  setQuestion: (question: string) => void;
  /** Saves the message and the question if they changed since the last save (a box was left). */
  flushTexts: () => void;
  copy: (text: string, what: string) => Promise<void>;
  addFiles: (files: File[]) => Promise<void>;
  removeFile: (fileId: string) => Promise<void>;
}

const MEGABYTE = 1024 * 1024;
const SHAREABLE_EXTENSIONS = Object.values(RESOURCE_FILE_TYPES).flat();

/**
 * Why a file cannot be shared, or null when it can: the same limits the server keeps, said before it goes up.
 *
 * @param file what the person picked.
 * @param alreadyListed how many files the script lists now.
 */
export function refusalOfFile(file: File, alreadyListed: number): string | null {
  if (alreadyListed >= MAX_RESOURCE_FILES)
    return `Ya están los ${MAX_RESOURCE_FILES} archivos que entran: quitá uno para sumar «${file.name}»`;
  const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
  if (!SHAREABLE_EXTENSIONS.some((shareable) => shareable === extension))
    return `«${file.name}» no se puede compartir: tiene que ser una imagen (PNG, JPG, WEBP o GIF) o un PDF`;
  if (file.size > MAX_RESOURCE_FILE_BYTES)
    return `«${file.name}» pesa ${formatFileSize(file.size)} y se admiten hasta ${MAX_RESOURCE_FILE_BYTES / MEGABYTE} MB`;
  return null;
}

/** Copies a text of the resources and tells the person. */
async function copy(text: string, what: string): Promise<void> {
  if (!(await copyText(text))) {
    notify.error(`No se pudo copiar ${what}: el navegador no dejó usar el portapapeles. Probá de nuevo.`);
    return;
  }
  notify.info(`Copiado ${what}: pegalo donde le contestás.`);
}

/**
 * @param scriptId the open script.
 * @param initial what the script shares.
 * @param save the editor's queued save.
 */
export function useShareResources(
  scriptId: string,
  initial: ShareResources,
  save: (edit: ScriptEdit, report?: (saved: boolean) => void) => Promise<void>,
): ShareResourcesState {
  const api = useApi();
  const confirm = useConfirm();
  const [resources, setResources] = useState(initial);
  const [uploading, setUploading] = useState(false);
  const latest = useRef({
    resources: initial,
    savedTexts: JSON.stringify([initial.mensaje, initial.pregunta]),
    /** The last save of the texts failed: going back to what is saved is sent too, so its notice goes. */
    textsFailed: false,
    /** The files the script has saved: what the list goes back to when a save of it fails. */
    savedFiles: initial.archivos as readonly ResourceFile[],
    /** Saves of the list that are on their way (or queued): a failed one only undoes the screen when it is the last. */
    filesInFlight: 0,
    timer: undefined as ReturnType<typeof setTimeout> | undefined,
  });

  function show(next: ShareResources): void {
    latest.current.resources = next;
    setResources(next);
  }

  function flushTexts(): void {
    clearTimeout(latest.current.timer);
    const { mensaje, pregunta } = latest.current.resources;
    const key = JSON.stringify([mensaje, pregunta]);
    if (key === latest.current.savedTexts && !latest.current.textsFailed) return;
    const before = latest.current.savedTexts;
    latest.current.savedTexts = key;
    // a save that fails leaves the texts unsaved: leaving the box again (or the next change) sends them again
    void save({ recursos: { mensaje, pregunta } }, (saved) => {
      latest.current.textsFailed = !saved;
      if (!saved && latest.current.savedTexts === key) latest.current.savedTexts = before;
    });
  }

  function changeText(field: "mensaje" | "pregunta", text: string): void {
    show({ ...latest.current.resources, [field]: text });
    clearTimeout(latest.current.timer);
    latest.current.timer = setTimeout(flushTexts, AUTOSAVE_DELAY_MS);
  }

  /**
   * Lists these files in the script (what is already listed goes by its id). Each save reports whether the server took
   * it; the list on screen only goes back to what the script has saved when the last save in flight ends, so a failure
   * never undoes a change that came after it, and the screen ends equal to what the server holds (a file that the
   * script does not have would answer 404 on «Ver»).
   */
  async function saveFiles(archivos: readonly ResourceFile[]): Promise<void> {
    latest.current.filesInFlight += 1;
    await save({ recursos: { archivos: archivos.map((file) => ({ id: file.id, nombre: file.nombre })) } }, (saved) => {
      if (saved) latest.current.savedFiles = archivos;
      latest.current.filesInFlight -= 1;
      if (latest.current.filesInFlight > 0) return;
      const shown = latest.current.resources.archivos;
      const held = latest.current.savedFiles;
      if (shown.length !== held.length || shown.some((file, index) => file.id !== held[index]?.id))
        show({ ...latest.current.resources, archivos: [...held] });
    });
  }

  async function addFiles(files: File[]): Promise<void> {
    setUploading(true);
    for (const file of files) {
      const refusal = refusalOfFile(file, latest.current.resources.archivos.length);
      if (refusal) {
        notify.error(refusal);
        continue;
      }
      try {
        const uploaded = await uploadScriptFile(api, scriptId, file);
        if (latest.current.resources.archivos.some((listed) => listed.id === uploaded.id)) continue;
        const archivos = [...latest.current.resources.archivos, uploaded];
        show({ ...latest.current.resources, archivos });
        await saveFiles(archivos);
      } catch (uploadError) {
        console.error(`preproduction:addFiles no se pudo subir «${file.name}» al guion ${scriptId}`, uploadError);
        notify.error(`No se pudo subir «${file.name}»: ${reasonForPerson(uploadError)}`);
      }
    }
    setUploading(false);
  }

  async function removeFile(fileId: string): Promise<void> {
    const file = latest.current.resources.archivos.find((listed) => listed.id === fileId);
    if (!file) return;
    const accepted = await confirm({
      title: `¿Quitar «${file.nombre}» de los recursos?`,
      description: "Deja de verse y de poder descargarse desde el guion.",
      confirmLabel: "Quitar",
    });
    if (!accepted) return;
    const archivos = latest.current.resources.archivos.filter((listed) => listed.id !== fileId);
    show({ ...latest.current.resources, archivos });
    await saveFiles(archivos);
  }

  useEffect(() => {
    const current = latest.current;
    return () => clearTimeout(current.timer);
  }, []);

  return {
    resources,
    uploading,
    setMessage: (message) => changeText("mensaje", message),
    setQuestion: (question) => changeText("pregunta", question),
    flushTexts,
    copy,
    addFiles,
    removeFile,
  };
}
