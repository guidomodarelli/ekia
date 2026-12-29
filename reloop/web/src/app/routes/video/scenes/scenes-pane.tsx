/**
 * «Escenas»: what is seen while each phrase is said. Each row has its phrase (which takes the video there), the picture
 * the kit drew, how it is shown and its words. A change can be tried and undone, and the picture that no
 * longer goes with its scene says so. The data live once, below, because a change in one reaches every scene that shows it.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { History, Lock, LockOpen, Play, Undo2 } from "lucide-react";
import { useEffect, useId, useRef, useState, type RefObject } from "react";
import { cn } from "cn";
import { newContentId } from "../../../../comun/content-id.ts";
import { valueFieldId } from "../../../../comun/document-selection.ts";
import type { Protection } from "../../../../comun/protections.ts";
import {
  appearancesOf,
  BASIS_NAMES,
  CHANNEL_NAMES,
  COMPONENT_NAMES,
  linkOf,
  representationsOf,
  type BoardView,
  type Channel,
  type MessageComponent,
  type SceneView,
} from "../../../../comun/scenes.ts";
import { Button, IconButton } from "../../../../ui/button.tsx";
import { Dialog } from "../../../../ui/dialog.tsx";
import { AutoGrowTextarea, Label, SelectField, TextInput } from "../../../../ui/fields.tsx";
import { Notice } from "../../../../ui/notice.tsx";
import { Skeleton } from "../../../../ui/skeleton.tsx";
import { notify } from "../../../../ui/toaster.tsx";
import { ApiError } from "../../../api/api-client.ts";
import { SceneEffects } from "../../../history/scene-impact.tsx";
import { useApi } from "../../../api/api-context.tsx";
import { ApiErrorNotice, reasonForPerson } from "../../../components/api-error-notice.tsx";
import { useProtections } from "../../../document-chat/protected-texts.tsx";
import { DocumentHistoryDialog } from "../../../history/document-history-dialog.tsx";
import { historyQuery } from "../../../history/history-queries.ts";
import { clockTime } from "../model/time.ts";
import { useReview, useReviewValue, useVideoMeta } from "../state/review-context.tsx";
import {
  previewAddress,
  scenesKey,
  scenesTarget,
  useSceneBoard,
  useSceneChange,
  useSceneImpact,
} from "./scene-queries.ts";

type Change = ReturnType<typeof useSceneChange>;

const CHANNEL_OPTIONS = Object.entries(CHANNEL_NAMES).map(([value, label]) => ({ value, label }));
const listed = (names: readonly string[]) =>
  names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} y ${names.at(-1)}`;
const inScenes = (count: number) => (count === 1 ? "1 escena" : `${count} escenas`);

/** How long a dialog takes to leave the page. Until then the focus is still inside it. */
const CLOSED_AFTER_MS = 250;

/** Gives the focus back to the button that opened something, once that is gone. */
function focusSoon(opener: RefObject<HTMLButtonElement | null>): void {
  setTimeout(() => opener.current?.focus(), CLOSED_AFTER_MS);
}

/** A text of the screen with its data, as it is read in the video. */
function Written({ text, values }: { text: string; values: Record<string, string> }) {
  let place = 0;
  return text.split(/(\{[^{}]+\})/).map((part) => {
    const field = /^\{(.+)\}$/.exec(part)?.[1];
    const key = `${place++}`;
    return field && Object.hasOwn(values, field) ? <b key={key}>{values[field]}</b> : <span key={key}>{part}</span>;
  });
}

function PreviewImage({ vid, view }: { vid: string; view: SceneView }) {
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const { link, preview } = view;
  if (!preview) return null;
  const old = preview.changed.length > 0;
  const picture = (className: string) => (
    <img
      src={previewAddress(vid, preview.key)}
      alt={`${old ? "Vista previa vieja" : "Vista previa"} de «${link}»`}
      width={540}
      height={960}
      className={cn("h-auto rounded-sm", className)}
    />
  );
  return (
    <>
      <button
        ref={opener}
        type="button"
        className={cn("w-24 flex-none cursor-zoom-in self-start", old && "opacity-50")}
        aria-label={`Ampliar la vista previa de «${link}»`}
        onClick={() => setOpen(true)}
      >
        {picture("w-full")}
      </button>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) focusSoon(opener);
        }}
        title={old ? "Vista previa vieja" : "Vista previa"}
        description={`«${link}»`}
      >
        {picture("mx-auto max-h-[70svh] w-auto max-w-full")}
      </Dialog>
    </>
  );
}

