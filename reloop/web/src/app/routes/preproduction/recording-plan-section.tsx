/**
 * «Para grabar», the recording tab of the open script: which hook Claude recommends and why, what to prepare before
 * (clothes, objects, printed pages, light) and in which order to record, to change and move the camera as little as
 * possible. Claude writes it with `preproduction.py recording`; the person corrects it right here and it saves by itself.
 * A script that has none (every one saved before this) takes one line, with «Completar» to write it by hand and «Que lo
 * complete Claude» to ask for it: an empty list is not an error.
 */
import { useState } from "react";
import { Pencil } from "lucide-react";
import { Button } from "../../../ui/button.tsx";
import { AutoGrowTextarea, Label, SelectField } from "../../../ui/fields.tsx";
import { TextListField } from "../../../ui/editable-text-list.tsx";
import { MAX_RECORDING_LIST_ITEMS } from "../../../server/storage/recording-limits.ts";
import type { RecordingPlan } from "../../api/queries/scripts.ts";
import { AskClaudeButton } from "./ask-claude-button.tsx";
import { hookChoices, isPlanComplete, isPlanEmpty } from "./recording-model.ts";

/** The value of the menu's «no hook recommended» option. */
const NO_HOOK = "";

/**
 * The section.
 *
 * @param props the plan as the page has it, the hooks' texts (the chosen one first), whether Reloop is on and what to do
 *   when something changes: `onChange` with the whole plan (`save` says whether it is worth saving now or when the
 *   person stops), `onCommit` when a field is left, and `onAskClaude` to ask Claude for it.
 * @returns the section.
 */
export function RecordingPlanSection({
  plan,
  hookTexts,
  online,
  onChange,
  onCommit,
  onAskClaude,
  asking,
}: {
  plan: RecordingPlan;
  hookTexts: readonly string[];
  online: boolean;
  onChange: (plan: RecordingPlan, save: "now" | "later") => void;
  onCommit: () => void;
  onAskClaude: () => void;
  asking: boolean;
}) {
  const [opened, setOpened] = useState(false);
  const choices = hookChoices(hookTexts);
  const recommended = plan.gancho === null ? NO_HOOK : String(plan.gancho);
  // a recommended hook the script no longer has (the extra one was removed) is still shown, so it can be changed
  const missing = plan.gancho !== null && !choices.some((choice) => choice.number === plan.gancho);
  const hookOptions = [
    { value: NO_HOOK, label: "Sin recomendar" },
    ...choices.map((choice) => ({ value: String(choice.number), label: choice.label })),
    ...(missing ? [{ value: recommended, label: `G${plan.gancho} · (ese gancho ya no está)` }] : []),
  ];

  const ask = (
    <AskClaudeButton variant="ghost" disabled={!online || asking} onClick={onAskClaude}>
      Que lo complete Claude
    </AskClaudeButton>
  );
  if (isPlanEmpty(plan) && !opened) {
    return (
      <section aria-labelledby="recording-plan-title">
        <h3 id="recording-plan-title" className="sr-only">
          Para grabar
        </h3>
        <p className="m-0 flex flex-wrap items-center gap-x-1 text-sm text-muted-foreground">
          Todavía sin completar: qué gancho grabar, qué preparar y en qué orden.
          <Button variant="ghost" size="sm" disabled={!online} onClick={() => setOpened(true)}>
            <Pencil aria-hidden="true" />
            Completar
          </Button>
          {ask}
        </p>
      </section>
    );
  }

  return (
    <section aria-labelledby="recording-plan-title">
      <h3 id="recording-plan-title" className="sr-only">
        Para grabar
      </h3>
      <div className="grid gap-y-6">
        <div className="grid content-start gap-2">
          <div className="flex flex-wrap-reverse items-center justify-between gap-x-2 gap-y-1">
            <Label htmlFor="recording-plan-hook">Gancho que recomendamos</Label>
            {isPlanComplete(plan) ? null : ask}
          </div>
          <SelectField
            id="recording-plan-hook"
            compact
            value={recommended}
            options={hookOptions}
            disabled={!online}
            onValueChange={(value) =>
              onChange(
                { ...plan, gancho: value === NO_HOOK ? null : (Number(value) as RecordingPlan["gancho"]) },
                "now",
              )
            }
          />
          <AutoGrowTextarea
            aria-label="Por qué ese gancho"
            placeholder="Por qué ese gancho"
            className="min-h-9 py-1.5"
            rows={1}
            disabled={!online}
            value={plan.porque}
            onChange={(event) => onChange({ ...plan, porque: event.currentTarget.value }, "later")}
            onBlur={onCommit}
          />
        </div>
        <div className="grid content-start gap-2">
          <Label>Qué preparar antes</Label>
          <TextListField
            items={plan.preparar}
            itemLabel={(index) => `cosa para preparar ${index + 1}`}
            addLabel="Sumar algo"
            placeholder="Ropa, objetos, hojas impresas, luz…"
            maxItems={MAX_RECORDING_LIST_ITEMS}
            disabled={!online}
            onChange={(preparar) => onChange({ ...plan, preparar }, "later")}
            onCommit={(preparar) => onChange({ ...plan, preparar }, "now")}
          />
        </div>
        <div className="grid content-start gap-2">
          <Label>En qué orden grabar</Label>
          <TextListField
            numbered
            items={plan.orden}
            itemLabel={(index) => `paso para grabar ${index + 1}`}
            addLabel="Sumar un paso"
            placeholder="Para cambiarte y mover la cámara lo menos posible"
            maxItems={MAX_RECORDING_LIST_ITEMS}
            disabled={!online}
            onChange={(orden) => onChange({ ...plan, orden }, "later")}
            onCommit={(orden) => onChange({ ...plan, orden }, "now")}
          />
        </div>
      </div>
    </section>
  );
}
