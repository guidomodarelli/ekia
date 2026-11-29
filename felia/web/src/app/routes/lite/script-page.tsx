/**
 * One script (`/lite/g/<id>`): its hooks (with the extra ones for Trial Reels), its lines and the closing question,
 * how long it takes at the person's rate, «Leer mientras grabo» and «Ya lo grabé» (or back to «Por grabar»). Before
 * reading it asks for the script again, so the person never records an old version.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/solid-query";
import { For, Match, Show, Switch, createEffect, createSignal, useContext } from "solid-js";
import type { JSX } from "@solidjs/web";
import { useApi } from "../../api/api-context.tsx";
import { ApiErrorNotice } from "../../components/api-error-notice.tsx";
import { scriptDuration, scriptPlainText, scriptRichText, scriptWordCount } from "./lite-format.ts";
import { PlayIcon } from "./lite-icons.tsx";
import { liteKeys, scriptQuery, scriptsQuery, type Script, type ScriptsAnswer } from "./lite-queries.ts";
import { LiteUiContext } from "./lite-ui.tsx";
import { reasonForPerson } from "../../components/api-error-notice.tsx";
import { Mascot } from "./mascot.tsx";
import { BackButton } from "./back-button.tsx";
import { PullToRefresh } from "./pull-to-refresh.tsx";
import { markScriptSeen, speakingRateOf } from "./script-panel.tsx";
import { Teleprompter, type TeleprompterText } from "./teleprompter.tsx";
import styles from "./lite.module.css";

/** The hooks to say: the chosen one first, then the extra versions. */
const hooksOf = (script: Script): string[] =>
  [script.ganchos?.[script.elegido ?? 0]?.dice, ...(script.variantes ?? []).map((variant) => variant.dice)].filter(
    (text): text is string => !!text,
  );
const linesOf = (script: Script): string[] =>
  (script.partes ?? []).map((part) => part.texto).filter((text): text is string => !!text);
const closingOf = (script: Script): string => String(script.cierre || "").trim();

/**
 * The script screen.
 *
 * @param props the script's id.
 * @returns the screen.
 */
