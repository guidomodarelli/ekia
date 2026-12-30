/**
 * What to do with the words selected in the document: the four usual requests and the rest behind «Más». Each one goes
 * to Faro in one tap and leaves what the person was writing alone; «Preguntar» and «Personalizar» are written by hand.
 */
import { useRef } from "react";
import {
  Magnet,
  ListMinus,
  Mic,
  Zap,
  Target,
  ScanSearch,
  PencilLine,
  Lock,
  ShieldCheck,
  type LucideIcon,
  Ellipsis,
  MessageCircleQuestion,
  Scissors,
  Shuffle,
  WandSparkles,
} from "lucide-react";
import type { ChatMode } from "../../comun/chat-modes.ts";
import type { ProtectionMode } from "../../comun/protections.ts";
import type { DocumentKind } from "../../comun/revisions.ts";
import { Button } from "../../ui/button.tsx";
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "../../ui/popover.tsx";

/** What is asked and what has to come back. */
export interface SelectionRequest {
  text: string;
  mode: ChatMode;
}

export const SELECTION_REQUESTS = {
  improve: { text: "Mejorá este fragmento.", mode: "edit" },
  shorten: { text: "Acortá este fragmento sin perder la idea.", mode: "edit" },
  alternatives: { text: "Dame tres alternativas para este fragmento, para elegir una.", mode: "explore" },
} as const satisfies Record<string, SelectionRequest>;

const edit = (text: string): SelectionRequest => ({ text, mode: "edit" });
export const MORE_REQUESTS: readonly {
  label: string;
  icon: LucideIcon;
  request: SelectionRequest;
  only?: DocumentKind;
}[] = [
  { label: "Más atrapante", icon: Magnet, request: edit("Hacé más atrapante este fragmento.") },
  { label: "Más simple", icon: ListMinus, request: edit("Decí este fragmento de forma más simple.") },
  {
    label: "Más natural",
    icon: Mic,
    request: edit("Hacé que este fragmento suene más natural al decirlo."),
    only: "scripts",
  },
  { label: "Más provocador", icon: Zap, request: edit("Hacé más provocador este fragmento.") },
  { label: "Más concreto", icon: Target, request: edit("Hacé más concreto este fragmento, sin inventar datos.") },
  {
    label: "Criticar",
    icon: ScanSearch,
    request: { text: "Criticá este fragmento: qué funciona, qué no y por qué.", mode: "critique" },
  },
];

export function SelectionActions({
  kind,
  disabled,
  onAsk,
  onWrite,
  onQuestion,
  onProtect,
}: {
  kind: DocumentKind;
  disabled: boolean;
  onAsk: (request: SelectionRequest) => void;
  /** Leaves the person writing about the selection. */
  onWrite: () => void;
  /** The same, for an answer that proposes nothing. */
  onQuestion: () => void;
  onProtect: (mode: ProtectionMode) => void;
}) {
  const customizing = useRef(false);
  const ask = (request: SelectionRequest) => () => onAsk(request);
  return (
    <div role="group" aria-label="Pedidos sobre el fragmento" className="mb-2 flex flex-wrap gap-1.5">
      <Button variant="outline" size="sm" disabled={disabled} onClick={ask(SELECTION_REQUESTS.improve)}>
        <WandSparkles aria-hidden />
        Mejorar
      </Button>
      <Button variant="outline" size="sm" disabled={disabled} onClick={ask(SELECTION_REQUESTS.shorten)}>
        <Scissors aria-hidden />
        Acortar
      </Button>
      <Button variant="outline" size="sm" disabled={disabled} onClick={ask(SELECTION_REQUESTS.alternatives)}>
        <Shuffle aria-hidden />
        Alternativas
      </Button>
      <Button variant="outline" size="sm" onClick={onQuestion}>
        <MessageCircleQuestion aria-hidden />
        Preguntar
      </Button>
      <Menu>
        <MenuTrigger asChild>
          <Button variant="outline" size="sm">
            <Ellipsis aria-hidden />
            Más
          </Button>
        </MenuTrigger>
        <MenuContent
          align="end"
          className="w-52"
          onCloseAutoFocus={(event) => {
            if (!customizing.current) return;
            customizing.current = false;
            // the focus goes to the box, not back to «Más»
            event.preventDefault();
            onWrite();
          }}
        >
          {MORE_REQUESTS.filter(({ only }) => !only || only === kind).map(({ label, icon: Icon, request }) => (
            <MenuItem key={label} disabled={disabled} onSelect={ask(request)}>
              <Icon aria-hidden />
              {label}
            </MenuItem>
          ))}
          <MenuItem
            onSelect={() => {
              customizing.current = true;
            }}
          >
            <PencilLine aria-hidden />
            Personalizar
          </MenuItem>
          <MenuSeparator />
          <MenuItem onSelect={() => onProtect("words")}>
            <Lock aria-hidden />
            Proteger estas palabras
          </MenuItem>
          <MenuItem onSelect={() => onProtect("meaning")}>
            <ShieldCheck aria-hidden />
            Proteger la idea
          </MenuItem>
        </MenuContent>
      </Menu>
    </div>
  );
}
