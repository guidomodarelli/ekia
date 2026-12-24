/**
 * One script (`/lite/g/<id>`): its hooks (with the extra ones for Trial Reels), its lines and the closing question,
 * how long it takes at the person's rate, «Leer mientras grabo» and «Ya lo grabé» (or back to «Por grabar»). What
 * goes with it (what to prepare, what is shared, its stories) opens in tabs (`script-extras.tsx`). Before
 * reading it asks for the script again, so the person never records an old version.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocation, useNavigate } from "@tanstack/react-router";
import { CircleCheck, ListChecks, Layers3, Play, Undo2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Button, IconButton } from "../../../ui/button.tsx";
import { ROOM_HOST_ATTRIBUTE } from "../../../attentive-dock/install.ts";
import { useApi } from "../../api/api-context.tsx";
import { storiesKeys } from "../../api/queries/stories.ts";
import { ApiErrorNotice, reasonForPerson } from "../../components/api-error-notice.tsx";
import { DeliveryNote, DeliveryToggle, useDeliveryNotes } from "../../components/delivery-notes.tsx";
import { FREE_DURATION } from "../preproduction/preproduction-constants.ts";
import { isShortText } from "../../../server/storage/short-text.ts";
import { ReadingTime, ScriptDurations } from "../preproduction/script-durations.tsx";
import { isRecordingSearch, recordingHref, RECORDING_GUIDE_LABEL } from "../recording/recording-links.ts";
import { RecordingPage } from "../recording/recording-entry.tsx";
import { closingTexts, intentLabel, requestLabel, shapeLabel } from "../preproduction/script-intent-model.ts";
import { measureVersions } from "../preproduction/script-text.ts";
import { hasLocalWorkspace } from "../../lib/device.ts";
import { RelatedPieces } from "../production/related-pieces.tsx";
import { BackButton } from "./back-button.tsx";
import { BOTTOM_SAFE_AREA, TOP_BAR, TOP_BAR_TITLE } from "./lite-classes.ts";
import { scriptDuration, scriptPlainText, scriptRichText } from "./lite-format.ts";
import { liteKeys, scriptQuery, scriptsQuery, type Script, type ScriptsAnswer } from "./lite-queries.ts";
import { isLayerOpen, useLiteUi } from "./lite-ui.tsx";
import { LoadingMascot } from "./loading-mascot.tsx";
import { CopyableBlock } from "./recording-notes.tsx";
import { ScriptExtras } from "./script-extras.tsx";
import { PullToRefresh } from "./pull-to-refresh.tsx";
import { markScriptSeen, speakingRateOf } from "./script-panel.tsx";
import { Teleprompter, type TeleprompterText } from "./teleprompter.tsx";

/** How long the «could not bring the latest version» notice stays. */
const STALE_SCRIPT_TOAST_MS = 3500;

/** What is said and how to say it, when it has a note. */
interface Phrase {
  text: string;
  delivery: string | undefined;
}

/** The hooks to say: the chosen one first, then the extra versions. */
const hooksOf = (script: Script): Phrase[] =>
  [script.ganchos?.[script.elegido ?? 0], ...(script.variantes ?? [])].flatMap((hook) =>
    hook?.dice ? [{ text: hook.dice, delivery: hook.como_decirlo }] : [],
  );
const linesOf = (script: Script): Phrase[] =>
  (script.partes ?? []).flatMap((part) => (part.texto ? [{ text: part.texto, delivery: part.como_decirlo }] : []));
const textOf = (phrase: Phrase): string => phrase.text;
const closingOf = (script: Script): string => String(script.cierre || "").trim();

/** A script's text as the server sent it (escaped, with only `<em>` and `<br>`). */
function RichText({ text, className }: { text: string; className?: string }) {
  return <p className={className} dangerouslySetInnerHTML={{ __html: scriptRichText(text) }} />;
}

/** A hook or the final question: an amber line on the left, its label, the text and how to say it (when shown). */
function Hook({
  label,
  text,
  delivery,
  deliveryShown,
}: {
  label: string;
  text: string;
  delivery: string | undefined;
  deliveryShown: boolean;
}) {
  return (
    <div className="mx-4 mb-4 border-l-3 border-warning py-0.5 pl-[13px]">
      <small className="mb-[3px] block text-[10.5px] font-medium text-warning-foreground">{label}</small>
      <RichText text={text} className="text-[16.5px] leading-[1.42] font-medium [overflow-wrap:anywhere]" />
      <DeliveryNote note={delivery} shown={deliveryShown} />
    </div>
  );
}

/**
 * The script screen.
 *
 * @param props the script's id.
 * @returns the screen.
 */