/** What the picture is worth. A picture of the draft is never shown as a frame of the video. */
function PreviewState({ view }: { view: SceneView }) {
  const { preview, outOfVideo, times } = view;
  const changed = preview?.changed.map((part) => BASIS_NAMES[part]) ?? [];
  return (
    <p className="m-0 text-xs leading-snug text-muted-foreground">
      {!preview ? (
        times ? (
          "Sin vista previa."
        ) : (
          "Falta saber cuándo se dice en la voz."
        )
      ) : changed.length ? (
        <span className="font-medium text-warning-foreground">
          Vista previa vieja. {changed.length > 1 || changed[0]?.startsWith("los ") ? "Cambiaron" : "Cambió"}{" "}
          {listed(changed)}.
        </span>
      ) : (
        "Vista previa del borrador."
      )}
      {outOfVideo ? " El video todavía muestra la escena anterior." : ""}
    </p>
  );
}

function SceneText({
  view,
  values,
  change,
  trying,
}: {
  view: SceneView;
  values: Record<string, string>;
  change: Change;
  trying: boolean;
}) {
  const text = String(view.scene.screen?.text ?? "");
  const [draft, setDraft] = useState<string | null>(null);
  const id = useId();
  const opener = useRef<HTMLButtonElement>(null);
  const close = () => {
    setDraft(null);
    focusSoon(opener);
  };
  if (draft === null)
    return (
      <div>
        <p className="m-0 text-sm leading-snug whitespace-pre-wrap [overflow-wrap:anywhere]">
          <Written text={text} values={values} />
        </p>
        <Button
          ref={opener}
          variant="link"
          size="xs"
          className="px-0"
          hidden={trying}
          aria-label={`Editar el texto de «${view.link}»`}
          onClick={() => setDraft(text)}
        >
          Editar texto
        </Button>
      </div>
    );
  return (
    <form
      hidden={trying}
      className="grid gap-1.5"
      onSubmit={(event) => {
        event.preventDefault();
        if (draft.trim() === text) close();
        else change.mutate({ link: view.link, text: draft }, { onSuccess: close });
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.stopPropagation();
        close();
      }}
    >
      <Label htmlFor={id}>Texto de la pantalla</Label>
      <AutoGrowTextarea id={id} autoFocus value={draft} onChange={(event) => setDraft(event.currentTarget.value)} />
      <p className="m-0 text-xs text-muted-foreground">Lo que va entre llaves es un dato y se conserva.</p>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" disabled={!draft.trim() || change.isPending}>
          Guardar texto
        </Button>
        <Button variant="outline" size="sm" onClick={close}>
          Cancelar
        </Button>
      </div>
    </form>
  );
}

interface Trial {
  component?: MessageComponent;
  channel?: string;
}

/** Only the explicit save button changes the board. A conflicting version leaves no trial to apply. */
function TrialReview({
  board,
  link,
  trial,
  change,
  close,
}: {
  board: BoardView;
  link: string;
  trial: Trial;
  change: Change;
  close: () => void;
}) {
  const preview = useSceneImpact(board.id, { version: board.version, link, ...trial });
  const client = useQueryClient();
  const action = useRef<HTMLButtonElement>(null);
  const retrying = useRef(false);
  useEffect(() => {
    if (retrying.current && !preview.isFetching && action.current) {
      retrying.current = false;
      if (document.activeElement === document.body) action.current.focus();
    }
  }, [preview.isFetching, preview.isSuccess, preview.errorUpdatedAt]);
  const conflict = preview.error instanceof ApiError && preview.error.status === 409;
  const cancel = (
    <Button variant="outline" size="sm" disabled={change.isPending} onClick={close}>
      Cancelar
    </Button>
  );
  return (
    <div aria-live="polite">
      {preview.isError ? (
        <ApiErrorNotice
          title="No se pudo comprobar el cambio."
          error={preview.error}
          retryRef={action}
          onRetry={() => {
            retrying.current = true;
            void (conflict
              ? client.invalidateQueries({ queryKey: scenesKey(board.id), exact: true })
              : preview.refetch());
          }}
        />
      ) : preview.isPending || preview.isFetching ? (
        <p role="status" className="m-0 text-sm">
          Comprobando las vistas…
        </p>
      ) : (
        <SceneEffects impact={preview.data} total={board.scenes.length}>
          <div className="flex flex-wrap gap-1.5">
            <Button
              size="sm"
              ref={action}
              className="w-fit"
              disabled={change.isPending}
              onClick={() => change.mutate({ link, ...trial }, { onSuccess: close })}
            >
              Guardar cambios
            </Button>
            {cancel}
          </div>
        </SceneEffects>
      )}
      {preview.isError || preview.isPending || preview.isFetching ? cancel : null}
    </div>
  );
}

