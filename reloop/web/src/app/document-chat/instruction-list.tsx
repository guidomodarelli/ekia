/**
 * A long remark as a list: the person corrects each instruction and chooses which ones go to Faro. What it is about is
 * read again as they write, with fixed rules (`comun/spoken-instructions.ts`).
 */
import { ListChecks, Lock, Undo2 } from "lucide-react";
import { newContentId } from "../../comun/content-id.ts";
import type { DocumentKind, RevisionContent } from "../../comun/revisions.ts";
import {
  clashingParts,
  readInstruction,
  splitInstructions,
  type ReadInstruction,
  type WordsLock,
} from "../../comun/spoken-instructions.ts";
import { Button } from "../../ui/button.tsx";
import { AutoGrowTextarea, Checkbox } from "../../ui/fields.tsx";
import { IS_PHONE } from "../lib/device.ts";

export interface DraftInstruction {
  id: string;
  text: string;
  /** It goes in the message. */
  chosen: boolean;
}

/** The ones the person chose, without the ones they emptied. */
export const chosenOf = (instructions: readonly DraftInstruction[]) =>
  instructions.filter(({ chosen, text }) => chosen && text.trim());

const WHOLE: Readonly<Record<DocumentKind, string>> = {
  ideas: "Toda la idea",
  scripts: "Todo el guion",
  scenes: "Todas las escenas",
};

function aboutText(kind: DocumentKind, { keep, name, missing, locks }: ReadInstruction, selected: boolean): string {
  if (missing) return `${missing} no está en el guion`;
  if (locks.length) return `${name || "Lo elegido"} · queda palabra por palabra`;
  if (keep) return `${name ? `${name} · ` : ""}Faro lo tiene en cuenta`;
  return name || (selected ? "Lo elegido" : WHOLE[kind]);
}

/** Offers the list when a text brings more than one instruction. */
export function SplitOffer({ text, onSplit }: { text: string; onSplit: (list: DraftInstruction[]) => void }) {
  const texts = splitInstructions(text);
  if (texts.length < 2) return null;
  return (
    <Button
      variant="outline"
      size="sm"
      className="mb-2"
      onClick={() => onSplit(texts.map((one) => ({ id: newContentId(), text: one, chosen: true })))}
    >
      <ListChecks aria-hidden />
      Separar en {texts.length} indicaciones
    </Button>
  );
}

export function InstructionList({
  kind,
  content,
  selected,
  instructions,
  sending,
  blocked,
  onChange,
  onSend,
  onJoin,
}: {
  kind: DocumentKind;
  /** The text on screen, by its fields. */
  content: RevisionContent;
  /** The words selected in it, when they can be edited. */
  selected: WordsLock | undefined;
  instructions: readonly DraftInstruction[];
  sending: boolean;
  blocked: boolean;
  onChange: (instructions: DraftInstruction[]) => void;
  onSend: () => void;
  /** Goes back to a single text, with all of them. */
  onJoin: () => void;
}) {
  const chosen = chosenOf(instructions);
  const clashing = clashingParts(chosen.map(({ text }) => readInstruction(kind, content, text, selected)));
  const canSend = chosen.length > 0 && !sending && !blocked;
  const edit = (id: string, change: Partial<DraftInstruction>) =>
    onChange(instructions.map((one) => (one.id === id ? { ...one, ...change } : one)));

  return (
    <form
      aria-label="Indicaciones para Faro"
      onSubmit={(event) => {
        event.preventDefault();
        if (canSend) onSend();
      }}
    >
      <ul
        aria-label="Indicaciones"
        className="m-0 mb-2 grid max-h-[calc(var(--visible-height,100svh)*0.35)] list-none gap-2 overflow-y-auto overscroll-contain p-0.5"
      >
        {instructions.map(({ id, text, chosen: isChosen }, index) => {
          const about = readInstruction(kind, content, text, selected);
          const number = index + 1;
          return (
            <li key={id} className="flex items-start gap-1">
              {/* the whole square is the target of the finger */}
              <label className="grid size-9 shrink-0 cursor-pointer place-items-center">
                <Checkbox
                  aria-label={`Mandar la indicación ${number}`}
                  autoFocus={index === 0}
                  checked={isChosen}
                  disabled={sending}
                  onCheckedChange={(checked) => edit(id, { chosen: checked })}
                />
              </label>
              <div className="min-w-0 flex-1">
                <AutoGrowTextarea
                  aria-label={`Indicación ${number}`}
                  aria-describedby={`${id}-about`}
                  value={text}
                  readOnly={sending}
                  onChange={(event) => edit(id, { text: event.currentTarget.value })}
                  onKeyDown={(event) => {
                    if (event.key !== "Enter" || event.shiftKey || IS_PHONE || event.nativeEvent.isComposing) return;
                    event.preventDefault();
                    if (canSend) onSend();
                  }}
                  className="min-h-9 w-full"
                />
                <p id={`${id}-about`} className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
                  {about.keep ? <Lock aria-hidden className="size-3 shrink-0" /> : null}
                  {aboutText(kind, about, !!selected)}
                </p>
              </div>
            </li>
          );
        })}
      </ul>
      {clashing.length ? (
        <p role="status" className="mb-2 text-[13.5px] leading-snug">
          Pedís cambiar y dejar igual: {clashing.join(", ")}. Aclaralo o mandá una sola.
        </p>
      ) : null}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button variant="ghost" size="sm" disabled={sending} onClick={onJoin}>
          <Undo2 aria-hidden />
          Volver al texto
        </Button>
        <Button type="submit" disabled={!canSend}>
          {sending ? "Mandando…" : chosen.length ? `Mandar ${chosen.length}` : "Mandar"}
        </Button>
      </div>
    </form>
  );
}
