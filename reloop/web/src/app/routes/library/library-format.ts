/** How the library writes counts, durations, dates and sizes. Dates arrive in UTC and are shown in local time. */

/** `1 video` / `3 videos`. */
export function plural(count: number, singular: string, pluralWord: string): string {
  return `${count} ${count === 1 ? singular : pluralWord}`;
}

/** Seconds as `m:ss`. */
export function formatDuration(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
}

const SECONDS_PER_HOUR = 3600;
const SECONDS_PER_DAY = 86400;

/**
 * `hace 5 min`, `hace 3 h`, `hace 2 días`, `hace 1 mes`.
 *
 * @param isoDate the instant, in UTC.
 * @param now the current instant in ms (the tests fix it).
 * @returns the text.
 */
export function timeAgo(isoDate: string, now: number = Date.now()): string {
  const seconds = (now - Date.parse(isoDate)) / 1000;
  if (seconds < SECONDS_PER_HOUR) return `hace ${Math.max(1, Math.round(seconds / 60))} min`;
  if (seconds < SECONDS_PER_DAY) return `hace ${Math.round(seconds / SECONDS_PER_HOUR)} h`;
  const days = Math.round(seconds / SECONDS_PER_DAY);
  if (days < 30) return `hace ${days} día${days > 1 ? "s" : ""}`;
  const months = Math.round(days / 30);
  return `hace ${months} mes${months > 1 ? "es" : ""}`;
}

const WEEKDAYS = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"] as const;
const twoDigits = (value: number): string => String(value).padStart(2, "0");

/**
 * The list's date: `mar 10/11 a las 19:00` this year, `3/1/2025` before, `—` if it is not a date.
 *
 * @param isoDate the instant, in UTC.
 * @param now today (the tests fix it).
 * @returns the text, in local time.
 */
export function formatListDate(isoDate: string, now: Date = new Date()): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return "—";
  if (date.getFullYear() !== now.getFullYear()) return `${date.getDate()}/${date.getMonth() + 1}/${date.getFullYear()}`;
  return `${WEEKDAYS[date.getDay()]} ${date.getDate()}/${date.getMonth() + 1} a las ${twoDigits(date.getHours())}:${twoDigits(date.getMinutes())}`;
}

/** Bytes as `300 MB` under a gigabyte and `1.1 GB` above. */
export function formatBytes(bytes: number): string {
  return bytes < 1024 ** 3 ? `${Math.round(bytes / 1024 ** 2)} MB` : `${(bytes / 1024 ** 3).toFixed(1)} GB`;
}

/** The initials of a name, for the account button (`?` without a name). */
export function initials(name: string | null | undefined): string {
  return (
    (name || "?")
      .split(" ")
      .filter(Boolean)
      .map((word) => word[0])
      .slice(0, 2)
      .join("")
      .toUpperCase() || "?"
  );
}
