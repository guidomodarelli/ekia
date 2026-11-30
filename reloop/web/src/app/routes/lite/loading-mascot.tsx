/** What a Lite list shows while Reloop answers: the mascot walking and what it is loading. */
import { Mascot } from "./mascot.tsx";

/**
 * The loading state of a list or a screen.
 *
 * @param props what it is loading («Cargando tus videos…»).
 * @returns the mascot and the text.
 */
export function LoadingMascot({ text }: { text: string }) {
  return (
    <div className="flex flex-col items-center gap-3 px-4 py-11 text-sm text-muted-foreground">
      <Mascot walking className="block h-auto w-[72px] overflow-visible" />
      <span>{text}</span>
    </div>
  );
}
