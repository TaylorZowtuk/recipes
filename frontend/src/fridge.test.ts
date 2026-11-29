import { describe, expect, it } from "vitest";
import type { CanonicalIngredient } from "./api/client";
import {
  type FridgeCard,
  type FridgeIndex,
  fridgeHeldMatches,
  fridgeMatches,
  fridgeSuggestions,
} from "./fridge";

// Synthetic Canonical Ingredients, wordings and cards.

const canonical = (id: string, family: string, pantry_staple = false): CanonicalIngredient =>
  ({
    id,
    name: id.replace(/-/g, " "),
    family,
    store_category_id: "aisles",
    pantry_staple,
  }) as CanonicalIngredient;
const canonicals = [
  canonical("chicken-thigh", "chicken"),
  canonical("chicken-breast", "chicken"),
  canonical("sour-cream", "cream"),
  canonical("greek-yogurt", "yogurt"),
  canonical("onion", "onion"),
  canonical("garlic", "garlic"),
  canonical("parsley", "herb"),
  canonical("rice", "rice"),
  canonical("salt", "salt", true),
  canonical("olive-oil", "oil", true),
];

const index = (fridge: Partial<FridgeIndex>): FridgeIndex => ({
  needs: [],
  optional: [],
  unresolved: [],
  ...fridge,
});
const need = (c: string, ...subs: string[]) => ({ c, subs });
const card = (
  id: string,
  fridge: FridgeIndex | null | undefined,
  status: FridgeCard["status"] = "ready",
): FridgeCard => ({ id, title: id, status, fridge });

const titles = (cards: FridgeCard[], fridge: string[], ingredients = canonicals) =>
  fridgeMatches(cards, ingredients, fridge).map((g) => [g.label, g.matches.map((m) => m.card.id)]);
const only = (c: FridgeCard, fridge: string[], ingredients = canonicals) => {
  const [group] = fridgeMatches([c], ingredients, fridge);
  return group?.matches[0];
};

