/**
 * A day of a series (an episode's, the goal's deadline). One typed with the keyboard shows while it is typed and saves on
 * leaving the field (Chromium emits a change per key: 0002, 0020, 0202, 2026); one chosen in the calendar saves at once.
 */
import { useRef, useState } from "react";
import { TextInput } from "../../../ui/fields.tsx";

export function DayInput({
  label,
  day,
  online,
  onChange,
}: {
  label: string;
  /** `AAAA-MM-DD`, or "". */
  day: string;
  online: boolean;
  onChange: (day: string) => void;
}) {
  const [typedDay, setTypedDay] = useState<string | null>(null);
  const typingDay = useRef(false);
  function leaveDay(box: HTMLInputElement): void {
    typingDay.current = false;
    const typed = typedDay;
    setTypedDay(null);
    // an incomplete day reads as empty with `badInput`: it goes back to the saved one instead of erasing it
    if (typed === null || typed === day || box.validity.badInput) return;
    onChange(typed);
  }
  return (
    <TextInput
      type="date"
      aria-label={label}
      value={typedDay ?? day}
      disabled={!online}
      onKeyDown={() => {
        typingDay.current = true;
      }}
      onChange={(event) => {
        if (typingDay.current) setTypedDay(event.currentTarget.value);
        else onChange(event.currentTarget.value);
      }}
      onBlur={(event) => leaveDay(event.currentTarget)}
      className="h-8 w-[9.5rem] text-sm"
    />
  );
}
