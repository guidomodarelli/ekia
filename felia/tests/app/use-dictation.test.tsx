/**
 * `useDictation` (web/src/app/lib/use-dictation.ts): the dictation inside a React component. The microphone button
 * shows the state the dictation is in (it re-renders as the dictation changes), ⌃ Control dictates only where the page
 * asked for it, and leaving the page stops the microphone. The microphone is the fake of `fake-microphone.ts`; React
 * and the dictation run for real.
 */
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { useDictation } from "../../web/src/app/lib/use-dictation.ts";
import { installFakeMicrophone, type FakeMicrophone } from "./fake-microphone.ts";

let microphone: FakeMicrophone | null = null;

afterEach(() => {
  cleanup();
  microphone?.uninstall();
  microphone = null;
});

function Composer({ controlKey = false }: { controlKey?: boolean }) {
  const [text, setText] = useState("");
  const dictation = useDictation(
    {
      target: () => ({ read: () => text, write: setText }),
      onStart: () => undefined,
      transcribe: async () => "",
      notify: () => undefined,
    },
    controlKey,
  );
  return (
    <div>
      <button type="button" aria-pressed={dictation.recording} onClick={() => void dictation.toggle()}>
        Dictar
      </button>
      <p data-testid="hint">{dictation.hint ?? "nada"}</p>
      <p data-testid="text">{text}</p>
    </div>
  );
}

/** Lets the microphone's promise and the recorder's events settle. */
const settle = async (): Promise<void> => {
  await act(async () => {
    for (let round = 0; round < 5; round++) await Promise.resolve();
  });
};

describe("useDictation", () => {
  it("re-renders the component as the dictation starts, writes and stops", async () => {
    microphone = installFakeMicrophone();
    render(<Composer />);
    const button = screen.getByRole("button", { name: "Dictar" });
    expect(button.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(button);
    await settle();
    expect(button.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("hint").textContent).toBe("listening");

    act(() => microphone!.recognitions[0]!.hear("hola ", "mundo"));
    expect(screen.getByTestId("text").textContent).toBe("hola mundo");

    fireEvent.click(button);
    await settle();
    expect(button.getAttribute("aria-pressed")).toBe("false");
    expect(screen.getByTestId("hint").textContent).toBe("nada");
  });

  it("listens to ⌃ Control only when asked, and leaving the page stops the microphone", async () => {
    microphone = installFakeMicrophone();
    const { unmount } = render(<Composer controlKey />);
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Control", bubbles: true }));
    document.dispatchEvent(new KeyboardEvent("keyup", { key: "Control", bubbles: true }));
    await settle();
    expect(screen.getByRole("button", { name: "Dictar" }).getAttribute("aria-pressed")).toBe("true");

    unmount();
    await settle();
    expect(microphone.stoppedTracks()).toBe(1);
  });
});
