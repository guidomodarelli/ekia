/**
 * Guiones: the scripts Claude writes on the computer (`/api/preproduction`), to read while recording. Filters «Por grabar»,
 * «Grabados» and «Todos»; a script written in the last two days and not opened yet gets «NUEVO». While the list is on
 * screen it asks again every 15 s, so the script Claude just wrote shows up by itself.
 */
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { Check, ChevronRight, FileText } from "lucide-react";
import { useState } from "react";
import { cn } from "cn";
import { Button } from "../../../ui/button.tsx";
import { useApi } from "../../api/api-context.tsx";
import { ApiErrorNotice } from "../../components/api-error-notice.tsx";
import { EMPTY_TEXT, FILTER_CHIP, FILTER_CHIPS } from "./lite-classes.ts";
import {
  DEFAULT_SPEAKING_RATE,
  SCRIPTS_REFRESH_MS,
  SCRIPT_FILTERS,
  STORAGE_KEYS,
  type ScriptFilter,
} from "./lite-constants.ts";
import { scriptDuration, scriptRichText } from "./lite-format.ts";
import { scriptsQuery, type ScriptSummary, type ScriptsAnswer } from "./lite-queries.ts";
import { readPreference, savePreference } from "./lite-storage.ts";
import { LoadingMascot } from "./loading-mascot.tsx";
import { NewBadge } from "./video-panel.tsx";

/** A script newer than this is «NUEVO» until it is opened. */
const NEW_SCRIPT_SECONDS = 2 * 86400;
/** With this many scripts or fewer, the list reminds how to ask Claude for one. */
const FEW_SCRIPTS = 3;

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

function savedFilter(): ScriptFilter {
  const saved = readPreference(STORAGE_KEYS.scriptFilter);
  return SCRIPT_FILTERS.some((filter) => filter.value === saved) ? (saved as ScriptFilter) : "por grabar";
}

/** The square with the script's icon (amber to record, green when recorded). */
const SCRIPT_ICON =
  "flex size-11 flex-none items-center justify-center rounded-xl bg-status-review-soft text-warning [&_svg]:size-[22px]";

function HowToAsk() {
  return (
    <>
      Los escribe Claude en la compu. Pedile, por ejemplo:{" "}
      <b className="font-semibold text-ink-soft">escribí un guion sobre cómo edito un reel en 10 minutos</b>.
    </>
  );
}

/**
 * The scripts panel.
 *
 * @returns the panel.
 */
export function ScriptPanel() {
  const api = useApi();
  const navigate = useNavigate();
  const scripts = useQuery({ ...scriptsQuery(api), refetchInterval: SCRIPTS_REFRESH_MS });
  const [filter, setFilter] = useState<ScriptFilter>(savedFilter);
  const [seen] = useState(seenScripts);
  const all = scripts.isSuccess ? (scripts.data.guiones ?? []) : [];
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
      <div className="px-[22px] pt-[30px] pb-[26px] text-center text-[14.5px] leading-normal text-ink-mute">
        <span className={cn(SCRIPT_ICON, "mx-auto mb-3.5 size-14 rounded-2xl [&_svg]:size-[30px]")}>
          <FileText strokeWidth={1.8} aria-hidden="true" />
        </span>
        <b className="mb-1.5 block text-[17px] font-semibold text-ink">Todavía no tenés guiones</b>
        <p>
          <HowToAsk />
        </p>
        <p className="mt-2.5">Aparecen acá solos, para leerlos mientras grabás.</p>
      </div>
    );

  return (
    <>
      <div className={FILTER_CHIPS}>
        {SCRIPT_FILTERS.map((option) => (
          <Button
            variant="outline"
            key={option.value}
            className={FILTER_CHIP}
            aria-pressed={filter === option.value}
            onClick={() => chooseFilter(option.value)}
          >
            {option.label} <b>{countFor(option.value)}</b>
          </Button>
        ))}
      </div>
      {listed.length ? (
        <div className="overflow-hidden border-y border-line-soft">
          {listed.map((script) => (
            <div
              key={script.id}
              className="flex cursor-pointer items-center gap-3 px-4 py-3 transition-colors duration-200 [-webkit-touch-callout:none] not-first:border-t not-first:border-line-soft focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand active:bg-line-soft"
              role="button"
              tabIndex={0}
              onClick={() => open(script.id)}
              onKeyDown={(event) => {
                if (event.key === "Enter") open(script.id);
              }}
            >
              <span
                className={cn(SCRIPT_ICON, stateOf(script) === "grabado" && "bg-status-approved-soft text-success")}
              >
                {stateOf(script) === "grabado" ? (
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
                <small className="mt-1 block truncate text-[12.5px] text-ink-mute">
                  ≈ {scriptDuration(script.palabras || 0, speakingRateOf(scripts.data))} a tu ritmo
                  {(script.ganchos || 1) > 1 ? ` · ${script.ganchos} ganchos` : ""}
                </small>
              </div>
              <ChevronRight className="size-4 flex-none text-line-strong" strokeWidth={2.4} aria-hidden="true" />
            </div>
          ))}
        </div>
      ) : (
        <p className={EMPTY_TEXT}>
          {filter === "grabado" ? "Todavía no marcaste ningún guion como grabado." : "No te queda ninguno por grabar."}
        </p>
      )}
      {all.length <= FEW_SCRIPTS ? (
        <p className="mx-4 mt-4 text-[13.5px] leading-[1.45] text-ink-mute">
          <HowToAsk />
        </p>
      ) : null}
    </>
  );
}
