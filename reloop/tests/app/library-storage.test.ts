/**
 * What the library keeps in the browser and shares with the video page (review.html, lite.html): the copy of the last
 * visit (`library_cache`, the video page reads its `all`), the order the video page's «Siguiente» follows
 * (`folder_sequence`), the status changes the video page writes down (`library_pending_changes`) and the person's view choices.
 */
import { afterEach, describe, expect, it } from "vitest";
import type { LibraryVideo } from "../../web/src/app/api/queries/library.ts";
import {
  PENDING_CHANGE_MAX_AGE_MS,
  applyPendingStatusChanges,
  readLocalCopy,
  writeLocalCopy,
} from "../../web/src/app/api/queries/library-local-copy.ts";
import {
  readListSort,
  readViewMode,
  saveBrowseOrder,
  writeListSort,
  writeViewMode,
} from "../../web/src/app/routes/library/library-storage.ts";

const video = (vid: string, extra: Partial<LibraryVideo> = {}): LibraryVideo => ({
  vid,
  created: "2026-11-01T00:00:00.000Z",
  ...extra,
});

afterEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

describe("local copy (library_cache)", () => {
  it("writes {me, all, folders} as the video page reads it, and reads it back", () => {
    writeLocalCopy({ me: { email: "local", name: "Guido" }, all: [video("a")], folders: [{ id: "f", name: "F" }] });

    expect(JSON.parse(localStorage.getItem("library_cache") ?? "null").all[0].vid).toBe("a");
    expect(readLocalCopy()?.folders).toEqual([{ id: "f", name: "F" }]);
  });

  it("ignores a copy that is broken or has another shape", () => {
    localStorage.setItem("library_cache", "{roto");
    expect(readLocalCopy()).toBeNull();
    localStorage.setItem("library_cache", JSON.stringify({ all: "no" }));
    expect(readLocalCopy()).toBeNull();
  });
});

describe("pending status changes (library_pending_changes)", () => {
  it("shows a status just changed on the video page until the server says the same", () => {
    const now = Date.now();
    localStorage.setItem("library_pending_changes", JSON.stringify({ a: { status: "approved", at: now } }));

    const seen = applyPendingStatusChanges([video("a", { status: "review" }), video("b")], { fromServer: false, now });
    expect(seen.map((item) => item.status)).toEqual(["approved", undefined]);

    applyPendingStatusChanges([video("a", { status: "approved" })], { fromServer: true, now });
    expect(JSON.parse(localStorage.getItem("library_pending_changes") ?? "{}")).toEqual({}); // the server caught up: forgotten
  });

  it("forgets a change older than two minutes", () => {
    const now = Date.now();
    localStorage.setItem(
      "library_pending_changes",
      JSON.stringify({ a: { status: "approved", at: now - PENDING_CHANGE_MAX_AGE_MS - 1 } }),
    );

    expect(applyPendingStatusChanges([video("a", { status: "review" })], { fromServer: false, now })[0]?.status).toBe(
      "review",
    );
    expect(localStorage.getItem("library_pending_changes")).toBe("{}");
  });
});

describe("browse order and view choices", () => {
  it("writes the order the video page follows with «Siguiente», in both storages", () => {
    saveBrowseOrder([video("a"), video("b")]);

    expect(sessionStorage.getItem("folder_sequence")).toBe('["a","b"]');
    expect(localStorage.getItem("folder_sequence")).toBe('["a","b"]');
  });

  it("remembers squares or list and the list's order, with safe defaults", () => {
    expect(readViewMode()).toBe("cuadros");
    writeViewMode("lista");
    expect(readViewMode()).toBe("lista");

    expect(readListSort()).toEqual({ column: "fec", direction: -1 });
    writeListSort({ column: "nom", direction: 1 });
    expect(readListSort()).toEqual({ column: "nom", direction: 1 });
    localStorage.setItem("library_sort", JSON.stringify({ k: "nada", d: 7 }));
    expect(readListSort()).toEqual({ column: "fec", direction: -1 });
  });
});
