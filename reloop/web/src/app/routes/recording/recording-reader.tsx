/**
 * Spoken words stay separate from direction. Only the shared script text may carry emphasis.
 * @module recording-reader
 */
import { Camera, CheckCheck, Star } from "lucide-react";
import { DeliveryNote } from "../../components/delivery-notes.tsx";
import { planShot } from "../preproduction/camera/shot-plan.ts";
import { shotInstruction } from "../preproduction/camera/shot-words.ts";
import { DEFAULT_SPEECH_RATE, plainTextOf, scriptHtml } from "../preproduction/script-text.ts";
import type { RecordingSession } from "./recording-queries.ts";

type SpokenBlock = RecordingSession["blocks"][number];

/** The active phrase, how to say it when the person asked for it, and its original shot directions, including multi-shot lines. */
export function RecordingReader({
  session,
  block,
  deliveryShown,
}: {
  session: RecordingSession;
  block: SpokenBlock;
  deliveryShown: boolean;
}) {
  const attempt = (session.retakes[block.id] ?? 0) + 1;
  const recommended = block.id === `hook-${session.plan.gancho}`;
  const support = session.supports.find((item) => item.id === block.id);
  const context = { text: plainTextOf(block.text), wordsPerSecond: session.wordsPerSecond || DEFAULT_SPEECH_RATE };
  return (
    <section className="my-auto grid gap-6 py-6 sm:gap-10 sm:py-12" aria-live="polite" aria-atomic="true">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h1 className="text-lg font-semibold text-primary sm:text-xl">{block.label}</h1>
        <span className="text-sm text-muted-foreground">Intento {attempt}</span>
        {recommended ? (
          <span className="inline-flex items-center gap-1 text-sm text-warning-foreground">
            <Star aria-hidden="true" className="size-4" /> Recomendada
          </span>
        ) : null}
      </div>
      <div>
        <p
          className="text-[clamp(1.8rem,5.4vw,4.25rem)] leading-[1.16] font-semibold tracking-tight text-pretty [overflow-wrap:anywhere] [&_em]:text-primary [&_em]:not-italic"
          dangerouslySetInnerHTML={{ __html: scriptHtml(block.text) }}
        />
        <DeliveryNote note={block.delivery} shown={deliveryShown} className="mt-3 text-base sm:text-lg" />
      </div>
      {block.shots.length || support ? (
        <div className="grid max-w-xl gap-3 text-sm leading-relaxed text-muted-foreground sm:text-base">
          {block.shots.map((shot, index) => {
            const plan = planShot(shot, context);
            return (
              <div key={index} className="flex items-start gap-2.5">
                <Camera className="mt-1 size-4 shrink-0" aria-hidden="true" />
                <div className="min-w-0 [overflow-wrap:anywhere]">
                  {shot.dice && block.shots.length > 1 ? (
                    <p className="font-medium">«{plainTextOf(shot.dice)}»</p>
                  ) : null}
                  {shot.lugar || shot.accion ? (
                    <p className="font-medium text-foreground">
                      {[shot.lugar, shot.accion].filter(Boolean).map(plainTextOf).join(" · ")}
                    </p>
                  ) : null}
                  <p>{shotInstruction(plan)}</p>
                </div>
              </div>
            );
          })}
          {support ? (
            <p className="flex items-center gap-2.5 [overflow-wrap:anywhere]">
              <CheckCheck className="size-4 shrink-0" aria-hidden="true" />
              {session.readySupports.includes(block.id) ? "Apoyo listo" : "Apoyo pendiente"} ·{" "}
              {plainTextOf(support.text)}
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
