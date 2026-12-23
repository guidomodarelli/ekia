/**
 * One series on the page (a section, no card): its title and description (corrected in place), how many episodes it has
 * and how many already have a script, its episodes as rows in order, and the box to add the next one. Everything saves
 * by itself (`useSeriesEditor`): the texts when the person leaves the box, the days and the menus at once.
 */
import { useEffect, useId, useRef, useState } from "react";
import { useLocation, useNavigate } from "@tanstack/react-router";
import { Plus, Trash2 } from "lucide-react";
import { IconButton } from "../../../ui/button.tsx";
import { AutoGrowTextarea, TextInput } from "../../../ui/fields.tsx";
import { notify } from "../../../ui/toaster.tsx";
import { SavedNote } from "../../components/saved-note.tsx";
import { UnsavedNotice } from "../../components/unsaved-notice.tsx";
import type { Episode, Series, SeriesChanges } from "../../api/queries/series.ts";
import type { ScriptSummary } from "../../api/queries/scripts.ts";
import { useLeaveGuard } from "../../lib/use-leave-guard.ts";
import { DayInput } from "./day-input.tsx";
import { EpisodeRow, type EpisodePatch } from "./episode-row.tsx";
import { episodeScripts, moveEpisode, nextEpisodeDate } from "./series-model.ts";
import { useSeriesEditor } from "./use-series-editor.ts";

const UNDO_EPISODE_NOTICE = "Borraste el episodio.";

/** A new episode's id: 12 hexadecimal digits, the shape Reloop takes (it keeps it, so the row keeps its place). */
const newEpisodeId = () => crypto.randomUUID().replace(/-/g, "").slice(0, 12);

/** «3 episodios», «1 episodio», and how many have a script when some do. */
function countText(episodes: readonly Episode[], scripts: readonly ScriptSummary[] | null): string {
  const count = `${episodes.length} ${episodes.length === 1 ? "episodio" : "episodios"}`;
  if (!scripts) return count;
  const withScript = episodes.filter((episode) => episodeScripts(episode.id, scripts).length).length;
  return `${count}${withScript ? ` · ${withScript} con guion` : ""}`;
}

/**
 * The section.
 *
 * @param props the series as the page's list has it, the scripts (to say which episodes have one), whether Reloop is on
 *   and how to talk to it (`send`, `fetchCurrent`, `onSeries`, see {@link useSeriesEditor}) and to delete the series.
 * @returns the section.
 */
