/**
 * What somebody feared and what the audience did, phrase by phrase, over the time of the published cut. Two bands that
 * never mix: the risk is an opinion from before, the curve is what the network measured. The table under them says the
 * same and is where the keyboard goes.
 */
import { useId, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Lightbulb } from "lucide-react";
import { cn } from "cn";
import {
  ofAnotherCut,
  retentionAround,
  type MeasuredWhen,
  type Moment,
  type Reading,
  type VideoMoments,
} from "../../../comun/moments.ts";
import type { Outcome } from "../../../comun/outcomes.ts";
import { Button } from "../../../ui/button.tsx";
import { Collapsible } from "../../../ui/collapsible.tsx";
import { Evidence, OriginalPassage } from "../../routes/preproduction/interest-point.tsx";
import { Checkbox, SelectField } from "../../../ui/fields.tsx";
import { useApi } from "../../api/api-context.tsx";
import { KIND_LABELS } from "../../routes/preproduction/reading-notes.ts";
import { scriptHooksHash } from "../../routes/preproduction/script-view.ts";
import { ApiErrorNotice } from "../api-error-notice.tsx";
import { outcomeDecimal } from "./outcome-number.ts";
import { trace } from "./retention-curve.tsx";

const day = new Intl.DateTimeFormat("es-AR", { dateStyle: "short" });
const seconds = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 1 });
const percent = (value: number) => `${outcomeDecimal(Math.round(value * 10) / 10, "display")} %`;
const riskName = (by: Moment["risks"][number]["by"]) => (by === "forecast" ? "Previsión" : KIND_LABELS[by].title);

const TRANSCRIBING_POLL_MS = 4000;
/** Up to here people decide from what they see and hear first, not from the script. */
const OPENING_SECONDS = 3;

const span = ({ start, end }: { start: number; end: number }) => `${seconds.format(start)} a ${seconds.format(end)} s`;

function momentText({ heard, planned, place }: Moment): { real: string; planned: string } {
  return {
    real: !heard ? "No está en el video" : `${heard.rough ? "≈ " : ""}${span(heard)}`,
    planned: place === null ? "No está en el guion" : planned ? `previsto ${span(planned)}` : "",
  };
}

const at = ({ second, value }: Reading) => `${percent(value)} al segundo ${second}`;

/** The measured ends, and never a second in between. */
function observed(moment: Moment, curve: Outcome["retentionBySecond"]): { text: string; dropped: boolean } {
  if (!moment.heard) return { text: "Sin medición: no está en el video.", dropped: false };
  const around = retentionAround(curve, moment.heard);
  if (!around) return { text: "Sin medición en este tramo.", dropped: false };
  const { before, after, wide } = around;
  if (!before || !after) {
    const [known, side] = after ? [after, "Antes"] : [before!, "Después"];
    return { text: `${at(known)}. ${side} de eso no hay medición.`, dropped: false };
  }
  const drop = Math.round((before.value - after.value) * 10) / 10;
  const points = `${outcomeDecimal(Math.abs(drop), "display")} ${Math.abs(drop) === 1 ? "punto" : "puntos"}`;
  const change = drop > 0 ? `Bajó ${points}` : drop < 0 ? `Subió ${points}` : "Se mantuvo";
  const text = `${change}: de ${at(before)} a ${at(after)}.`;
  return {
    text: wide ? `${text} La medición abarca más que esta frase, así que no dice en qué segundo pasó.` : text,
    dropped: drop > 0,
  };
}

/** What else could explain a drop. The script is only one of them. */
const explanations = ({ heard }: Moment) =>
  heard && heard.start < OPENING_SECONDS
    ? "Puede ser la primera imagen, una entrada lenta, el sonido, a quién se lo mostró la red o que no se entienda la propuesta."
    : "Puede ser una idea repetida, un plano largo, el sonido, a quién se lo mostró la red o que ya se haya resuelto la duda.";

