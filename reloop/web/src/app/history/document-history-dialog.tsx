/**
 * The versions of an idea or a script, over the page and without touching it: which ones there are, what changed between
 * any two and how to bring one back, whole or a phrase. Everything that changes the document goes through a preview, and
 * the only button that writes says which version it makes. A failed or late answer leaves the document as it was.
 */
import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "cn";
import { useIsMutating, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeftRight, ChevronRight, History } from "lucide-react";
import { SceneEffects } from "./scene-impact.tsx";
import { newContentId } from "../../comun/content-id.ts";
import { openComments } from "../../comun/document-comments.ts";
import { canonical, comparePieces, picksFor, type PassageChange, type WordRun } from "../../comun/document-diff.ts";
import type { Pick, PiecePlace } from "../../comun/document-pieces.ts";
import {
  setOf,
  type ApplyRequest,
  type DocumentHistory,
  type Revision,
  type RevisionContent,
} from "../../comun/revisions.ts";
import { Button, IconButton } from "../../ui/button.tsx";
import { Dialog } from "../../ui/dialog.tsx";
import { Label, SelectField } from "../../ui/fields.tsx";
import { Notice } from "../../ui/notice.tsx";
import { useCompactLayout } from "../../ui/responsive.ts";
import { Skeleton } from "../../ui/skeleton.tsx";
import { Toggle } from "../../ui/toggle.tsx";
import { notify } from "../../ui/toaster.tsx";
import { ApiError } from "../api/api-client.ts";
import { useApi } from "../api/api-context.tsx";
import { ApiErrorNotice, reasonForPerson } from "../components/api-error-notice.tsx";
import { formatScriptDate } from "../routes/preproduction/script-text.ts";
import {
  authorName,
  namedVersion,
  nextNumber,
  openVersion,
  originText,
  previousOf,
  readablePieces,
  versionName,
  type VersionRef,
  optionTitle,
} from "./history-model.ts";
import {
  candidateQuery,
  historyKeys,
  historyQuery,
  previewQuery,
  revisionQuery,
  type HistoryTarget,
} from "./history-queries.ts";
import type { LinkedChanges } from "./linked-changes.ts";
import { ProtectedReview } from "./protected-review.tsx";
import {
  CombinationFooter,
  OptionBar,
  optionsWith,
  partsOf,
  useCombineOptions,
  useFavoriteOption,
  type Combination,
} from "./option-bar.tsx";
import { addressedComments } from "./addressed-comments.ts";
import { PlaceField } from "./place-field.tsx";
import { optionPicks, placedPicks, waitingPhrase, type WaitingPhrase } from "./proposal-picks.ts";
import { NOTHING_DECIDED, ProposalReview, type ProposalDecisions } from "./proposal-review.tsx";
import { VersionFiguresTable } from "./version-figures.tsx";
import { AcceptedOrigin, ExploreVersion, Origins, PromiseCheck, type ProposalRequest } from "./creative-paths.tsx";
import { Timeline, TimelineEntry } from "../../ui/timeline.tsx";
import { FavoriteToggle, useChangeMark, VersionNotes } from "./version-marks.tsx";
import { ScriptPreview } from "./script-preview.tsx";
import { VersionComparison, Words, type ComparisonLayout, type PassageNote } from "./version-comparison.tsx";

/** What the person asked to bring, before it is written. */
interface Recovery {
  /** One per decision. Trying again after a lost answer repeats it, so it never makes two versions. */
  request: string;
  /** The document it was chosen over. Its places mean nothing in another one. */
  expected: string;
  title: string;
  source: ApplyRequest["source"];
  picks?: Pick[] | undefined;
  /** The changes that go in without the one they were written with. */
  split?: LinkedChanges[];
  /** The phrase that waits for a place. */
  pending?: WaitingPhrase & { runs: WordRun[] };
}
type RecoveryAsk = Omit<Recovery, "request" | "expected">;
type View =
  | { name: "compare" }
  | { name: "proposal"; candidate: string; /** From another option: the arrows keep the focus. */ passing?: boolean }
  | { name: "recover"; recovery: Recovery; back: View };

/** Fields of an idea that are a receipt of what happened: they are shown and never brought back. */
const RECEIPTS: ReadonlySet<string> = new Set(["raw", "merges"]);

const parseVersion = (value: string): VersionRef => (value === "now" ? "now" : Number(value));
const when = (at: string) => formatScriptDate(Date.parse(at) / 1000);

export interface DocumentHistoryProps {
  target: HistoryTarget;
  /** How the document is called, already as plain text. */
  documentName: string;
  /** Whether bringing other words back sends it to review again. */
  approved: boolean;
  /** The document changed: the page brings it again. */
  onChanged: () => void | Promise<void>;
  /** Asks Faro about the document and answers whether it was sent. Absent where nobody can be asked. */
  onAsk?: ((request: string) => Promise<boolean>) | undefined;
  /** Asks Faro for another take on a proposal and answers whether it was sent. */
  onVariant?: ((request: string, source: ProposalRequest) => Promise<boolean>) | undefined;
  /** Opens on this proposal instead of the last changes. */
  proposal?: string | null;
  /** Opens on what changed since this version. */
  revision?: number | null;
  /** What was said about a phrase of that version. */
  note?: PassageNote | null;
  /** The button that opens it. Saving a version draws the page again, and the focus has to go back there. */
  openerId: string;
}

