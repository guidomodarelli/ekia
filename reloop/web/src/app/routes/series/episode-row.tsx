/**
 * One episode of a series, as a row (no card): its place, the day (with its weekday), the topic (written whole, it grows
 * with the text), what it is for and its format (the scripts' own menus, with the suggested formats first), whether it
 * already has a script (with the script's state and a link) or «Crear guion», and the buttons to move it up or down and
 * to delete it. The topic saves on leaving the box; the day and the menus, at once.
 */
import { ArrowDown, ArrowUp, FileText, Trash2 } from "lucide-react";
import { Button, IconButton } from "../../../ui/button.tsx";
import { ChoiceMenu } from "../../../ui/choice-menu.tsx";
import { AutoGrowTextarea, TextInput } from "../../../ui/fields.tsx";
import { StatusBadge } from "../../../ui/status.tsx";
import { Link } from "@tanstack/react-router";
import type { Episode } from "../../api/queries/series.ts";
import type { ScriptSummary } from "../../api/queries/scripts.ts";
import { plainTextOf } from "../preproduction/script-text.ts";
import {
  intentGroups,
  isIntent,
  isShape,
  shapeGroups,
  type ScriptIntent,
  type ScriptShape,
} from "../preproduction/script-intent-model.ts";
import { weekdayOf } from "./series-model.ts";

const NOT_CHOSEN = { value: "", label: "Sin elegir" } as const;

/** What the person can change of an episode. */
export type EpisodePatch = Partial<Pick<Episode, "date" | "intent" | "shape">>;

/**
 * The row.
 *
 * @param props the episode, its place and how many there are, its scripts, whether Reloop is on and what to do on each
 *   action. `onTopicType` follows each keystroke (on screen only); `onTopicDone` is the box losing the focus (it saves).
 * @returns the list item.
 */
export function EpisodeRow({
  episode,
  position,
  total,
  scripts,
  online,
  onTopicType,
  onTopicDone,
  onChange,
  onMove,
  onDelete,
}: {
  episode: Episode;
  position: number;
  total: number;
  scripts: ScriptSummary[];
  online: boolean;
  onTopicType: (topic: string) => void;
  onTopicDone: (topic: string) => void;
  onChange: (patch: EpisodePatch) => void;
  onMove: (direction: -1 | 1) => void;
  onDelete: () => void;
}) {
  const intent: ScriptIntent | "" = isIntent(episode.intent) ? episode.intent : "";
  const shape: ScriptShape | "" = isShape(episode.shape) ? episode.shape : "";
  const weekday = weekdayOf(episode.date);
  const onlyOne = total === 1;
  return (
    <li className="flex gap-3 border-b border-border py-4 last:border-b-0">
      <span aria-hidden="true" className="w-6 shrink-0 pt-2 text-right text-sm text-muted-foreground tabular-nums">
        {position}
      </span>
      <div className="min-w-0 flex-1">
        <AutoGrowTextarea
          rows={1}
          aria-label={`Tema del episodio ${position}`}
          value={episode.topic}
          disabled={!online}
          onChange={(event) => onTopicType(event.currentTarget.value)}
          onBlur={(event) => onTopicDone(event.currentTarget.value)}
          className="min-h-9 max-h-[40svh] w-full py-1.5 text-[15.5px] leading-snug"
        />
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5">
            <TextInput
              type="date"
              aria-label={`Día del episodio ${position}`}
              value={episode.date}
              disabled={!online}
              onChange={(event) => onChange({ date: event.currentTarget.value })}
              className="h-8 w-[9.5rem] text-sm"
            />
            {weekday ? <span className="w-8 text-xs text-muted-foreground">{weekday}</span> : null}
          </div>
          <ChoiceMenu
            question="Para qué es"
            size="sm"
            value={intent}
            disabled={!online}
            noAnswer={NOT_CHOSEN}
            groups={intentGroups}
            onValueChange={(value) => onChange({ intent: value })}
          />
          <ChoiceMenu
            question="Formato"
            size="sm"
            value={shape}
            disabled={!online}
            noAnswer={NOT_CHOSEN}
            groups={shapeGroups(intent)}
            onValueChange={(value) => onChange({ shape: value })}
          />
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[13px] text-muted-foreground">
          {scripts.length ? (
            scripts.map((script) => (
              <p key={script.id} className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                <FileText aria-hidden className="size-3.5 shrink-0" />
                <Link
                  to="/preproduction"
                  hash={`/g/${script.id}`}
                  className="min-w-0 font-medium text-primary [overflow-wrap:anywhere] hover:underline"
                >
                  {plainTextOf(script.titulo) || "Guion sin título"}
                </Link>
                <StatusBadge tone={script.estado === "grabado" ? "approved" : "review"}>
                  {script.estado === "grabado" ? "Grabado" : "Por grabar"}
                </StatusBadge>
              </p>
            ))
          ) : (
            <>
              <span>Sin guion</span>
              <Button asChild variant="outline" size="xs">
                <Link to="/preproduction" search={{ episode: episode.id }}>
                  <FileText aria-hidden />
                  Crear guion
                </Link>
              </Button>
            </>
          )}
        </div>
      </div>
      <div className="flex shrink-0 flex-col items-center sm:flex-row sm:items-start">
        <IconButton
          label={`Subir el episodio ${position}`}
          size="icon-sm"
          icon={<ArrowUp className="size-4" />}
          disabled={!online || position === 1}
          onClick={() => onMove(-1)}
        />
        <IconButton
          label={`Bajar el episodio ${position}`}
          size="icon-sm"
          icon={<ArrowDown className="size-4" />}
          disabled={!online || position === total}
          onClick={() => onMove(1)}
        />
        <IconButton
          label={
            onlyOne ? `Borrar el episodio ${position} (es el único: borrá la serie)` : `Borrar el episodio ${position}`
          }
          size="icon-sm"
          icon={<Trash2 className="size-4" />}
          disabled={!online || onlyOne}
          onClick={onDelete}
        />
      </div>
    </li>
  );
}
