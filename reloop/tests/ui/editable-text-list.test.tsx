/**
 * `TextListField` (web/src/ui/): a list of short texts written one per row. Enter starts the next row with the caret in it,
 * Backspace on an empty row removes it, a row is left or added or removed → «commit» (worth saving), typing only changes
 * the list, and the last row says how many fit.
 */
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TextListField } from "../../web/src/ui/editable-text-list.tsx";
import { TooltipProvider } from "../../web/src/ui/tooltip.tsx";

afterEach(cleanup);

/** The list with its own state, as a page uses it, recording what it tells to save. */
function Harness({
  initial,
  maxItems = 4,
  onCommit,
}: {
  initial: string[];
  maxItems?: number;
  onCommit: (items: string[]) => void;
}) {
  const [items, setItems] = useState(initial);
  return (
    <TooltipProvider>
      <TextListField
        items={items}
        onChange={setItems}
        onCommit={onCommit}
        itemLabel={(index) => `cosa ${index + 1}`}
        addLabel="Sumar una cosa"
        maxItems={maxItems}
        maxLength={50}
        numbered
      />
    </TooltipProvider>
  );
}

describe("TextListField", () => {
  it("shows each row numbered and lets the person write in it without saving on every key", async () => {
    const onCommit = vi.fn<(items: string[]) => void>();
    render(<Harness initial={["Camisa"]} onCommit={onCommit} />);
    const row = screen.getByRole("textbox", { name: "cosa 1" });
    await userEvent.type(row, " lisa");
    expect((row as HTMLTextAreaElement).value).toBe("Camisa lisa");
    expect(screen.getByText("1.")).toBeTruthy();
    expect(onCommit).not.toHaveBeenCalled();
    fireEvent.blur(row);
    expect(onCommit).toHaveBeenLastCalledWith(["Camisa lisa"]);
  });

  it("Enter starts the next row right under it and puts the caret there", async () => {
    const onCommit = vi.fn<(items: string[]) => void>();
    render(<Harness initial={["Primero", "Último"]} onCommit={onCommit} />);
    await userEvent.type(screen.getByRole("textbox", { name: "cosa 1" }), "{Enter}");
    const rows = screen.getAllByRole("textbox") as HTMLTextAreaElement[];
    expect(rows.map((row) => row.value)).toEqual(["Primero", "", "Último"]);
    expect(document.activeElement).toBe(rows[1]);
    expect(onCommit).toHaveBeenLastCalledWith(["Primero", "", "Último"]);
  });

  it("Enter on an empty row does not pile up more empty ones", async () => {
    render(<Harness initial={["Uno", ""]} onCommit={vi.fn<(items: string[]) => void>()} />);
    await userEvent.type(screen.getAllByRole("textbox")[1]!, "{Enter}");
    expect(screen.getAllByRole("textbox")).toHaveLength(2);
  });

  it("Backspace on an empty row removes it and goes back to the one above", async () => {
    const onCommit = vi.fn<(items: string[]) => void>();
    render(<Harness initial={["Uno", ""]} onCommit={onCommit} />);
    await userEvent.type(screen.getAllByRole("textbox")[1]!, "{Backspace}");
    const rows = screen.getAllByRole("textbox") as HTMLTextAreaElement[];
    expect(rows.map((row) => row.value)).toEqual(["Uno"]);
    expect(document.activeElement).toBe(rows[0]);
    expect(onCommit).toHaveBeenLastCalledWith(["Uno"]);
  });

  it("adds a row with its button and removes one with its own, each worth saving", async () => {
    const onCommit = vi.fn<(items: string[]) => void>();
    render(<Harness initial={["Uno"]} onCommit={onCommit} />);
    await userEvent.click(screen.getByRole("button", { name: "+ Sumar una cosa" }));
    expect(screen.getAllByRole("textbox")).toHaveLength(2);
    expect(document.activeElement).toBe(screen.getAllByRole("textbox")[1]);
    await userEvent.click(screen.getByRole("button", { name: "Quitar cosa 1" }));
    expect((screen.getAllByRole("textbox") as HTMLTextAreaElement[]).map((row) => row.value)).toEqual([""]);
    expect(onCommit).toHaveBeenLastCalledWith([""]);
  });

  it("stops adding at the limit and says so", async () => {
    render(<Harness initial={["a", "b"]} maxItems={2} onCommit={vi.fn<(items: string[]) => void>()} />);
    expect(screen.queryByRole("button", { name: "+ Sumar una cosa" })).toBeNull();
    expect(screen.getByText("Ya están las 2 que entran.")).toBeTruthy();
    await act(async () => {
      fireEvent.keyDown(screen.getAllByRole("textbox")[0]!, { key: "Enter" });
    });
    expect(screen.getAllByRole("textbox")).toHaveLength(2);
  });

  it("keeps a row to one line: a pasted line break becomes a space", () => {
    render(<Harness initial={[""]} onCommit={vi.fn<(items: string[]) => void>()} />);
    const row = screen.getByRole("textbox", { name: "cosa 1" }) as HTMLTextAreaElement;
    fireEvent.change(row, { target: { value: "Uno\ndos" } });
    expect(row.value).toBe("Uno dos");
  });
});
