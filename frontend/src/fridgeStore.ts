import { useSyncExternalStore } from "react";

export type FridgeStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const KEY = "plateful.fridge";
const EMPTY: ReadonlySet<string> = new Set();

function read(storage: FridgeStorage | undefined): ReadonlySet<string> {
  try {
    const value: unknown = JSON.parse(storage?.getItem(KEY) ?? "null");
    if (Array.isArray(value)) return new Set(value.filter((id) => typeof id === "string"));
  } catch {
    // Unreadable or blocked storage: an empty Fridge.
  }
  return EMPTY;
}

function write(storage: FridgeStorage | undefined, fridge: ReadonlySet<string>) {
  try {
    if (fridge.size === 0) storage?.removeItem(KEY);
    else storage?.setItem(KEY, JSON.stringify([...fridge]));
  } catch {
    // Storage is a convenience: without it the Fridge lasts as long as the page.
  }
}

/**
 * The Fridge: the ids of the Canonical Ingredients someone has on hand, in the order added. It is
 * kept on this device only, until cleared, and never sent to the server.
 */
export function createFridgeStore(storage: FridgeStorage | undefined) {
  let fridge: ReadonlySet<string> | undefined;
  const listeners = new Set<() => void>();

  const snapshot = () => {
    fridge ??= read(storage);
    return fridge;
  };

  const change = (next: ReadonlySet<string>) => {
    fridge = next;
    write(storage, next);
    for (const listener of listeners) listener();
  };

  return {
    /** The Fridge; the same set until it changes. */
    snapshot,
    add: (id: string) => {
      if (!snapshot().has(id)) change(new Set([...snapshot(), id]));
    },
    remove: (id: string) => {
      if (snapshot().has(id)) change(new Set([...snapshot()].filter((held) => held !== id)));
    },
    clear: () => {
      if (snapshot().size > 0) change(EMPTY);
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

function browserStorage(): FridgeStorage | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}

// The app's one Fridge, so the Fridge tab and its picker agree.
export const fridgeStore = createFridgeStore(browserStorage());

/** The ids of the Canonical Ingredients in this device's Fridge. */
export function useFridge(): ReadonlySet<string> {
  return useSyncExternalStore(fridgeStore.subscribe, fridgeStore.snapshot, fridgeStore.snapshot);
}
