/** The choices in one save affect only the selected seconds and dimensions. */
import { hasLocalWorkspace } from "../../lib/device.ts";
import { ArrowRight, Check, RotateCw, Save, Undo2 } from "lucide-react";
import { useRef, useState, type FormEvent } from "react";
import { cn } from "cn";
import {
  DIMENSIONS,
  EDIT_DIMENSIONS,
  EDITS,
  LETTERS,
  PICTURE_DIMENSIONS,
  describeChoices,
  WHOLE_PICTURE,
  wholePictureOf,
  type Comparison,
  type EditDimension,
  type EditSource,
} from "../../../comun/comparison.ts";
import { Button } from "../../../ui/button.tsx";
import { AutoGrowTextarea } from "../../../ui/fields.tsx";
import { ApiErrorNotice } from "../../components/api-error-notice.tsx";
import type { Decision, DraftRange } from "./use-decision.ts";

interface EditorProps {
  pair: Comparison;
  range: DraftRange;
  valid: boolean;
  lite: boolean;
  decision: Decision;
}

function ChoiceRow({
  title,
  selected,
  choose,
  detail = false,
}: {
  title: string;
  selected: EditSource | undefined;
  choose: (source: EditSource) => void;
  detail?: boolean;
}) {
  return (
    <div
      className={cn(
        "grid grid-cols-[minmax(0,1fr)_3.5rem_3.5rem] items-center gap-2 py-1",
        detail && "max-lg:grid-cols-2 max-lg:gap-1",
      )}
    >
      <span className={cn(detail && "max-lg:col-span-2 max-lg:text-center max-lg:wrap-anywhere")}>{title}</span>
      {EDITS.map((source) => (
        <Button
          key={source}
          aria-label={`Conservar ${title} de ${LETTERS[source]}`}
          aria-pressed={selected === source}
          className="min-h-11 gap-1 px-1 lg:min-h-8"
          variant={selected === source ? "default" : "outline"}
          onClick={() => choose(source)}
        >
          {selected === source ? <Check aria-hidden="true" /> : null}
          {LETTERS[source]}
        </Button>
      ))}
    </div>
  );
}

/** Brings what was just saved and its next step into view: on a short screen they start below the edge. */
const showNextStep = (step: HTMLElement | null) => step?.scrollIntoView?.({ block: "nearest" });

