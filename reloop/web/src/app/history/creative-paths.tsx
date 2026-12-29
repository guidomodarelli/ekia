/** Asking for another development never switches the open document. The answer joins its proposals. */
import { useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Sparkles } from "lucide-react";
import { newContentId } from "../../comun/content-id.ts";
import type { Candidate } from "../../comun/revisions.ts";
import type { DocumentPieces, Pick } from "../../comun/document-pieces.ts";
import { Button } from "../../ui/button.tsx";
import { Notice } from "../../ui/notice.tsx";
import { useApi } from "../api/api-context.tsx";
import { ApiErrorNotice } from "../components/api-error-notice.tsx";
import { candidateQuery, type HistoryTarget } from "./history-queries.ts";
import { LIST_NAMES, fieldName } from "./history-model.ts";

const REQUESTS = [
  [
    "Comparar dos desarrollos",
    "Compará dos desarrollos completos para contar el mismo hecho. Recomendá uno y explicá por qué.",
  ],
  [
    "Suena a tutorial",
    "Suena a tutorial. Probá contar el mismo hecho con una decisión concreta en vez de una lista de pasos.",
  ],
  [
    "Ver cinco enfoques",
    "Proponé cinco enfoques completos. Explicación, humor, animación, relato y oferta. Señalá si cambia la intención.",
  ],
] as const;

export type ProposalRequest = { variantOf: string } | { exploreFrom: number; id: string };

/** A lost answer can be retried with the same message ID until the chat confirms receipt. */
export function ExploreVersion({
  number,
  ask,
}: {
  number: number;
  ask: (text: string, source: ProposalRequest) => Promise<boolean>;
}) {
  const ids = useRef(new Map<string, string>());
  const send = useMutation({
    mutationFn: async (text: string) => {
      const id = ids.current.get(text) ?? newContentId();
      ids.current.set(text, id);
      const sent = await ask(`Desde V${number}, conservá el comienzo, el cierre y lo protegido. ${text}`, {
        exploreFrom: number,
        id,
      });
      if (sent) ids.current.delete(text);
      return sent;
    },
  });
  return (
    <details className="my-3 text-sm [overflow-wrap:anywhere]">
      <summary className="cursor-pointer text-[13px] font-medium text-muted-foreground hover:text-foreground">
        Explorar otra dirección
      </summary>
      <p className="my-2 text-muted-foreground">
        Faro parte de V{number}. El original se conserva hasta que aceptes un cambio.
      </p>
      <div className="flex flex-wrap gap-2">
        {REQUESTS.map(([label, request]) => (
          <Button
            key={label}
            size="sm"
            variant="outline"
            disabled={send.isPending}
            onClick={() => send.mutate(request)}
          >
            <Sparkles aria-hidden="true" />
            {label}
          </Button>
        ))}
      </div>
      <p role="status" className="my-1">
        {send.isPending
          ? "Enviando…"
          : send.data
            ? `Le pediste a Faro otra dirección desde V${number}.`
            : send.isError || send.data === false
              ? "No se confirmó el envío. Volvé a probar."
              : null}
      </p>
    </details>
  );
}

function sourcePart(pick: Pick): string {
  if ("field" in pick) return fieldName(pick.field);
  const name = LIST_NAMES[pick.list];
  return "remove" in pick ? `${name}, quitar ${pick.remove + 1}` : `${name}, parte ${pick.from + 1}`;
}

/** These labels describe the proposed combination, not what the person eventually accepts. */
export function Origins({ origins }: { origins: Candidate["origins"] }) {
  if (!origins) return null;
  return (
    <details className="my-2 text-sm [overflow-wrap:anywhere]">
      <summary className="cursor-pointer text-[13px] font-medium text-muted-foreground hover:text-foreground">
        Origen de los cambios
      </summary>
      <OriginList origins={origins} />
    </details>
  );
}

/** Read the original proposal lazily. Partial acceptance is reflected by the actual version comparison. */
export function AcceptedOrigin({ target, id }: { target: HistoryTarget; id: string }) {
  const [open, setOpen] = useState(false);
  const api = useApi();
  const proposal = useQuery({ ...candidateQuery(api, target, id), enabled: open });
  return (
    <details className="my-2 text-sm [overflow-wrap:anywhere]" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="cursor-pointer text-[13px] font-medium text-muted-foreground hover:text-foreground">
        Origen de la propuesta
      </summary>
      {proposal.data ? (
        <>
          <p>
            Partió de V{proposal.data.base}. {proposal.data.option?.approach} La comparación muestra qué aceptaste.
          </p>
          {proposal.data.origins ? <OriginList origins={proposal.data.origins} /> : null}
        </>
      ) : proposal.error ? (
        <ApiErrorNotice
          title="No se pudo traer la propuesta."
          error={proposal.error}
          onRetry={() => void proposal.refetch()}
        />
      ) : (
        <p role="status">Buscando el origen…</p>
      )}
    </details>
  );
}

function OriginList({ origins }: { origins: NonNullable<Candidate["origins"]> }) {
  return (
    <ul className="my-2 pl-5">
      {origins.map(({ candidate, number, approach, picks }) => (
        <li key={candidate}>
          <strong>
            Opción {number}
            {approach ? ` · ${approach}` : ""}
          </strong>{" "}
          · {picks.map(sourcePart).join(", ")}
        </li>
      ))}
    </ul>
  );
}

const plain = (text: string) => text.normalize("NFD").replaceAll(/\p{M}/gu, "").toLowerCase();

/** Only an explicit mismatch is a warning. The person still checks the proof in the actual shots. */
export function PromiseCheck({ result }: { result: DocumentPieces }) {
  const { openings, lines } = result.lists;
  const promised = plain(openings?.[0]?.text ?? "").match(
    /\b(?:dos|2)\s+(titulos|ofertas|publicaciones|opciones|ejemplos)\b/u,
  )?.[1];
  if (!lines || !promised) return null;
  const singular = promised.endsWith("es") ? promised.slice(0, -2) : promised.slice(0, -1);
  const body = lines.map(({ text }) =>
    plain(text)
      .split(/[.,!?:;\n]|\b(?:pero|y)\b/u)
      .filter((part) => !/\b(?:no|nunca|tampoco)\b/u.test(part)),
  );
  const mentionsSecond = (part: string) => {
    const match = part
      .trim()
      .match(/\b(?:aparece|mostra|ves|se ve) (?:el segundo|la segunda|el otro|la otra)(?:\s+(\w+)|$)/u);
    return match && (!match[1] || match[1] === singular);
  };
  if (body.some((parts) => parts.some(mentionsSecond))) return null;
  const index = body.findIndex((parts) =>
    parts.some(
      (text) =>
        text.match(
          /\b(?:un(?:a)? (?:sol[oa]|unic[oa])|(?:solo|solamente) (?:se ve |hay |mostra |ves )?una?) (\w+)/u,
        )?.[1] === singular,
    ),
  );
  if (index < 0) return null;
  const title =
    promised === "titulos"
      ? "El comienzo promete dos títulos y el desarrollo menciona uno solo."
      : `El comienzo promete dos ${promised} y el desarrollo menciona solo una parte.`;
  return (
    <Notice tone="warning" title={title}>
      Revisá la línea {index + 1}. Mostrá ambos ejemplos o ajustá el comienzo antes de grabar.
    </Notice>
  );
}
