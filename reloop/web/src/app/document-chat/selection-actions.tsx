/**
 * What to do with the words selected in the document: the four usual requests and the rest behind «Más». Each one goes
 * to Faro in one tap and leaves what the person was writing alone; «Preguntar» and «Personalizar» are written by hand.
 */
import { useRef } from "react";
import { Ellipsis, MessageCircleQuestion, MessageSquare, Scissors, Shuffle, WandSparkles } from "lucide-react";
import type { ProtectionMode } from "../../comun/protections.ts";
import type { DocumentKind } from "../../comun/revisions.ts";
import { Button } from "../../ui/button.tsx";
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "../../ui/popover.tsx";

export const SELECTION_REQUESTS = {
  improve: "Mejorá este fragmento.",
  shorten: "Acortá este fragmento sin perder la idea.",
  alternatives: "Dame tres alternativas para este fragmento, para elegir una.",
} as const;

export const MORE_REQUESTS: readonly { label: string; request: string; only?: DocumentKind }[] = [
  { label: "Más atrapante", request: "Hacé más atrapante este fragmento." },
  { label: "Más simple", request: "Decí este fragmento de forma más simple." },
  { label: "Más natural", request: "Hacé que este fragmento suene más natural al decirlo.", only: "scripts" },
  { label: "Más provocador", request: "Hacé más provocador este fragmento." },
  { label: "Más concreto", request: "Hacé más concreto este fragmento, sin inventar datos." },
  { label: "Criticar", request: "Criticá este fragmento: qué funciona, qué no y por qué. Todavía no lo cambies." },
];

export function SelectionActions({
  kind,
  disabled,
  onAsk,
  onWrite,
  onComment,
  onProtect,
}: {
  kind: DocumentKind;
  disabled: boolean;
  onAsk: (request: string) => void;
  /** Leaves the person writing about the selection. */
  onWrite: () => void;
  /** Leaves the person writing a comment. It asks nobody for anything. */
  onComment: () => void;
  onProtect: (mode: ProtectionMode) => void;
}) {
  const customizing = useRef(false);
  const ask = (request: string) => () => onAsk(request);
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
      <Button variant="outline" size="sm" onClick={onWrite}>
        <MessageCircleQuestion aria-hidden />
        Preguntar
      </Button>
      <Button variant="outline" size="sm" onClick={onComment}>
        <MessageSquare aria-hidden />
        Comentar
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
          {MORE_REQUESTS.filter(({ only }) => !only || only === kind).map(({ label, request }) => (
            <MenuItem key={label} disabled={disabled} onSelect={ask(request)}>
              {label}
            </MenuItem>
          ))}
          <MenuItem
            onSelect={() => {
              customizing.current = true;
            }}
          >
            Personalizar
          </MenuItem>
          <MenuSeparator />
          <MenuItem onSelect={() => onProtect("words")}>Proteger estas palabras</MenuItem>
          <MenuItem onSelect={() => onProtect("meaning")}>Proteger la idea</MenuItem>
        </MenuContent>
      </Menu>
    </div>
  );
}
