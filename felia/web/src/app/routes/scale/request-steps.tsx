/**
 * A new project without a sheet yet: what is missing (1. the raw video, 2. how Claude works it, 3. Claude makes it),
 * the script it came with from Guiones, and its request for Claude. While it waits, the board is asked again every
 * few seconds and the sheet shows up on its own.
 */
import { useQuery } from "@tanstack/solid-query";
import { For, Show, createMemo, createSignal } from "solid-js";
import type { JSX } from "@solidjs/web";
import { useApi } from "../../api/api-context.tsx";
import { videosQuery } from "../../api/queries/library.ts";
import { EditingLabel } from "./video-row.tsx";
import { useScale } from "./scale-controller.tsx";
import { shortText } from "./scale-model.ts";
import styles from "./request-steps.module.css";

/** One step: its number (or ✓), title, text and actions. */
function Step(props: {
  number: number;
  state: "ok" | "now" | "todo";
  title: string;
  children: JSX.Element;
}): JSX.Element {
  return (
    <li class={styles.step} data-state={props.state}>
      <span class={styles.number} aria-hidden="true">
        {props.state === "ok" ? "✓" : props.number}
      </span>
      <div>
        <h2 class={styles.stepTitle}>{props.title}</h2>
        {props.children}
      </div>
    </li>
  );
}

/**
 * The request's steps.
 *
 * @returns the steps.
 */
export function RequestSteps(): JSX.Element {
  const scale = useScale();
  const api = useApi();
  const videos = useQuery(() => videosQuery(api));
  const [copied, setCopied] = createSignal(false);
  const board = createMemo(() => scale.boardData());
  const request = createMemo(() => board()?.pedido ?? {});
  const rawVideos = createMemo(() => request().crudos ?? []);
  const state = createMemo(() => request().estado ?? "esperando");
  const hasRaw = createMemo(() => !!(rawVideos().length || request().ruta || request().desde === "carpeta"));
  const rawReady = createMemo(() => hasRaw() && state() !== "subiendo");
  const titleOf = (vid: string) =>
    (videos.isSuccess ? videos.data.find((video) => video.vid === vid)?.title : null) || "Crudo";
  const ready = createMemo(() => state() === "aclaude");
  const progress = createMemo(() => scale.attentive().progress);
  const isThisProject = createMemo(() => {
    const now = progress();
    return (
      scale.attentive().working && !!now && !now.finishedAt && String(now.task ?? "") === String(board()?.nombre ?? "")
    );
  });
  const attentiveOn = createMemo(
    () => scale.attentive().on && (scale.attentive().listening || scale.attentive().working),
  );
  const whatItDoes = () =>
    board()?.modo === "estilo"
      ? "corta el crudo en piezas y arma un video por gancho con ese estilo"
      : "se queda con la mejor toma de cada parte y las deja en orden";
  const claudeText = () => {
    if (!ready()) return "Cuando cargues el crudo y elijas cómo, se lo pasás a Claude.";
    if (isThisProject()) return `Claude atento lo está haciendo ahora: ${whatItDoes()}. Cuando esté, aparece acá solo.`;
    if (scale.attentive().listening)
      return `Claude atento ya lo tiene: ${whatItDoes()}. Cuando esté, aparece acá solo.`;
    if (scale.attentive().working) {
      const now = progress();
      const doing = now?.task && !now.finishedAt ? ` («${shortText(now.task, 40)}»)` : "";
      return `Claude atento lo toma apenas termine lo que está haciendo${doing}. Cuando esté, aparece acá solo.`;
    }
    return "Listo para Claude. Copiá el pedido y pegalo en un chat de Claude, o prendé Claude atento (el botón de abajo).";
  };
  const copy = async () => {
    setCopied(await scale.copyRequest());
    setTimeout(() => setCopied(false), 1400);
  };

  return (
    <div class={styles.request}>
      <ol class={styles.steps} aria-label="Qué falta">
        <Step number={1} state={rawReady() ? "ok" : "todo"} title="El crudo">
          <p class={styles.text}>
            {state() === "subiendo"
              ? "La subida no terminó (se cortó o la pestaña se cerró). Cargalo de nuevo."
              : rawVideos().length
                ? `${rawVideos().length} video${rawVideos().length > 1 ? "s" : ""} en la carpeta del proyecto.`
                : request().ruta
                  ? `En tu compu: ${request().ruta}`
                  : request().desde === "carpeta"
                    ? `Los videos de la carpeta "${scale.folderName()}".`
                    : "Todavía no cargaste el video que grabaste."}
          </p>
          <Show when={rawVideos().length}>
            <ul class={styles.raw}>
              <For each={rawVideos()}>
                {(vid) => (
                  <li>
                    <a href={`/v/${vid}`} target="_blank">
                      <img
                        src={`/thumb/${vid}`}
                        alt=""
                        loading="lazy"
                        onError={(event) => (event.currentTarget.style.visibility = "hidden")}
                      />
                      <span>{titleOf(vid)}</span>
                    </a>
                  </li>
                )}
              </For>
            </ul>
          </Show>
          <div class={styles.actions}>
            <button type="button" class={hasRaw() ? "btn-line" : "btn-ink"} onClick={() => scale.loadRaw()}>
              {hasRaw() ? "Sumar otro crudo" : "Cargar el crudo"}
            </button>
          </div>
        </Step>
        <Step number={2} state={board()?.modo ? "ok" : "todo"} title="Cómo lo trabaja Claude">
          <p class={styles.text}>
            <Show
              when={board()?.modo}
              fallback="Crudo cortado (la mejor toma de cada parte, en orden, sin editar) o los videos ya editados con un estilo."
            >
              {(mode) => (
                <EditingLabel
                  editing={
                    mode() === "cortes" ? { modo: "cortes" } : { modo: "estilo", estilo: board()?.estilo ?? null }
                  }
                />
              )}
            </Show>
          </p>
          <div class={styles.actions}>
            <button
              type="button"
              class={!board()?.modo && hasRaw() ? "btn-ink" : "btn-line"}
              onClick={() => void scale.chooseProjectMode()}
            >
              {board()?.modo ? "Cambiar" : "Elegir"}
            </button>
          </div>
        </Step>
        <Step
          number={3}
          state={ready() ? "now" : "todo"}
          title={board()?.modo === "estilo" ? "Claude arma la ficha y los videos" : "Claude corta el crudo"}
        >
          <p class={styles.text}>{claudeText()}</p>
          <Show when={ready() && !attentiveOn()}>
            <div class={styles.actions}>
              <button type="button" class="btn-line" onClick={() => void copy()}>
                {copied() ? "¡Copiado!" : "Copiar para Claude"}
              </button>
            </div>
          </Show>
        </Step>
      </ol>
      <Show when={request().guion?.lineas?.length ? request().guion : null}>
        {(script) => (
          <blockquote class={styles.script}>
            <b>{script().titulo || "Tu guion"}</b>
            <For each={script().lineas ?? []}>{(line) => <p>{line}</p>}</For>
            <Show when={script().ganchos?.length}>
              <b class={styles.extraHooks}>Ganchos extra</b>
              <For each={script().ganchos ?? []}>{(line) => <p>{line}</p>}</For>
            </Show>
          </blockquote>
        )}
      </Show>
    </div>
  );
}