/** Submit a complete choice in one conditional write. The latest saved revision opens in Crear. */
export function DecisionEditor({ pair, range, valid, lite, decision }: EditorProps) {
  const baseId = pair.base.id;
  const alternativeId = pair.alternative.id;
  const { choices, reason, pending, error } = decision.draft;
  const [submitted, setSubmitted] = useState(false);
  const [openedRevision] = useState(pair.revision);
  const reasonField = useRef<HTMLTextAreaElement>(null);
  const options = useRef<HTMLFieldSetElement>(null);
  const hasChoice = Object.keys(choices).length > 0;
  const hasReason = !!reason.trim();
  /** The last decision (the server sends the newest first): it stays in view when the form empties. */
  const saved = pair.history[0];
  const picture = wholePictureOf(choices);

  function choose(dimensions: EditDimension[], source: EditSource) {
    const next = { ...choices };
    const clear = dimensions.every((dimension) => next[dimension] === source);
    for (const dimension of dimensions) {
      if (clear) delete next[dimension];
      else next[dimension] = source;
    }
    decision.edit({ choices: next });
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (decision.locked || !valid) return;
    setSubmitted(true);
    if (!hasChoice) return options.current?.querySelector("button")?.focus();
    if (!hasReason) return reasonField.current?.focus();
    setSubmitted(false);
    decision.submit(range);
  }

  return (
    <form
      onSubmit={submit}
      noValidate
      aria-label="Decisión de edición"
      aria-busy={!!pending}
      className="flex min-w-0 flex-col gap-3 px-1 text-sm lg:min-h-0 lg:overflow-y-auto lg:overscroll-contain lg:pr-3"
    >
      <div className="grid gap-1">
        <h2 className="display-title m-0 flex flex-wrap items-baseline justify-between gap-2 text-xl">
          Qué conservar
          {valid ? (
            <span className="text-sm font-medium tracking-normal text-muted-foreground tabular-nums">
              {range.start}–{range.end} s
            </span>
          ) : null}
        </h2>
        <p className="m-0 text-muted-foreground">Lo que no elijas queda como en A o como en tu última elección.</p>
      </div>
      <fieldset
        ref={options}
        className="m-0 grid min-w-0 grid-cols-2 gap-x-1.5 border-none p-0 min-[320px]:grid-cols-3 sm:gap-x-4 lg:grid-cols-1"
        disabled={decision.locked}
      >
        <legend className="sr-only">Elegí una edición por cada aspecto que quieras conservar</legend>
        <div className="col-span-full mb-1 border-b pb-1 font-medium lg:mb-0">
          <ChoiceRow title={WHOLE_PICTURE} selected={picture} choose={(source) => choose(PICTURE_DIMENSIONS, source)} />
        </div>
        {DIMENSIONS.map((dimension) => (
          <div
            key={dimension}
            className={dimension === "mix" ? "col-span-full mt-1 border-t pt-1 font-medium" : undefined}
          >
            <ChoiceRow
              detail={dimension !== "mix"}
              title={EDIT_DIMENSIONS[dimension]}
              selected={choices[dimension]}
              choose={(source) => choose([dimension], source)}
            />
          </div>
        ))}
        {submitted && !hasChoice ? (
          <p role="alert" className="col-span-full m-0 text-destructive">
            Elegí qué querés conservar de A o de B.
          </p>
        ) : null}
      </fieldset>
      <label className="grid gap-1 font-medium">
        Motivo
        <AutoGrowTextarea
          ref={reasonField}
          required
          disabled={decision.locked}
          className="min-h-16 font-normal"
          value={reason}
          placeholder="¿Por qué preferís esta combinación?"
          aria-invalid={submitted && !hasReason}
          aria-describedby={submitted && !hasReason ? "comparison-reason-error" : undefined}
          onChange={(event) => decision.edit({ reason: event.currentTarget.value })}
        />
      </label>
      {submitted && !hasReason ? (
        <p id="comparison-reason-error" className="m-0 text-destructive" role="alert">
          Contá el motivo para guardar la decisión.
        </p>
      ) : null}
      {error ? <ApiErrorNotice title="No pude confirmar la decisión." error={error} /> : null}
      {decision.needsCheck ? (
        <>
          <p className="m-0 text-muted-foreground">Comprobá si quedó guardada antes de seguir.</p>
          <Button variant="outline" disabled={!!pending} onClick={decision.refresh}>
            <RotateCw aria-hidden="true" />
            {pending === "check" ? "Comprobando…" : "Comprobar historial"}
          </Button>
        </>
      ) : null}
      {pair.revision && !hasChoice && !reason ? (
        <div ref={pair.revision === openedRevision ? undefined : showNextStep} className="grid gap-3">
          <p role="status" className="m-0 text-muted-foreground [overflow-wrap:anywhere]">
            {saved ? `Guardaste: ${describeChoices(saved.choices).join(" · ")}. ${saved.reason}` : null}
          </p>
          {hasLocalWorkspace() ? (
            <Button asChild className="min-h-11">
              <a
                href={`${lite ? "/lite" : ""}/crear?comparison=${baseId}&revision=${pair.revision}&alternative=${alternativeId}`}
              >
                Pedir versión integrada <ArrowRight aria-hidden="true" />
              </a>
            </Button>
          ) : null}
        </div>
      ) : (
        <Button type="submit" className="min-h-11" disabled={decision.locked || !valid}>
          <Save aria-hidden="true" />
          {pending === "save" ? "Guardando…" : "Guardar decisión"}
        </Button>
      )}
      {hasChoice || reason ? (
        <Button
          variant="ghost"
          disabled={!!pending}
          onClick={() => {
            decision.clear();
            setSubmitted(false);
          }}
        >
          <Undo2 aria-hidden="true" />
          Descartar cambios
        </Button>
      ) : null}
    </form>
  );
}
