/**
 * The keyboard help (the ? key and the rail's ? button): the same shortcuts as the new Reloop. J K L and I still work,
 * but are not shown. The shared dialog: the focus goes to «Listo», Tab does not leave it and Esc closes it; while it is
 * open it carries `data-modal-open`, so the page's keys do not run under it.
 */
import { Fragment } from "react";
import { Button } from "../../../../ui/button.tsx";
import { Dialog } from "../../../../ui/dialog.tsx";
import { Kbd } from "../../../../ui/feedback.tsx";

/** Each shortcut and what it does, in the order of the help. */
const SHORTCUTS: readonly { keys: string; does: string; navigationOnly?: boolean }[] = [
  { keys: "Espacio", does: "Reproducir o pausar" },
  { keys: "A · S · D", does: "Atrás · play o pausa · adelante. Cada toque de A o D va más rápido" },
  { keys: "← →", does: "Un cuadro atrás o adelante" },
  { keys: "Q · E", does: "Entrada y salida: dónde empieza y dónde termina" },
  { keys: "W", does: "Bien o mal: nada → bien → mal" },
  { keys: "C · R · O", does: "Comentario anclado · rectángulo · círculo" },
  { keys: "F · P · T", does: "Flecha · lápiz · texto" },
  { keys: "V", does: "Llenar la ventana con el video (Esc para salir). Doble clic en el video: pantalla completa" },
  { keys: "⌃ Control", does: "Dictar (un toque o mantener)" },
  {
    keys: "[ · ]",
    does: "Video anterior · siguiente de la carpeta (también Shift+← →)",
    navigationOnly: true,
  },
  { keys: "⌘Z", does: "Deshacer el último trazo sin enviar" },
  { keys: "Esc", does: "Soltar la herramienta o cerrar esta ventana" },
  { keys: "?", does: "Ver estos atajos" },
];

/**
 * The help window.
 *
 * @param props whether it is open, whether the video has «Anterior» and «Siguiente», and how to close it.
 * @returns the dialog.
 */
export function ShortcutsDialog({
  open,
  hasNavigation,
  onClose,
}: {
  open: boolean;
  hasNavigation: boolean;
  onClose: () => void;
}) {
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title="Más rápido con el teclado"
      titleClassName="display-title text-[30px] leading-[1.15]"
      description="Atajos de teclado"
      hideCloseButton
      footer={
        <Button variant="default" className="w-full" onClick={onClose}>
          Listo
        </Button>
      }
    >
      <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-3.5 gap-y-2 text-sm text-muted-foreground">
        {SHORTCUTS.filter((shortcut) => !shortcut.navigationOnly || hasNavigation).map((shortcut) => (
          <Fragment key={shortcut.keys}>
            <dt className="m-0">
              <Kbd>{shortcut.keys}</Kbd>
            </dt>
            <dd className="m-0">{shortcut.does}</dd>
          </Fragment>
        ))}
      </dl>
    </Dialog>
  );
}