const APPLYING = ["history", "apply"] as const;

/** The dialog. It keeps nothing once closed: opening it again starts from what is open now. */
export function DocumentHistoryDialog({
  open,
  onOpenChange,
  ...props
}: DocumentHistoryProps & { open: boolean; onOpenChange: (open: boolean) => void }) {
  const applying = useIsMutating({ mutationKey: APPLYING }) > 0;
  function change(next: boolean): void {
    // what is written while a version is being saved would be replaced by it
    if (!next && applying) return;
    // Escape unmounts the editor before its normal blur can save the last edit.
    const field = document.activeElement;
    if (!next && field instanceof HTMLElement && field.hasAttribute("data-version-mark")) field.blur();
    onOpenChange(next);
  }
  return (
    <Dialog
      open={open}
      onOpenChange={change}
      onCloseAutoFocus={(event) => {
        event.preventDefault();
        if (document.activeElement === document.body) document.getElementById(props.openerId)?.focus();
      }}
      size="large"
      title="Versiones"
      description={props.documentName}
    >
      {open ? <HistoryBody {...props} /> : null}
    </Dialog>
  );
}

function HistoryBody({
  target,
  approved,
  onChanged,
  onAsk,
  onVariant,
  proposal,
  revision: opened,
  note,
}: DocumentHistoryProps) {
  const api = useApi();
  const queryClient = useQueryClient();
  const compact = useCompactLayout();
  const history = useQuery({ ...historyQuery(api, target), refetchOnMount: "always" });
  const [chosen, setChosen] = useState<{ from: VersionRef; to: VersionRef } | null>(
    opened ? { from: opened, to: "now" } : null,
  );
  const [view, setView] = useState<View>(proposal ? { name: "proposal", candidate: proposal } : { name: "compare" });
  const [layout, setLayout] = useState<ComparisonLayout>("parallel");
  const [notice, setNotice] = useState<ReactNode>(null);
  // what was decided about each proposal, over the document it was decided on
  const [decisions, setDecisions] = useState<Record<string, ProposalDecisions>>({});
  // the parts of several options that are being put together
  const [combination, setCombination] = useState<Combination | null>(null);
  const scroller = useRef<HTMLElement | null>(null);
  const comparisonTop = useRef(0);
  // a preview starts from its title, and going back returns to the row that was being read
  useLayoutEffect(() => {
    if (view.name === "compare") scroller.current?.scrollTo?.({ top: comparisonTop.current });
    else if (view.name === "proposal" && view.passing) scroller.current?.scrollTo?.({ top: 0 });
    else scroller.current?.querySelector<HTMLElement>("[data-view-title]")?.focus();
  }, [view]);

  const data = history.data;
  const now = data ? openVersion(data) : "now";
  // another tab may confirm the draft that was being compared: it is the last version now
  const settled = (one: VersionRef) => (one === "now" ? now : one);
  const pair = chosen
    ? { from: settled(chosen.from), to: settled(chosen.to) }
    : data
      ? { from: previousOf(data, now), to: now }
      : { from: now, to: now };
  const openedVersion = data?.version ?? "";
  const last = data?.revisions[0]?.number;

  const refresh = () => queryClient.invalidateQueries({ queryKey: historyKeys.list(target) });
  function compare(from: VersionRef, to: VersionRef): void {
    comparisonTop.current = 0;
    setChosen({ from, to });
    setView({ name: "compare" });
    setNotice(null);
  }

  const confirm = useMutation({
    mutationKey: ["history", "confirm"],
    mutationFn: () =>
      api.call(api.rpc.api.history[":kind"][":id"].$post({ param: { kind: target.kind, id: target.id } })),
    onSuccess: async (revision) => {
      await refresh();
      setChosen(null);
      setNotice(<SavedNotice number={revision.number} />);
    },
    onError: (error) => notify.error(`No se pudo guardar la versión: ${reasonForPerson(error)}`),
  });
  const changeMark = useChangeMark(target);
  const markOption = useFavoriteOption(target);
  const askVariant = useMutation({
    mutationKey: ["history", "variant"],
    mutationFn: ({ request, candidate }: { request: string; candidate: string }) =>
      onVariant ? onVariant(request, { variantOf: candidate }) : Promise.resolve(false),
    onSuccess: (sent) => {
      if (sent)
        setNotice(
          <Notice tone="success" title="Le pediste otra variante a Faro.">
            Cuando esté, se suma a estas opciones.
          </Notice>,
        );
    },
  });
  const combine = useCombineOptions(target, async (candidate) => {
    await refresh();
    setCombination(null);
    setView({ name: "proposal", candidate: candidate.id });
    setNotice(
      <Notice tone="success" title="Armaste una opción nueva con esas partes.">
        El texto y las otras opciones siguen como estaban.
      </Notice>,
    );
  });
  const discard = useMutation({
    mutationKey: ["history", "discard"],
    mutationFn: (candidate: string) =>
      api.call(
        api.rpc.api.history[":kind"][":id"].candidates[":candidate"].$delete({
          param: { kind: target.kind, id: target.id, candidate },
        }),
      ),
    onSuccess: async (_discarded, candidate) => {
      const next = data && optionsWith(data, candidate).find(({ id }) => id !== candidate);
      await refresh();
      setView(next ? { name: "proposal", candidate: next.id } : { name: "compare" });
      setNotice(<Notice tone="success" title="Descartaste la propuesta. El texto quedó como estaba." />);
    },
    onError: (error) => notify.error(`No se pudo descartar: ${reasonForPerson(error)}`),
  });

  if (!data)
    return history.isError ? (
      <ApiErrorNotice
        title="No se pudieron traer las versiones."
        error={history.error}
        onRetry={() => void history.refetch()}
      />
    ) : (
      <div aria-busy="true" aria-label="Cargando las versiones" className="grid content-start gap-4">
        <Skeleton className="h-9 w-64" />
        <Skeleton className="h-16 w-full" />
        <Skeleton className="h-16 w-full" />
      </div>
    );

  function recover(ask: RecoveryAsk, back: View, expected = openedVersion): void {
    if (view.name === "compare") comparisonTop.current = scroller.current?.scrollTop ?? 0;
    setNotice(null);
    setView({ name: "recover", recovery: { ...ask, expected, request: newContentId() }, back });
  }

  async function onApplied(revision: Revision, lost: string[], resolved: number): Promise<void> {
    await Promise.all([refresh(), onChanged()]);
    const before = revision.base;
    comparisonTop.current = 0;
    setChosen(before ? { from: before, to: revision.number } : null);
    setView({ name: "compare" });
    setNotice(
      <SavedNotice
        number={revision.number}
        lost={lost}
        comments={{
          resolved,
          open: openComments(queryClient.getQueryData<DocumentHistory>(historyKeys.list(target))?.comments ?? [])
            .length,
        }}
        {...(before
          ? {
              onUndo: () =>
                recover(
                  { title: `Deshacer V${revision.number}`, source: { revision: before } },
                  { name: "compare" },
                  revision.draftId ?? "",
                ),
            }
          : {})}
      />,
    );
  }

  async function askAgain(ask: NonNullable<typeof onAsk>, request: string): Promise<void> {
    if (await ask(request)) setNotice(<Notice tone="success" title="Le pediste otra versión de esa parte a Faro." />);
  }

  // an answer with several is named after the first one, which may already be decided
  const selected = data.revisions.find(({ number }) => number === pair.to);
  const requested = view.name === "proposal" ? view.candidate : null;
  const option =
    data.candidates.find(({ id }) => id === requested) ??
    data.candidates.find((one) => setOf(one) === requested) ??
    null;
  const siblings = option ? optionsWith(data, option.id) : [];
  const candidateId = option?.id ?? requested ?? "";

  const options = [
    ...(data.draft ? [{ value: "now", label: compact ? "Ahora" : "Ahora, sin guardar como versión" }] : []),
    ...data.revisions.map(({ number, at, mark }) => ({
      value: String(number),
      label: compact ? versionName(number) : `${namedVersion(number, mark)} · ${when(at)}`,
    })),
  ];

  return (
    <div className="grid min-h-0 grid-rows-[auto_minmax(0,1fr)] gap-x-6 md:grid-cols-[13rem_minmax(0,1fr)] xl:grid-cols-[15rem_minmax(0,1fr)] md:grid-rows-1">
      <VersionList
        history={data}
        folded={compact}
        shown={view.name === "compare" ? pair.to : null}
        openProposal={view.name === "proposal" ? candidateId : null}
        saving={confirm.isPending}
        onSave={() => confirm.mutate()}
        onFavorite={(number, favorite) => changeMark.mutate({ number, change: { favorite } })}
        onShow={(version) => compare(previousOf(data, version), version)}
        onProposal={(candidate) => {
          setNotice(null);
          setCombination(null);
          setView({ name: "proposal", candidate });
        }}
      />
      <section ref={scroller} aria-label="Comparación" className="min-h-0 overflow-y-auto overscroll-contain px-1">
        <div className={cn("pb-6", view.name !== "compare" && "max-w-[56rem]")}>
          {notice}
          {option && view.name === "proposal" ? (
            <OptionBar
              option={option}
              options={siblings}
              combining={!!combination}
              asking={askVariant.isPending}
              onShow={(candidate) => {
                setNotice(null);
                setView({ name: "proposal", candidate, passing: true });
              }}
              onFavorite={(favorite) => markOption.mutate({ id: option.id, favorite })}
              onVariant={
                onVariant &&
                (() =>
                  askVariant.mutate({
                    request: `Dame otra variante de esta opción: «${optionTitle(option)}».`,
                    candidate: option.id,
                  }))
              }
              onCombining={() => setCombination({ id: newContentId(), parts: {} })}
            />
          ) : null}
          {view.name === "compare" ? (
            <>
              <div className="grid min-w-0 items-start gap-x-8 gap-y-6 xl:grid-cols-[minmax(0,1fr)_20rem]">
                <div className="min-w-0">
                  <PairPicker
                    options={options}
                    from={String(pair.from)}
                    to={String(pair.to)}
                    onChange={(from, to) => compare(parseVersion(from), parseVersion(to))}
                  />
                  <Comparison
                    key={`${pair.from}-${pair.to}`}
                    target={target}
                    history={data}
                    {...pair}
                    layout={layout}
                    note={note && pair.from === opened ? note : undefined}
                    onLayoutChange={setLayout}
                    onRecover={(asked) => recover(asked, { name: "compare" })}
                    isLast={(version) => version === "now" || (!data.draft && version === last)}
                  />
                </div>
                <aside
                  aria-label="Detalles de las versiones"
                  className="min-w-0 border-t border-border pt-4 xl:border-t-0 xl:border-l xl:pt-0 xl:pl-5"
                >
                  <h3 className="m-0 text-sm font-semibold">
                    {pair.from === pair.to
                      ? `Detalles de ${versionName(pair.to)}`
                      : `Comparación de ${versionName(pair.from)} con ${versionName(pair.to)}`}
                  </h3>
                  {target.kind === "scenes" || pair.from === pair.to ? null : (
                    <VersionFiguresTable target={target} version={data.version} {...pair} />
                  )}
                  <div className="mt-4 border-t border-border pt-2">
                    {pair.to === "now" ? null : (
                      <VersionNotes
                        key={`notes-${pair.to}`}
                        number={pair.to}
                        mark={selected?.mark}
                        onChange={(change) => changeMark.mutateAsync({ number: Number(pair.to), change })}
                      />
                    )}
                    {selected?.source?.candidate ? (
                      <AcceptedOrigin key={selected.source.candidate} id={selected.source.candidate} target={target} />
                    ) : null}
                    {pair.to !== "now" && onVariant ? (
                      <ExploreVersion key={`explore-${pair.to}`} number={pair.to} ask={onVariant} />
                    ) : null}
                  </div>
                </aside>
              </div>
            </>
          ) : view.name === "proposal" ? (
            <Proposal
              key={candidateId}
              target={target}
              history={data}
              candidateId={candidateId}
              title={option ? optionTitle(option) : "Propuesta"}
              layout={layout}
              onLayoutChange={setLayout}
              decided={
                combination
                  ? (combination.parts[candidateId] ?? NOTHING_DECIDED)
                  : (decisions[`${candidateId}:${openedVersion}`] ?? NOTHING_DECIDED)
              }
              onDecide={(decided, picks) => {
                if (combination)
                  setCombination({
                    id: newContentId(),
                    parts: { ...combination.parts, [candidateId]: { ...decided, picks } },
                  });
                else setDecisions((all) => ({ ...all, [`${candidateId}:${openedVersion}`]: decided }));
              }}
              combination={
                combination ? (
                  <CombinationFooter
                    combination={combination}
                    options={siblings}
                    pending={combine.isPending}
                    onCombine={() =>
                      combine.mutate({
                        id: combination.id,
                        parts: partsOf(combination, siblings).map((part) => ({
                          candidate: part.option.id,
                          picks: part.picks,
                        })),
                      })
                    }
                    onCancel={() => setCombination(null)}
                  />
                ) : undefined
              }
              discarding={discard.isPending}
              onDiscard={() => discard.mutate(candidateId)}
              onPreview={(picks, split) =>
                recover({ title: "Así queda con la propuesta", source: { candidate: candidateId }, picks, split }, view)
              }
              onAskAgain={onAsk && ((request) => void askAgain(onAsk, request))}
            />
          ) : (
            <RecoveryPreview
              key={view.recovery.request}
              target={target}
              history={data}
              recovery={view.recovery}
              approved={approved}
              layout={layout}
              onLayoutChange={setLayout}
              onBack={() => setView(view.back)}
              onApplied={onApplied}
              onOutdated={async () => {
                await refresh();
                setView(view.back);
                setNotice(
                  <Notice tone="warning" title="El documento cambió mientras elegías.">
                    Mirá cómo está ahora y elegí de nuevo.
                  </Notice>,
                );
              }}
            />
          )}
        </div>
      </section>
    </div>
  );
}

