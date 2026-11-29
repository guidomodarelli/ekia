/**
 * Guiones: the scripts Claude writes on the computer (`/api/preproduction`), to read while recording. Filters «Por grabar»,
 * «Grabados» and «Todos»; a script written in the last two days and not opened yet gets «NUEVO». While the list is on
 * screen it asks again every 15 s, so the script Claude just wrote shows up by itself.
 */
import { useQuery } from "@tanstack/solid-query";
import { useNavigate } from "@tanstack/solid-router";
import { For, Match, Show, Switch, createMemo, createSignal } from "solid-js";
import type { JSX } from "@solidjs/web";
import { useApi } from "../../api/api-context.tsx";
import { ApiErrorNotice } from "../../components/api-error-notice.tsx";
import {
  DEFAULT_SPEAKING_RATE,
  SCRIPTS_REFRESH_MS,
  SCRIPT_FILTERS,
  STORAGE_KEYS,
  type ScriptFilter,
} from "./lite-constants.ts";
import { scriptDuration, scriptRichText } from "./lite-format.ts";
import { CheckIcon, ChevronRightIcon, ScriptIcon } from "./lite-icons.tsx";
import { scriptsQuery, type ScriptSummary, type ScriptsAnswer } from "./lite-queries.ts";
import { readPreference, savePreference } from "./lite-storage.ts";
import { Mascot } from "./mascot.tsx";
import styles from "./lite.module.css";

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
    console.warn("lite:seenScripts lite_gvistos no es una lista", parseError);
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

const HowToAsk = (): JSX.Element => (
  <>
    Los escribe Claude en la compu. Pedile, por ejemplo: <b>escribí un guion sobre cómo edito un reel en 10 minutos</b>.
  </>
);

/**
 * The scripts panel.
 *
 * @returns the panel.
 */
export function ScriptPanel(): JSX.Element {
  const api = useApi();
  const navigate = useNavigate();
  const scripts = useQuery(() => ({ ...scriptsQuery(api), refetchInterval: SCRIPTS_REFRESH_MS }));
  const [filter, setFilter] = createSignal<ScriptFilter>(savedFilter());
  const all = createMemo(() => (scripts.isSuccess ? (scripts.data?.guiones ?? []) : []));
  const listed = createMemo(() => all().filter((script) => filter() === "todos" || stateOf(script) === filter()));
  const countFor = (value: ScriptFilter) =>
    all().filter((script) => value === "todos" || stateOf(script) === value).length;
  const seen = seenScripts();
  const isNew = (script: ScriptSummary) =>
    stateOf(script) !== "grabado" &&
    !seen.has(script.id) &&
    (script.creado || 0) > Date.now() / 1000 - NEW_SCRIPT_SECONDS;

  const chooseFilter = (value: ScriptFilter): void => {
    setFilter(value);
    savePreference(STORAGE_KEYS.scriptFilter, value);
    window.scrollTo(0, 0);
  };

  return (
    <Switch>
      <Match when={scripts.isPending}>
        <div class={styles.loadingBox}>
          <Mascot walking class={styles.loadingMascot} />
          <span>Cargando tus guiones…</span>
        </div>
      </Match>
      <Match when={scripts.isError}>
        <div class={styles.noticeBox}>
          <ApiErrorNotice
            title="No se pudieron cargar tus guiones."
            error={scripts.error}
            onRetry={() => scripts.refetch()}
          />
        </div>
      </Match>
      <Match when={scripts.isSuccess && !all().length}>
        <div class={styles.scriptsEmpty}>
          <span class={styles.scriptIcon}>
            <ScriptIcon />
          </span>
          <b>Todavía no tenés guiones</b>
          <p>
            <HowToAsk />
          </p>
          <p>Aparecen acá solos, para leerlos mientras grabás.</p>
        </div>
      </Match>
      <Match when={scripts.isSuccess}>
        <div class={styles.chips}>
          <For each={SCRIPT_FILTERS}>
            {(option) => (
              <button
                type="button"
                class={[styles.chip, filter() === option.value && styles.chipOn]}
                aria-pressed={filter() === option.value ? "true" : "false"}
                onClick={() => chooseFilter(option.value)}
              >
                {option.label} <b>{countFor(option.value)}</b>
              </button>
            )}
          </For>
        </div>
        <Show
          when={listed().length}
          fallback={
            <p class={styles.empty}>
              {filter() === "grabado"
                ? "Todavía no marcaste ningún guion como grabado."
                : "No te queda ninguno por grabar."}
            </p>
          }
        >
          <div class={styles.list}>
            <For each={listed()}>
              {(script) => (
                <div
                  class={styles.scriptRow}
                  role="button"
                  tabindex="0"
                  onClick={() => void navigate({ to: "/lite/g/$id", params: { id: script.id } })}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") void navigate({ to: "/lite/g/$id", params: { id: script.id } });
                  }}
                >
                  <span class={[styles.scriptIcon, stateOf(script) === "grabado" && styles.scriptIconDone]}>
                    {stateOf(script) === "grabado" ? <CheckIcon width="2.6" /> : <ScriptIcon />}
                  </span>
                  <div class={styles.rowText}>
                    <b>
                      <Show when={isNew(script)}>
                        <span class={styles.newBadge}>NUEVO</span>
                      </Show>
                      <span innerHTML={scriptRichText(script.titulo)} />
                    </b>
                    <small>
                      ≈ {scriptDuration(script.palabras || 0, speakingRateOf(scripts.data))} a tu ritmo
                      {(script.ganchos || 1) > 1 ? ` · ${script.ganchos} ganchos` : ""}
                    </small>
                  </div>
                  <ChevronRightIcon class={styles.chevron} />
                </div>
              )}
            </For>
          </div>
        </Show>
        <Show when={all().length <= FEW_SCRIPTS}>
          <p class={styles.scriptsHelp}>
            <HowToAsk />
          </p>
        </Show>
      </Match>
    </Switch>
  );
}
