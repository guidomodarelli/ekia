/**
 * A new project without a sheet yet: what is missing (1. the raw video, 2. how Claude works it, 3. Claude makes it),
 * the script it came with from Guiones, and its request for Claude. While it waits, the board is asked again every
 * few seconds and the sheet shows up on its own.
 */
import { useQuery } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { cn } from "cn";
import { Button } from "../../../ui/button.tsx";
import { useApi } from "../../api/api-context.tsx";
import { videosQuery } from "../../api/queries/library.ts";
import { TurnOnAttentiveButton } from "../../components/turn-on-attentive.tsx";
import { useScale } from "./scale-controller.tsx";
import { shortText } from "./scale-model.ts";
import { COPIED_MS, EditingLabel } from "./video-row.tsx";

/** How each step's number looks: done, the one happening now, or still to do. */
const NUMBER_BY_STATE = {
  ok: "bg-success/10 text-success-foreground",
  now: "bg-warning/15 text-warning-foreground ring-3 ring-warning/20",
  todo: "bg-muted text-muted-foreground",
} as const;

const TEXT = "m-0 mt-[5px] text-sm leading-normal text-muted-foreground [overflow-wrap:anywhere]";
const ACTIONS = "mt-[11px] flex flex-wrap gap-2";

/** One step: its number (or ✓), title, text and actions. */
function Step({
  number,
  state,
  title,
  children,
}: {
  number: number;
  state: keyof typeof NUMBER_BY_STATE;
  title: string;
  children: ReactNode;
}) {
  return (
    <li className="grid grid-cols-[34px_minmax(0,1fr)] gap-3.5 border-b border-border py-4" data-state={state}>
      <span
        className={cn(
          "grid size-[30px] place-items-center rounded-full text-[13px] font-medium",
          NUMBER_BY_STATE[state],
        )}
        aria-hidden="true"
      >
        {state === "ok" ? "✓" : number}
      </span>
      <div>
        <h2 className="m-0 mt-1 text-[15px] font-semibold">{title}</h2>
        {children}
      </div>
    </li>
  );
}

/**
 * The request's steps.
 *
 * @returns the steps.
 */