function Detail({ vid, moment, result, forecast }: DetailProps) {
  const { heard, risks } = moment;
  const { text, dropped } = result;
  const [noFrame, setNoFrame] = useState(false);
  return (
    <div className="flex flex-wrap gap-3 pb-3 text-sm wrap-anywhere">
      {heard && !noFrame ? (
        <video
          key={heard.start}
          // the frame of the middle: at the first instant the previous shot can still be there
          src={`/raw/${vid}#t=${((heard.start + heard.end) / 2).toFixed(2)}`}
          preload="metadata"
          muted
          playsInline
          aria-label={`Cuadro del video en «${moment.text}»`}
          className="h-40 w-auto max-w-full rounded-sm bg-muted"
          onError={() => setNoFrame(true)}
        />
      ) : null}
      <div className="grid min-w-48 flex-1 content-start gap-1.5">
        {moment.place ? (
          <OriginalPassage
            script={forecast.script}
            revision={forecast.revision}
            opening={forecast.opening}
            at={moment.place}
          />
        ) : null}
        {moment.interest?.map((point, index) => (
          <p key={index} className="m-0">
            «{point.quote}» <Evidence point={point} />
          </p>
        ))}
        {risks
          .filter(
            (risk) =>
              risk.by === "forecast" ||
              !moment.interest?.some(
                (point) => "fix" in point && point.fix === risk.fix && point.reason === risk.reason,
              ),
          )
          .map(({ by, reason, fix }, index) => (
            <p key={index} className="m-0">
              {riskName(by)}: {reason} {fix}
            </p>
          ))}
        <p className="m-0 text-muted-foreground">Lo que esperabas: {forecast.hypothesis}</p>
        {text ? <p className="m-0">{text}</p> : null}
        {dropped ? <p className="m-0 text-muted-foreground">{explanations(moment)}</p> : null}
        {heard && !heard.whole ? (
          <p className="m-0 text-muted-foreground">En el video falta parte de la frase.</p>
        ) : null}
        {heard && noFrame ? <p className="m-0 text-muted-foreground">No pude mostrar el cuadro.</p> : null}
        <Button asChild variant="outline" size="sm" className="justify-self-start">
          <Link to="/preproduction" hash={scriptHooksHash(forecast.script)}>
            <Lightbulb aria-hidden="true" /> Probar otra apertura
          </Link>
        </Button>
      </div>
    </div>
  );
}

interface DetailProps {
  vid: string;
  moment: Moment;
  result: ReturnType<typeof observed>;
  forecast: NonNullable<VideoMoments["forecast"]>;
}

interface BandsProps {
  moments: readonly Moment[];
  length: number;
  chosen: number | null;
  curve: Outcome["retentionBySecond"];
  shows: { risk: boolean; retention: boolean };
  onChoose: (index: number) => void;
}

/** Both over the same seconds, one under the other. For the eyes and the mouse: the table says the same. */
function Bands({ moments, length, chosen, curve, shows, onChoose }: BandsProps) {
  const left = (second: number) => `${(second / length) * 100}%`;
  const picked = chosen === null ? null : moments[chosen]?.heard;
  return (
    <div aria-hidden="true" className="relative grid gap-2 text-xs text-muted-foreground tabular-nums">
      {picked ? (
        <span
          className="absolute inset-y-0 bg-primary/10"
          style={{ left: left(picked.start), width: left(picked.end - picked.start) }}
        />
      ) : null}
      {shows.risk ? (
        <div className="relative h-8" data-band="risk">
          {moments.map(({ heard, risks, place }, index) =>
            heard ? (
              <button
                key={index}
                type="button"
                tabIndex={-1}
                onClick={() => onChoose(index)}
                className={cn(
                  "absolute inset-y-1 cursor-pointer border-l-2 border-background",
                  risks.length ? "bg-warning" : place === null ? "bg-muted opacity-50" : "bg-muted",
                )}
                style={{ left: left(heard.start), width: left(heard.end - heard.start) }}
              />
            ) : null,
          )}
        </div>
      ) : null}
      {shows.retention && curve ? (
        <svg
          data-band="retention"
          className="relative h-24 w-full overflow-visible text-foreground"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
        >
          <path
            d="M0 0h100M0 50h100M0 100h100"
            stroke="currentColor"
            strokeOpacity=".2"
            vectorEffect="non-scaling-stroke"
          />
          <path
            // the first number is the end of second 1: the trace starts there
            transform={`translate(${100 / length}) scale(${(length - 1) / length} 1)`}
            d={trace(curve.slice(0, length), length).path}
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
      ) : null}
      <div className="flex justify-between">
        <span>0 s</span>
        <span>{seconds.format(length)} s</span>
      </div>
    </div>
  );
}

