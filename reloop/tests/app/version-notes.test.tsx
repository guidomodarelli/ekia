import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it } from "vitest";
import { VersionNotes } from "../../web/src/app/history/version-marks.tsx";
import type { VersionMarkChange } from "../../web/src/comun/version-marks.ts";

afterEach(cleanup);

it("refreshes untouched fields without replacing a local edit or saving stale text on blur", async () => {
  const user = userEvent.setup();
  const changes: VersionMarkChange[] = [];
  const notes = (name: string, note: string) => (
    <VersionNotes number={3} mark={{ name, note }} onChange={(change) => Promise.resolve(changes.push(change))} />
  );
  const { rerender } = render(notes("Vieja", "Antes"));
  await user.click(screen.getByRole("button", { name: "Nombre y notas de la V3" }));
  const name = screen.getByRole<HTMLInputElement>("textbox", { name: "Nombre" });
  const note = screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Notas" });
  rerender(notes("Nueva", "Después"));
  expect(name.value).toBe("Nueva");
  expect(note.value).toBe("Después");
  await user.click(name);
  await user.tab();
  expect(changes).toEqual([]);
  await user.type(note, " de leer");
  rerender(notes("Otra", "Nota externa"));
  expect(name.value).toBe("Otra");
  expect(note.value).toBe("Después de leer");
  await user.tab();
  expect(changes).toEqual([{ note: "Después de leer" }]);
  rerender(notes("Otra", "Después de leer"));
  rerender(notes("Última", "Cierre"));
  expect(note.value).toBe("Cierre");
});
