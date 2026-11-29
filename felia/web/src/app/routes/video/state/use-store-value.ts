/** Reads one value of a {@link Store} inside a component, re-rendering it only when that value changes. */
import { useSyncExternalStore } from "react";
import type { Store } from "./store.ts";

/**
 * Follows one value of the store.
 *
 * @param store the container.
 * @param select picks the value from the state: a field or something computed from fields that is a primitive (a new
 *   object on each call would re-render forever).
 * @returns the value now.
 */
export function useStoreValue<State, Value>(store: Store<State>, select: (state: State) => Value): Value {
  return useSyncExternalStore(store.subscribe, () => select(store.get()));
}