describe("fridgeMatches", () => {
  it("has a need when the Fridge holds its exact Canonical Ingredient", () => {
    const stew = card("stew", index({ needs: [need("onion"), need("garlic")] }));
    expect(only(stew, ["onion"])).toEqual({
      card: stew,
      matches: 1,
      missing: ["garlic"],
      swaps: [],
    });
  });

  it("has a need through a Confirmed substitute, shown as a swap", () => {
    const dip = card("dip", index({ needs: [need("sour-cream", "greek-yogurt")] }));
    expect(only(dip, ["greek-yogurt"])).toEqual({
      card: dip,
      matches: 1,
      missing: [],
      swaps: [{ have: "greek yogurt", for: "sour cream" }],
    });
  });

  it("prefers the exact Canonical Ingredient over a swap", () => {
    const dip = card("dip", index({ needs: [need("sour-cream", "greek-yogurt")] }));
    expect(only(dip, ["greek-yogurt", "sour-cream"])?.swaps).toEqual([]);
  });

  it("never counts a family: chicken breast doesn't cover chicken thigh", () => {
    const thighs = card("thighs", index({ needs: [need("chicken-thigh"), need("rice")] }));
    expect(only(thighs, ["chicken-breast", "rice"])?.missing).toEqual(["chicken thigh"]);
    expect(titles([thighs], ["chicken-breast"])).toEqual([]);
  });

  it("ignores Pantry Staples, so marking one changes the results at once", () => {
    const pilaf = card("pilaf", index({ needs: [need("rice"), need("salt"), need("onion")] }));
    expect(only(pilaf, ["rice"])?.missing).toEqual(["onion"]);
    // A staple in the Fridge is no match either.
    expect(titles([pilaf], ["salt"])).toEqual([]);
    expect(only(pilaf, ["rice", "salt"])?.matches).toBe(1);

    const unstapled = canonicals.map((c) => (c.id === "salt" ? { ...c, pantry_staple: false } : c));
    expect(only(pilaf, ["rice"], unstapled)?.missing).toEqual(["salt", "onion"]);
    const onionStaple = canonicals.map((c) =>
      c.id === "onion" ? { ...c, pantry_staple: true } : c,
    );
    expect(only(pilaf, ["rice"], onionStaple)?.missing).toEqual([]);
  });

  const spreads = [...canonicals, canonical("butter", "butter"), canonical("margarine", "butter")];

  it("has a need through a Pantry Staple substitute, shown as a swap but not a match", () => {
    const toast = card("toast", index({ needs: [need("rice"), need("butter", "olive-oil")] }));
    const had = { missing: [], matches: 1, swaps: [{ have: "olive oil", for: "butter" }] };
    // The staple is had whether or not it's in the Fridge.
    expect(only(toast, ["rice"], spreads)).toMatchObject(had);
    expect(only(toast, ["rice", "olive-oil"], spreads)).toMatchObject(had);
  });

  it("never lists a recipe whose only had needs come through Pantry Staple substitutes", () => {
    const toast = card("toast", index({ needs: [need("butter", "olive-oil")] }));
    expect(titles([toast], [], spreads)).toEqual([]);
    expect(titles([toast], ["olive-oil"], spreads)).toEqual([]);
  });

  it("prefers a held substitute over a Pantry Staple one, and the exact one over both", () => {
    const toast = card(
      "toast",
      index({ needs: [need("rice"), need("butter", "olive-oil", "margarine")] }),
    );
    expect(only(toast, ["rice", "margarine", "olive-oil"], spreads)).toMatchObject({
      matches: 2,
      swaps: [{ have: "margarine", for: "butter" }],
    });
    expect(only(toast, ["rice", "butter"], spreads)).toMatchObject({ matches: 2, swaps: [] });
  });

  it("counts a Pantry Staple swap among the swaps it ranks by", () => {
    const cards = [
      card("a-oil", index({ needs: [need("rice"), need("butter", "olive-oil")] })),
      card("b-plain", index({ needs: [need("rice")] })),
    ];
    expect(titles(cards, ["rice"], spreads)).toEqual([["Nothing missing", ["b-plain", "a-oil"]]]);
  });

  it("never misses an optional line, and matches it only when it's held", () => {
    const rice = card("rice", index({ needs: [need("rice")], optional: ["parsley", "salt"] }));
    expect(only(rice, ["rice"])).toMatchObject({ matches: 1, missing: [] });
    expect(only(rice, ["rice", "parsley"])).toMatchObject({ matches: 2, missing: [] });
    expect(only(rice, ["parsley"])).toMatchObject({ matches: 1, missing: ["rice"] });
    expect(only(rice, ["rice", "salt"])).toMatchObject({ matches: 1 });
  });

  it("always misses an unresolved line, as written, after the needs", () => {
    const odd = card(
      "odd",
      index({ needs: [need("garlic"), need("onion")], unresolved: ["1 bunch something odd"] }),
    );
    expect(only(odd, ["onion"])?.missing).toEqual(["garlic", "1 bunch something odd"]);
    expect(only(odd, ["onion", "garlic"])?.missing).toEqual(["1 bunch something odd"]);
  });

  it("falls back to the id of a need with no Canonical Ingredient", () => {
    const lost = card("lost", index({ needs: [need("onion"), need("gone-ingredient")] }));
    expect(only(lost, ["onion"])?.missing).toEqual(["gone-ingredient"]);
  });

  it("matches only Ready cards with a fridge index", () => {
    const fridge = index({ needs: [need("onion")] });
    const cards = [
      card("ready", fridge),
      card("pending", fridge, "pending"),
      card("awaiting", fridge, "awaiting_review"),
      card("old", undefined),
      card("unindexed", null),
    ];
    expect(titles(cards, ["onion"])).toEqual([["Nothing missing", ["ready"]]]);
  });

  it("leaves out cards that use nothing in the Fridge", () => {
    const cards = [
      card("onion-soup", index({ needs: [need("onion")] })),
      card("garlic-bread", index({ needs: [need("garlic")] })),
      card("seasoning", index({ needs: [need("salt"), need("olive-oil")] })),
    ];
    expect(titles(cards, ["onion"])).toEqual([["Nothing missing", ["onion-soup"]]]);
    expect(titles(cards, [])).toEqual([]);
  });

  it("ranks by missing, then matches, then fewer swaps, then title", () => {
    const fridge = ["onion", "garlic", "greek-yogurt"];
    const cards = [
      // Missing 0, 1 match.
      card("b-onion", index({ needs: [need("onion")] })),
      card("a-onion", index({ needs: [need("onion")] })),
      // Missing 0, 2 matches, 1 swap.
      card("a-swap-dip", index({ needs: [need("onion"), need("sour-cream", "greek-yogurt")] })),
      // Missing 0, 2 matches, no swap.
      card("exact", index({ needs: [need("onion"), need("garlic")] })),
      // Missing 1.
      card("one", index({ needs: [need("onion"), need("rice")] })),
      // Missing 2.
      card("two", index({ needs: [need("onion"), need("rice"), need("parsley")] })),
      // Missing 3 and 4 both go under 3+, fewer first.
      card(
        "four",
        index({
          needs: [need("onion"), need("rice"), need("parsley"), need("chicken-thigh")],
          unresolved: ["a pinch of whimsy"],
        }),
      ),
      card(
        "three",
        index({ needs: [need("onion"), need("rice"), need("parsley")], unresolved: ["x"] }),
      ),
    ];
    expect(titles(cards, fridge)).toEqual([
      ["Nothing missing", ["exact", "a-swap-dip", "a-onion", "b-onion"]],
      ["Missing 1", ["one"]],
      ["Missing 2", ["two"]],
      ["Missing 3+", ["three", "four"]],
    ]);
  });

  it("orders titles alphabetically, ignoring case and accents", () => {
    const fridge = index({ needs: [need("onion")] });
    const cards = [
      { ...card("1", fridge), title: "Onion tart" },
      { ...card("2", fridge), title: "épinards" },
      { ...card("3", fridge), title: "apple onion" },
    ];
    const [group] = fridgeMatches(cards, canonicals, new Set(["onion"]));
    expect(group?.matches.map((m) => m.card.title)).toEqual([
      "apple onion",
      "épinards",
      "Onion tart",
    ]);
  });
});

