/**
 * The shared `Badge` and `Toggle` (web/src/ui/, on ReUI's), rendered for real: the badge says what it is and keeps
 * ReUI's variant; the toggle is a button that says whether it is on (`aria-pressed`) and reports each press.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { Badge } from "../../web/src/ui/badge.tsx";
import { Toggle } from "../../web/src/ui/toggle.tsx";

afterEach(() => cleanup());

describe("Badge", () => {
  it("shows its text with ReUI's badge and the variant it was given", () => {
    render(<Badge variant="info-light">Historias</Badge>);
    const badge = screen.getByText("Historias");
    expect(badge.dataset.slot).toBe("badge");
    expect(badge.dataset.variant).toBe("info-light");
  });
});

/** A toggle whose state lives in the page, as the pages use it. */
function VoiceToggle() {
  const [on, setOn] = useState(false);
  return (
    <Toggle pressed={on} onPressedChange={setOn}>
      Voz alta
    </Toggle>
  );
}

describe("Toggle", () => {
  it("is a button that says whether it is pressed and switches on each press", () => {
    render(<VoiceToggle />);
    const toggle = screen.getByRole("button", { name: "Voz alta" });
    expect(toggle.getAttribute("type")).toBe("button");
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
  });
});
