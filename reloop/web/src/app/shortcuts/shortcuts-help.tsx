/**
 * The shortcuts of an open document, and the way to change the ones that get in the way of the system or of another
 * program. It opens from the commands of the chat, so nobody needs a key to find it.
 */
import { useState } from "react";
import { Button } from "../../ui/button.tsx";
import { Dialog } from "../../ui/dialog.tsx";
import { Kbd } from "../../ui/feedback.tsx";
import { defaultKeys, keysOf, labelOf, refusalOf, saveKeys, SHORTCUTS, type Shortcut } from "./shortcut-keys.ts";
import { useShortcutKeys } from "./use-shortcuts.ts";

const FIXED: readonly { keys: string; does: string }[] = [
  { keys: "/", does: "Ver los comandos al empezar un mensaje" },
  { keys: "Enter", does: "Mandar el mensaje" },
  { keys: "Esc", does: "Cerrar lo abierto sin perder el borrador" },
];

export function ShortcutsHelp({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const keys = useShortcutKeys();
  /** The one that waits for its new keys. */
  const [changing, setChanging] = useState<Shortcut | null>(null);
  const [said, setSaid] = useState("");
  const usual = defaultKeys();
  const ids = Object.keys(SHORTCUTS) as Shortcut[];

  function choose(shortcut: Shortcut, pressed: string): boolean {
    const refusal = refusalOf(shortcut, pressed, keys);
    setSaid(refusal || `${SHORTCUTS[shortcut]} quedó en ${labelOf(pressed)}.`);
    if (refusal) return false;
    saveKeys({ ...keys, [shortcut]: pressed });
    setChanging(null);
    return true;
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setChanging(null);
        setSaid("");
        onOpenChange(next);
      }}
      title="Atajos de teclado"
      description="Todo esto también está en los botones."
      onEscapeKeyDown={(event) => {
        if (!changing) return;
        event.preventDefault();
        setChanging(null);
        setSaid("");
      }}
      footer={
        ids.some((id) => keys[id] !== usual[id]) ? (
          <Button
            variant="outline"
            onClick={() => {
              saveKeys(usual);
              setSaid("Volvieron los atajos de siempre.");
            }}
          >
            Volver a los de siempre
          </Button>
        ) : null
      }
    >
      <ul className="m-0 flex list-none flex-col gap-1 p-0 text-sm">
        {ids.map((id) => (
          <li key={id} className="flex min-h-11 flex-wrap items-center gap-x-3">
            <span className="min-w-0 flex-1 basis-40">{SHORTCUTS[id]}</span>
            {changing === id ? null : <Kbd>{labelOf(keys[id])}</Kbd>}
            <Button
              variant={changing === id ? "outline" : "ghost"}
              size="sm"
              aria-label={changing === id ? `Apretá las teclas para ${SHORTCUTS[id]}` : `Cambiar ${SHORTCUTS[id]}`}
              onClick={() => {
                setSaid("");
                setChanging(changing === id ? null : id);
              }}
              onBlur={() => setChanging(null)}
              onKeyDown={(event) => {
                if (changing !== id || event.key === "Tab" || event.key === "Escape") return;
                const pressed = keysOf(event.nativeEvent);
                // what is not taken goes on to the browser, also a reload
                if (pressed && choose(id, pressed)) event.preventDefault();
              }}
            >
              {changing === id ? "Apretá las teclas" : "Cambiar"}
            </Button>
          </li>
        ))}
        {FIXED.map(({ keys: fixed, does }) => (
          <li key={fixed} className="flex min-h-11 items-center gap-x-3">
            <span className="min-w-0 flex-1">{does}</span>
            <Kbd>{fixed}</Kbd>
          </li>
        ))}
      </ul>
      <p
        role="status"
        aria-label="Cambio de atajo"
        className="mt-2 mb-0 min-h-10 text-sm leading-snug text-muted-foreground"
      >
        {said}
      </p>
    </Dialog>
  );
}
