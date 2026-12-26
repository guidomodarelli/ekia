/**
 * Asking for a name (a new folder, renaming a folder or a project) in Reloop's own dialog, on {@link Dialog} and
 * {@link TextInput}: the field starts with the current name, Enter accepts, Escape and «Cancelar» cancel. The name is
 * checked before the dialog closes (also with the server): its problem shows under the field and the dialog stays
 * open. The name comes back with its spaces collapsed («  Clientes   nuevos » → «Clientes nuevos»).
 *
 * The page calls {@link useNamePrompt} once and renders its `nameDialog`.
 */
import { useId, useRef, useState, type ReactNode } from "react";
import { Button } from "./button.tsx";
import { Dialog } from "./dialog.tsx";
import { TextInput } from "./fields.tsx";

/** What the name dialog says and how it checks the name. */
export interface NamePromptOptions {
  title: string;
  text?: string;
  /** The starting value (renaming). */
  value?: string;
  placeholder?: string;
  /** The confirming button's label. */
  confirmLabel: string;
  /** Runs before closing: a problem's text keeps it open and shows it, `null` accepts the name. */
  check: (name: string) => string | null | Promise<string | null>;
}

/** Asks for a name: resolves it (spaces collapsed) once `check` accepts it, or `null` when cancelled. */
export type AskName = (options: NamePromptOptions) => Promise<string | null>;

interface PendingPrompt {
  id: number;
  options: NamePromptOptions;
  answer: (name: string | null) => void;
}

/** Collapses spaces: «  Clientes   nuevos » → «Clientes nuevos». */
export const tidyName = (raw: string): string => raw.replace(/\s+/g, " ").trim();

function NamePromptDialog({ pending, onDone }: { pending: PendingPrompt; onDone: () => void }) {
  const { options } = pending;
  const inputId = useId();
  const problemId = `${inputId}-problem`;
  const [name, setName] = useState(options.value ?? "");
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const finish = (answer: string | null) => {
    pending.answer(answer);
    onDone();
  };
  const accept = async () => {
    if (busy) return;
    const tidy = tidyName(name);
    setBusy(true);
    const found = await options.check(tidy);
    setBusy(false);
    if (found) {
      setProblem(found);
      document.getElementById(inputId)?.focus();
      return;
    }
    finish(tidy);
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) finish(null);
      }}
      title={options.title}
      description={options.text}
      footer={
        <>
          <Button variant="outline" onClick={() => finish(null)}>
            Cancelar
          </Button>
          <Button variant="default" type="submit" form={`${inputId}-form`} disabled={busy}>
            {options.confirmLabel}
          </Button>
        </>
      }
    >
      <form
        id={`${inputId}-form`}
        className="grid gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void accept();
        }}
      >
        <TextInput
          id={inputId}
          value={name}
          readOnly={busy}
          placeholder={options.placeholder}
          aria-label={options.title}
          aria-invalid={problem ? true : undefined}
          aria-describedby={problem ? problemId : undefined}
          autoComplete="off"
          data-lpignore="true"
          data-1p-ignore=""
          className="w-full"
          onChange={(event) => {
            setName(event.currentTarget.value);
            setProblem("");
          }}
        />
        <p id={problemId} className="min-h-5 text-[13px] text-destructive" role={problem ? "alert" : undefined}>
          {problem}
        </p>
      </form>
    </Dialog>
  );
}

/**
 * The page's name dialog: `askName` opens it and `nameDialog` goes once in the page. Asking again while one is open
 * answers the open one `null`.
 *
 * @returns how to ask and the dialog to render.
 */
export function useNamePrompt(): { askName: AskName; nameDialog: ReactNode } {
  const [pending, setPending] = useState<PendingPrompt | null>(null);
  const nextId = useRef(0);
  const askName: AskName = (options) =>
    new Promise((resolve) => {
      const id = ++nextId.current;
      setPending((current) => {
        current?.answer(null);
        return { id, options, answer: resolve };
      });
    });
  const nameDialog = pending ? (
    <NamePromptDialog
      key={pending.id}
      pending={pending}
      onDone={() => setPending((current) => (current === pending ? null : current))}
    />
  ) : null;
  return { askName, nameDialog };
}
