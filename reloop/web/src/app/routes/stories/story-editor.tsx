/**
 * One open story (a section, no card): its title, its status, what it is for and why it could work (quiet, under the
 * title), its screens in order (each a `StoryFrameEditor`: what is seen, text, sticker, photo or video), the box to add
 * the next screen, and, on a published or discarded story, what happened (`StoryFeedback`). Everything saves by itself
 * (`useStoryEditor`): the texts when the person leaves the box, the menus and files at once. When Reloop does not take
 * a save, what was written stays and a line offers «Guardar de nuevo».
 */
import { useEffect, useEffectEvent, useId, useRef, useState } from "react";
import { ArrowLeft, Plus, Trash2 } from "lucide-react";
import { Button, IconButton } from "../../../ui/button.tsx";
import { useConfirm } from "../../../ui/confirm-dialog.tsx";
import { ChoiceMenu } from "../../../ui/choice-menu.tsx";
import { AutoGrowTextarea } from "../../../ui/fields.tsx";
import { Notice } from "../../../ui/notice.tsx";
import { SegmentedControl } from "../../../ui/tabs.tsx";
import { notify } from "../../../ui/toaster.tsx";
import {
  MAX_FRAME_VISUAL_LENGTH,
  MAX_STORY_FRAMES,
  MAX_STORY_TITLE_LENGTH,
  MAX_STORY_WHY_LENGTH,
  STORY_PURPOSES,
  STORY_STATUSES,
} from "../../../server/storage/stories-limits.ts";
import { useApi } from "../../api/api-context.tsx";
import {
  uploadStoryFile,
  type Feedback,
  type Frame,
  type Story,
  type StoryChanges,
} from "../../api/queries/stories.ts";
import type { ScriptSummary } from "../../api/queries/scripts.ts";
import { reasonForPerson } from "../../components/api-error-notice.tsx";
import { copyText } from "../../lib/share.ts";
import { plainTextOf } from "../preproduction/script-text.ts";
import { Link, useBlocker } from "@tanstack/react-router";
import { StoryFeedback } from "./story-feedback.tsx";
import { StoryFrameEditor, type FrameTextField } from "./story-frame-editor.tsx";
import {
  frameClipboardText,
  isFrameEmpty,
  kindAfterGroupChange,
  kindsOfGroup,
  moveFrame,
  newFrame,
  newFrameId,
  refusalOfStoryFile,
} from "./stories-model.ts";
import { useStoryEditor } from "./use-story-editor.ts";

const UNDO_FRAME_NOTICE = "Borraste la pantalla.";
const UNSAVED_QUESTION = {
  title: "Esto todavía no se guardó",
  description: "Reloop no tomó lo que escribiste. Si salís ahora, se pierde.",
  confirmLabel: "Salir sin guardar",
  cancelLabel: "Seguir editando",
} as const;
const UNFINISHED_QUESTION = {
  title: "Hay algo sin completar",
  description:
    "Lo que dejaste a medias (un sticker o la próxima pantalla) no se guarda hasta que esté completo. Si salís ahora, se pierde.",
  confirmLabel: "Salir sin guardar",
  cancelLabel: "Seguir editando",
} as const;
const UPLOADING_QUESTION = {
  title: "Todavía se está subiendo un archivo",
  description: "Se sigue subiendo mientras uses Reloop, pero si cerrás la pestaña antes de que termine, se pierde.",
  confirmLabel: "Salir igual",
  cancelLabel: "Seguir esperando",
} as const;
const NOT_CHOSEN = { value: "", label: "Sin elegir" } as const;
const PURPOSE_GROUPS = [
  { heading: "Grupo", options: Object.entries(STORY_PURPOSES).map(([value, label]) => ({ value, label })) },
];
const STATUS_OPTIONS = Object.entries(STORY_STATUSES).map(([value, label]) => ({ value, label }));

async function copyFrameText(frame: Frame): Promise<void> {
  if (await copyText(frameClipboardText(frame))) notify.info("Texto copiado.", 3000);
  else notify.error("No se pudo copiar el texto: el navegador no dejó usar el portapapeles.");
}

/**
 * The section.
 *
 * @param props the story as the page's list has it, its script (or null), whether the script is known to be gone,
 *   whether Reloop is on, how to talk to it (`send`, `fetchCurrent`, `onStory`, see {@link useStoryEditor}), how to go
 *   back to the list and how to delete the story.
 * @returns the section.
 */
