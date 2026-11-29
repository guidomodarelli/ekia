/**
 * What each confirmation of Contenido a escala says: «Esta combinación ya existe» (or «Claude ya lo está haciendo»),
 * «Esta variante la arma Claude» and «¿Seguro que querés renderizar N videos?».
 */
import { For, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import type { ConfirmContent } from "./confirm-dialog.tsx";
import {
  REVIEW_STATES,
  decimalComma,
  formatMinutes,
  isImported,
  piecesOf,
  renderMinutes,
  videoDuration,
  type DoneMatch,
  type DraftItem,
  type RenderAllPlan,
  type ScaleData,
} from "./scale-model.ts";
import styles from "./dialogs.module.css";

/** A state chip: «Aprobado», «Para revisar», «Renderizando»… */
export function StateChip(props: { state: keyof typeof REVIEW_STATES }): JSX.Element {
  const look = () => REVIEW_STATES[props.state];
  return (
    <span class={styles.chip} style={{ background: look().background, color: look().text }}>
      {props.state === "ok" ? "Aprobado" : look().label}
    </span>
  );
}

/**
 * The same pieces, in the same order, already made (or on their way).
 *
 * @param matches the identical combinations.
 * @param inQueue all of them are still in Claude's queue.
 */
export function confirmRepeatedContent(matches: DoneMatch[], inQueue: boolean): ConfirmContent {
  return {
    label: inQueue ? "Ya está en la cola" : "Ojo, esto ya se hizo",
    title: inQueue ? "Claude ya lo está haciendo" : "Esta combinación ya existe",
    no: inQueue ? "Entendido" : "Cancelar",
    ...(inQueue ? {} : { yes: "Renderizar igual" }),
    body: () => (
      <>
        <p class={styles.text}>
          {inQueue
            ? "Mandaste esta misma variante hace un rato y todavía no terminó: no hace falta pedirla de nuevo."
            : "Armaste las mismas piezas, en el mismo orden, que un video que ya se hizo. Si lo renderizás de nuevo vas a tener un video igual."}
        </p>
        <ul class={styles.existing}>
          <For each={matches.slice(0, 3)}>
            {(match) => (
              <li>
                <b>{match.name}</b>
                <span class={styles.chips}>
                  {match.state ? <StateChip state={match.state} /> : null}
                  {match.active && !match.vid ? <span class={styles.renderingChip}>Renderizando</span> : null}
                </span>
                {match.vid ? (
                  <a href={`/v/${match.vid}`} target="_blank">
                    Ver el video que ya existe →
                  </a>
                ) : null}
              </li>
            )}
          </For>
        </ul>
      </>
    ),
  };
}

/** One line of «Esta variante la arma Claude»: what, which ones, and what Claude does with them. */
const claudeRow = (what: string, detail: string, verb: string): JSX.Element => (
  <li>
    <span>
      <b>{what}</b>
      {detail ? ` · ${detail}` : ""}
    </span>
    <i>{verb}</i>
  </li>
);

/**
 * A variant with notes, new scenes or other content's pieces: Claude builds it, not the automatic render.
 *
 * @param data the board and the other boards loaded (for their names).
 * @param items the variant.
 */
export function confirmForClaudeContent(data: ScaleData, items: readonly DraftItem[]): ConfirmContent {
  const boardId = data.board.id;
  const noted = items.filter((item) => item.nota);
  const newScenes = items.filter((item) => item.nuevo);
  const imported = items.filter((item) => isImported(item, boardId));
  return {
    label: "Renderizar con Claude",
    title: "Esta variante la arma Claude",
    yes: "Mandar a Claude",
    yesSpark: true,
    focusYes: true,
    body: () => (
      <>
        <p class={styles.text}>
          El render automático solo corta y une. Esta tiene cosas que tiene que leer y hacer Claude:
        </p>
        <ul class={styles.list}>
          {noted.length
            ? claudeRow(
                `${noted.length} nota${noted.length > 1 ? "s" : ""}`,
                noted.map((item) => (item.nuevo ? "escena nueva" : item.id)).join(", "),
                "las lee",
              )
            : null}
          {newScenes.length
            ? claudeRow(
                `${newScenes.length} escena${newScenes.length > 1 ? "s" : ""} nueva${newScenes.length > 1 ? "s" : ""}`,
                `${decimalComma(newScenes.reduce((sum, item) => sum + (item.d ?? 0), 0))} s`,
                newScenes.length > 1 ? "las arma" : "la arma",
              )
            : null}
          {imported.length
            ? claudeRow(
                `${imported.length} parte${imported.length > 1 ? "s" : ""} de otro contenido`,
                imported
                  .map((item) => `${item.id} de ${data.otherBoards[item.de ?? ""]?.nombre ?? item.de}`)
                  .join(", "),
                imported.length > 1 ? "las trae" : "la trae",
              )
            : null}
        </ul>
        <p class={styles.aside}>
          Queda en la cola como <b>"Espera a Claude"</b>. Para que arranque, abrí un chat de Claude y decile{" "}
          <b>"hacé la cola de Contenido a escala"</b>. Cuando esté, la tarjeta dice "Revisar →".
        </p>
      </>
    ),
  };
}

/**
 * «¿Seguro que querés renderizar N videos?»: the estimate, the list and what stays out.
 *
 * @param data the board.
 * @param plan what «Renderizar todos» would send.
 */
export function renderAllContent(data: ScaleData, plan: RenderAllPlan): ConfirmContent {
  const count = plan.ready.length;
  const minutesOf = (video: RenderAllPlan["ready"][number]) =>
    renderMinutes(videoDuration(video, piecesOf(data.board, video)));
  const total = plan.ready.reduce((sum, video) => sum + minutesOf(video), 0);
  const reasons = [...new Set(plan.incomplete.map((entry) => entry.reason))].join("; ");
  const left = [
    plan.done.length ? `${plan.done.length} que ya ${plan.done.length > 1 ? "están hechos" : "está hecho"}` : "",
    plan.incomplete.length ? `${plan.incomplete.length} a los que les falta algo (${reasons})` : "",
    plan.repeated.length
      ? `${plan.repeated.length} que ya existe${plan.repeated.length > 1 ? "n" : ""} como otra variante`
      : "",
  ].filter(Boolean);
  return {
    label: plan.label,
    title: `¿Seguro que querés renderizar ${count} video${count > 1 ? "s" : ""}?`,
    yes: "Sí, estoy de acuerdo",
    body: () => (
      <>
        <p class={styles.text}>
          Claude los hace <b>de a uno</b> y esto puede tardar bastante. Tu compu tiene que quedar prendida mientras
          tanto.
        </p>
        <p class={styles.estimate}>
          <span>Tiempo estimado</span>
          <b>≈ {formatMinutes(total)}</b>
        </p>
        <ul class={styles.list}>
          <For each={plan.ready}>
            {(video) => (
              <li>
                <span>{video.nombre || video.code}</span>
                <i>~{Math.round(minutesOf(video))} min</i>
              </li>
            )}
          </For>
        </ul>
        <Show when={left.length}>
          <p class={styles.aside}>No se renderizan: {left.join(", ")}.</p>
        </Show>
        <p class={styles.aside}>
          Es una estimación según lo que tardó tu última variante (unos 4 a 5 minutos para un video de 30 segundos).
        </p>
      </>
    ),
  };
}