function SceneItem({ board, view, change }: { board: BoardView; view: SceneView; change: Change }) {
  const review = useReview();
  const asked = useReviewValue((state) => state.sceneAsked);
  const row = useRef<HTMLLIElement>(null);
  const heading = useRef<HTMLButtonElement>(null);
  const { scene, link, heard } = view;
  const values = scene.case === undefined ? {} : (board.cases[scene.case]?.values ?? {});
  const pieces = representationsOf(scene);
  const opener = useRef<HTMLSelectElement | null>(null);
  const [choice, setChoice] = useState<(Trial & { version: string }) | null>(null);
  const trial = choice?.version === board.version ? choice : null;
  const returnToSelector = useRef(false);
  const cancelTrial = () => {
    returnToSelector.current = true;
    setChoice(null);
  };
  useEffect(() => {
    // A successful save replaces the board before the selector is enabled again.
    if (!returnToSelector.current || change.isPending || choice !== null) return;
    returnToSelector.current = false;
    if (document.activeElement === document.body) opener.current?.focus();
  }, [change.isPending, choice]);
  const choose = (next: Trial) => {
    const component = next.component ?? trial?.component ?? scene.component;
    const channel = next.channel ?? trial?.channel ?? String(scene.screen?.channel ?? "");
    setChoice(
      component === scene.component && channel === scene.screen?.channel
        ? null
        : {
            version: board.version,
            ...(component === scene.component ? {} : { component: component as MessageComponent }),
            ...(channel === scene.screen?.channel ? {} : { channel }),
          },
    );
  };
  const isAsked = asked?.link === link;

  useEffect(() => {
    if (!isAsked) return;
    row.current?.scrollIntoView?.({ block: "nearest" });
    heading.current?.focus({ preventScroll: true });
  }, [asked, isAsked]);

  return (
    <li
      ref={row}
      data-scene={link}
      className={cn("border-b py-4 last:border-b-0", isAsked && "border-l-3 border-l-primary pl-2")}
    >
      <Button
        ref={heading}
        variant="ghost"
        className="h-auto w-full items-start justify-start gap-3 px-1 py-1.5 text-left leading-snug whitespace-normal"
        disabled={!heard}
        aria-label={heard ? `Ver en el video «${link}»` : undefined}
        onClick={() => {
          if (!heard) return;
          review.uncover();
          review.playback.seek(heard.from);
          review.playback.play();
        }}
      >
        <span className="flex flex-none items-center gap-1 text-xs text-muted-foreground tabular-nums">
          <Play aria-hidden="true" />
          {heard ? clockTime(heard.from) : "–"}
        </span>
        <span className="[overflow-wrap:anywhere]">«{link}»</span>
      </Button>
      <div className="mt-2 flex gap-3 px-1">
        <PreviewImage vid={board.id} view={view} />
        <div className="grid min-w-0 flex-1 content-start gap-2.5">
          {trial ? (
            <p className="m-0 text-xs text-muted-foreground">
              Versión guardada · {COMPONENT_NAMES[scene.component]}
              {scene.screen?.channel
                ? ` · ${CHANNEL_NAMES[scene.screen.channel as Channel] ?? scene.screen.channel}`
                : ""}
            </p>
          ) : null}
          <PreviewState view={view} />
          {pieces.length ? (
            <>
              <div className="flex flex-wrap gap-2">
                <SelectField
                  onFocus={(event) => {
                    opener.current = event.currentTarget;
                  }}
                  aria-label={`Cómo se muestra «${link}»`}
                  value={trial?.component ?? scene.component}
                  disabled={change.isPending || pieces.length < 2}
                  options={pieces.map((piece) => ({ value: piece, label: COMPONENT_NAMES[piece]! }))}
                  onValueChange={(component) => choose({ component: component as MessageComponent })}
                />
                <SelectField
                  onFocus={(event) => {
                    opener.current = event.currentTarget;
                  }}
                  aria-label={`Canal de «${link}»`}
                  value={trial?.channel ?? String(scene.screen?.channel ?? "")}
                  disabled={change.isPending}
                  options={CHANNEL_OPTIONS}
                  onValueChange={(channel) => choose({ channel })}
                />
              </div>
              <SceneText view={view} values={values} change={change} trying={!!trial} />
              {trial ? (
                <TrialReview board={board} link={link} trial={trial} change={change} close={cancelTrial} />
              ) : null}
            </>
          ) : (
            <p className="m-0 text-sm">{COMPONENT_NAMES[scene.component] ?? scene.component}</p>
          )}
          <details className="text-xs leading-snug text-muted-foreground">
            <summary className="w-fit cursor-pointer select-none hover:text-foreground">Qué pasa en la escena</summary>
            <p className="mt-1.5 mb-0">{String(scene.action ?? "")}</p>
            <p className="mt-1 mb-0">Se entiende: {String(scene.result ?? "")}</p>
          </details>
        </div>
      </div>
    </li>
  );
}

