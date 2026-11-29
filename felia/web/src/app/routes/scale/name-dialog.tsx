/**
 * Asking for a name (renaming a project), on the shared {@link Dialog} and {@link TextInput}: the field starts with the
 * current name, Enter saves, Escape cancels, and the check runs before closing (its problem shows under the field).
 * The name comes back with its spaces collapsed («  Mate   nuevo » → «Mate nuevo»).
 */
import { useState, type ReactNode } from "react";
import { Button } from "../../../ui/button.tsx";
import { Dialog } from "../../../ui/dialog.tsx";
import { TextInput } from "../../../ui/fields.tsx";

/** What the name dialog asks. */
export interface NameOptions {
  title: string;
  /** The saving button's text. */
  confirmLabel: string;
  value?: string;
  /** The problem with a name (shown under the field), or `null` when it is fine. */
  check: (name: string) => string | null;
}

/** Opens the name dialog: resolves the name, or `null` when the person cancelled. */
export type AskName = (options: NameOptions) => Promise<string | null>;

/** Collapses spaces the way the old page did. */
const tidyName = (raw: string): string => raw.replace(/\s+/g, " ").trim();

interface OpenName {
  options: NameOptions;
  answer: (name: string | null) => void;
}

/**
 * The name dialog's state and its dialog. The page renders `host` once.
 *
 * @returns `askName` and the element that shows the dialog.
 */
export function useNameDialog(): { askName: AskName; host: ReactNode } {
  const [open, setOpen] = useState<OpenName | null>(null);
  const [draft, setDraft] = useState("");
  const [problem, setProblem] = useState("");

  const askName: AskName = (options) =>
    new Promise<string | null>((resolve) => {
      setDraft(options.value ?? "");
      setProblem("");
      setOpen((current) => {
        current?.answer(null);
        return { options, answer: resolve };
      });
    });

  const finish = (name: string | null) => {
    open?.answer(name);
    setOpen(null);
    setProblem("");
  };
  const save = () => {
    if (!open) return;
    const name = tidyName(draft);
    const found = open.options.check(name);
    if (found) return setProblem(found);
    finish(name);
  };

  const host = open ? (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) finish(null);
      }}
      title={open.options.title}
      footer={
        <>
          <Button onClick={() => finish(null)}>Cancelar</Button>
          <Button variant="primary" onClick={save}>
            {open.options.confirmLabel}
          </Button>
        </>
      }
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          save();
        }}
      >
        <TextInput
          aria-label={open.options.title}
          aria-invalid={problem ? true : undefined}
          aria-describedby={problem ? "scale-name-problem" : undefined}
          className="w-full text-base sm:text-sm"
          value={draft}
          onChange={(event) => {
            setDraft(event.currentTarget.value);
            setProblem("");
          }}
        />
        {problem ? (
          <p id="scale-name-problem" role="alert" className="mt-2 text-[13px] text-destructive-foreground">
            {problem}
          </p>
        ) : null}
      </form>
    </Dialog>
  ) : null;

  return { askName, host };
}
