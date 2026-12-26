/**
 * The three decisions of the open script, in its «Resumen»: what it is for, its format and what it asks at the end
 * (and, for «comenta» and «mensaje», the keyword and what is sent for it). Each one is a menu with the options the
 * intention suggests first (any format and any request goes with any intention) and is corrected right there: the page
 * saves the change like any other edit. Unspecified fields show «Sin elegir».
 */
import { useState } from "react";
import { ChoiceMenu } from "../../../ui/choice-menu.tsx";
import { TextInput } from "../../../ui/fields.tsx";
import type { ScriptRequest } from "../../api/queries/scripts.ts";
import {
  REQUESTS_WITH_KEYWORD,
  intentGroups,
  isIntent,
  isRequestType,
  isShape,
  requestGroups,
  shapeGroups,
  type ScriptIntent,
  type ScriptRequestType,
} from "./script-intent-model.ts";

/** What the script has decided (as the server keeps it: "" when nothing). */
export interface ScriptDecisionValues {
  intencion: string;
  forma: string;
  pedido: ScriptRequest;
}

/** What a correction sends: the field that changed. */
export type ScriptDecisionEdit = Partial<ScriptDecisionValues>;

const NOT_CHOSEN = { value: "", label: "Sin elegir" } as const;

/** Whether that request type carries a keyword and what is sent for it. */
const carriesKeyword = (type: string): boolean => REQUESTS_WITH_KEYWORD.some((one) => one === type);

/**
 * The menus.
 *
 * @param props the script's decisions, whether Reloop is on and what to do with a correction.
 * @returns the row (and the keyword fields when the request carries one).
 */
export function ScriptDecisions({
  decisions,
  online,
  onChange,
}: {
  decisions: ScriptDecisionValues;
  online: boolean;
  onChange: (edit: ScriptDecisionEdit) => void;
}) {
  const intent: ScriptIntent | "" = isIntent(decisions.intencion) ? decisions.intencion : "";
  const requestType: ScriptRequestType | "" = isRequestType(decisions.pedido.tipo) ? decisions.pedido.tipo : "";
  const [keyword, setKeyword] = useState(decisions.pedido.palabra);
  const [whatIsSent, setWhatIsSent] = useState(decisions.pedido.que);
  const asksKeyword = carriesKeyword(requestType);

  /** Saves the request with the keyword fields as they are on screen (a request that carries none leaves them empty). */
  const saveRequest = (type: string) =>
    onChange({
      pedido: carriesKeyword(type)
        ? { tipo: type, palabra: keyword.trim(), que: whatIsSent.trim() }
        : { tipo: type, palabra: "", que: "" },
    });

  return (
    <div>
      <div role="group" aria-label="Para qué es, formato y pedido" className="grid gap-1.5">
        <ChoiceMenu
          question="Para qué es"
          size="sm"
          className="w-full"
          value={intent}
          disabled={!online}
          noAnswer={NOT_CHOSEN}
          groups={intentGroups}
          onValueChange={(value) => onChange({ intencion: value })}
        />
        <ChoiceMenu
          question="Formato"
          size="sm"
          className="w-full"
          value={isShape(decisions.forma) ? decisions.forma : ""}
          disabled={!online}
          noAnswer={NOT_CHOSEN}
          groups={shapeGroups(intent)}
          onValueChange={(value) => onChange({ forma: value })}
        />
        <ChoiceMenu
          question="Pedido"
          size="sm"
          className="w-full"
          value={requestType}
          disabled={!online}
          noAnswer={NOT_CHOSEN}
          groups={requestGroups(intent)}
          onValueChange={(value) => saveRequest(value)}
        />
      </div>
      {asksKeyword ? (
        <div className="mt-3 grid gap-2">
          <TextInput
            aria-label="Palabra clave"
            placeholder="Palabra clave"
            value={keyword}
            disabled={!online}
            onChange={(event) => setKeyword(event.currentTarget.value)}
            onBlur={() => saveRequest(requestType)}
          />
          <TextInput
            aria-label="Qué reciben"
            placeholder="Qué reciben (lo real que mandás)"
            value={whatIsSent}
            disabled={!online}
            onChange={(event) => setWhatIsSent(event.currentTarget.value)}
            onBlur={() => saveRequest(requestType)}
          />
        </div>
      ) : null}
    </div>
  );
}
