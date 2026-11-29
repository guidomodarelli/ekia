/**
 * What each confirmation of Contenido a escala says: «Esta combinación ya existe» (or «Claude ya lo está haciendo»),
 * «Esta variante la arma Claude» and «¿Seguro que querés renderizar N videos?». Text and rows between thin lines.
 */
import type { ReactNode } from "react";
import { GOLD_SOFT } from "./scale-classes.ts";
import type { ConfirmContent } from "./scale-confirm.tsx";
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

const TEXT = "m-0 mt-2.5 text-[14.5px] leading-normal text-ink-soft [&_b]:text-ink";
const ASIDE = "m-0 mt-2.5 text-[12.5px] leading-normal text-muted-foreground [&_b]:text-ink";
const LIST =
  "m-0 mt-3 flex max-h-[188px] list-none flex-col overflow-auto border-t border-line p-0 [&>li]:flex [&>li]:items-center [&>li]:gap-2.5 [&>li]:border-b [&>li]:border-line-soft [&>li]:px-0.5 [&>li]:py-1.5 [&>li]:text-[13px]";
const ROW_TEXT = "min-w-0 flex-1 truncate";
const ROW_ASIDE = "flex-none text-[11.5px] font-medium text-ink-mute not-italic";
const CHIP = "inline-flex items-center rounded-full px-[9px] py-[3px] text-xs font-medium";

/** A state chip: «Aprobado», «Para revisar», «Renderizando»… */
export function StateChip({ state }: { state: keyof typeof REVIEW_STATES }) {
  const look = REVIEW_STATES[state];
  return (
    <span className={CHIP} style={{ background: look.background, color: look.text }}>
      {state === "ok" ? "Aprobado" : look.label}
    </span>
  );
}

/**
 * The same pieces, in the same order, already made (or on their way).
 *
 * @param matches the identical combinations.
 * @param inQueue all of them are still in Claude's queue.
 * @returns what the confirmation shows.
 */
export function confirmRepeatedContent(matches: DoneMatch[], inQueue: boolean): ConfirmContent {
  return {
    label: inQueue ? "Ya está en la cola" : "Ojo, esto ya se hizo",
    title: inQueue ? "Claude ya lo está haciendo" : "Esta combinación ya existe",
    no: inQueue ? "Entendido" : "Cancelar",
    ...(inQueue ? {} : { yes: "Renderizar igual" }),
    body: (
      <>
        <p className={TEXT}>
          {inQueue
            ? "Mandaste esta misma variante hace un rato y todavía no terminó: no hace falta pedirla de nuevo."
            : "Armaste las mismas piezas, en el mismo orden, que un video que ya se hizo. Si lo renderizás de nuevo vas a tener un video igual."}
        </p>
        <ul className="m-0 mt-3 list-none p-0">
          {matches.slice(0, 3).map((match) => (
            <li key={`${match.name}-${match.vid ?? ""}`} className="border-l-3 border-[#fecdd3] py-2.5 pl-3">
              <b className="block text-sm leading-[1.35] font-semibold [overflow-wrap:anywhere]">{match.name}</b>
              <span className="mt-[7px] flex flex-wrap gap-1.5">
                {match.state ? <StateChip state={match.state} /> : null}
                {match.active && !match.vid ? <span className={`${CHIP} ${GOLD_SOFT}`}>Renderizando</span> : null}
              </span>
              {match.vid ? (
                <a
                  href={`/v/${match.vid}`}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-2 inline-block text-[13px] font-medium text-[#9f1239]"
                >
                  Ver el video que ya existe →
                </a>
              ) : null}
            </li>
          ))}
        </ul>
      </>
    ),
  };
}

/** One line of «Esta variante la arma Claude»: what, which ones, and what Claude does with them. */
const claudeRow = (what: string, detail: string, verb: string): ReactNode => (
  <li key={what}>
    <span className={ROW_TEXT}>
      <b>{what}</b>
      {detail ? ` · ${detail}` : ""}
    </span>
    <i className={ROW_ASIDE}>{verb}</i>
  </li>
);

/**
 * A variant with notes, new scenes or other content's pieces: Claude builds it, not the automatic render.
 *
 * @param data the board and the other boards loaded (for their names).
 * @param items the variant.
 * @returns what the confirmation shows.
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
    body: (
      <>
        <p className={TEXT}>
          El render automático solo corta y une. Esta tiene cosas que tiene que leer y hacer Claude:
        </p>
        <ul className={LIST}>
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
        <p className={ASIDE}>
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
 * @returns what the confirmation shows.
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
    body: (
      <>
        <p className={TEXT}>
          Claude los hace <b>de a uno</b> y esto puede tardar bastante. Tu compu tiene que quedar prendida mientras
          tanto.
        </p>
        <p className="m-0 mt-3.5 flex items-baseline justify-between gap-3 border-y border-gold-line-soft py-2.5">
          <span className="text-[11px] font-medium text-gold-deep">Tiempo estimado</span>
          <b className="text-[28px] leading-none font-bold">≈ {formatMinutes(total)}</b>
        </p>
        <ul className={LIST}>
          {plan.ready.map((video) => (
            <li key={video.code}>
              <span className={ROW_TEXT}>{video.nombre || video.code}</span>
              <i className={ROW_ASIDE}>~{Math.round(minutesOf(video))} min</i>
            </li>
          ))}
        </ul>
        {left.length ? <p className={ASIDE}>No se renderizan: {left.join(", ")}.</p> : null}
        <p className={ASIDE}>
          Es una estimación según lo que tardó tu última variante (unos 4 a 5 minutos para un video de 30 segundos).
        </p>
      </>
    ),
  };
}
