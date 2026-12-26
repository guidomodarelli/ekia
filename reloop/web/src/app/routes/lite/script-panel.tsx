/**
 * Guiones: the scripts Claude writes (`/api/preproduction`), to read while recording. Filters «Por grabar»,
 * «Grabados» and «Todos»; a script written in the last two days and not opened yet gets «NUEVO». While the list is on
 * screen it asks again every 15 s, so the script Claude just wrote shows up by itself.
 */
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { Check, ChevronRight, FileText, MessageSquare } from "lucide-react";
import { useState } from "react";
import { cn } from "cn";
import { SCRIPT_STATE } from "../../../comun/script-review.ts";
import { EmptyState } from "../../../ui/empty-state.tsx";
import { useApi } from "../../api/api-context.tsx";
import { ApiErrorNotice } from "../../components/api-error-notice.tsx";
import { FilterChips } from "./filter-chips.tsx";
import {
  DEFAULT_SPEAKING_RATE,
  SCRIPTS_REFRESH_MS,
  SCRIPT_FILTERS,
  STORAGE_KEYS,
  type ScriptFilter,
} from "./lite-constants.ts";
import { scriptDuration, scriptRichText } from "./lite-format.ts";
import { ScriptTags } from "../preproduction/script-overview.tsx";
import { durationRange } from "../preproduction/script-text.ts";
import { scriptsQuery, type ScriptSummary, type ScriptsAnswer } from "./lite-queries.ts";
import { readPreference, savePreference } from "./lite-storage.ts";
import { LoadingMascot } from "./loading-mascot.tsx";
import { NewBadge } from "./video-panel.tsx";

/** A script newer than this is «NUEVO» until it is opened. */
const NEW_SCRIPT_SECONDS = 2 * 86400;

/**
 * The person's speaking rate, in words per second.
 *
 * @param answer what `/api/preproduction` answered.
 * @returns the rate.
 */
export const speakingRateOf = (answer: ScriptsAnswer | undefined): number =>
  answer?.ritmo?.valor || answer?.ritmoPorDefecto || DEFAULT_SPEAKING_RATE;

/** The scripts the person already opened on this phone (to take «NUEVO» off). */
export function seenScripts(): Set<string> {
  try {
    return new Set(JSON.parse(readPreference(STORAGE_KEYS.seenScripts) || "[]") as string[]);
  } catch (parseError) {
    console.warn("lite:seenScripts lite_seen_scripts no es una lista", parseError);
    return new Set();
  }
}

/** How many opened scripts it remembers. */
const SEEN_SCRIPTS_KEPT = 200;

/**
 * Remembers that a script was opened.
 *
 * @param id the script.
 */
export function markScriptSeen(id: string): void {
  const seen = seenScripts();
  seen.add(id);
  savePreference(STORAGE_KEYS.seenScripts, JSON.stringify([...seen].slice(-SEEN_SCRIPTS_KEPT)));
}

const stateOf = (script: ScriptSummary) => script.estado || "por grabar";

/** The list only knows the word count with the first opening. The range applies to all versions. */
function summaryOf(script: ScriptSummary, rate: number) {
  const range = durationRange(script.segundos);
  const hooks = script.ganchos ?? 1;
  const summary = [
    `≈ ${scriptDuration(script.palabras ?? 0, rate)} a tu ritmo${hooks > 1 ? " con G1" : ""}`,
    hooks > 1 ? `${hooks} ganchos` : "",
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <>
      {summary}
      {range && (
        <>
          {" · "}
          <span className="whitespace-nowrap">Rango {range.label}</span>
        </>
      )}
    </>
  );
}

function savedFilter(): ScriptFilter | null {
  const saved = readPreference(STORAGE_KEYS.scriptFilter);
  return SCRIPT_FILTERS.some((filter) => filter.value === saved) ? (saved as ScriptFilter) : null;
}

/** The square with the script's icon: ReUI's `warning` to record, `success` when recorded (soft, like its badges). */
const SCRIPT_ICON = "flex size-11 flex-none items-center justify-center rounded-lg [&_svg]:size-[22px]";
const SCRIPT_ICON_TONE = {
  [SCRIPT_STATE.ready]: "bg-warning/10 text-warning",
  [SCRIPT_STATE.review]: "bg-info/10 text-info",
  [SCRIPT_STATE.recorded]: "bg-success/10 text-success",
} as const;

/**
 * The scripts panel.
 *
 * @returns the panel.
 */