export function RequestSteps() {
  const scale = useScale();
  const api = useApi();
  const videos = useQuery(videosQuery(api));
  const [copied, setCopied] = useState(false);
  const board = scale.boardData;
  const request = board?.pedido ?? {};
  const rawVideos = request.crudos ?? [];
  const state = request.estado ?? "esperando";
  const hasRaw = !!(rawVideos.length || request.ruta || request.desde === "carpeta");
  const rawReady = hasRaw && state !== "subiendo";
  const titleOf = (vid: string) =>
    (videos.isSuccess ? videos.data.find((video) => video.vid === vid)?.title : null) || "Grabación";
  const ready = state === "aclaude";
  const attentive = scale.attentive;
  const progress = attentive.progress;
  const isThisProject =
    attentive.working &&
    !!progress &&
    !progress.finishedAt &&
    String(progress.task ?? "") === String(board?.nombre ?? "");
  const attentiveOn =
    isThisProject || (attentive.on && !attentive.unavailable && (attentive.listening || attentive.working));
  const whatItDoes =
    board?.modo === "estilo"
      ? "separa la grabación en piezas y arma un video por gancho con ese estilo"
      : "se queda con la mejor toma de cada parte y las deja en orden";
  const claudeText = (() => {
    if (!ready) return "Cuando cargues la grabación y elijas cómo, se lo pasás a Faro.";
    if (isThisProject) return `Faro lo está haciendo ahora: ${whatItDoes}. Cuando esté, aparece acá solo.`;
    if (attentive.unavailable) return attentive.unavailable;
    if (attentive.listening) return `Faro ya lo tiene: ${whatItDoes}. Cuando esté, aparece acá solo.`;
    if (attentive.working) {
      const doing = progress?.task && !progress.finishedAt ? ` («${shortText(progress.task, 40)}»)` : "";
      return `Faro lo toma apenas termine lo que está haciendo${doing}. Cuando esté, aparece acá solo.`;
    }
    return "Listo para Faro. Empieza cuando Faro esté prendido.";
  })();
  const copy = async () => {
    setCopied(await scale.copyRequest());
    setTimeout(() => setCopied(false), COPIED_MS);
  };
  const script = request.guion?.lineas?.length ? request.guion : null;

  return (
    <div className="mt-1 grid max-w-[760px] gap-[18px]">
      <ol className="m-0 list-none p-0" aria-label="Qué falta">
        <Step number={1} state={rawReady ? "ok" : "todo"} title="La grabación">
          <p className={TEXT}>
            {state === "subiendo"
              ? "La subida no terminó (se cortó o la pestaña se cerró). Cargalo de nuevo."
              : rawVideos.length
                ? `${rawVideos.length} video${rawVideos.length > 1 ? "s" : ""} en la carpeta del proyecto.`
                : request.ruta
                  ? `En tu compu: ${request.ruta}`
                  : request.desde === "carpeta"
                    ? `Los videos de la carpeta "${scale.folderName}".`
                    : "Todavía no cargaste el video que grabaste."}
          </p>
          {rawVideos.length ? (
            <ul className="m-0 mt-[9px] flex list-none flex-wrap gap-x-3.5 gap-y-2 p-0">
              {rawVideos.map((vid) => (
                <li key={vid}>
                  <a
                    href={`/v/${vid}`}
                    target="_blank"
                    rel="noreferrer"
                    className="flex max-w-[260px] items-center gap-2 text-[13px] text-foreground hover:underline"
                  >
                    <img
                      src={`/thumb/${vid}`}
                      alt=""
                      loading="lazy"
                      className="size-[34px] flex-none rounded-md bg-muted object-cover"
                      onError={(event) => (event.currentTarget.hidden = true)}
                    />
                    <span className="truncate">{titleOf(vid)}</span>
                  </a>
                </li>
              ))}
            </ul>
          ) : null}
          <div className={ACTIONS}>
            <Button variant={hasRaw ? "outline" : "default"} onClick={() => scale.loadRaw()}>
              {hasRaw ? "Sumar otra grabación" : "Cargar la grabación"}
            </Button>
          </div>
        </Step>
        <Step number={2} state={board?.modo ? "ok" : "todo"} title="Cómo lo trabaja Faro">
          <p className={TEXT}>
            {board?.modo ? (
              <EditingLabel
                editing={
                  board.modo === "cortes" ? { modo: "cortes" } : { modo: "estilo", estilo: board.estilo ?? null }
                }
              />
            ) : (
              "Podés combinar las mejores tomas o pedir un video editado por cada gancho."
            )}
          </p>
          <div className={ACTIONS}>
            <Button
              variant={!board?.modo && hasRaw ? "default" : "outline"}
              onClick={() => void scale.chooseProjectMode()}
            >
              {board?.modo ? "Cambiar" : "Elegir"}
            </Button>
          </div>
        </Step>
        <Step
          number={3}
          state={ready ? "now" : "todo"}
          title={board?.modo === "estilo" ? "Faro arma la ficha y los videos" : "Faro separa las piezas"}
        >
          <p className={TEXT}>{claudeText}</p>
          {ready && !attentiveOn ? (
            <div className={ACTIONS}>
              <TurnOnAttentiveButton />
              <Button variant="outline" onClick={() => void copy()}>
                {copied ? "¡Copiado!" : "Copiar pedido"}
              </Button>
            </div>
          ) : null}
        </Step>
      </ol>
      {script ? (
        <blockquote className="m-0 border-l-3 border-warning py-1 pl-4 text-sm leading-[1.55] text-muted-foreground [&_b]:text-warning-foreground">
          <b>{script.titulo || "Tu guion"}</b>
          {(script.lineas ?? []).map((line, index) => (
            <p key={`linea-${index}`} className="m-0">
              {line}
            </p>
          ))}
          {script.ganchos?.length ? (
            <>
              <b className="mt-3 block">Ganchos extra</b>
              {script.ganchos.map((line, index) => (
                <p key={`gancho-${index}`} className="m-0">
                  {line}
                </p>
              ))}
            </>
          ) : null}
        </blockquote>
      ) : null}
    </div>
  );
}
