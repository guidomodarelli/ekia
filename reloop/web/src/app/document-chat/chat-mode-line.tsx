/**
 * What Faro will do with the next message and over which part of the document, right above the box: the person reads it
 * before sending and changes it there. Nothing is asked: without a choice Faro works it out.
 */
import type { ReactNode } from "react";
import { X } from "lucide-react";
import { CHAT_MODES, type ChatMode } from "../../comun/chat-modes.ts";
import type { DocumentKind } from "../../comun/revisions.ts";
import { IconButton } from "../../ui/button.tsx";
import { ChoiceMenu, type ChoiceMenuGroup } from "../../ui/choice-menu.tsx";
import { ChatCommandMenu } from "./chat-command-menu.tsx";
import type { ChatCommand } from "./chat-commands.ts";
import { selectedName, type Selected } from "./selection-place.ts";

/** How each mode reads before what it is about («Propone un cambio en todo el guion»). */
const WHAT_FARO_DOES: Record<ChatMode | "", string> = {
  "": "Interpreta tu pedido sobre",
  talk: "Solo responde sobre",
  critique: "Señala puntos débiles de",
  review: "Pide otra lectura de",
  edit: "Propone un cambio en",
  explore: "Propone alternativas para",
};
const WHOLE: Record<DocumentKind, string> = {
  scripts: "todo el guion",
  ideas: "toda la idea",
  scenes: "todas las escenas",
};

const HINTS: Record<ChatMode, string> = {
  talk: "Responde y no propone cambios",
  critique: "Una opinión informal. No reemplaza la revisión",
  review: "Lo lee alguien que no vio esta conversación",
  edit: "Prepara un cambio que mirás antes de aceptar",
  explore: "Te da opciones para comparar con el original",
};
const option = (value: ChatMode) => ({ value, label: CHAT_MODES[value].label, hint: HINTS[value] });
const MODES: readonly ChoiceMenuGroup<ChatMode>[] = [
  { heading: "Sin proponer cambios", options: [option("talk"), option("critique"), option("review")] },
  { heading: "Con propuestas para revisar", options: [option("edit"), option("explore")] },
];

/** An independent reading is about the whole document, whatever is selected. */
export const readsEverything = (mode: ChatMode | undefined): boolean => mode === "review";

export function ChatModeLine({
  kind,
  mode,
  onModeChange,
  onCommand,
  selected,
  onDropSelection,
  keepSelection,
  preferences,
}: {
  kind: DocumentKind;
  mode: ChatMode | undefined;
  onModeChange: (mode: ChatMode | undefined) => void;
  onCommand: (command: ChatCommand) => void;
  /** What the message is about, or null for the whole document. */
  selected: Selected | null;
  onDropSelection: () => void;
  keepSelection: boolean;
  preferences: ReactNode;
}) {
  return (
    <div className="mb-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-muted-foreground">
      <ChoiceMenu
        question="Modo"
        size="sm"
        value={mode ?? ""}
        noAnswer={{ value: "", label: "Automático", hint: "Interpreta tu pedido. Si no queda claro, pregunta" }}
        groups={MODES}
        onValueChange={(chosen) => onModeChange(chosen || undefined)}
      />
      <ChatCommandMenu onChoose={onCommand} />
      <div
        className={
          selected
            ? "order-last flex w-full min-w-0 items-center gap-1"
            : "order-last flex min-w-0 flex-1 basis-full items-center gap-1 sm:order-none sm:basis-56"
        }
      >
        <p role="status" aria-label="Qué va a hacer Faro" className="flex min-w-0 items-center gap-1">
          <span className="shrink-0">{WHAT_FARO_DOES[mode ?? ""]}</span>
          <span className="min-w-0 truncate text-foreground">
            {selected ? selectedName(kind, selected) : WHOLE[kind]}
          </span>
          {selected ? <span className="min-w-0 truncate">«{selected.quote}»</span> : null}
        </p>
        {selected ? (
          <IconButton
            label="Quitar el fragmento elegido"
            disabled={keepSelection}
            size="icon-xs"
            icon={<X className="size-3" />}
            onClick={onDropSelection}
          />
        ) : null}
      </div>
      <div className="ml-auto">{preferences}</div>
    </div>
  );
}
