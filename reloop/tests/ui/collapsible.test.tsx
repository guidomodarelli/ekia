/**
 * The shared `Collapsible` (web/src/ui/collapsible.tsx), rendered for real: closed it hides its content from everyone,
 * and with `keepMounted` the content stays in the page (Guiones reads its lines from the DOM).
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { Collapsible } from "../../web/src/ui/collapsible.tsx";

afterEach(() => cleanup());

function Sample({ keepMounted }: { keepMounted: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <Collapsible label="Otros 2 ganchos" open={open} onOpenChange={setOpen} keepMounted={keepMounted}>
      <button type="button">Adentro</button>
    </Collapsible>
  );
}

describe("Collapsible", () => {
  it("opens and closes from its button, which says how it is", () => {
    render(<Sample keepMounted={false} />);
    const trigger = screen.getByRole("button", { name: "Otros 2 ganchos" });
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("Adentro")).toBeNull();
    fireEvent.click(trigger);
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByRole("button", { name: "Adentro" })).toBeTruthy();
  });

  it("with keepMounted the closed content is in the page but hidden from sight, the keyboard and screen readers", () => {
    render(<Sample keepMounted />);
    expect(screen.getByText("Adentro").closest("[hidden]")).not.toBeNull();
    expect(screen.queryByRole("button", { name: "Adentro" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Otros 2 ganchos" }));
    expect(screen.getByText("Adentro").closest("[hidden]")).toBeNull();
  });
});
