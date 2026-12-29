/** What the page says about what is being heard. */
import type { ListeningView } from "./listening-player.ts";

/** Only the first seconds of an opening. */
export const START_SECONDS = 3;

const seconds = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 1 });
export const secondsText = (value: number) => `${seconds.format(value)} s`;

/** Why it stopped, or nothing while it goes on. */
export function endedText({ status, heard, failure, approximate }: ListeningView): string {
  if (status === "cut")
    return (
      `Se detuvo a los ${START_SECONDS} segundos.` +
      (approximate ? " La voz va a retomar desde un punto aproximado." : "")
    );
  if (status === "done") return heard === null ? "Terminó." : `Terminó en ${secondsText(heard)}.`;
  if (status === "failed")
    return failure === "no-start" || failure === "stuck"
      ? "La voz de este dispositivo no respondió. Probá de nuevo o elegí otra voz."
      : "La voz de este dispositivo falló. Probá de nuevo o elegí otra voz.";
  return "";
}
