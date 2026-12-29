/**
 * The microphone button (web/src/app/components/dictate-button.tsx): a tap opens and closes it, a long press dictates
 * while it is held, and letting go before the browser gives the microphone leaves it closed. The microphone is the fake
 * of `fake-microphone.ts`.
 */
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { DictateButton } from "../../web/src/app/components/dictate-button.tsx";
import { DICTATION_HOLD_MS } from "../../web/src/app/lib/dictation.ts";
import { useDictation } from "../../web/src/app/lib/use-dictation.ts";
import { TooltipProvider } from "../../web/src/ui/tooltip.tsx";
import { installFakeMicrophone, type FakeMicrophone } from "./fake-microphone.ts";

let microphone: FakeMicrophone | null = null;
afterEach(() => {
  cleanup();
  microphone?.uninstall();
  microphone = null;
});

function Box() {
  const dictation = useDictation({
    target: () => ({ read: () => "", write: () => undefined }),
    onStart: () => undefined,
    transcribe: async () => "",
    notify: () => undefined,
  });
  return (
    <TooltipProvider>
      <DictateButton dictation={dictation} label="Dictar" disabled={false} />
    </TooltipProvider>
  );
}

const settle = (ms = 0) => act(() => new Promise((resolve) => setTimeout(resolve, ms)));
const button = () => screen.getByRole("button");
const isOpen = () => button().getAttribute("aria-label") === "Terminar de dictar";
/** What a browser sends when the finger goes up: the end of the press and then its click. */
const letGo = () => {
  fireEvent.pointerUp(button(), { pointerId: 1 });
  fireEvent.click(button(), { detail: 1 });
};

describe("DictateButton", () => {
  it("opens with a tap and closes with another", async () => {
    microphone = installFakeMicrophone();
    render(<Box />);
    for (const open of [true, false]) {
      fireEvent.pointerDown(button(), { pointerId: 1, button: 0 });
      letGo();
      await settle();
      expect(isOpen()).toBe(open);
    }
  });

  it("dictates while it is held, also when the press is interrupted", async () => {
    microphone = installFakeMicrophone();
    render(<Box />);
    fireEvent.pointerDown(button(), { pointerId: 1, button: 0 });
    await settle(DICTATION_HOLD_MS + 50);
    expect(isOpen()).toBe(true);
    fireEvent.pointerCancel(button(), { pointerId: 1 });
    await settle();
    expect(isOpen()).toBe(false);
    // the keyboard goes on working after it
    fireEvent.click(button(), { detail: 0 });
    await settle();
    expect(isOpen()).toBe(true);
  });

  it("stays closed when it is let go while the browser still asks for the microphone", async () => {
    const allow: (() => void)[] = [];
    microphone = installFakeMicrophone({ asking: new Promise((resolve) => void allow.push(resolve)) });
    render(<Box />);
    fireEvent.pointerDown(button(), { pointerId: 1, button: 0 });
    await settle(DICTATION_HOLD_MS + 50);
    letGo();
    allow[0]!();
    await settle();
    expect(isOpen()).toBe(false);
    expect([microphone.recorders.length, microphone.stoppedTracks()]).toEqual([0, 1]);
  });
});
