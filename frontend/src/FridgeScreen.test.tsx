// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CanonicalIngredient, Card } from "./api/client";
import { FridgeScreen } from "./FridgeScreen";
import type { FridgeIndex } from "./fridge";
import { fridgeStore } from "./fridgeStore";

// A synthetic Collection: Canonical Ingredients, a wording, and cards with fridge indexes.
const canonical = (id: string, pantry_staple = false) =>
  ({ id, name: id.replace(/-/g, " "), pantry_staple }) as CanonicalIngredient;
const card = (id: string, title: string, fridge: Partial<FridgeIndex>): Card => ({
  id,
  title,
  site_name: null,
  stated_seconds: null,
  status: "ready",
  preview: null,
  difficulty: null,
  difficulty_suggested: false,
  tags: [],
  needs_review: { open_issues: 0, unconfirmed: 0, flagged: 0 },
  recipe_version: 1,
  host: null,
  fridge: { needs: [], optional: [], unresolved: [], ...fridge },
  our_version_status: null,
  schema_version: 1,
});
const need = (c: string, ...subs: string[]) => ({ c, subs });
const shown = {
  canonical_ingredients: [
    canonical("garlic"),
    canonical("milk"),
    canonical("plain-yogurt"),
    canonical("rolled-oats"),
    canonical("onion"),
    canonical("lemon"),
    canonical("frozen-peas"),
    canonical("salt", true),
  ],
  wordings: [{ wording: "garlic cloves", canonical_id: "garlic" }],
  cards: [
    card("oats", "Synthetic Oats", { needs: [need("rolled-oats"), need("milk", "plain-yogurt")] }),
    card("stew", "Synthetic Stew", {
      needs: [need("garlic"), need("onion"), need("lemon"), need("salt")],
      unresolved: ["1 bunch odd herbs"],
    }),
  ],
};
let collectionState: unknown = { state: "ready", value: shown };
vi.mock("./collection", () => ({ useCollection: () => collectionState }));
vi.mock("./AccountMenu", () => ({ AccountMenu: () => null }));
// The cards come from the Recipes tab, which imports the Week Plan's store.
vi.mock("./weeks", () => ({ useToday: () => "2026-11-04", useWeek: () => ({}) }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
const mount = () => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root.render(
      <MemoryRouter>
        <FridgeScreen />
      </MemoryRouter>,
    ),
  );
};
beforeEach(() => {
  collectionState = { state: "ready", value: shown };
  act(() => fridgeStore.clear());
  mount();
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const search = () =>
  host.querySelector<HTMLInputElement>('input[type="search"]') as HTMLInputElement;
const type = (value: string) =>
  act(() => {
    const input = search();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
const labelled = (name: string) => {
  const found = host.querySelector<HTMLElement>(`[aria-label="${name}"]`);
  if (!found) throw new Error(`nothing named ${name}`);
  return found;
};
const named = (name: string) => host.querySelector(`[aria-label="${name}"]`);
const click = (element: HTMLElement) => act(() => element.click());
const text = (element: Element | null) => element?.textContent?.replace(/\s+/g, " ").trim();
const add = (query: string, name: string) => {
  type(query);
  click(labelled(`Add ${name}`));
};
const held = () => [...labelled("In the Fridge").querySelectorAll("li")].map(text);

describe("FridgeScreen", () => {
  it("prompts to add what you have while the Fridge is empty", () => {
    expect(text(host.querySelector(".result-count"))).toBe(
      "Add what you have, and the recipes you can cook with it show here.",
    );
    expect(named("In the Fridge")).toBeNull();
    expect(host.textContent).not.toContain("Clear");
  });

  it("adds a suggestion found by a wording as a chip, and clears the search", () => {
    type("garlic cloves");
    expect(text(labelled("Suggestions"))).toBe("+ garlic");
    click(labelled("Add garlic"));
    expect(held()).toEqual(["garlic"]);
    expect(search().value).toBe("");
    expect(named("Suggestions")).toBeNull();
    expect(document.activeElement).toBe(search());
    expect(JSON.parse(localStorage.getItem("plateful.fridge") ?? "[]")).toEqual(["garlic"]);
  });

  it("says when nothing matches the search", () => {
    type("saffron");
    expect(host.textContent).toContain("No Canonical Ingredient matches “saffron”.");
  });

  it("announces the no-match note in its own live region, apart from the result count", () => {
    const typeahead = () => text(host.querySelector('[role="status"]:not(.result-count)'));
    expect(typeahead()).toBe("");
    type("saffron");
    expect(typeahead()).toBe("No Canonical Ingredient matches “saffron”.");
    expect(text(host.querySelector(".result-count"))).toContain("Add what you have");
  });

  it("says a match is already in the Fridge instead of saying nothing matches", () => {
    add("garlic", "garlic");
    type("garlic");
    expect(text(host.querySelector('[role="status"]:not(.result-count)'))).toBe(
      "garlic is already in your Fridge.",
    );
    type("garlic cloves");
    expect(host.textContent).toContain("garlic is already in your Fridge.");
  });

  it("removes a chip, and Clear empties the Fridge", () => {
    add("garlic", "garlic");
    add("onion", "onion");
    click(labelled("Remove garlic"));
    expect(held()).toEqual(["onion"]);
    add("lemon", "lemon");
    const clear = [...host.querySelectorAll("button")].find((b) => text(b) === "Clear");
    click(clear as HTMLElement);
    expect(named("In the Fridge")).toBeNull();
    expect(localStorage.getItem("plateful.fridge")).toBeNull();
  });

  it("groups the matches, with Missing 3+ folded, and lists what's missing and the swaps", () => {
    add("oats", "rolled oats");
    add("yogurt", "plain yogurt");
    add("garlic", "garlic");
    const headings = [...host.querySelectorAll("h2")].map(text);
    expect(headings).toEqual(["Nothing missing", "Missing 3+"]);

    const ready = labelled("Nothing missing");
    expect(text(ready.querySelector(".card-title"))).toBe("Synthetic Oats");
    expect(text(ready.querySelector(".fridge-notes"))).toBe("Have plain yogurt for milk");
    expect(ready.closest("details")).toBeNull();

    const far = labelled("Missing 3+");
    const details = far.closest("details");
    expect(details?.open).toBe(false);
    expect(text(details?.querySelector("summary") ?? null)).toBe("Show 1 recipe");
    // The Pantry Staple salt is neither missing nor a match; an unresolved line is missing as written.
    expect(text(far.querySelector(".fridge-notes"))).toBe(
      "Missing: onion, lemon, 1 bunch odd herbs",
    );
    expect(text(host.querySelector(".result-count"))).toBe("2 recipes use what’s in your Fridge");
  });

  it("says when no recipe uses what's in the Fridge", () => {
    add("peas", "frozen peas");
    expect(text(host.querySelector(".result-count"))).toBe(
      "No Ready recipe uses what’s in your Fridge.",
    );
  });

  it("says the Collection is loading", () => {
    act(() => root.unmount());
    host.remove();
    collectionState = { state: "loading" };
    mount();
    expect(text(host.querySelector(".result-count"))).toBe("Loading the Collection…");
  });

  it("offers a retry when the Collection can't be loaded", () => {
    const retry = vi.fn();
    act(() => root.unmount());
    host.remove();
    collectionState = { state: "failed", notFound: false, retry };
    mount();
    expect(text(host.querySelector('[role="alert"]'))).toBe("The Collection couldn’t be loaded.");
    click([...host.querySelectorAll("button")].find((b) => text(b) === "Try again") as HTMLElement);
    expect(retry).toHaveBeenCalledOnce();
  });
});
