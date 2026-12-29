const two = (part: number) => String(part).padStart(2, "0");

/** The day of a moment where the person is, as the date fields write it (`2026-12-29`). */
export function localDay(moment: Date | string = new Date()) {
  const date = new Date(moment);
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}