export function StoryEditor({
  story,
  script,
  scriptMissing,
  online,
  send,
  fetchCurrent,
  onStory,
  onBack,
  onDelete,
}: {
  story: Story;
  script: ScriptSummary | null;
  scriptMissing: boolean;
  online: boolean;
  send: (id: string, changes: StoryChanges) => Promise<Story>;
  fetchCurrent: (id: string) => Promise<Story>;
  onStory: (story: Story) => void;
  onBack: () => void;
  /** Deletes the story; it settles when Reloop answered (it reports its own failure). */
  onDelete: () => Promise<void>;
}) {
  const api = useApi();
  const sectionRef = useRef<HTMLElement | null>(null);
  const editor = useStoryEditor({ story, send, fetchCurrent, onStory, sectionRef });
  const confirm = useConfirm();
  const { title, why, status, purpose, kind, frames, feedback } = editor.shown;
  const kindOptions = kindsOfGroup(purpose);
  const [nextVisual, setNextVisual] = useState("");
  const [uploadingIds, setUploadingIds] = useState<string[]>([]);
  /** The number of the file that was picked last on each screen that is uploading: only that one stays on the screen. */
  const latestPick = useRef<Record<string, number>>({});
  const pickCount = useRef(0);
  /** The screens whose sticker is half-made, and the text of the next screen (a ref: the handlers that ask read it later). */
  const halfMadeStickers = useRef(new Set<string>());
  const nextVisualText = useRef("");
  const [deletingNow, setDeletingNow] = useState(false);
  const deleting = useRef(false);
  const leaving = useRef(false);
  const headingId = useId();
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  /**
   * Waits for the saves that are going (not for an upload, which can take minutes) and says whether the person can
   * leave: with nothing unsaved and nothing uploading, yes; otherwise they are asked, and what they wrote stays on
   * screen unless they choose to leave without saving.
   */
  async function canLeave(): Promise<boolean> {
    await editor.settled();
    if (editor.hasUnsavedWork()) return confirm(UNSAVED_QUESTION);
    if (hasUnfinishedWork()) return confirm(UNFINISHED_QUESTION);
    if (isUploading()) return confirm(UPLOADING_QUESTION);
    return true;
  }
  /** What is written only on screen and is not complete to save: a half-made sticker, a next screen not added yet. */
  const hasUnfinishedWork = () => halfMadeStickers.current.size > 0 || nextVisualText.current.trim() !== "";
  function markStickerIncomplete(frameId: string, incomplete: boolean): void {
    if (incomplete) halfMadeStickers.current.add(frameId);
    else halfMadeStickers.current.delete(frameId);
  }
  const isUploading = () => Object.keys(latestPick.current).length > 0;
  async function goBack(): Promise<void> {
    if (leaving.current) return;
    leaving.current = true;
    const allowed = await canLeave();
    leaving.current = false;
    if (allowed && mounted.current) onBack();
  }
  // another page of the app (the sidebar, the browser's back) asks the same way
  useBlocker({ shouldBlockFn: async () => !(await canLeave()), enableBeforeUnload: false });
  // closing or reloading the tab: the browser asks first while something would be lost
  const warnBeforeClosing = useEffectEvent((event: BeforeUnloadEvent) => {
    if (!editor.hasUnsavedWork() && !hasUnfinishedWork() && !isUploading()) return;
    event.preventDefault();
    event.returnValue = "";
  });
  useEffect(() => {
    const listener = (event: BeforeUnloadEvent) => warnBeforeClosing(event);
    window.addEventListener("beforeunload", listener);
    return () => window.removeEventListener("beforeunload", listener);
  }, []);

  function leaveTitle(text: string): void {
    const kept = editor.committed().title;
    const clean = text.trim();
    if (!clean || clean === kept) editor.type({ title: kept });
    else editor.change({ title: clean });
    editor.leftField();
  }
  function leaveWhy(text: string): void {
    const clean = text.trim();
    if (clean === editor.committed().why) editor.type({ why: clean });
    else editor.change({ why: clean });
    editor.leftField();
  }
  function changeFrame(id: string, patch: Partial<Frame>): void {
    editor.change({ frames: editor.draft().frames.map((one) => (one.id === id ? { ...one, ...patch } : one)) });
  }
  function typeFrame(id: string, field: FrameTextField, text: string): void {
    editor.type({ frames: editor.draft().frames.map((one) => (one.id === id ? { ...one, [field]: text } : one)) });
  }
  /** A screen's text box was left: it saves when it changed, and a screen left with nothing at all goes back. */
  function leaveFrameText(id: string, field: FrameTextField, text: string): void {
    const kept = editor.committed().frames.find((one) => one.id === id);
    const current = editor.draft().frames.find((one) => one.id === id);
    if (!kept || !current) return;
    const clean = text.trim();
    if (clean === kept[field]) typeFrame(id, field, kept[field]);
    else if (isFrameEmpty({ ...current, [field]: clean })) {
      typeFrame(id, field, kept[field]);
      notify.error("Una pantalla necesita algo: qué se ve, un texto, un sticker o un archivo.");
    } else changeFrame(id, { [field]: clean });
    editor.leftField();
  }
  async function pickFile(frameId: string, file: File): Promise<void> {
    const refusal = refusalOfStoryFile(file);
    if (refusal) {
      notify.error(refusal);
      return;
    }
    pickCount.current += 1;
    const pick = pickCount.current;
    latestPick.current[frameId] = pick;
    setUploadingIds((current) => (current.includes(frameId) ? current : [...current, frameId]));
    let uploaded: Awaited<ReturnType<typeof uploadStoryFile>> | null = null;
    try {
      uploaded = await uploadStoryFile(api, story.id, file);
    } catch (uploadError) {
      console.error(`StoryEditor:pickFile no se pudo subir «${file.name}» a la historia ${story.id}`, uploadError);
      notify.error(`No se pudo subir «${file.name}»: ${reasonForPerson(uploadError)}`);
    }
    // a file picked on this screen after this one is the one that stays: this one is left out when it finishes
    if (latestPick.current[frameId] !== pick) return;
    delete latestPick.current[frameId];
    // the person may have left the story meanwhile: the file is still put on its screen and saved
    setUploadingIds((current) => current.filter((id) => id !== frameId));
    if (uploaded) changeFrame(frameId, { media: uploaded });
  }
  function removeFile(frameId: string): void {
    const frame = editor.draft().frames.find((one) => one.id === frameId);
    if (!frame) return;
    if (isFrameEmpty({ ...frame, media: null })) {
      notify.error("La pantalla quedaría vacía: escribí qué se ve, un texto o un sticker antes de sacar el archivo.");
      return;
    }
    changeFrame(frameId, { media: null });
  }
  function deleteFrame(id: string): void {
    const current = editor.draft().frames;
    const index = current.findIndex((one) => one.id === id);
    const removed = current[index];
    if (!removed || current.length === 1) return;
    editor.change({ frames: current.filter((one) => one.id !== id) });
    // «Deshacer» puts back only this screen, in its place, over what is there when it is clicked
    notify.undoable(UNDO_FRAME_NOTICE, () => {
      const now = editor.draft().frames;
      if (now.some((one) => one.id === removed.id) || now.length >= MAX_STORY_FRAMES) return;
      const restored = [...now];
      restored.splice(Math.min(index, restored.length), 0, removed);
      editor.change({ frames: restored });
    });
  }
  function addFrame(): void {
    const visual = nextVisual.trim();
    if (!visual || frames.length >= MAX_STORY_FRAMES) return;
    editor.change({ frames: [...editor.draft().frames, newFrame(newFrameId(), visual)] });
    nextVisualText.current = "";
    setNextVisual("");
  }
  function saveFeedback(next: Feedback): void {
    const kept = editor.committed().feedback;
    if (next.replies === kept.replies && next.note === kept.note) editor.type({ feedback: kept });
    else editor.change({ feedback: next });
    editor.leftField();
  }
  async function deleteAfterSaves(): Promise<void> {
    if (deleting.current) return;
    deleting.current = true;
    setDeletingNow(true);
    if (await editor.settled()) await onDelete();
    deleting.current = false;
    if (mounted.current) setDeletingNow(false);
  }

  const showFeedback = status === "published" || status === "discarded";
  return (
    <section ref={sectionRef} aria-label={title} aria-describedby={headingId} className="py-2">
      <Button variant="ghost" size="sm" onClick={() => void goBack()} className="-ml-2">
        <ArrowLeft aria-hidden />
        Todas las historias
      </Button>
      <div className="mt-2 flex items-start gap-2">
        <AutoGrowTextarea
          rows={1}
          aria-label="Título de la historia"
          value={title}
          disabled={!online}
          maxLength={MAX_STORY_TITLE_LENGTH}
          onChange={(event) => editor.type({ title: event.currentTarget.value })}
          onBlur={(event) => leaveTitle(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.nativeEvent.isComposing) {
              event.preventDefault();
              event.currentTarget.blur();
            }
          }}
          className="min-h-0 min-w-0 flex-1 resize-none border-transparent bg-transparent px-2 py-1 font-serif text-[26px] leading-tight shadow-none hover:border-input focus-visible:border-ring md:text-3xl"
        />
        <IconButton
          label={`Borrar la historia «${title}»`}
          icon={<Trash2 className="size-4" />}
          disabled={!online || deletingNow}
          onClick={() => void deleteAfterSaves()}
        />
      </div>
      <AutoGrowTextarea
        rows={1}
        aria-label="Por qué podría andar"
        placeholder="Por qué podría andar (opcional)"
        maxLength={MAX_STORY_WHY_LENGTH}
        value={why}
        disabled={!online}
        onChange={(event) => editor.type({ why: event.currentTarget.value })}
        onBlur={(event) => leaveWhy(event.currentTarget.value)}
        className="mt-1 min-h-9 w-full border-transparent bg-transparent px-2 py-1.5 text-[14px] leading-[1.55] text-muted-foreground shadow-none hover:border-input focus-visible:border-ring"
      />
      <p id={headingId} className="sr-only">
        {frames.length} {frames.length === 1 ? "pantalla" : "pantallas"}
      </p>

      {editor.unsaved ? (
        <Notice
          tone="warning"
          title="Esto todavía no se guardó. Lo que escribiste sigue acá."
          className="mt-3"
          action={
            <Button variant="outline" size="xs" onClick={() => editor.retry()}>
              Guardar de nuevo
            </Button>
          }
        />
      ) : null}

      <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2">
        <SegmentedControl
          label="Estado de la historia"
          value={status}
          fill
          className="max-w-full sm:max-w-[34rem]"
          onValueChange={(next) => editor.change({ status: next })}
          options={STATUS_OPTIONS}
        />
        <ChoiceMenu
          question="Grupo"
          value={purpose}
          noAnswer={NOT_CHOSEN}
          groups={PURPOSE_GROUPS}
          disabled={!online}
          onValueChange={(next) => editor.change({ purpose: next, kind: kindAfterGroupChange(kind, next) })}
        />
        <ChoiceMenu
          question="Tipo"
          value={kind}
          noAnswer={NOT_CHOSEN}
          groups={kindOptions.length ? [{ heading: "Tipos", options: kindOptions }] : []}
          disabled={!online || !purpose}
          onValueChange={(next) => editor.change({ kind: next })}
        />
      </div>
      {script ? (
        <p className="mt-3 text-[13px] text-muted-foreground">
          Acompaña al guion{" "}
          <Link to="/preproduction" hash={`/g/${script.id}`} className="font-medium text-primary hover:underline">
            {plainTextOf(script.titulo) || "Guion sin título"}
          </Link>
        </p>
      ) : scriptMissing ? (
        <p className="mt-3 text-[13px] text-muted-foreground">Su guion ya no existe.</p>
      ) : null}

      <ol aria-label={`Pantallas de «${title}»`} className="mt-4">
        {frames.map((frame, index) => (
          <StoryFrameEditor
            key={frame.id}
            storyId={story.id}
            frame={frame}
            position={index + 1}
            total={frames.length}
            online={online}
            uploading={uploadingIds.includes(frame.id)}
            onType={(field, text) => typeFrame(frame.id, field, text)}
            onTextDone={(field, text) => leaveFrameText(frame.id, field, text)}
            onSticker={(sticker) => changeFrame(frame.id, { sticker })}
            onStickerIncomplete={(incomplete) => markStickerIncomplete(frame.id, incomplete)}
            onPickFile={(file) => void pickFile(frame.id, file)}
            onRemoveFile={() => removeFile(frame.id)}
            onCopyText={() => void copyFrameText(frame)}
            onMove={(direction) =>
              editor.change({ frames: moveFrame(editor.draft().frames, index, index + direction) })
            }
            onDelete={() => deleteFrame(frame.id)}
          />
        ))}
      </ol>
      {frames.length < MAX_STORY_FRAMES ? (
        <div className="mt-3 flex items-center gap-2 pl-9">
          <AutoGrowTextarea
            rows={1}
            aria-label="Qué se ve en la próxima pantalla"
            placeholder="Qué se ve en la próxima pantalla…"
            maxLength={MAX_FRAME_VISUAL_LENGTH}
            value={nextVisual}
            disabled={!online}
            onChange={(event) => {
              nextVisualText.current = event.currentTarget.value;
              setNextVisual(event.currentTarget.value);
            }}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
              event.preventDefault();
              addFrame();
            }}
            className="min-h-9 max-h-[40svh] py-1.5 text-[15.5px] leading-snug min-w-0 flex-1"
          />
          <IconButton
            label="Sumar la pantalla"
            icon={<Plus className="size-4" />}
            disabled={!online || !nextVisual.trim()}
            onClick={addFrame}
          />
        </div>
      ) : (
        <p className="mt-3 pl-9 text-[13px] text-muted-foreground">Llegaste al máximo: {MAX_STORY_FRAMES} pantallas.</p>
      )}

      {showFeedback ? (
        <StoryFeedback
          published={status === "published"}
          feedback={feedback}
          online={online}
          onType={(next) => editor.type({ feedback: next })}
          onSave={saveFeedback}
        />
      ) : null}
    </section>
  );
}
