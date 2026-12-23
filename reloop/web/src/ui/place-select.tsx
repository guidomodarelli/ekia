/** The number of a row in an ordered list: it says the row's place and, chosen, moves the row to another one. */
import { SelectField } from "./fields.tsx";

/**
 * The place.
 *
 * @param props the select's name for assistive tech, the row's place (from 1), how many rows there are, whether it can
 *   be moved now and what to do with the chosen place.
 * @returns the select.
 */
export function PlaceSelect({
  label,
  position,
  total,
  disabled,
  onMove,
}: {
  label: string;
  position: number;
  total: number;
  disabled: boolean;
  onMove: (position: number) => void;
}) {
  return (
    <SelectField
      compact
      aria-label={label}
      title="Cambiar de lugar"
      value={String(position)}
      disabled={disabled || total === 1}
      options={Array.from({ length: total }, (_, index) => ({ value: String(index + 1), label: String(index + 1) }))}
      onValueChange={(place) => onMove(Number(place))}
      className="shrink-0 mt-1 self-start [&>select]:pl-2 [&>select]:tabular-nums"
    />
  );
}