export function ScriptPage({ id }: { id: string }) {
  const recording = useLocation({ select: ({ search }) => isRecordingSearch(search) });
  if (recording) return <RecordingPage id={id} lite />;
  // Keep any room for the floating dock within this page when switching to the full-window reader.
  return (
    <div {...{ [ROOM_HOST_ATTRIBUTE]: "" }}>
      <ScriptDetail id={id} />
    </div>
  );
}

function ScriptDetail({ id }: { id: string }) {
  const navigate = useNavigate();
  const api = useApi();
  const queryClient = useQueryClient();
  const ui = useLiteUi();
  const script = useQuery(scriptQuery(api, id));
  const scripts = useQuery(scriptsQuery(api));
  const [relatedOpen, setRelatedOpen] = useState(false);
  const [reading, setReading] = useState<TeleprompterText | null>(null);

  const opened = script.isSuccess;
  useEffect(() => {
    if (opened) markScriptSeen(id);
  }, [opened, id]);

  const rate = speakingRateOf(scripts.isSuccess ? scripts.data : undefined);

  const setState = useMutation({
    mutationKey: ["lite", "script-state"],
    mutationFn: (estado: "grabado" | "por grabar"): Promise<Script> =>
      api.call(api.rpc.api.preproduction[":kind"][":id"].$post({ param: { kind: "scripts", id }, json: { estado } })),
  });

  async function toggleRecorded(current: Script): Promise<void> {
    const next = current.estado === "grabado" ? "por grabar" : "grabado";
    try {
      const saved = await setState.mutateAsync(next);
      queryClient.setQueryData(liteKeys.script(id), saved);
      queryClient.setQueryData<ScriptsAnswer>(liteKeys.scripts, (answer) =>
        answer
          ? {
              ...answer,
              guiones: (answer.guiones ?? []).map((one) => (one.id === id ? { ...one, estado: next } : one)),
            }
          : answer,
      );
      ui.toast(next === "grabado" ? 'Listo: quedó en "Grabados"' : 'Volvió a "Por grabar"');
    } catch (stateError) {
      ui.fail(reasonForPerson(stateError));
    }
  }

  async function startReading(current: Script): Promise<void> {
    let latest = current;
    try {
      const fresh = await queryClient.fetchQuery({ ...scriptQuery(api, id), staleTime: 0 });
      if (fresh.id === current.id && fresh.editado !== current.editado) {
        latest = fresh;
        ui.toast("El guion se actualizó: leés la última versión");
      }
    } catch (fetchError) {
      console.warn(`lite:startReading no pude traer la última versión del guion ${id}`, fetchError);
      ui.toast("No pude traer la última versión del guion: leés la que tenías", STALE_SCRIPT_TOAST_MS);
    }
    setReading({
      title: latest.titulo ?? "",
      hooks: hooksOf(latest).map(textOf),
      lines: [...linesOf(latest).map(textOf), closingOf(latest)].filter(Boolean),
      wordsPerSecond: rate,
    });
  }

  return (
    <section
      className="min-h-svh pt-[env(safe-area-inset-top,0px)] select-text [&_em]:font-semibold [&_em]:not-italic"
      style={{ paddingBottom: `calc(12rem + ${BOTTOM_SAFE_AREA})` }}
    >
      <header className={TOP_BAR}>
        <BackButton fallback="/lite/guiones" />
        <h1 className={TOP_BAR_TITLE}>{script.isSuccess ? scriptPlainText(script.data.titulo) : ""}</h1>
        {hasLocalWorkspace() ? (
          <IconButton label="Lo relacionado" icon={<Layers3 />} onClick={() => setRelatedOpen(true)} />
        ) : null}
      </header>
      <PullToRefresh
        onRefresh={() =>
          Promise.all([
            queryClient.refetchQueries({ queryKey: liteKeys.script(id) }),
            queryClient.refetchQueries({ queryKey: storiesKeys.ofScript(id) }),
          ])
        }
        enabled={() => !isLayerOpen()}
      >
        {script.isPending ? (
          <LoadingMascot text="Abriendo el guion…" />
        ) : script.isError ? (
          <div className="px-4">
            <ApiErrorNotice
              title="No se pudo abrir el guion."
              error={script.error}
              onRetry={() => void script.refetch()}
            />
          </div>
        ) : (
          <ScriptBody script={script.data} rate={rate} />
        )}
      </PullToRefresh>
      {script.isSuccess ? (
        <div
          className="fixed inset-x-0 bottom-0 z-(--layer-page-floating) flex flex-col gap-[9px] bg-linear-to-b from-background/0 to-background to-[26%] px-4 pt-[18px]"
          style={{ paddingBottom: BOTTOM_SAFE_AREA }}
        >
          {isShortText(script.data.forma) ? null : (
            <>
              <Button
                size="lg"
                className="w-full"
                disabled={setState.isPending}
                onClick={() => void navigate({ href: recordingHref(id, true), state: { recordingFrom: id } })}
              >
                <ListChecks aria-hidden="true" />
                {RECORDING_GUIDE_LABEL}
              </Button>
              <Button size="lg" variant="outline" className="w-full" onClick={() => void startReading(script.data)}>
                <Play fill="currentColor" strokeWidth={0} aria-hidden="true" />
                Leer mientras grabo
              </Button>
            </>
          )}
          <Button
            variant="outline"
            size="lg"
            className="w-full"
            disabled={setState.isPending}
            onClick={() => void toggleRecorded(script.data)}
          >
            {script.data.estado === "grabado" ? <Undo2 aria-hidden="true" /> : <CircleCheck aria-hidden="true" />}
            {script.data.estado === "grabado" ? 'Volver a "Por grabar"' : "Ya lo grabé"}
          </Button>
        </div>
      ) : null}
      {relatedOpen ? <RelatedPieces resource={"script:" + id} lite close={() => setRelatedOpen(false)} /> : null}
      {reading ? <Teleprompter text={reading} onToast={ui.toast} onClose={() => setReading(null)} /> : null}
    </section>
  );
}