const tellUnprotected = {
  onError: (error: unknown) => notify.error(`No se pudo cambiar la protección. ${reasonForPerson(error)}`),
};

interface ValueRowProps {
  board: BoardView;
  caseName: string;
  field: string;
  value: string;
  change: Change;
  protections: ReturnType<typeof useProtections>;
}

/** One datum: its value, the scenes that show it before changing it, and its lock. */
function ValueRow({ board, caseName, field, value, change, protections }: ValueRowProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const id = useId();
  const opener = useRef<HTMLButtonElement>(null);
  const links = appearancesOf(board, caseName, field).map(linkOf);
  const protectedBy = protections.protections.find(
    ({ mode, part, quote }: Protection) => mode === "words" && part === "value" && quote === value,
  );
  const saving = protections.add.isPending || protections.remove.isPending;
  const close = () => {
    setDraft(null);
    focusSoon(opener);
  };
  return (
    <li className="border-b py-2 last:border-b-0">
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1 text-sm [overflow-wrap:anywhere]">
          <span className="text-muted-foreground">{field}</span> <b>{value}</b>
        </span>
        <Button
          ref={opener}
          variant="ghost"
          size="sm"
          disabled={!!protectedBy}
          aria-label={`Cambiar ${field}`}
          aria-expanded={draft !== null}
          onClick={() => (draft === null ? setDraft(value) : close())}
        >
          Cambiar
        </Button>
        <IconButton
          label={protectedBy ? `Desbloquear ${field}` : `Proteger ${field}`}
          icon={protectedBy ? <Lock /> : <LockOpen />}
          size="icon-sm"
          aria-pressed={!!protectedBy}
          disabled={saving}
          onClick={() => {
            if (protectedBy) protections.remove.mutate(protectedBy.id, tellUnprotected);
            else
              protections.add.mutate(
                { id: newContentId(), mode: "words", field: valueFieldId(caseName, field), quote: value },
                tellUnprotected,
              );
          }}
        />
      </div>
      {draft === null ? null : (
        <form
          className="mt-1.5 mb-2 grid gap-1.5"
          onSubmit={(event) => {
            event.preventDefault();
            if (draft.trim() === value) close();
            else change.mutate({ case: caseName, field, value: draft, links }, { onSuccess: close });
          }}
          onKeyDown={(event) => {
            if (event.key !== "Escape") return;
            event.stopPropagation();
            close();
          }}
        >
          <Label htmlFor={id}>Nuevo valor de {field}</Label>
          <TextInput id={id} autoFocus value={draft} onChange={(event) => setDraft(event.currentTarget.value)} />
          <p className="m-0 text-xs text-muted-foreground [overflow-wrap:anywhere]">
            {links.length ? `Se ve en ${listed(links.map((link) => `«${link}»`))}.` : "Ninguna escena lo muestra."}
          </p>
          {links.length > 0 && draft.trim() && draft.trim() !== value ? (
            <p className="m-0 text-xs">
              Al guardar, revisá las vistas de esas escenas. Podés reutilizarlas si ya existen para ese valor.
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" size="sm" disabled={!draft.trim() || change.isPending}>
              {links.length ? `Cambiar en ${inScenes(links.length)}` : "Cambiar"}
            </Button>
            <Button variant="outline" size="sm" onClick={close}>
              Cancelar
            </Button>
          </div>
        </form>
      )}
    </li>
  );
}

function Board({ board }: { board: BoardView }) {
  const api = useApi();
  const { meta } = useVideoMeta();
  const target = scenesTarget(board.id);
  const change = useSceneChange(board);
  const protections = useProtections(target);
  const history = useQuery(historyQuery(api, target));
  const scenes = useSceneBoard();
  const [versions, setVersions] = useState<{ open: boolean; proposal: string | null }>({ open: false, proposal: null });
  const openerId = useId();
  const proposal = history.data?.candidates[0];
  const outdated = board.views.filter(({ preview }) => preview?.changed.length).length;
  return (
    <div className="flex flex-col py-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <Button
          variant="outline"
          size="sm"
          disabled={board.undo === null || change.isPending}
          onClick={() => change.mutate("undo")}
        >
          <Undo2 aria-hidden="true" />
          Deshacer
        </Button>
        <Button id={openerId} variant="ghost" size="sm" onClick={() => setVersions({ open: true, proposal: null })}>
          <History aria-hidden="true" />
          Versiones
        </Button>
        <span role="status" className="text-xs text-muted-foreground">
          {change.isPending ? "Guardando…" : ""}
        </span>
      </div>
      {proposal ? (
        <Notice
          title="Faro propone otro cambio en las escenas"
          action={
            <Button variant="outline" size="sm" onClick={() => setVersions({ open: true, proposal: proposal.id })}>
              Ver propuesta
            </Button>
          }
        />
      ) : null}
      {board.views.some(({ otherVoice }) => otherVoice) ? (
        <Notice tone="warning" title="La voz del borrador ya no es la de este video">
          Los tiempos de las escenas son de la voz nueva. El video sigue con la anterior.
        </Notice>
      ) : null}
      {outdated ? (
        <p className="mt-3 mb-0 text-xs leading-snug text-muted-foreground">
          {outdated === 1
            ? "1 vista previa quedó vieja. Pedile a Claude que la actualice."
            : `${outdated} vistas previas quedaron viejas. Pedile a Claude que las actualice.`}
        </p>
      ) : null}
      <ul aria-label="Escenas" className="m-0 list-none p-0">
        {board.views.map((view) => (
          <SceneItem key={view.link} board={board} view={view} change={change} />
        ))}
      </ul>
      {Object.entries(board.cases).map(([name, { concept, values }]) => (
        <section key={name} aria-label={`Datos de ${concept}`} className="mt-5">
          <h3 className="m-0 text-sm font-semibold [overflow-wrap:anywhere]">{concept}</h3>
          <ul className="m-0 list-none p-0">
            {Object.entries(values).map(([field, value]) => (
              <ValueRow
                key={field}
                board={board}
                caseName={name}
                field={field}
                value={value}
                change={change}
                protections={protections}
              />
            ))}
          </ul>
        </section>
      ))}
      <DocumentHistoryDialog
        open={versions.open}
        onOpenChange={(open) => setVersions({ ...versions, open })}
        target={target}
        documentName={meta.title ?? ""}
        approved={false}
        proposal={versions.proposal}
        openerId={openerId}
        onChanged={async () => {
          await scenes.refetch();
        }}
      />
    </div>
  );
}

export function ScenesPane() {
  const board = useSceneBoard();
  if (board.isPending)
    return (
      <div className="flex flex-col gap-3 py-3" aria-busy="true" aria-label="Cargando las escenas">
        <Skeleton className="h-8 w-2/3" />
        <Skeleton className="h-44 w-full" />
        <Skeleton className="h-44 w-full" />
      </div>
    );
  if (board.isError)
    return (
      <ApiErrorNotice
        title="No se pudieron leer las escenas."
        error={board.error}
        onRetry={() => void board.refetch()}
      />
    );
  return <Board board={board.data} />;
}