function SavedNotice({
  number,
  lost = [],
  comments = { resolved: 0, open: 0 },
  onUndo,
}: {
  number: number;
  lost?: string[];
  /** The comments this version resolved and the ones that are left. */
  comments?: { resolved: number; open: number };
  onUndo?: () => void;
}) {
  const { resolved, open } = comments;
  const said = [
    ...(lost.length ? [`Quedó afuera: ${lost.join(". ")}.`] : []),
    ...(resolved ? [resolved === 1 ? "Resolviste un comentario." : `Resolviste ${resolved} comentarios.`] : []),
    ...(open ? [open === 1 ? "Queda uno abierto." : `Quedan ${open} abiertos.`] : []),
  ];
  return (
    <Notice
      tone="success"
      title={`Guardaste V${number}. Las anteriores siguen en la lista.`}
      action={
        onUndo ? (
          <Button variant="outline" size="sm" onClick={onUndo}>
            Deshacer
          </Button>
        ) : undefined
      }
    >
      {lost.length || resolved ? said.join(" ") : null}
    </Notice>
  );
}

const ROW =
  "w-full rounded-sm px-2 py-1.5 text-left hover:bg-muted focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring aria-[current=true]:bg-muted";

function VersionList({
  history,
  folded,
  shown,
  openProposal,
  saving,
  onSave,
  onFavorite,
  onShow,
  onProposal,
}: {
  history: DocumentHistory;
  folded: boolean;
  shown: VersionRef | null;
  openProposal: string | null;
  saving: boolean;
  onSave: () => void;
  onFavorite: (number: number, favorite: boolean) => void;
  onShow: (version: VersionRef) => void;
  onProposal: (candidate: string) => void;
}) {
  const { draft, revisions, candidates } = history;
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const favorites = revisions.filter(({ mark }) => mark?.favorite);
  // without any, the filter goes away and the whole list comes back
  const filtered = onlyFavorites && favorites.length > 0;
  const row = (version: VersionRef, title: string, detail: string, star?: ReactNode) => (
    <TimelineEntry key={version} step={version === "now" ? revisions.length + 1 : version} current={shown === version}>
      <button
        type="button"
        className={cn(ROW, "min-w-0 wrap-anywhere aria-[current=true]:bg-primary/10")}
        aria-current={shown === version}
        onClick={() => onShow(version)}
      >
        <span className="block text-sm font-medium">{title}</span>
        <span className="block text-xs text-muted-foreground">{detail}</span>
      </button>
      {star}
    </TimelineEntry>
  );
  return (
    <div className="min-h-0 overflow-y-auto overscroll-contain max-md:mb-3 max-md:max-h-[40svh]">
      {draft ? (
        <Button className="mb-3" size="sm" variant="outline" disabled={saving} onClick={onSave}>
          {saving ? "Guardando…" : "Guardar versión"}
        </Button>
      ) : null}
      {candidates.length ? (
        <>
          <h3 className="m-0 px-2 text-xs text-muted-foreground">Propuestas pendientes</h3>
          <ul className="m-0 mb-3 list-none p-0">
            {candidates.map((one) => (
              <li key={one.id}>
                <button
                  type="button"
                  className={ROW}
                  aria-current={openProposal === one.id}
                  onClick={() => onProposal(one.id)}
                >
                  <span className="block text-sm font-medium">{optionTitle(one)}</span>
                  <span className="block text-xs text-muted-foreground">
                    {one.favorite ? "Favorita · " : ""}
                    {authorName(one.author)} · {when(one.at)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {candidates.length && !folded ? <h3 className="m-0 mb-1 px-2 text-xs text-muted-foreground">Historial</h3> : null}
      <details className="group/versions" open={!folded}>
        <summary
          className={cn(
            "flex items-center gap-1 list-none [&::-webkit-details-marker]:hidden w-fit cursor-pointer rounded-sm px-2 py-1 text-xs text-muted-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
            !folded && "sr-only",
          )}
        >
          <ChevronRight aria-hidden="true" className="size-4 group-open/versions:rotate-90" />
          {revisions.length === 1 ? "1 versión" : `${revisions.length} versiones`}
        </summary>
        {favorites.length ? (
          <Toggle size="sm" className="mb-1" pressed={onlyFavorites} onPressedChange={setOnlyFavorites}>
            Solo favoritas
          </Toggle>
        ) : null}
        <Timeline label="Versiones">
          {draft && !filtered
            ? row("now", "Ahora", `${authorName(draft.author)} · ${when(draft.at)} · Sin guardar como versión`)
            : null}
          {(filtered ? favorites : revisions).map((revision) =>
            row(
              revision.number,
              namedVersion(revision.number, revision.mark),
              `${authorName(revision.author)} · ${when(revision.at)}${revision.author ? ` · ${originText(revision)}` : ""}`,
              <FavoriteToggle
                name={`la ${versionName(revision.number)}`}
                favorite={!!revision.mark?.favorite}
                onChange={(favorite) => onFavorite(revision.number, favorite)}
              />,
            ),
          )}
        </Timeline>
      </details>
    </div>
  );
}

function PairPicker({
  options,
  from,
  to,
  onChange,
}: {
  options: { value: string; label: string }[];
  from: string;
  to: string;
  onChange: (from: string, to: string) => void;
}) {
  const id = useId();
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-end gap-2">
      <div className="grid min-w-0 gap-1">
        <Label htmlFor={`${id}-from`}>Desde</Label>
        <SelectField
          id={`${id}-from`}
          compact
          className="min-w-0 w-full"
          options={options}
          value={from}
          onValueChange={(next) => onChange(next, to)}
        />
      </div>
      <IconButton
        label="Invertir la comparación"
        icon={<ArrowLeftRight />}
        size="icon-sm"
        disabled={from === to}
        onClick={() => onChange(to, from)}
      />
      <div className="grid min-w-0 gap-1">
        <Label htmlFor={`${id}-to`}>Hasta</Label>
        <SelectField
          id={`${id}-to`}
          compact
          className="min-w-0 w-full"
          options={options}
          value={to}
          onValueChange={(next) => onChange(from, next)}
        />
      </div>
    </div>
  );
}

/** The text of a version: the open one comes with the history, and a confirmed one is asked for. */
function useVersionContent(target: HistoryTarget, history: DocumentHistory, version: VersionRef) {
  const api = useApi();
  const number = version === "now" ? 0 : version;
  const revision = useQuery({ ...revisionQuery(api, target, number), enabled: version !== "now" });
  const content = version === "now" ? history.draft?.content : revision.data?.content;
  return {
    content,
    error: revision.error,
    retry: () => {
      if (version !== "now") void revision.refetch();
    },
  };
}

/** What waits for the texts of a comparison, or says why they did not come. */
function Loading({ error, retry }: { error: unknown; retry: () => void }) {
  if (error) return <ApiErrorNotice title="No se pudo traer esa versión." error={error} onRetry={retry} />;
  return (
    <div aria-busy="true" aria-label="Cargando la comparación" className="mt-4 grid gap-3">
      <Skeleton className="h-6 w-full" />
      <Skeleton className="h-6 w-full" />
      <Skeleton className="h-6 w-2/3" />
    </div>
  );
}

function Comparison({
  target,
  history,
  from,
  to,
  layout,
  onLayoutChange,
  onRecover,
  isLast,
  note,
}: {
  target: HistoryTarget;
  history: DocumentHistory;
  from: VersionRef;
  to: VersionRef;
  layout: ComparisonLayout;
  onLayoutChange: (layout: ComparisonLayout) => void;
  onRecover: (asked: RecoveryAsk) => void;
  isLast: (version: VersionRef) => boolean;
  note?: PassageNote | undefined;
}) {
  const before = useVersionContent(target, history, from);
  const after = useVersionContent(target, history, to);
  const open = useVersionContent(target, history, openVersion(history));
  if (!before.content || !after.content || !open.content) {
    const failed = [before, after, open].find(({ error }) => error);
    return <Loading error={failed?.error} retry={failed?.retry ?? before.retry} />;
  }
  const kind = target.kind;
  const first = readablePieces(kind, before.content);
  const second = readablePieces(kind, after.content);
  const current = readablePieces(kind, open.content);
  const sides = [
    { version: from, pieces: first, index: (change: PassageChange) => change.from },
    { version: to, pieces: second, index: (change: PassageChange) => change.to },
  ].filter(
    ({ version }, position, all) => !isLast(version) && all.findIndex((one) => one.version === version) === position,
  );
  const old = sides.flatMap(({ version }) => (version === "now" ? [] : [version]));

  return (
    <>
      <div className="my-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-border pb-3 [&>div]:mt-0">
        {old.length ? (
          <div className="flex flex-wrap gap-2">
            {old.map((version) => (
              <Button
                key={version}
                variant="outline"
                size="sm"
                onClick={() => onRecover({ title: `Recuperar V${version} entera`, source: { revision: version } })}
              >
                <History aria-hidden="true" />
                Recuperar V{version} entera
              </Button>
            ))}
          </div>
        ) : null}
      </div>
      <VersionComparison
        diff={comparePieces(first, second)}
        before={first}
        after={second}
        note={note}
        layout={layout}
        onLayoutChange={onLayoutChange}
        actions={{
          beside: true,
          passage: (list, change) =>
            sides.map(({ version, pieces, index }) => {
              const position = index(change);
              const source = pieces.lists[list] ?? [];
              const now = current.lists[list] ?? [];
              if (position === null || version === "now") return null;
              // what the open document already says like that has nothing to recover
              if (change.kind !== "moved" && now.some((piece) => canonical(piece) === canonical(source[position])))
                return null;
              return (
                <IconButton
                  key={version}
                  label={`Recuperar de V${version}`}
                  icon={<History />}
                  size="icon-sm"
                  className="pointer-coarse:size-10"
                  onClick={() => {
                    const picks = picksFor(list, source, now, position, change.kind === "moved");
                    onRecover({
                      title: `Recuperar una frase de V${version}`,
                      source: { revision: version },
                      ...(picks
                        ? { picks }
                        : {
                            pending: {
                              ...waitingPhrase(list, source, now, position),
                              runs: [{ kind: "same", text: source[position]!.text }],
                            },
                          }),
                    });
                  }}
                />
              );
            }),
          field: ({ field }) =>
            RECEIPTS.has(field)
              ? null
              : sides.map(({ version, pieces }) =>
                  version === "now" || canonical(pieces.fields[field]) === canonical(current.fields[field]) ? null : (
                    <IconButton
                      key={version}
                      label={`Recuperar de V${version}`}
                      icon={<History />}
                      size="icon-sm"
                      className="pointer-coarse:size-10"
                      onClick={() =>
                        onRecover({
                          title: `Recuperar un dato de V${version}`,
                          source: { revision: version },
                          picks: [{ field }],
                        })
                      }
                    />
                  ),
                ),
        }}
      />
    </>
  );
}

function Proposal({
  target,
  history,
  candidateId,
  title,
  onDecide,
  ...review
}: {
  target: HistoryTarget;
  history: DocumentHistory;
  candidateId: string;
  title: string;
  layout: ComparisonLayout;
  onLayoutChange: (layout: ComparisonLayout) => void;
  onPreview: (picks: Pick[] | undefined, split: LinkedChanges[]) => void;
  onDiscard: () => void;
  onAskAgain?: ((request: string) => void) | undefined;
  discarding: boolean;
  decided: ProposalDecisions;
  /** With what the chosen changes put in the text the proposal was written from. */
  onDecide: (decided: ProposalDecisions, picks: Pick[] | null) => void;
  combination?: ReactNode;
}) {
  const api = useApi();
  const candidate = useQuery(candidateQuery(api, target, candidateId));
  const base = useQuery({
    ...revisionQuery(api, target, candidate.data?.base ?? 0),
    enabled: candidate.data !== undefined,
  });
  const open = useVersionContent(target, history, openVersion(history));
  if (!candidate.data || !base.data || !open.content)
    return (
      <Loading
        error={candidate.error ?? base.error ?? open.error}
        retry={() => {
          void candidate.refetch();
          if (candidate.data) void base.refetch();
          open.retry();
        }}
      />
    );
  const pieces = (content: RevisionContent) => readablePieces(target.kind, content);
  const original = pieces(base.data.content);
  const proposal = pieces(candidate.data.content);
  return (
    <>
      <h3 data-view-title="" tabIndex={-1} className="m-0 text-lg font-medium outline-none">
        {title}
      </h3>
      {title.endsWith(`V${candidate.data.base}`) ? null : (
        <p className="mt-1 mb-0 text-sm text-muted-foreground">Versión de origen · V{candidate.data.base}</p>
      )}
      <Origins origins={candidate.data.origins} />
      <ProposalReview
        {...review}
        original={original}
        proposal={proposal}
        // the parts of several options go over the text they all start from
        current={review.combination ? original : pieces(open.content)}
        addressed={addressedComments(target.kind, candidate.data.addresses, history.comments)}
        late={!review.combination && canonical(base.data.content) !== canonical(open.content)}
        onDecide={(decided) => onDecide(decided, optionPicks(original, proposal, decided.choices, decided.places))}
      />
    </>
  );
}

const isLocked = (error: unknown) => error instanceof ApiError && error.status === 423;
const isConflict = (error: unknown) => error instanceof ApiError && error.status === 409;

function RecoveryPreview({
  target,
  history,
  recovery,
  approved,
  layout,
  onLayoutChange,
  onBack,
  onApplied,
  onOutdated,
}: {
  target: HistoryTarget;
  history: DocumentHistory;
  recovery: Recovery;
  approved: boolean;
  layout: ComparisonLayout;
  onLayoutChange: (layout: ComparisonLayout) => void;
  onBack: () => void;
  onApplied: (revision: Revision, lost: string[], resolved: number) => Promise<void>;
  onOutdated: () => Promise<void>;
}) {
  const api = useApi();
  const [place, setPlace] = useState<PiecePlace | null>(null);
  const [unlocked, setUnlocked] = useState<readonly string[]>([]);
  const { pending } = recovery;
  const picks = pending ? place && placedPicks(pending, place) : recovery.picks;
  const asked = { expected: recovery.expected, source: recovery.source, ...(picks ? { picks } : {}) };
  const open = useVersionContent(target, history, openVersion(history));
  const preview = useQuery({ ...previewQuery(api, target, asked), enabled: picks !== null });
  // a broken condition is only unlocked for the change that is on screen
  const broken = preview.data?.broken ?? [];
  const unlock = broken.map((protection) => protection.id).filter((protection) => unlocked.includes(protection));
  const apply = useMutation({
    mutationKey: APPLYING,
    mutationFn: () =>
      api.call(
        api.rpc.api.history[":kind"][":id"].apply.$post({
          param: { kind: target.kind, id: target.id },
          json: { ...asked, request: recovery.request, ...(unlock.length ? { unlock } : {}) },
        }),
      ) as Promise<{ revision: Revision; lost: string[]; comments: { resolved: number } }>,
    onSuccess: ({ revision, lost, comments }) => onApplied(revision, lost, comments.resolved),
    onError: async (error) => {
      if (isConflict(error)) await onOutdated();
      // protected in another tab meanwhile: the preview says what
      if (isLocked(error)) await preview.refetch();
    },
  });

  // it was saved and the answer got lost: trying again finds it
  const written = apply.isError && history.version === recovery.request;
  const outdated = !apply.isPending && !written && (history.version !== recovery.expected || isConflict(preview.error));

  const cannotCombine = preview.error instanceof ApiError && preview.error.status === 400;

  const current = open.content && readablePieces(target.kind, open.content);
  // without a place there is nothing to save: what is cached is the preview of the whole version
  const shown = picks !== null || !pending ? preview.data : undefined;
  const result = shown && readablePieces(target.kind, shown.content);
  const diff = current && result ? comparePieces(current, result) : null;
  return (
    <>
      <h3 data-view-title="" tabIndex={-1} className="m-0 text-lg font-medium outline-none">
        {recovery.title}
      </h3>
      {pending && current && !outdated && !written ? (
        <div className="mt-3">
          <p className="mt-0 mb-2 text-[15px] text-muted-foreground">
            Cambió el orden del texto. Elegí dónde va esta frase.
          </p>
          <blockquote className="mx-0 mt-0 mb-3 text-[15px] whitespace-pre-wrap [overflow-wrap:anywhere]">
            <Words runs={pending.runs} />
          </blockquote>
          <PlaceField
            list={pending.list}
            current={current.lists[pending.list] ?? []}
            value={place}
            onChange={setPlace}
          />
        </div>
      ) : null}
      {outdated ? (
        <Notice
          tone="warning"
          title="El documento cambió mientras elegías."
          action={
            <Button variant="outline" size="sm" onClick={() => void onOutdated()}>
              Ver cómo está ahora
            </Button>
          }
        />
      ) : picks === null || written ? null : cannotCombine ? (
        <Notice tone="warning" title="Esos cambios no se pueden combinar.">
          {reasonForPerson(preview.error)} Volvé y elegí otros.
        </Notice>
      ) : !diff || !current || !result ? (
        <Loading
          error={preview.error ?? open.error}
          retry={() => {
            void preview.refetch();
            open.retry();
          }}
        />
      ) : diff.equal ? (
        <p className="mt-3 mb-0 text-[15px]">El texto ya está así. No hay nada para guardar.</p>
      ) : (
        <>
          <p className="mt-2 mb-0 text-[15px] text-muted-foreground">
            Todavía no se guardó nada.
            {history.draft ? ` Lo que tenés ahora queda como V${nextNumber(history) - 1}.` : null}
            {approved ? " Si cambian las palabras, el guion vuelve a «En revisión»." : null}
          </p>
          {shown?.impact && Array.isArray(shown.content.scenes) ? (
            <SceneEffects impact={shown.impact} total={shown.content.scenes.length} />
          ) : null}
          <PromiseCheck result={result} />
          {recovery.split?.length ? (
            <Notice tone="warning" title="Sumás solo una parte de cambios que van juntos.">
              {recovery.split.map(({ names }) => names.join(" va con ")).join(". ")}. Leé cómo queda antes de guardar.
            </Notice>
          ) : null}
          {shown ? (
            <ProtectedReview
              preview={shown}
              partial={!!picks}
              unlocked={unlocked}
              disabled={apply.isPending}
              onUnlock={setUnlocked}
            />
          ) : null}
          {shown?.lost.length ? (
            <Notice tone="warning" title="Hay algo que ya no se puede recuperar.">
              Queda afuera: {shown.lost.join(". ")}.
            </Notice>
          ) : null}
          <ScriptPreview result={result} diff={diff} enabled={target.kind === "scripts"}>
            <VersionComparison
              diff={diff}
              before={current}
              after={result}
              layout={layout}
              onLayoutChange={onLayoutChange}
            />
          </ScriptPreview>
        </>
      )}
      {apply.isError && !isConflict(apply.error) && !isLocked(apply.error) ? (
        <Notice tone="error" title="No sabemos si se guardó.">
          {reasonForPerson(apply.error)} Probá de nuevo: si ya estaba guardada, no se repite.
        </Notice>
      ) : null}
      <div className="sticky bottom-0 mt-6 flex flex-wrap gap-2 border-t border-border bg-popover py-3">
        {!outdated && (written || (diff && !diff.equal)) ? (
          <Button
            disabled={apply.isPending || (!written && unlock.length < broken.length)}
            onClick={() => apply.mutate()}
          >
            {apply.isPending
              ? "Guardando…"
              : apply.isError && !isLocked(apply.error)
                ? "Probar de nuevo"
                : `Guardar como ${versionName(nextNumber(history))}`}
          </Button>
        ) : null}
        <Button variant="outline" disabled={apply.isPending} onClick={onBack}>
          Volver
        </Button>
      </div>
    </>
  );
}