function ScriptBody({ script, rate }: { script: Script; rate: number }) {
  const hooks = hooksOf(script);
  const lines = linesOf(script);
  const closing = closingOf(script);
  const requestedSeconds = script.segundos ?? FREE_DURATION;
  const [deliveryShown, setDeliveryShown] = useDeliveryNotes();
  const hasDeliveryNotes = !!script.cierre_como_decirlo || [...hooks, ...lines].some((phrase) => phrase.delivery);
  const versions = measureVersions(hooks.map(textOf), [...lines.map(textOf), closing], rate, requestedSeconds);
  const status = script.estado === "grabado" ? "Grabado" : "Por grabar";
  const decisions = [intentLabel(script.intencion), shapeLabel(script.forma), requestLabel(script.pedido?.tipo)]
    .filter(Boolean)
    .join(" · ");
  return (
    <div>
      <div className="flex max-w-2xl flex-wrap items-center gap-x-2.5 gap-y-1 px-5 pt-0.5 pb-3 text-xs text-muted-foreground">
        {isShortText(script.forma) ? (
          <>
            <span className="font-medium">{status}</span>
            <ReadingTime phrases={[...hooks.slice(0, 1).map(textOf), ...lines.map(textOf), closing]} />
          </>
        ) : versions.length > 1 || requestedSeconds !== FREE_DURATION ? (
          <>
            <span className="font-medium">{status}</span>
            <ScriptDurations versions={versions} requestedSeconds={requestedSeconds} />
          </>
        ) : (
          <span>
            ≈ {scriptDuration(versions[0].words, rate)} a tu ritmo · {status}
          </span>
        )}
      </div>
      {decisions ? <p className="px-[22px] pb-3 text-[13px] leading-snug text-muted-foreground">{decisions}</p> : null}
      <ScriptExtras key={script.id} script={script}>
        {hasDeliveryNotes ? (
          <div className="flex justify-end px-4 pb-1">
            <DeliveryToggle shown={deliveryShown} onChange={setDeliveryShown} />
          </div>
        ) : null}
        {hooks.map((hook, index) => (
          <Hook
            key={`hook-${index}`}
            label={hooks.length > 1 ? `Gancho ${index + 1} de ${hooks.length} · Trial Reel` : "Gancho"}
            text={hook.text}
            delivery={hook.delivery}
            deliveryShown={deliveryShown}
          />
        ))}
        {lines.length ? (
          <div className="mx-4 mb-4 border-y">
            {lines.map((line, index) => (
              <div key={`line-${index}`} className="py-[11px] not-first:border-t">
                <RichText text={line.text} className="text-base leading-[1.42] [overflow-wrap:anywhere]" />
                <DeliveryNote note={line.delivery} shown={deliveryShown} />
              </div>
            ))}
          </div>
        ) : null}
        {closing ? (
          <Hook
            label={closingTexts(script.pedido?.tipo).name}
            text={closing}
            delivery={script.cierre_como_decirlo}
            deliveryShown={deliveryShown}
          />
        ) : null}
        {script.descripcion ? (
          <div className="mx-4 mb-4">
            <CopyableBlock
              title="Descripción de la publicación"
              copyLabel="Copiar descripción"
              text={script.descripcion}
              copied="Copiado: pegalo en la descripción al publicar"
            />
          </div>
        ) : null}
      </ScriptExtras>
    </div>
  );
}
