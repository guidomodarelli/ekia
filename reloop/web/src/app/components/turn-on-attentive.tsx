/** Turns Claude atento on where a request waits for it, instead of sending the person to look for its switch. */
import { useIsMutating, useMutation } from "@tanstack/react-query";
import { Power } from "lucide-react";
import { attentiveTurnedOnMessage, describeAttentive } from "../../comun/attentive-status.ts";
import { Button } from "../../ui/button.tsx";
import { notify } from "../../ui/toaster.tsx";
import { reasonForPerson } from "./api-error-notice.tsx";
import { useAttentiveResponse, useAttentiveStore } from "./claude-attentive-dock.tsx";

const TURN_ON_KEY = ["attentive", "turn-on"] as const;

/**
 * Claude atento as a waiting request sees it.
 *
 * @returns its state for the person, whether it is off (still true while the switch saves) and how to turn it on.
 */
export function useTurnOnAttentive() {
  const store = useAttentiveStore();
  const attentive = useAttentiveResponse();
  const turnOn = useMutation({
    mutationKey: TURN_ON_KEY,
    mutationFn: () => store.setSwitch(true),
    onSuccess: (response) => notify.info(attentiveTurnedOnMessage(response)),
    onError: (switchError) => notify.error(`No se pudo prender Claude atento: ${reasonForPerson(switchError)}`),
  });
  // shared by the button and the text next to it
  const isTurningOn = useIsMutating({ mutationKey: TURN_ON_KEY }) > 0;
  const status = describeAttentive(attentive);
  return {
    ...status,
    // the switch looks on while it saves: the button stays until Reloop answers
    isOff: isTurningOn || (!!attentive && status.estado === "off"),
    isTurningOn,
    turnOn: () => turnOn.mutate(),
  };
}

/**
 * «Prender Claude atento», only while it is off.
 *
 * @param props the button's size and what its place needs (its width).
 * @returns the button, or nothing.
 */
export function TurnOnAttentiveButton({ size, className }: { size?: "sm" | "lg"; className?: string }) {
  const { isOff, isTurningOn, turnOn } = useTurnOnAttentive();
  if (!isOff) return null;
  return (
    <Button
      size={size}
      className={className}
      disabled={isTurningOn}
      onClick={(event) => {
        // inside a row that opens with a click
        event.stopPropagation();
        turnOn();
      }}
    >
      <Power />
      Prender Claude atento
    </Button>
  );
}