interface MapProps {
  vid: string;
  data: VideoMoments & { forecast: NonNullable<VideoMoments["forecast"]> };
  curve: Outcome["retentionBySecond"];
  /** Where and when the curve was read. */
  origin: string;
  /** When that measurement was read, and first saved before any correction. */
  when: MeasuredWhen | undefined;
}

function Attention({ vid, data, curve: measured, origin, when: measuredWhen }: MapProps) {
  const { moments, forecast, transcript, replaced } = data;
  const [chosen, setChosen] = useState<number | null>(null);
  const [shows, setShows] = useState({ risk: true, retention: true });
  const details = useId();
  // the numbers are of the file that was published: another one keeps only what was expected of it
  const otherCut = measuredWhen ? ofAnotherCut(data, measuredWhen) : replaced;
  const curve = otherCut || !measured?.some((value) => value !== null) ? undefined : measured;
  const intervals = new Set<string>();
  const observations = moments.map((moment) => {
    if (!curve || !shows.retention || transcript !== "done") return { text: "", dropped: false };
    const pair = moment.heard && retentionAround(curve, moment.heard);
    if (pair?.before && pair.after) {
      const key = pair.before.second + " a " + pair.after.second + " s";
      if (intervals.has(key))
        return {
          text: "Intervalo compartido de " + key + ". No se puede atribuir el cambio a una sola frase.",
          dropped: false,
        };
      intervals.add(key);
    }
    return observed(moment, curve);
  });
  const last = Math.max(0, ...moments.map(({ heard }) => heard?.end ?? 0));
  const length = Math.max(2, Math.ceil(Math.max(data.seconds ?? 0, last)));
  const choose = (index: number) => setChosen((current) => (current === index ? null : index));
  const when = forecast.retrospective ? "anotado después de ver los números" : "anotado antes de ver los números";
  return (
    <div className="grid gap-3 pt-2">
      <p className="m-0 text-sm">
        V{forecast.revision} · G{forecast.opening}
        {forecast.expects
          ? " · " + (forecast.blind ? "Primera lectura independiente" : "Lectura informada") + " · " + forecast.expects
          : ""}
      </p>
      {transcript === "done" ? null : (
        <p className="m-0 text-sm" role="status">
          {transcript === "working"
            ? "El video se está transcribiendo. Cuando termine vas a ver en qué segundo se dice cada frase."
            : "El video no tiene transcripción. Transcribilo en la pestaña «Transcripción» para ver en qué segundo se dice cada frase."}
        </p>
      )}
      {otherCut ? (
        <p className="m-0 text-sm" role="status">
          El archivo cambió después de {replaced ? "la previsión" : "leer estos números"}. La retención puede ser de
          otro corte, por eso no se muestra acá.
        </p>
      ) : null}
      <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
        <label className="flex items-center gap-2">
          <Checkbox checked={shows.risk} onCheckedChange={(risk) => setShows({ ...shows, risk })} />
          <span>
            Riesgo editorial previsto{" "}
            <span className="text-xs text-muted-foreground">
              · {when} el {day.format(new Date(forecast.at))}
            </span>
          </span>
        </label>
        {curve ? (
          <label className="flex items-center gap-2">
            <Checkbox checked={shows.retention} onCheckedChange={(retention) => setShows({ ...shows, retention })} />
            <span>
              Retención observada <span className="text-xs text-muted-foreground">· {origin}</span>
            </span>
          </label>
        ) : null}
      </div>
      {last ? (
        <Bands moments={moments} length={length} chosen={chosen} curve={curve} shows={shows} onChoose={choose} />
      ) : null}
      <table className="w-full table-fixed text-left text-sm">
        <thead>
          <tr className="text-muted-foreground">
            <th scope="col" className="w-28">
              Momento
            </th>
            <th scope="col">Frase</th>
          </tr>
        </thead>
        <tbody>
          {moments.map((moment, index) => {
            const { real, planned } = momentText(moment);
            const open = chosen === index;
            return (
              <tr key={index} className="border-b align-top">
                <td className="py-2 pr-2 tabular-nums">
                  {transcript === "done" ? real : "Sin transcripción"}
                  <span className="block text-xs text-muted-foreground">{planned}</span>
                </td>
                <td className="py-1 wrap-anywhere">
                  <button
                    type="button"
                    aria-expanded={open}
                    aria-controls={`${details}-${index}`}
                    onClick={() => choose(index)}
                    className="w-full cursor-pointer py-1 text-left hover:underline"
                  >
                    {moment.text}
                  </button>
                  {shows.risk && moment.risks.length ? (
                    <p className="m-0 pb-1 text-xs">
                      <span aria-hidden="true" className="mr-1.5 inline-block size-2 bg-warning" />
                      Riesgo previsto: {moment.risks.map(({ by }) => riskName(by).toLowerCase()).join(", ")}
                    </p>
                  ) : null}
                  {shows.retention && curve && moment.heard && !open ? (
                    <p className="m-0 pb-1 text-xs text-muted-foreground">{observations[index]!.text}</p>
                  ) : null}
                  <div id={`${details}-${index}`} hidden={!open}>
                    {open ? (
                      <Detail vid={vid} moment={moment} result={observations[index]!} forecast={forecast} />
                    ) : null}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/**
 * The map of a video, folded until somebody wants it.
 *
 * @param props the video, the curve of the measurement on screen, if there is one, where it comes from and when it was read.
 */
export function AttentionMap({
  vid,
  curve,
  origin = "",
  when,
}: {
  vid: string;
  curve?: Outcome["retentionBySecond"];
  origin?: string;
  when?: MeasuredWhen;
}) {
  const api = useApi();
  const [open, setOpen] = useState(false);
  const [selection, select] = useState<{ vid: string; id: string; choices: NonNullable<VideoMoments["choices"]> }>();
  const selected = selection?.vid === vid ? selection.id : undefined;
  const query = useQuery({
    queryKey: ["video", vid, "moments", selected],
    queryFn: (): Promise<VideoMoments> =>
      api.call(
        api.rpc.api.forecasts[":vid"].moments.$get({
          param: { vid },
          ...(selected ? { query: { forecast: selected } } : {}),
        }),
      ),
    enabled: open,
    gcTime: 0,
    refetchInterval: (current) => (current.state.data?.transcript === "working" ? TRANSCRIBING_POLL_MS : false),
  });
  const { data } = query;
  const choices = data?.choices ?? (selection?.vid === vid ? selection.choices : undefined);
  return (
    <Collapsible label="Frase por frase" open={open} onOpenChange={setOpen}>
      {choices ? (
        <SelectField
          aria-label="Previsión de este corte"
          value={selected ?? data?.forecast?.id}
          onValueChange={(id) => select({ vid, id, choices })}
          options={choices.map(({ id, revision, opening, at: date }, index) => ({
            value: id,
            label: `V${revision} · G${opening} · ${day.format(new Date(date))} · ${choices.length - index}`,
          }))}
        />
      ) : null}
      {query.isPending ? <p role="status">Buscando cada frase en el video…</p> : null}
      {query.isError ? (
        <ApiErrorNotice
          title="No pude ubicar las frases en el video."
          error={query.error}
          onRetry={() => void query.refetch()}
        />
      ) : null}
      {data?.forecast ? (
        <Attention
          key={data.forecast.id}
          vid={vid}
          data={{ ...data, forecast: data.forecast }}
          curve={curve}
          origin={origin}
          when={when}
        />
      ) : data ? (
        <p className="m-0 pt-2 text-sm">
          Anotá qué esperás de este video, acá arriba, para saber de qué guion y apertura salió cada frase.
        </p>
      ) : null}
    </Collapsible>
  );
}
