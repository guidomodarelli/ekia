/**
 * What every page shares to copy a video's link (`web/src/app/lib/share.ts`) and to tell why a call failed
 * (`reasonForPerson`): the library, the video page and Lite used to have one each. jsdom has no clipboard: the tests put
 * the narrowest stand-in of `navigator.clipboard` and `document.execCommand` (platform APIs) and take them out after.
 */
import { afterEach, describe, expect, it } from "vitest";
import { ApiError } from "../../web/src/app/api/api-client.ts";
import { reasonForPerson } from "../../web/src/app/components/api-error-notice.tsx";
import { copyText, videoLink } from "../../web/src/app/lib/share.ts";

const restorers: (() => void)[] = [];

/** Replaces a property for this test only. */
function replaceFor(target: object, key: string, value: unknown): void {
  const previous = Object.getOwnPropertyDescriptor(target, key);
  Object.defineProperty(target, key, { configurable: true, writable: true, value });
  restorers.push(() => {
    if (previous) Object.defineProperty(target, key, previous);
    else delete (target as Record<string, unknown>)[key];
  });
}

afterEach(() => {
  // the last one first, so a property replaced twice ends as it was
  for (let restore = restorers.pop(); restore; restore = restorers.pop()) restore();
});

describe("share", () => {
  it("a video's link is the address that opens it on the computer", () => {
    expect(videoLink("abcdef0123")).toBe(`${location.origin}/v/abcdef0123`);
  });

  it("copies with the clipboard where the browser has it", async () => {
    const copied: string[] = [];
    replaceFor(navigator, "clipboard", { writeText: async (text: string) => void copied.push(text) });
    expect(await copyText("el link")).toBe(true);
    expect(copied).toEqual(["el link"]);
  });

  it("without the clipboard (old Safari) it copies through a hidden field, and says whether it could", async () => {
    replaceFor(navigator, "clipboard", undefined);
    const copied: string[] = [];
    replaceFor(document, "execCommand", (command: string) => {
      const field = document.querySelector<HTMLTextAreaElement>("textarea[readonly]");
      if (command === "copy" && field) copied.push(field.value.slice(field.selectionStart, field.selectionEnd));
      return copied.length > 0;
    });
    expect(await copyText("el link")).toBe(true);
    expect(copied).toEqual(["el link"]);
    expect(document.querySelector("textarea[readonly]")).toBeNull();

    replaceFor(document, "execCommand", () => false);
    expect(await copyText("otro")).toBe(false);
  });
});

/** A 409 from Reloop, with or without its own words. */
const apiError = (serverMessage: string | null) =>
  new ApiError({
    method: "PATCH",
    path: "/api/meta/abc",
    status: 409,
    serverMessage,
    requestId: null,
    userMessage: "Reloop respondió: un error (error 409).",
  });

describe("reasonForPerson", () => {
  it("is Reloop's own words when it sent them, the client's message otherwise", () => {
    expect(reasonForPerson(apiError("Claude está corrigiendo este video"))).toBe("Claude está corrigiendo este video");
    expect(reasonForPerson(apiError(null))).toBe("Reloop respondió: un error (error 409).");
    expect(reasonForPerson(new Error("se rompió"))).toBe("La página falló: se rompió");
  });
});
