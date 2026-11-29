/**
 * «Cuánto dura»: a sheet that slides up from the bottom (centered on the computer) with a bar from 15 s to 90 s and how
 * many words that is at the person's rate. An older, longer script stretches the bar. Tapping outside, «Listo» or
 * Escape closes it.
 */
import { Button } from "../../../ui/button.tsx";
import { Sheet } from "../../../ui/dialog.tsx";
import { Slider } from "../../../ui/fields.tsx";
import { MAX_SECONDS, MIN_SECONDS, RULER_TICK_SECONDS } from "./preproduction-constants.ts";

/** The thumb's width (`size-6`): the ticks line up with its center, as Radix places it. */
const THUMB_PX = 24;

/**
 * The sheet.
 *
 * @param props whether it is open, the chosen seconds, the person's rate, how to change them and how to close.
 * @returns the layer.
 */
export function LengthSheet({
  open,
  seconds,
  wordsPerSecond,
  onChange,
  onClose,
}: {
  open: boolean;
  seconds: number;
  wordsPerSecond: number;
  onChange: (seconds: number) => void;
  onClose: () => void;
}) {
  const min = Math.min(MIN_SECONDS, seconds);
  const max = Math.max(MAX_SECONDS, seconds);
  const position = (value: number) =>
    `calc(${THUMB_PX / 2}px + (100% - ${THUMB_PX}px) * ${((value - min) / (max - min)).toFixed(4)})`;
  const ticks: number[] = [];
  for (let value = Math.ceil(min / RULER_TICK_SECONDS) * RULER_TICK_SECONDS; value <= max; value += RULER_TICK_SECONDS)
    ticks.push(value);

  return (
    <Sheet
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose();
      }}
      side="bottom"
      title="Cuánto dura el video"
      hideTitle
      hideCloseButton
      className="mx-auto w-full max-w-[520px] gap-0 bg-paper px-6 pt-2.5 sm:inset-x-0! sm:top-1/2! sm:bottom-auto! sm:-translate-y-1/2 sm:rounded-2xl sm:px-7 sm:py-6"
    >
      <span className="mx-auto mb-5 block h-[5px] w-[38px] rounded-[3px] bg-line sm:hidden" aria-hidden="true" />
      <p className="text-xs font-medium text-ink-mute">Cuánto dura</p>
      <div className="mt-3">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-2.5">
          <p className="text-[32px] leading-none font-semibold tracking-tight tabular-nums">
            {seconds}
            <small className="ml-[3px] text-[17px] font-medium text-ink-mute">s</small>
          </p>
          <span className="text-sm text-muted-foreground">
            ≈ {Math.round(seconds * wordsPerSecond)} palabras a tu ritmo
          </span>
        </div>
        <div className="relative mt-2.5">
          <Slider
            label="Cuántos segundos dura el video"
            min={min}
            max={max}
            step={1}
            value={seconds}
            onValueChange={onChange}
            className="h-7 [&_[data-slot=slider-thumb]]:size-6 [&_[data-slot=slider-thumb]]:border-2 [&_[data-slot=slider-track]]:h-1.5"
          />
          <div className="relative mt-0.5 h-[18px] text-[11px] font-medium text-ink-mute" aria-hidden="true">
            {ticks.map((value) => (
              <span
                key={value}
                className="absolute top-0 -translate-x-1/2 whitespace-nowrap"
                style={{ left: position(value) }}
              >
                {value} s
              </span>
            ))}
          </div>
        </div>
      </div>
      <Button variant="default" className="mt-6.5 h-12 w-full text-base" onClick={onClose}>
        Listo
      </Button>
    </Sheet>
  );
}
