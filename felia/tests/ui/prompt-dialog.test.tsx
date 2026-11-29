/**
 * The shared name dialog (`ui/prompt-dialog.tsx`), the one the library (a new folder, renaming one) and Contenido a
 * escala (renaming a project) use: it starts with the current name, the check runs before closing (sync or with the
 * server) and its problem shows under the field, Enter accepts with the spaces collapsed, «Cancelar» answers `null`.
 */
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { useNamePrompt, type NamePromptOptions } from "../../web/src/ui/prompt-dialog.tsx";

afterEach(() => cleanup());

/** A page with a button that asks for a name and shows the answer. */
function AskingPage({ options }: { options: NamePromptOptions }) {
  const { askName, nameDialog } = useNamePrompt();
  const [answer, setAnswer] = useState<string>("(nada)");
  return (
    <>
      <button type="button" onClick={() => void askName(options).then((name) => setAnswer(String(name)))}>
        Preguntar
      </button>
      <output>{answer}</output>
      {nameDialog}
    </>
  );
}

describe("useNamePrompt", () => {
  it("starts with the current name, shows the check's problem and stays open, then accepts the tidy name", async () => {
    const user = userEvent.setup();
    render(
      <AskingPage
        options={{
          title: "Nombre del proyecto",
          confirmLabel: "Guardar",
          value: "Mate",
          check: (name) => (name ? null : "Poné un nombre para el proyecto"),
        }}
      />,
    );
    await user.click(screen.getByRole("button", { name: "Preguntar" }));
    const field = await screen.findByRole("textbox", { name: "Nombre del proyecto" });
    expect((field as HTMLInputElement).value).toBe("Mate");

    await user.clear(field);
    await user.click(screen.getByRole("button", { name: "Guardar" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Poné un nombre para el proyecto");
    expect(screen.getByRole("dialog", { name: "Nombre del proyecto" })).toBeTruthy();

    await user.type(field, "  Mate   nuevo {Enter}");
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe("Mate nuevo"));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("waits for a check with the server and answers null when cancelled", async () => {
    const user = userEvent.setup();
    render(
      <AskingPage
        options={{
          title: "Nueva carpeta",
          confirmLabel: "Crear",
          check: async (name) => (name === "Clientes" ? "Ya hay una carpeta con ese nombre" : null),
        }}
      />,
    );
    await user.click(screen.getByRole("button", { name: "Preguntar" }));
    await user.type(await screen.findByRole("textbox", { name: "Nueva carpeta" }), "Clientes{Enter}");
    expect((await screen.findByRole("alert")).textContent).toBe("Ya hay una carpeta con ese nombre");

    await user.click(screen.getByRole("button", { name: "Cancelar" }));
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe("null"));
  });
});