export function SeriesSection({
  series,
  scripts,
  online,
  send,
  fetchCurrent,
  onSeries,
  onDelete,
}: {
  series: Series;
  /** The scripts of Reloop, or null while they have not arrived (nothing is said about an episode's script then). */
  scripts: ScriptSummary[] | null;
  online: boolean;
  send: (id: string, changes: SeriesChanges) => Promise<Series>;
  fetchCurrent: (id: string) => Promise<Series>;
  onSeries: (series: Series) => void;
  /** Deletes the series; it settles when Reloop answered (it reports its own failure). */
  onDelete: () => Promise<void>;
}) {
  const sectionRef = useRef<HTMLElement | null>(null);
  const sectionId = "series-" + series.id;
  const linked = useLocation({ select: (location) => location.hash.replace(/^#/, "") === sectionId });
  useEffect(() => {
    if (linked) {
      sectionRef.current?.focus({ preventScroll: true });
      sectionRef.current?.scrollIntoView?.({ block: "start" });
    }
  }, [linked]);
  const editor = useSeriesEditor({ series, send, fetchCurrent, onSeries, sectionRef });
  const { title, description, goal, deadline, episodes } = editor.shown;
  const [nextTopic, setNextTopic] = useState("");
  const headingId = useId();
  const navigate = useNavigate();
  const mounted = useRef(true);
  const deleting = useRef(false);
  const [deletingNow, setDeletingNow] = useState(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  /** Whether the person asked to go to another page while this series' saves were still going. */
  const leaving = useRef(false);
  async function settledBeforeLeaving(): Promise<void> {
    leaving.current = true;
    await editor.settled();
    leaving.current = false;
  }
  // every way out waits for the saves, and asks when Reloop did not take something
  useLeaveGuard({ settled: settledBeforeLeaving, hasUnsavedWork: editor.hasUnsavedWork });

  /** Saves a text box that lost the focus when it changed; an empty title or topic goes back to what it was. */
  function leaveTitle(text: string): void {
    const kept = editor.committed().title;
    const clean = text.trim();
    if (!clean || clean === kept) editor.type({ title: kept });
    else editor.change({ title: clean });
    editor.leftField();
  }
  function leaveDescription(text: string): void {
    const clean = text.trim();
    if (clean === editor.committed().description) editor.type({ description: clean });
    else editor.change({ description: clean });
    editor.leftField();
  }
  function leaveGoal(text: string): void {
    const clean = text.trim();
    if (clean === editor.committed().goal) editor.type({ goal: clean });
    else editor.change({ goal: clean });
    editor.leftField();
  }
  function changeEpisode(id: string, patch: Partial<Episode>): void {
    editor.change({ episodes: editor.shown.episodes.map((one) => (one.id === id ? { ...one, ...patch } : one)) });
  }
  function typeTopic(id: string, topic: string): void {
    editor.type({ episodes: editor.shown.episodes.map((one) => (one.id === id ? { ...one, topic } : one)) });
  }
  function leaveTopic(id: string, text: string): void {
    const kept = editor.committed().episodes.find((one) => one.id === id)?.topic;
    const clean = text.trim();
    if (kept !== undefined && (!clean || clean === kept)) typeTopic(id, kept);
    else if (clean) changeEpisode(id, { topic: clean });
    // a new episode that Reloop refused has nothing saved to go back to
    else notify.error("Un episodio necesita un tema: escribilo o borrá el episodio.");
    editor.leftField();
  }
  function move(from: number, to: number): void {
    editor.change({ episodes: moveEpisode(episodes, from, to) });
  }
  function deleteEpisode(id: string): void {
    const index = editor.shown.episodes.findIndex((one) => one.id === id);
    const removed = editor.shown.episodes[index];
    if (!removed) return;
    editor.change({ episodes: editor.shown.episodes.filter((one) => one.id !== id) });
    // «Deshacer» puts back only this episode, in its place, over what is there when it is clicked
    notify.undoable(UNDO_EPISODE_NOTICE, () => {
      const current = editor.draft().episodes;
      if (current.some((one) => one.id === removed.id)) return;
      const restored = [...current];
      restored.splice(Math.min(index, restored.length), 0, removed);
      editor.change({ episodes: restored });
    });
  }
  /** Guiones reads the episode from Reloop: it goes once the saves of this series are done, and not after a refused one or when the person already left the page. */
  async function createScript(episodeId: string): Promise<void> {
    if (!(await editor.settled()) || leaving.current || !mounted.current) return;
    await navigate({ to: "/preproduction", search: { episode: episodeId } });
  }
  /** Deleting waits for this series' saves (leaving a field started one), and does not go on if one was refused. */
  async function deleteAfterSaves(): Promise<void> {
    // one delete at a time: a second touch while this one waits or goes does nothing
    if (deleting.current) return;
    deleting.current = true;
    setDeletingNow(true);
    if (await editor.settled()) await onDelete();
    deleting.current = false;
    setDeletingNow(false);
  }
  function addEpisode(): void {
    const topic = nextTopic.trim();
    if (!topic) return;
    const added: Episode = { id: newEpisodeId(), topic, date: nextEpisodeDate(episodes), intent: "", shape: "" };
    editor.change({ episodes: [...episodes, added] });
    setNextTopic("");
  }

  return (
    <section
      ref={sectionRef}
      id={sectionId}
      tabIndex={-1}
      aria-label={title}
      aria-describedby={headingId}
      className="border-t border-border py-8 first:border-t-0 first:pt-2"
    >
      <div className="flex items-start gap-2">
        <AutoGrowTextarea
          rows={1}
          aria-label="Título de la serie"
          value={title}
          disabled={!online}
          onChange={(event) => editor.type({ title: event.currentTarget.value })}
          onBlur={(event) => leaveTitle(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.nativeEvent.isComposing) {
              event.preventDefault();
              event.currentTarget.blur();
            }
          }}
          className="min-h-0 min-w-0 flex-1 resize-none border-transparent bg-transparent px-2 py-1 display-title text-[26px] leading-tight shadow-none hover:border-input focus-visible:border-ring md:text-3xl"
        />
        <IconButton
          label={`Borrar la serie «${title}»`}
          icon={<Trash2 className="size-4" />}
          disabled={!online || deletingNow}
          onClick={() => void deleteAfterSaves()}
        />
      </div>
      <AutoGrowTextarea
        rows={1}
        aria-label="Descripción de la serie"
        placeholder="De qué va la serie (opcional)"
        value={description}
        disabled={!online}
        onChange={(event) => editor.type({ description: event.currentTarget.value })}
        onBlur={(event) => leaveDescription(event.currentTarget.value)}
        className="mt-1 min-h-9 w-full border-transparent bg-transparent px-2 py-1.5 text-[15px] leading-[1.55] text-muted-foreground shadow-none hover:border-input focus-visible:border-ring"
      />
      <div className="flex flex-wrap items-start gap-x-2">
        <AutoGrowTextarea
          rows={1}
          aria-label="Meta de la serie"
          placeholder="Qué buscás con la serie (opcional)"
          value={goal}
          disabled={!online}
          onChange={(event) => editor.type({ goal: event.currentTarget.value })}
          onBlur={(event) => leaveGoal(event.currentTarget.value)}
          className="min-h-8 min-w-48 flex-1 border-transparent bg-transparent px-2 py-1.5 text-sm leading-snug text-muted-foreground shadow-none hover:border-input focus-visible:border-ring"
        />
        {goal || deadline ? (
          <span className="flex items-center gap-1.5 pl-2 text-xs text-muted-foreground">
            Hasta
            <DayInput
              label="Plazo de la meta"
              day={deadline}
              online={online}
              onChange={(day) => editor.change({ deadline: day })}
            />
          </span>
        ) : null}
      </div>
      {editor.unsaved ? <UnsavedNotice className="mt-3" onRetry={() => editor.retry()} /> : null}
      <div className="mt-1 flex flex-wrap items-center gap-x-3 px-2">
        <p id={headingId} className="text-xs text-muted-foreground">
          {countText(episodes, scripts)}
        </p>
        <SavedNote saved={editor.saved} />
      </div>
      <ol aria-label={`Episodios de «${title}»`} className="mt-3">
        {episodes.map((episode, index) => (
          <EpisodeRow
            key={episode.id}
            episode={episode}
            position={index + 1}
            total={episodes.length}
            scripts={scripts && episodeScripts(episode.id, scripts)}
            online={online}
            onTopicType={(topic) => typeTopic(episode.id, topic)}
            onTopicDone={(topic) => leaveTopic(episode.id, topic)}
            onChange={(patch: EpisodePatch) => changeEpisode(episode.id, patch)}
            onMove={(place) => move(index, place - 1)}
            onDelete={() => deleteEpisode(episode.id)}
            onCreateScript={() => void createScript(episode.id)}
          />
        ))}
      </ol>
      <div className="mt-3 flex items-center gap-2 pl-9">
        <TextInput
          aria-label="Tema del próximo episodio"
          placeholder="Tema del próximo episodio…"
          value={nextTopic}
          disabled={!online}
          onChange={(event) => setNextTopic(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
            event.preventDefault();
            addEpisode();
          }}
          className="min-w-0 flex-1"
        />
        <IconButton
          label="Sumar el episodio"
          icon={<Plus className="size-4" />}
          disabled={!online || !nextTopic.trim()}
          onClick={addEpisode}
        />
      </div>
    </section>
  );
}
