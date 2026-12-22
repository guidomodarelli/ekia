/**
 * Tests of `growWithText` (web/src/ui/auto-grow.ts, used by `AutoGrowTextarea`): a comment box that grows with what the person writes. Where
 * the browser does it with CSS (`field-sizing: content`) the helper leaves it alone; where it does not (older WebKit,
 * jsdom), it sets the height from the text.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { followWidth, growWithText } from "../../web/src/ui/auto-grow.ts";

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

  it("con field-sizing, el texto de ayuda se lee completo si el navegador deja la caja más corta", () => {
    vi.stubGlobal("CSS", { supports: () => true });
    const textarea = textareaWithText(104);
    Object.defineProperty(textarea, "clientHeight", { configurable: true, value: 94 });
    textarea.style.paddingBottom = "8px"; // WebKit leaves it out of the placeholder's scrollHeight
    textarea.placeholder = "De qué va: una objeción por episodio, un error común o un paso de un proceso…";
    growWithText(textarea);
    expect(
      textarea.style.height,
      "ERROR: el texto de ayuda queda cortado. POR QUÉ: WebKit calcula de menos la caja vacía con field-sizing (22/12/2026, «Pedile una serie» en el celu). CÓMO: en auto-grow.ts, con la caja vacía y el scrollHeight más alto que la caja, poné el alto del texto de ayuda y su margen de abajo.",
    ).toBe("112px");
    textarea.value = "Una serie";
    growWithText(textarea);
    expect(
      textarea.style.height,
      "ERROR: el alto del texto de ayuda quedó fijo. CÓMO: con texto, lo mide el CSS.",
    ).toBe("");
  });

  it("con la caja vacía, vuelve a medir el texto de ayuda cuando cambia el ancho", () => {
    vi.stubGlobal("CSS", { supports: () => true });
    const observers: (() => void)[] = [];
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback: () => void) {
          observers.push(callback);
        }
        observe() {}
        disconnect() {}
      },
    );
    let width = 700;
    let textHeight = 104;
    const textarea = document.createElement("textarea");
    Object.defineProperty(textarea, "scrollHeight", { configurable: true, get: () => textHeight });
    Object.defineProperty(textarea, "clientHeight", { configurable: true, value: 94 });
    Object.defineProperty(textarea, "offsetWidth", { configurable: true, get: () => width });
    textarea.placeholder = "De qué va: una objeción por episodio, un error común o un paso de un proceso…";
    growWithText(textarea);
    const stop = followWidth(textarea);
    width = 340;
    textHeight = 160;
    for (const resized of observers) resized();
    expect(
      textarea.style.height,
      "ERROR: al angostarse la caja, el texto de ayuda queda cortado. POR QUÉ: el alto puesto a mano no sigue al ancho (girar el teléfono en Safari). CÓMO: en auto-grow.ts, followWidth tiene que volver a llamar a growWithText cuando cambia el ancho.",
    ).toBe("160px");
    textHeight = 200;
    for (const resized of observers) resized();
    expect(
      textarea.style.height,
      "ERROR: la caja se volvió a medir sin cambiar de ancho. POR QUÉ: su propio alto dispararía otra medición. CÓMO: compará el ancho antes de medir.",
    ).toBe("160px");
    stop();
  });
});
