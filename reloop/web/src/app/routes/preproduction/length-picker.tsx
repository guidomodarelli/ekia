/**
 * «Cuánto dura»: the composer's «45 s» button and, right at it, a popover (Guido, 30/11/2026: «un pop-up que esté más
 * cerca del botón») with a bar from 15 s to 90 s and how many words that is at the person's rate. An older, longer
 * script stretches the bar, and each mark under it (15 s, 30 s…) sets its value with one tap. It opens above the
 * button (the button sits at the bottom of the page) without dimming the page, the bar gets the focus, and tapping
 * outside or Escape closes it (the focus goes back to the button): a popover needs no «Listo».
 */
import { Button } from "../../../ui/button.tsx";
import { Slider } from "../../../ui/fields.tsx";
import { Popover, PopoverContent, PopoverTrigger } from "../../../ui/popover.tsx";
import { MAX_SECONDS, MIN_SECONDS, RULER_TICK_SECONDS } from "./preproduction-constants.ts";

/** The thumb's width (ReUI's `size-3`): the ticks line up with its center, as Radix places it. */
const THUMB_PX = 12;
/** Its accessible name, the button's and the popover's. */
const LABEL = "Cuánto dura el video";

/**
 * The button and its popover.
 *
 * @param props the chosen seconds, the person's rate and how to change them.
 * @returns the button (the popover floats from it).
 */
export function LengthPicker({
  seconds,
  wordsPerSecond,
  onChange,
}: {
  seconds: number;
  wordsPerSecond: number;
  onChange: (seconds: number) => void;
}) {
  const min = Math.min(MIN_SECONDS, seconds);
  const max = Math.max(MAX_SECONDS, seconds);
  const position = (value: number) =>
    `calc(${THUMB_PX / 2}px + (100% - ${THUMB_PX}px) * ${((value - min) / (max - min)).toFixed(4)})`;
  const ticks: number[] = [];
  for (let value = Math.ceil(min / RULER_TICK_SECONDS) * RULER_TICK_SECONDS; value <= max; value += RULER_TICK_SECONDS)
    ticks.push(value);

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" size="lg" className="shrink-0" title={LABEL} aria-label={LABEL}>
          {seconds} s
        </Button>
      </PopoverTrigger>
      <PopoverContent
        side="top"
        align="start"
        sideOffset={8}
        aria-label={LABEL}
        className="w-[min(420px,calc(100vw-24px))] gap-0 px-5 pt-4 pb-3"
      >
        <p className="m-0 text-xs font-medium text-muted-foreground">Cuánto dura</p>
        <div className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1.5">
          <p className="m-0 text-[28px] leading-none font-semibold tracking-tight tabular-nums">
            {seconds}
            <small className="ml-[3px] text-[16px] font-medium text-muted-foreground">s</small>
          </p>
          <span className="text-sm text-muted-foreground">
            ≈ {Math.round(seconds * wordsPerSecond)} palabras a tu ritmo
          </span>
        </div>
        <div className="relative mt-2">
          <Slider
            label="Cuántos segundos dura el video"
            min={min}
            max={max}
            step={1}
            value={seconds}
            className="h-8"
            onValueChange={onChange}
          />
          {/* each mark sets its value with one tap (Guido, 30/11/2026: «puedo apretar en 60 segundos y la barrita se
              mueve sola ahí»): under its point of the bar as before, its touch area (44 × 32 px) around the text without
              moving it, and the current one in the strong text color */}
          {/* the row is as tall as the touch area (inside the popover, so its body never scrolls) and the buttons sit
              in it without a vertical translate: the shared Button's press nudge (`active:translate-y-px`) would replace it */}
          <div className="relative -mt-[7px] h-8">
            {ticks.map((value) => (
              <Button
                key={value}
                variant="ghost"
                size="xs"
                aria-label={`${value} segundos`}
                aria-pressed={value === seconds}
                className="absolute top-0 h-8 w-11 -translate-x-1/2 px-0 text-[11px] font-medium whitespace-nowrap text-muted-foreground aria-pressed:text-foreground"
                style={{ left: position(value) }}
                onClick={() => onChange(value)}
              >
                {value} s
              </Button>
            ))}
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
