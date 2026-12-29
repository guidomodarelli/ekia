import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ProtectedTimeNotice } from "../../web/src/app/document-chat/protected-texts.tsx";
import type { Protection } from "../../web/src/comun/protections.ts";

afterEach(cleanup);

const said = "uno dos tres cuatro cinco seis siete ocho nueve diez";
const protection: Protection = { id: "a", mode: "words", part: "body", quote: said, at: "" };
const show = (wordsPerSecond: number) =>
  render(
    <ProtectedTimeNotice
      protections={[protection]}
      content={{ partes: [{ texto: said }] }}
      limit={{ seconds: 4, wordsPerSecond }}
    />,
  );

describe("the notice about the time of the protected words", () => {
  it("appears as soon as they take longer than the limit, without rounding it away", () => {
    show(2.3); // 4.3 s
    expect(screen.getByText(/ya lleva unos 5 s y elegiste hasta 4 s/)).toBeTruthy();
  });

  it("is not there when they fit exactly", () => {
    show(2.5);
    expect(screen.queryByText(/ya lleva unos/)).toBeNull();
  });
});
