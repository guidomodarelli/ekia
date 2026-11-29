/**
 * Tests of `growWithText` (web/src/ui/auto-grow.ts, used by `AutoGrowTextarea`): a comment box that grows with what the person writes. Where
 * the browser does it with CSS (`field-sizing: content`) the helper leaves it alone; where it does not (older WebKit,
 * jsdom), it sets the height from the text.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { growWithText } from "../../web/src/ui/auto-grow.ts";

function textareaWithText(textHeight: number): HTMLTextAreaElement {
  const textarea = document.createElement("textarea");
  document.body.append(textarea);
  Object.defineProperty(textarea, "scrollHeight", { configurable: true, get: () => textHeight });
  return textarea;
}

describe("growWithText", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    document.body.innerHTML = "";
  });

  it("sin field-sizing en el navegador, el alto sigue al texto", () => {
    vi.stubGlobal("CSS", { supports: () => false });
    const textarea = textareaWithText(140);
    growWithText(textarea);
    expect(
      textarea.style.height,
      "ERROR: el cuadro no creció con el texto. POR QUÉ: en WebKit sin field-sizing el comentario largo quedaba en 3 líneas con scroll. CÓMO: growWithText pone el alto del texto (scrollHeight) cuando CSS.supports('field-sizing: content') es falso.",
    ).toBe("140px");
  });

  it("con field-sizing lo hace el CSS y no toca el alto", () => {
    vi.stubGlobal("CSS", { supports: (rule: string) => rule === "field-sizing: content" });
    const textarea = textareaWithText(140);
    growWithText(textarea);
    expect(textarea.style.height).toBe("");
  });
});
