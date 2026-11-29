/** How the library writes counts, durations, dates and sizes (the same texts as the old page). */
import { describe, expect, it } from "vitest";
import {
  formatBytes,
  formatDuration,
  formatListDate,
  initials,
  plural,
  timeAgo,
} from "../../web/src/app/routes/library/library-format.ts";

describe("library-format", () => {
  it("writes counts in singular and plural", () => {
    expect(plural(1, "video", "videos")).toBe("1 video");
    expect(plural(0, "video", "videos")).toBe("0 videos");
  });

  it("writes durations as m:ss", () => {
    expect(formatDuration(68.7)).toBe("1:08");
    expect(formatDuration(5)).toBe("0:05");
  });

  it("says how long ago, in minutes, hours, days and months", () => {
    const now = Date.parse("2026-11-29T12:00:00.000Z");
    expect(timeAgo("2026-11-29T11:59:50.000Z", now)).toBe("hace 1 min");
    expect(timeAgo("2026-11-29T09:00:00.000Z", now)).toBe("hace 3 h");
    expect(timeAgo("2026-11-28T12:00:00.000Z", now)).toBe("hace 1 día");
    expect(timeAgo("2026-11-20T12:00:00.000Z", now)).toBe("hace 9 días");
    expect(timeAgo("2026-09-29T12:00:00.000Z", now)).toBe("hace 2 meses");
  });

  it("writes the list's date with the weekday this year and the full date before", () => {
    const now = new Date(2026, 10, 29, 12, 0);
    expect(formatListDate(new Date(2026, 10, 10, 19, 5).toISOString(), now)).toBe("mar 10/11 a las 19:05");
    expect(formatListDate(new Date(2025, 0, 3, 9, 0).toISOString(), now)).toBe("3/1/2025");
    expect(formatListDate("no es una fecha", now)).toBe("—");
  });

  it("writes sizes in MB under a gigabyte and in GB with one decimal above", () => {
    expect(formatBytes(300 * 1024 ** 2)).toBe("300 MB");
    expect(formatBytes(1.15 * 1024 ** 3)).toBe("1.1 GB");
  });

  it("takes the initials of a name", () => {
    expect(initials("Guido Modarelli")).toBe("GM");
    expect(initials("")).toBe("?");
  });
});
