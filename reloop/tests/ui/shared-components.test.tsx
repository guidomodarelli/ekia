/**
 * Reloop's shared components (web/src/ui/, on ReUI), rendered for real with React Testing Library: what each one
 * promises the pages. Buttons never submit by accident and an icon button always has a name; a confirmation answers
 * what the person chose; the notices show «Deshacer» and errors stay; a notice inside the page is an alert only when it
 * is an error; the auto-growing box grows also when the page sets its text; the select hands over the chosen value.
 */
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Button, IconButton } from "../../web/src/ui/button.tsx";
import { ConfirmProvider, useConfirm } from "../../web/src/ui/confirm-dialog.tsx";
import { Dialog } from "../../web/src/ui/dialog.tsx";
import { AutoGrowTextarea, SelectField, Slider, Switch } from "../../web/src/ui/fields.tsx";
import { Notice } from "../../web/src/ui/notice.tsx";
import { Toaster, notify } from "../../web/src/ui/toaster.tsx";
import { TooltipProvider } from "../../web/src/ui/tooltip.tsx";

afterEach(() => {
  act(() => notify.clear());
  cleanup();
});

describe("Button", () => {
  it("is a plain button by default (it never submits the form around it) with ReUI's default variant", () => {
    const submit = vi.fn<() => void>();
    render(
      <form
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <Button>Guardar</Button>
      </form>,
    );
    const button = screen.getByRole("button", { name: "Guardar" });
    fireEvent.click(button);
    expect(button.getAttribute("type")).toBe("button");
    expect(button.dataset.slot).toBe("button");
    expect(button.dataset.variant).toBe("default");
    expect(submit).not.toHaveBeenCalled();
  });

  it("takes ReUI's variants and sizes and still submits when asked to", () => {
    const submit = vi.fn<() => void>();
    render(
      <form
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <Button variant="outline" size="sm" type="submit">
          Enviar
        </Button>
      </form>,
    );
    const button = screen.getByRole("button", { name: "Enviar" });
    expect(button.dataset.variant).toBe("outline");
    expect(button.dataset.size).toBe("sm");
    fireEvent.click(button);
    expect(submit).toHaveBeenCalledOnce();
  });

  it("puts its look on a link with asChild, which stays a link", () => {
    render(
      <Button asChild variant="default">
        <a href="/">Ir a la biblioteca</a>
      </Button>,
    );
    const link = screen.getByRole("link", { name: "Ir a la biblioteca" });
    expect(link.getAttribute("href")).toBe("/");
    expect(link.hasAttribute("type")).toBe(false);
  });

  it("an icon button is named by its label", () => {
    render(
      <TooltipProvider>
        <IconButton label="Borrar el comentario" icon={<svg />} />
      </TooltipProvider>,
    );
    expect(screen.getByRole("button", { name: "Borrar el comentario" })).toBeTruthy();
  });
});

function AskToEmptyTrash({ onAnswer }: { onAnswer: (confirmed: boolean) => void }) {
  const confirm = useConfirm();
  return (
    <Button
      onClick={async () =>
        onAnswer(
          await confirm({
            title: "¿Vaciar la papelera?",
            description: "No se puede deshacer.",
            confirmLabel: "Vaciar",
          }),
        )
      }
    >
      Vaciar la papelera
    </Button>
  );
}

describe("useConfirm", () => {
  it("answers true when the person confirms and false when they cancel or press Escape", async () => {
    const answers: boolean[] = [];
    render(
      <ConfirmProvider>
        <AskToEmptyTrash onAnswer={(confirmed) => answers.push(confirmed)} />
      </ConfirmProvider>,
    );
    const ask = screen.getByRole("button", { name: "Vaciar la papelera" });

    fireEvent.click(ask);
    const dialog = await screen.findByRole("alertdialog", { name: "¿Vaciar la papelera?" });
    expect(dialog.textContent).toContain("No se puede deshacer.");
    fireEvent.click(screen.getByRole("button", { name: "Vaciar" }));
    await waitFor(() => expect(answers).toEqual([true]));

    fireEvent.click(ask);
    fireEvent.click(await screen.findByRole("button", { name: "Cancelar" }));
    await waitFor(() => expect(answers).toEqual([true, false]));

    fireEvent.click(ask);
    fireEvent.keyDown(await screen.findByRole("alertdialog"), { key: "Escape" });
    await waitFor(() => expect(answers).toEqual([true, false, false]));
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });
});

function RenameDialog() {
  const [open, setOpen] = useState(true);
  return (
    <Dialog open={open} onOpenChange={setOpen} title="Renombrar la carpeta" footer={<Button>Guardar</Button>}>
      <p>Contenido</p>
    </Dialog>
  );
}

