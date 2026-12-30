import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, expect, it } from "vitest";
import { Collapsible } from "../../web/src/ui/collapsible.tsx";
import { ProgressBar } from "../../web/src/ui/feedback.tsx";
import { Checkbox, Switch } from "../../web/src/ui/fields.tsx";
import { Toggle } from "../../web/src/ui/toggle.tsx";

afterEach(cleanup);

const issue =
  "ERROR: el control perdió su comportamiento al migrar. POR QUÉ: la persona debe poder usarlo con teclado y conservar lo escrito. CÓMO: revisá los componentes compartidos en web/src/ui/.";

function Panel() {
  const [open, setOpen] = useState(false);
  return (
    <Collapsible label="Notas" open={open} onOpenChange={setOpen} keepMounted>
      <input aria-label="Borrador" />
    </Collapsible>
  );
}

it("conserva el campo dentro del plegable y lo retira del recorrido de teclado al cerrarlo", async () => {
  const user = userEvent.setup();
  render(<Panel />);
  await user.tab();
  await user.keyboard("{Enter}");
  const draft = screen.getByRole("textbox", { name: "Borrador" });
  await user.type(draft, "Texto guardado");
  const trigger = screen.getByRole("button", { name: "Notas" });
  await user.click(trigger);
  expect(screen.queryByRole("textbox"), `${issue}`).toBeNull();
  await user.keyboard("{Enter}");
  expect(screen.getByRole("textbox"), `${issue}`).toBe(draft);
  expect((draft as HTMLInputElement).value, `${issue}`).toBe("Texto guardado");
});

it("expone el estado de los tres controles al activarlos por teclado", async () => {
  const user = userEvent.setup();
  render(
    <>
      <Checkbox aria-label="Elegir" />
      <Switch aria-label="Activar" />
      <Toggle>Fijar</Toggle>
      <ProgressBar label="Carga" value={45} />
    </>,
  );
  for (const [role, state] of [
    ["checkbox", "aria-checked"],
    ["switch", "aria-checked"],
    ["button", "aria-pressed"],
  ] as const) {
    await user.tab();
    await user.keyboard(" ");
    expect(screen.getByRole(role).getAttribute(state), `${issue}`).toBe("true");
  }
  const progress = screen.getByRole("progressbar", { name: "Carga" });
  expect(progress.getAttribute("aria-valuenow"), `${issue}`).toBe("45");
  expect(progress.querySelector<HTMLElement>("[data-slot=progress-indicator]")?.style.width, `${issue}`).toBe("45%");
});
