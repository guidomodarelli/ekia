/**
 * A tiny state container the video page shares between its pieces without React context re-rendering everything: the
 * playback (whose time changes on every frame while it plays) and the comment being written. A component reads one
 * field with `useStoreValue(store, (state) => state.field)` and re-renders only when that field changes; the keyboard
 * and the event listeners read `store.get()` at the moment they run.
 */

/** A change: the fields that change, or a function from the current state to them. */
export type StoreChange<State> = Partial<State> | ((state: State) => Partial<State>);

/** The container. */
export interface Store<State> {
  /** The state now. */
  get(): State;
  /** Merges a change into the state and tells the listeners (only when a field actually changed). */
  set(change: StoreChange<State>): void;
  /** Calls `listener` after each change; answers how to stop. */
  subscribe(listener: () => void): () => void;
}

/**
 * Creates a container.
 *
 * @param initial the first state.
 * @returns the container.
 */
export function createStore<State extends object>(initial: State): Store<State> {
  let state = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => state,
    set(change) {
      const fields = typeof change === "function" ? change(state) : change;
      const changed = (Object.keys(fields) as (keyof State)[]).some((key) => !Object.is(fields[key], state[key]));
      if (!changed) return;
      state = { ...state, ...fields };
      for (const listener of listeners) listener();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