describe("Dialog", () => {
  it("is named by its title, marks itself modal and closes with its ✕", async () => {
    render(<RenameDialog />);
    const dialog = screen.getByRole("dialog", { name: "Renombrar la carpeta" });
    expect(dialog.hasAttribute("data-modal-open")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Cerrar" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
});

describe("notify", () => {
  it("un solo cierre descarta dos fallos consecutivos de dictado", async () => {
    const message = "No se pudo dictar.";
    const issue =
      "ERROR: los fallos de dictado se apilan. POR QUÉ: obligan a cerrar varias veces el mismo aviso. " +
      "CÓMO: reutilizá el identificador del aviso de dictado en ui/toaster.tsx.";
    render(<Toaster />);
    act(() => notify.dictation(message));
    await screen.findByText(message);
    act(() => notify.dictation(message));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(screen.getAllByText(message), `${issue}`).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Cerrar aviso" }));
    await waitFor(() => expect(screen.queryByText(message), `${issue}`).toBeNull());
  });
  it("en una pantalla angosta deja el campo de comentarios libre al avisar", async () => {
    const previousWidth = window.innerWidth;
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 390 });
    try {
      render(<Toaster />);
      act(() => notify.info("Se actualizó la lista."));
      const notice = await screen.findByText("Se actualizó la lista.");
      expect(
        notice.closest("[data-y-position]")?.getAttribute("data-y-position"),
        "ERROR: El aviso queda sobre los comentarios. POR QUÉ: Se escriben en el borde inferior del celular. CÓMO: Ubicá el aviso debajo de la cabecera.",
      ).toBe("top");
    } finally {
      Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: previousWidth });
    }
  });
  it("shows «Deshacer» on an undoable notice and runs it", async () => {
    const undo = vi.fn<() => void>();
    render(<Toaster />);
    act(() => notify.undoable("Video en la papelera", undo));
    expect(await screen.findByText("Video en la papelera")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Deshacer" }));
    expect(undo).toHaveBeenCalledOnce();
    await waitFor(() =>
      expect(
        screen.queryByText("Video en la papelera"),
        "ERROR: el aviso sigue visible tras deshacer. POR QUÉ: Sonner termina la salida de forma asíncrona. CÓMO: verificá el cierre del aviso antes de desmontar Toaster en tests/ui/shared-components.test.tsx.",
      ).toBeNull(),
    );
  });

  it("keeps an error on screen until it is closed", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      render(<Toaster />);
      act(() => notify.error("No se pudo mover el video."));
      expect(await screen.findByText("No se pudo mover el video.")).toBeTruthy();
      await act(async () => {
        vi.advanceTimersByTime(30_000);
      });
      expect(screen.getByText("No se pudo mover el video.")).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("Notice", () => {
  it("an error is an alert, the rest a status", () => {
    render(
      <>
        <Notice tone="error" title="No se pudo cargar el video.">
          Reloop está apagado.
        </Notice>
        <Notice tone="info" title="Claude está mirando." />
      </>,
    );
    expect(screen.getByRole("alert").textContent).toContain("Reloop está apagado.");
    expect(screen.getByRole("status").textContent).toContain("Claude está mirando.");
  });
});

function DraftComposer() {
  const [text, setText] = useState("");
  return (
    <>
      <AutoGrowTextarea aria-label="Comentario" value={text} onChange={(event) => setText(event.target.value)} />
      <Button onClick={() => setText("una\ndos\ntres")}>Restaurar borrador</Button>
    </>
  );
}

function AttentiveSwitch() {
  const [on, setOn] = useState(false);
  return <Switch label="Faro" checked={on} onCheckedChange={setOn} />;
}

describe("form fields", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("the auto-growing box sets its height also when the page changes its text (where CSS cannot)", () => {
    vi.stubGlobal("CSS", { supports: () => false }); // WebKit without field-sizing
    render(<DraftComposer />);
    const box = screen.getByRole("textbox", { name: "Comentario" }) as HTMLTextAreaElement;
    Object.defineProperty(box, "scrollHeight", { configurable: true, get: () => (box.value ? 90 : 40) });
    fireEvent.click(screen.getByRole("button", { name: "Restaurar borrador" }));
    expect(box.style.height).toBe("90px");
  });

  it("the select hands over the chosen value", () => {
    const chosen: string[] = [];
    render(
      <SelectField
        aria-label="Velocidad"
        value="1"
        options={[
          { value: "1", label: "Normal" },
          { value: "1.5", label: "1,5×" },
        ]}
        onValueChange={(value) => chosen.push(value)}
      />,
    );
    fireEvent.change(screen.getByRole("combobox", { name: "Velocidad" }), { target: { value: "1.5" } });
    expect(chosen).toEqual(["1.5"]);
  });

  it("the switch is named by its visible label and says whether it is on", () => {
    render(<AttentiveSwitch />);
    const control = screen.getByRole("switch", { name: "Faro" });
    expect(control.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(control);
    expect(control.getAttribute("aria-checked")).toBe("true");
  });

  it("the slider is named by its label and hands over the number the keyboard moves it to", () => {
    const chosen: number[] = [];
    render(<Slider label="Segundos" min={15} max={90} value={30} onValueChange={(value) => chosen.push(value)} />);
    const thumb = screen.getByRole("slider", { name: "Segundos" });
    expect(thumb.getAttribute("aria-valuenow")).toBe("30");
    fireEvent.keyDown(thumb, { key: "ArrowRight" });
    expect(chosen).toEqual([31]);
  });
});

it("a dialog with nothing to do but read closes with a single Escape", async () => {
  const closes: boolean[] = [];
  render(
    <Dialog open onOpenChange={(open) => closes.push(open)} title="Atajos">
      <p>Espacio: reproducir</p>
    </Dialog>,
  );
  const dialog = await screen.findByRole("dialog", { name: "Atajos" });
  await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
  await userEvent.keyboard("{Escape}");
  expect(
    closes,
    "ERROR: el primer Escape no cierra el diálogo. POR QUÉ: la ✕ recibe el foco al abrir y Escape cierra antes su tooltip. CÓMO: revisá focusFirstControl en web/src/ui/dialog.tsx.",
  ).toEqual([false]);
});
