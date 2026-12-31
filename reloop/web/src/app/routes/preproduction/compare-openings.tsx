/** Compares the words and first images of the openings currently in the editor. */
import { useId, useRef, useState, type ReactNode } from "react";
import { Columns2 } from "lucide-react";
import { withoutSpokenDirections } from "../../../comun/spoken-text.ts";
import { Button } from "../../../ui/button.tsx";
import { ResponsivePanel } from "../../../ui/dialog.tsx";
import { Label, SelectField } from "../../../ui/fields.tsx";
import type { ScriptVariant } from "../../api/queries/scripts.ts";
import { planShot } from "./camera/shot-plan.ts";
import { shotInstruction } from "./camera/shot-words.ts";
import { OpeningNotes } from "./opening-notes.tsx";
import { plainTextOf } from "./script-text.ts";
import { TakeAudio } from "./take-audio.tsx";

const TITLE = "Comparar aperturas";

/** Describe the first shot and its written card independently of the spoken line. */
function firstImageOf({ dice = "", tomas, placa }: ScriptVariant, wordsPerSecond: number): string {
  const shot = tomas?.[0];
  const card = plainTextOf(placa).trim();
  const written = card ? `En pantalla dice «${card}».` : "";
  const action = shot && (shot.accion?.trim() || shotInstruction(planShot(shot, { text: dice, wordsPerSecond })));
  return [action, written].filter(Boolean).join(" ");
}

/**
 * Shows two openings and keeps each note tied to its exact text.
 * @param props - The script identifier, editor openings and speaking pace for shot instructions.
 * @returns The comparison action and its panel when two or more openings have text.
 */
export function CompareOpenings({
  scriptId,
  openings,
  durations,
  pace,
}: {
  scriptId: string;
  openings: ScriptVariant[];
  durations: ReactNode;
  pace: number;
}) {
  const id = useId();
  const comparisonButton = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState({ A: 0, B: 1 });
  const filled = openings.filter(({ dice }) => dice?.trim());
  if (filled.length < 2) return null;
  const options = filled.map((_, index) => ({ value: String(index), label: `Gancho ${index + 1}` }));
  return (
    <>
      <Button ref={comparisonButton} variant="outline" size="sm" onClick={() => setOpen(true)}>
        <Columns2 aria-hidden="true" />
        {TITLE}
      </Button>
      <ResponsivePanel
        open={open}
        onOpenChange={setOpen}
        title={TITLE}
        desktop="wide"
        onCloseAutoFocus={(event) => {
          const button = comparisonButton.current;
          if (!button?.isConnected) return;
          event.preventDefault();
          button.focus({ preventScroll: true });
        }}
      >
        {open ? (
          <div className="grid gap-x-8 gap-y-6 sm:grid-cols-2 sm:gap-y-2">
            {(["A", "B"] as const).map((letter, index) => {
              const position = filled[selected[letter]] ? selected[letter] : index;
              const side = filled[position]!;
              const opening = plainTextOf(side.dice);
              const speech = plainTextOf(withoutSpokenDirections(side.dice ?? "")).trim();
              const image = firstImageOf(side, pace);
              return (
                <section
                  key={letter}
                  aria-label={`Opción ${letter}`}
                  className="grid min-w-0 content-start gap-2 sm:row-span-6 sm:grid-rows-subgrid"
                >
                  <div className="flex items-center gap-2">
                    <Label htmlFor={`${id}-${letter}`}>{letter}</Label>
                    <SelectField
                      id={`${id}-${letter}`}
                      compact
                      className="min-w-0 flex-1"
                      options={options}
                      value={String(position)}
                      onValueChange={(value) => setSelected({ ...selected, [letter]: Number(value) })}
                    />
                  </div>
                  <p className="m-0 text-[17px] leading-snug [overflow-wrap:anywhere]">
                    {speech || "Sin locución indicada."}
                  </p>
                  <p className="m-0 text-[13px] leading-snug text-muted-foreground [overflow-wrap:anywhere]">
                    {image ? `Primera imagen · ${image}` : "El guion no dice qué se ve primero."}
                  </p>
                  <TakeAudio
                    key={JSON.stringify([scriptId, position, opening])}
                    mode="opening"
                    label={`Audio de ${letter}`}
                  />
                  <OpeningNotes key={opening} scriptId={scriptId} letter={letter} opening={opening} />
                </section>
              );
            })}
            <div className="col-span-full mt-2 flex flex-wrap items-start gap-3 border-t border-border pt-3 text-sm text-muted-foreground">
              {durations}
            </div>
          </div>
        ) : null}
      </ResponsivePanel>
    </>
  );
}