export function ScriptPage(props: { id: string }): JSX.Element {
  const api = useApi();
  const queryClient = useQueryClient();
  const ui = useContext(LiteUiContext);
  const script = useQuery(() => scriptQuery(api, props.id));
  const scripts = useQuery(() => scriptsQuery(api));
  const [reading, setReading] = createSignal<TeleprompterText | null>(null);

  createEffect(
    () => (script.isSuccess ? props.id : null),
    (openedId) => {
      if (openedId) markScriptSeen(openedId);
    },
  );

  const rate = () => speakingRateOf(scripts.isSuccess ? scripts.data : undefined);

  const setState = useMutation(() => ({
    mutationKey: ["lite", "script-state"],
    mutationFn: (estado: "grabado" | "por grabar"): Promise<Script> =>
      api.call(
        api.rpc.api.preproduction[":kind"][":id"].$post({ param: { kind: "scripts", id: props.id }, json: { estado } }),
      ),
  }));

  async function toggleRecorded(current: Script): Promise<void> {
    const next = current.estado === "grabado" ? "por grabar" : "grabado";
    try {
      const saved = await setState.mutate(next);
      queryClient.setQueryData(liteKeys.script(props.id), saved);
      queryClient.setQueryData<ScriptsAnswer>(liteKeys.scripts, (answer) =>
        answer
          ? {
              ...answer,
              guiones: (answer.guiones ?? []).map((one) => (one.id === props.id ? { ...one, estado: next } : one)),
            }
          : answer,
      );
      ui.toast(next === "grabado" ? 'Listo: quedó en "Grabados"' : 'Volvió a "Por grabar"');
    } catch (stateError) {
      ui.toast(reasonForPerson(stateError), 4000);
    }
  }

  async function startReading(current: Script): Promise<void> {
    let latest = current;
    try {
      const fresh = await queryClient.fetchQuery({ ...scriptQuery(api, props.id), staleTime: 0 });
      if (fresh.id === current.id && fresh.editado !== current.editado) {
        latest = fresh;
        ui.toast("El guion se actualizó: leés la última versión");
      }
    } catch (fetchError) {
      console.warn(`lite:startReading no pude traer la última versión del guion ${props.id}`, fetchError);
      ui.toast("No pude traer la última versión del guion: leés la que tenías", 3500);
    }
    setReading({
      title: latest.titulo ?? "",
      hooks: hooksOf(latest),
      lines: [...linesOf(latest), closingOf(latest)].filter(Boolean),
      wordsPerSecond: rate(),
    });
  }

  return (
    <section class={styles.scriptPage}>
      <header class={styles.topBar}>
        <BackButton fallback="/lite/guiones" />
        <h1>{script.isSuccess ? scriptPlainText(script.data?.titulo) : ""}</h1>
      </header>
      <PullToRefresh
        onRefresh={() => queryClient.refetchQueries({ queryKey: liteKeys.script(props.id) })}
        enabled={() => !reading() && !document.querySelector(`.${styles.sheet}`)}
      >
        <Switch>
          <Match when={script.isPending}>
            <div class={styles.loadingBox}>
              <Mascot walking class={styles.loadingMascot} />
              <span>Abriendo el guion…</span>
            </div>
          </Match>
          <Match when={script.isError}>
            <div class={styles.noticeBox}>
              <ApiErrorNotice
                title="No se pudo abrir el guion."
                error={script.error}
                onRetry={() => script.refetch()}
              />
            </div>
          </Match>
          <Match when={script.isSuccess && script.data}>
            {(loaded) => <ScriptBody script={loaded()} rate={rate()} />}
          </Match>
        </Switch>
      </PullToRefresh>
      <Show when={script.isSuccess && script.data}>
        {(loaded) => (
          <div class={styles.scriptActions}>
            <button type="button" class={[styles.button, styles.buttonInk]} onClick={() => void startReading(loaded())}>
              <PlayIcon />
              Leer mientras grabo
            </button>
            <button
              type="button"
              class={styles.button}
              disabled={setState.isPending}
              onClick={() => void toggleRecorded(loaded())}
            >
              {loaded().estado === "grabado" ? 'Volver a "Por grabar"' : "Ya lo grabé"}
            </button>
          </div>
        )}
      </Show>
      <Show when={reading()} keyed>
        {(text) => <Teleprompter text={text} onToast={ui.toast} onClose={() => setReading(null)} />}
      </Show>
    </section>
  );
}

function ScriptBody(props: { script: Script; rate: number }): JSX.Element {
  const hooks = () => hooksOf(props.script);
  const lines = () => linesOf(props.script);
  const closing = () => closingOf(props.script);
  const words = () => scriptWordCount([...hooks().slice(0, 1), ...lines(), closing()]);
  return (
    <div>
      <p class={styles.scriptMeta}>
        ≈ {scriptDuration(words(), props.rate)} a tu ritmo ·{" "}
        {props.script.estado === "grabado" ? "Grabado" : "Por grabar"}
      </p>
      <For each={hooks()}>
        {(hook, index) => (
          <div class={styles.hook}>
            <small>{hooks().length > 1 ? `Gancho ${index() + 1} de ${hooks().length} · Trial Reel` : "Gancho"}</small>
            <p innerHTML={scriptRichText(hook)} />
          </div>
        )}
      </For>
      <Show when={lines().length}>
        <div class={styles.scriptLines}>
          <For each={lines()}>{(line) => <p innerHTML={scriptRichText(line)} />}</For>
        </div>
      </Show>
      <Show when={closing()}>
        <div class={styles.hook}>
          <small>Pregunta final</small>
          <p innerHTML={scriptRichText(closing())} />
        </div>
      </Show>
    </div>
  );
}
