/**
 * What Faro will do with the next message and over which part of the document, right below the box: the person reads it
 * before sending and changes it there. Nothing is asked: without a choice Faro works it out.
 */
import type { ReactNode } from "react";
import { X, WandSparkles, MessageCircle, ScanSearch, ClipboardCheck, PencilLine, Shuffle } from "lucide-react";
import { CHAT_MODES, type ChatMode } from "../../comun/chat-modes.ts";
import type { DocumentKind } from "../../comun/revisions.ts";
import { IconButton } from "../../ui/button.tsx";
import { ChoiceMenu, type ChoiceMenuGroup } from "../../ui/choice-menu.tsx";
import { selectedName, type Selected } from "./selection-place.ts";

/** How each mode reads before what it is about («Propone un cambio en todo el guion»). */
const WHAT_FARO_DOES: Record<ChatMode | "", string> = {
  "": "Interpreta tu pedido sobre",
  talk: "Solo responde sobre",
  critique: "Propone mejoras en",
  review: "Revisa a ciegas",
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
  critique: "Faro explica qué falla y cómo lo mejoraría",
  review: "Lectura independiente del texto completo y propuesta de Faro",
  edit: "Prepara un cambio que mirás antes de aceptar",
  explore: "Te da opciones para comparar con el original",
};
const icons = { talk: MessageCircle, critique: ScanSearch, review: ClipboardCheck, edit: PencilLine, explore: Shuffle };
const option = (value: ChatMode) => ({ value, icon: icons[value], label: CHAT_MODES[value].label, hint: HINTS[value] });
const modes = (quick: boolean, scope: string): readonly ChoiceMenuGroup<ChatMode>[] => [
  { heading: "Solo respuesta", options: [option("talk")] },
  {
    heading: quick ? "Enviar ahora" : "Con diagnóstico y propuesta",
    options: [
      { ...option("critique"), hint: quick ? `Faro señala fallas y propone mejoras en ${scope}` : HINTS.critique },
      option("review"),
    ],
  },
  {
    heading: "Para tu próximo mensaje",
    options: [option("edit"), option("explore")],
  },
];

/** An independent reading is about the whole document, whatever is selected. */
export const readsEverything = (mode: ChatMode | undefined): boolean => mode === "review";

export function ChatModeLine({
  kind,
  mode,
  quick,
  onModeChange,
  selected,
  onDropSelection,
  keepSelection,
  preferences,
}: {
  kind: DocumentKind;
  mode: ChatMode | undefined;
  quick: boolean;
  onModeChange: (mode: ChatMode | undefined) => void;
  /** What the message is about, or null for the whole document. */
  selected: Selected | null;
  onDropSelection: () => void;
  keepSelection: boolean;
  preferences: ReactNode;
}) {
  return (
    <div className="flex min-w-0 max-w-full flex-wrap items-center gap-x-1 gap-y-1 @min-[28rem]:max-w-[60%] text-[13px] text-muted-foreground">
      <ChoiceMenu
        question="Modo"
        variant="ghost"
        size="sm"
        value={mode ?? ""}
        noAnswer={{
          value: "",
          icon: WandSparkles,
          label: "Automático",
          hint: "Interpreta tu pedido. Si no queda claro, pregunta",
        }}
        groups={modes(quick, selected ? "la selección" : WHOLE[kind])}
        onValueChange={(chosen) => onModeChange(chosen || undefined)}
      />
      <div className={selected ? "order-last flex w-full min-w-0 items-center gap-1" : "sr-only"}>
        <p role="status" aria-label="Qué va a hacer Faro" className="flex min-w-0 flex-wrap items-center gap-x-1">
          <span className="@min-[39rem]:sr-only">{WHAT_FARO_DOES[mode ?? ""]}</span>
          <span className="text-foreground">{selected ? selectedName(kind, selected) : WHOLE[kind]}</span>
          {selected ? <span className="min-w-0 flex-1 basis-16 truncate">«{selected.quote}»</span> : null}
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
