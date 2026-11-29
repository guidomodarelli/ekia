/**
 * The shared toggles (web/src/ui/toggle.tsx, on ReUI's toggle): a button that stays pressed. What they promise the
 * pages: they say whether they are pressed (`aria-pressed`, what a screen reader reads and the page's tests ask),
 * a tap hands over the new state, and the one with only an icon is always named by its label.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { IconToggle, Toggle } from "../../web/src/ui/toggle.tsx";
import { TooltipProvider } from "../../web/src/ui/tooltip.tsx";

afterEach(cleanup);

/** A toggle the test presses: «✓ Bien», as the comment box has it. */
function Verdict() {
  const [good, setGood] = useState(false);
  return (
    <Toggle pressed={good} onPressedChange={setGood}>
      ✓ Bien
    </Toggle>
  );
}

describe("Toggle", () => {
  it("says whether it is pressed and a tap hands over the new state", () => {
    render(<Verdict />);
    const toggle = screen.getByRole("button", { name: "✓ Bien" });
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    expect(toggle.dataset.slot).toBe("toggle");
  });

  it("never submits the form around it", () => {
    const submit = vi.fn<() => void>();
    render(
      <form
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <Toggle pressed={false}>Entrada</Toggle>
      </form>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Entrada" }));
    expect(submit).not.toHaveBeenCalled();
  });
});

describe("IconToggle", () => {
  it("is named by its label, hides its icon from screen readers and says whether it is pressed", () => {
    const change = vi.fn<(pressed: boolean) => void>();
    render(
      <TooltipProvider>
        <IconToggle label="Rectángulo (R)" icon={<svg data-testid="icon" />} pressed onPressedChange={change} />
      </TooltipProvider>,
    );
    const toggle = screen.getByRole("button", { name: "Rectángulo (R)" });
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("icon").closest("[aria-hidden='true']")).toBeTruthy();
    fireEvent.click(toggle);
    expect(change).toHaveBeenCalledWith(false);
  });
});
