import { describe, expect, it, vi } from "vitest";
import { createFridgeStore, type FridgeStorage } from "./fridgeStore";

function memoryStorage(): FridgeStorage & { items: Map<string, string> } {
  const items = new Map<string, string>();
  return {
    items,
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => void items.set(key, value),
    removeItem: (key) => void items.delete(key),
  };
}

describe("createFridgeStore", () => {
  it("starts with an empty Fridge", () => {
    expect([...createFridgeStore(memoryStorage()).snapshot()]).toEqual([]);
  });

  it("adds and removes Canonical Ingredients, each once", () => {
    const store = createFridgeStore(memoryStorage());
    store.add("onion");
    store.add("garlic");
    store.add("onion");
    expect([...store.snapshot()]).toEqual(["onion", "garlic"]);
    store.remove("onion");
    store.remove("rice");
    expect([...store.snapshot()]).toEqual(["garlic"]);
  });

  it("keeps the Fridge on the device, so it survives a reload", () => {
    const storage = memoryStorage();
    createFridgeStore(storage).add("onion");
    expect(JSON.parse(storage.items.get("plateful.fridge") ?? "null")).toEqual(["onion"]);
    expect([...createFridgeStore(storage).snapshot()]).toEqual(["onion"]);
  });

  it("clears the Fridge, from the device too", () => {
    const storage = memoryStorage();
    const store = createFridgeStore(storage);
    store.add("onion");
    store.add("garlic");
    store.clear();
    expect([...store.snapshot()]).toEqual([]);
    expect(storage.items.has("plateful.fridge")).toBe(false);
  });

  it("ignores a stored Fridge it can't read", () => {
    for (const [stored, expected] of [
      ["not json", []],
      [JSON.stringify({ onion: true }), []],
      [JSON.stringify(["onion", 2]), ["onion"]],
    ] as const) {
      const storage = memoryStorage();
      storage.items.set("plateful.fridge", stored);
      expect([...createFridgeStore(storage).snapshot()]).toEqual(expected);
    }
  });

  it("still works, for the page's life, when storage throws or is missing", () => {
    const broken: FridgeStorage = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("full");
      },
      removeItem: () => {
        throw new Error("blocked");
      },
    };
    for (const storage of [broken, undefined]) {
      const store = createFridgeStore(storage);
      store.add("onion");
      expect([...store.snapshot()]).toEqual(["onion"]);
      store.clear();
      expect([...store.snapshot()]).toEqual([]);
    }
  });

  it("tells subscribers of a change, and keeps its snapshot until it changes", () => {
    const store = createFridgeStore(memoryStorage());
    const listener = vi.fn();
    const unsubscribe = store.subscribe(listener);
    const before = store.snapshot();
    expect(store.snapshot()).toBe(before);
    store.add("onion");
    expect(listener).toHaveBeenCalledTimes(1);
    expect(store.snapshot()).not.toBe(before);
    store.add("onion");
    store.remove("rice");
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
    store.clear();
    expect(listener).toHaveBeenCalledTimes(1);
  });
});