describe("fridgeSuggestions", () => {
  const wordings = [
    { wording: "boneless thighs", canonical_id: "chicken-thigh" },
    { wording: "boneless breasts", canonical_id: "chicken-breast" },
    { wording: "yoghurt", canonical_id: "greek-yogurt" },
    { wording: "chicken thighs", canonical_id: "chicken-thigh" },
    { wording: "boneless mystery", canonical_id: "gone-ingredient" },
  ];
  const names = (query: string, fridge: string[] = []) =>
    fridgeSuggestions(query, canonicals, wordings, fridge).map((c) => c.name);

  it("finds a Canonical Ingredient by any of its wordings", () => {
    expect(names("boneless thighs")).toEqual(["chicken thigh"]);
    expect(names("yoghurt")).toEqual(["greek yogurt"]);
  });

  it("puts name matches first, each once, and leaves out what's in the Fridge", () => {
    expect(names("boneless")).toEqual(["chicken breast", "chicken thigh"]);
    expect(names("chicken")).toEqual(["chicken breast", "chicken thigh"]);
    expect(names("chicken", ["chicken-breast"])).toEqual(["chicken thigh"]);
    expect(names("thigh")).toEqual(["chicken thigh"]);
    expect(names("yog")).toEqual(["greek yogurt"]);
    expect(names("t")).toEqual(["chicken breast", "chicken thigh", "greek yogurt", "salt"]);
  });

  it("ignores case, accents and surrounding spaces, and offers nothing for an empty query", () => {
    expect(names("  ONÏON ")).toEqual(["onion"]);
    expect(names("")).toEqual([]);
    expect(names("   ")).toEqual([]);
  });

  it("offers at most a handful", () => {
    expect(names("e")).toHaveLength(6);
  });
});

describe("fridgeHeldMatches", () => {
  const wordings = [{ wording: "chicken thighs", canonical_id: "chicken-thigh" }];
  const held = (query: string, fridge: string[]) =>
    fridgeHeldMatches(query, canonicals, wordings, fridge).map((c) => c.name);

  it("finds what's in the Fridge by name or wording, and nothing for what isn't", () => {
    expect(held("chicken", ["chicken-thigh", "onion"])).toEqual(["chicken thigh"]);
    expect(held("thighs", ["chicken-thigh"])).toEqual(["chicken thigh"]);
    expect(held("chicken", ["onion"])).toEqual([]);
    expect(held("", ["onion"])).toEqual([]);
  });
});