export function ScriptPanel() {
  const api = useApi();
  const navigate = useNavigate();
  const scripts = useQuery({ ...scriptsQuery(api), refetchInterval: SCRIPTS_REFRESH_MS });
  const [selection, setFilter] = useState(savedFilter);
  const [seen] = useState(seenScripts);
  const all = scripts.isSuccess ? (scripts.data.guiones ?? []) : [];
  const filter =
    selection ??
    (all.some((script) => stateOf(script) === SCRIPT_STATE.ready) ||
    !all.some((script) => stateOf(script) === SCRIPT_STATE.review)
      ? SCRIPT_STATE.ready
      : SCRIPT_STATE.review);
  const listed = all.filter((script) => filter === "todos" || stateOf(script) === filter);
  const countFor = (value: ScriptFilter) =>
    all.filter((script) => value === "todos" || stateOf(script) === value).length;
  const isNew = (script: ScriptSummary) =>
    stateOf(script) !== "grabado" &&
    !seen.has(script.id) &&
    (script.creado || 0) > Date.now() / 1000 - NEW_SCRIPT_SECONDS;
  const open = (id: string) => void navigate({ to: "/lite/g/$id", params: { id } });

  const chooseFilter = (value: ScriptFilter): void => {
    setFilter(value);
    savePreference(STORAGE_KEYS.scriptFilter, value);
    void window.scrollTo(0, 0);
  };

  if (scripts.isPending) return <LoadingMascot text="Cargando tus guiones…" />;
  if (scripts.isError)
    return (
      <div className="px-4">
        <ApiErrorNotice
          title="No se pudieron cargar tus guiones."
          error={scripts.error}
          onRetry={() => void scripts.refetch()}
        />
      </div>
    );
  if (!all.length)
    return (
      <EmptyState title="Todavía no tenés guiones" icon={<FileText aria-hidden="true" />}>
        Pedile uno a Claude desde{" "}
        <Link to="/lite/crear" className="font-semibold text-primary">
          Crear
        </Link>
        .
      </EmptyState>
    );

  return (
    <>
      <FilterChips options={SCRIPT_FILTERS} value={filter} countFor={countFor} onChoose={chooseFilter} />
      {listed.length ? (
        <div className="overflow-hidden border-y">
          {listed.map((script) => (
            <div
              key={script.id}
              className="flex cursor-pointer items-center gap-3 px-4 py-3 outline-none transition-colors duration-200 [-webkit-touch-callout:none] not-first:border-t focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset active:bg-muted"
              role="button"
              tabIndex={0}
              onClick={() => open(script.id)}
              onKeyDown={(event) => {
                if (event.key === "Enter") open(script.id);
              }}
            >
              <span className={cn(SCRIPT_ICON, SCRIPT_ICON_TONE[stateOf(script)])}>
                {stateOf(script) === SCRIPT_STATE.review ? (
                  <MessageSquare aria-hidden="true" />
                ) : stateOf(script) === SCRIPT_STATE.recorded ? (
                  <Check strokeWidth={2.6} aria-hidden="true" />
                ) : (
                  <FileText strokeWidth={1.8} aria-hidden="true" />
                )}
              </span>
              <div className="min-w-0 flex-1">
                <b className="line-clamp-2 text-[15.5px] leading-[1.3] font-semibold [overflow-wrap:anywhere] [&_em]:font-semibold [&_em]:not-italic">
                  {isNew(script) ? <NewBadge>NUEVO</NewBadge> : null}
                  <span dangerouslySetInnerHTML={{ __html: scriptRichText(script.titulo) }} />
                </b>
                <span className="mt-1.5 flex min-w-0 flex-wrap items-center gap-1.5 empty:hidden">
                  <ScriptTags intencion={script.intencion} forma={script.forma} />
                </span>
                <small className="mt-1 block text-[12.5px] text-muted-foreground">
                  {filter === "todos" && stateOf(script) === SCRIPT_STATE.review ? "En revisión · " : null}
                  {summaryOf(script, speakingRateOf(scripts.data))}
                </small>
              </div>
              <ChevronRight className="size-4 flex-none text-muted-foreground" strokeWidth={2.4} aria-hidden="true" />
            </div>
          ))}
        </div>
      ) : (
        <EmptyState
          title={
            filter === SCRIPT_STATE.review
              ? "No tenés guiones en revisión."
              : filter === SCRIPT_STATE.recorded
                ? "Todavía no marcaste ningún guion como grabado."
                : "No te queda ninguno por grabar."
          }
        />
      )}
    </>
  );
}
