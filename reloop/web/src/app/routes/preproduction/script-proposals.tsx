import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Check, Sparkles } from "lucide-react";
import { Button } from "../../../ui/button.tsx";
import type { Script } from "../../api/queries/scripts.ts";
import { connectScriptAgent, visibleScript, type Suggestion } from "./script-agent.ts";

/** El segundo clic de un doble clic no puede decidir sobre la frase siguiente. */
const NEXT_PROPOSAL_DELAY_MS = 400;

/** Propuestas de esta pestaña. Solo el botón de la persona tiene una referencia al guardado. */
export function ScriptProposals({
  script,
  canRead,
  accept,
  disabled,
}: {
  script: Script;
  canRead: () => boolean;
  accept: (change: Suggestion) => Promise<{ version: number } | { error: string }>;
  disabled: boolean;
}) {
  const [queue, setQueue] = useState<Suggestion[]>([]);
  const waiting = useRef(new Map<string, number>());
  const [busy, setBusy] = useState(false);
  const [advancing, setAdvancing] = useState(false);
  useEffect(() => {
    if (!advancing) return;
    const timer = setTimeout(() => setAdvancing(false), NEXT_PROPOSAL_DELAY_MS);
    return () => clearTimeout(timer);
  }, [advancing]);
  const [error, setError] = useState("");
  const read = useEffectEvent(() => (!busy && !disabled && canRead() ? visibleScript(script) : null));
  const propose = useEffectEvent((change: Suggestion) => {
    if (waiting.current.get(change.id) === change.version) return false;
    waiting.current.set(change.id, change.version);
    if (queue[0]?.id === change.id) setError("");
    setQueue((current) =>
      current.some((entry) => entry.id === change.id)
        ? current.map((entry) => (entry.id === change.id ? change : entry))
        : [...current, change],
    );
    return true;
  });
  useEffect(
    () =>
      connectScriptAgent(
        () => read(),
        (change) => propose(change),
      ),
    [],
  );
  const change = queue[0];
  if (!change) return null;
  const current = visibleScript(script).frases.find((phrase) => phrase.id === change.id);
  const stale = change.version !== script.editado || current?.texto !== change.texto;
  const dismiss = (acceptedVersion?: number) => {
    waiting.current.delete(change.id);
    if (queue.length > 1) setAdvancing(true);
    if (acceptedVersion !== undefined) {
      for (const [id, version] of waiting.current)
        if (version === change.version) waiting.current.set(id, acceptedVersion);
    }
    // Las demás sugerencias pertenecen a frases distintas. Solo esta edición conocida conserva su identidad.
    setQueue((previous) =>
      previous
        .slice(1)
        .map((other) =>
          acceptedVersion !== undefined && other.version === change.version
            ? { ...other, version: acceptedVersion }
            : other,
        ),
    );
    setError("");
  };
  const approve = async () => {
    if (busy || advancing || disabled || stale) return;
    setBusy(true);
    setError("");
    const accepted = await accept(change);
    setBusy(false);
    if ("version" in accepted) dismiss(accepted.version);
    else setError(accepted.error);
  };
  return (
    <section className="my-4 space-y-3 border-y py-4" aria-label="Propuestas del agente" aria-live="polite">
      <h3 className="flex items-center gap-2 text-sm font-medium text-primary">
        <Sparkles size={16} aria-hidden="true" />
        Propuesta · {change.nombre}
        {queue.length > 1 ? ` · 1 de ${queue.length}` : ""}
      </h3>
      <div
        key={change.id + "-" + change.version}
        className="max-h-[min(15rem,30svh)] space-y-2 overflow-y-auto [overflow-wrap:anywhere]"
      >
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-xs text-muted-foreground">Original</dt>
            <dd>{change.texto}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Propuesta</dt>
            <dd className="font-medium">{change.propuesta}</dd>
          </div>
        </dl>
        <p className="text-sm text-muted-foreground">{change.motivo}</p>
      </div>
      {stale || error ? (
        <p role="alert" className="text-sm text-destructive">
          {stale ? "El guion cambió. Pedí una nueva propuesta." : error}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={disabled || busy || advancing || stale} onClick={() => void approve()}>
          <Check aria-hidden="true" />
          {busy ? "Guardando…" : "Aceptar cambio"}
        </Button>
        <Button size="sm" disabled={busy || advancing} variant="ghost" onClick={() => dismiss()}>
          Descartar
        </Button>
      </div>
    </section>
  );
}
