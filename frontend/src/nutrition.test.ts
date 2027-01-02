import { describe, expect, it } from "vitest";
import { AS_WRITTEN, lineView } from "./adjust";
import type { Recipe } from "./api/client";
import { EDITOR_KEPT } from "./factEdits";
import { perServing } from "./nutrition";
import { flour, MASS_REFUSED, nutrients, servings } from "./nutrition.fixtures";
import { effective } from "./ourVersion";
import { conversion } from "./review.fixtures";
import { applySwaps } from "./swaps";

const perServingOf = (recipe: Recipe, version: "ours" | "original" = "ours") => {
  const { original, facts } = effective(recipe, version);
  return perServing(original, facts);
};

describe("perServing", () => {
  it("sums the counted lines, optional ones too, over the servings", () => {
    // 200 g flour and 2 × 50 g eggs, serving 2.
    expect(perServingOf(servings(2))).toEqual({
      ...nutrients(175, 16, 10, 20.5, 120),
      notCounted: ["salt", "milk"],
      uncountedAmounts: 1,
    });
  });

  it("counts a mass line, though the API refuses its conversion for want of a portion", () => {
    const recipe = servings(2);
    expect(recipe.facts.ingredients.a?.conversion?.refused).toBe(MASS_REFUSED);
    expect(perServingOf(recipe)?.notCounted).not.toContain("flour");
    expect(perServingOf(recipe)?.kcal).toBe(175);
  });

  it("counts a mass line in kg", () => {
    const recipe = servings(2);
    const a = recipe.facts.ingredients.a!;
    a.parse = { ...a.parse!, unit: "kg", quantity: { low: 0.2, high: 0.2 } };
    expect(perServingOf(recipe)?.kcal).toBeCloseTo(175);
  });

  it("leaves out a count whose weight is for another unit", () => {
    const recipe = servings(2);
    const b = recipe.facts.ingredients.b!;
    b.parse = { ...b.parse!, unit: "cartons" };
    expect(perServingOf(recipe)?.notCounted).toEqual(["eggs", "salt", "milk"]);
    expect(perServingOf(recipe)?.kcal).toBe(100);
  });

  it("counts a mass line or not whether or not it's swapped", () => {
    const recipe = servings(2);
    const { original, facts } = effective(recipe, "ours");
    expect(perServing(original, applySwaps(facts, { a: "rice flour" }))?.notCounted).not.toContain(
      "rice flour",
    );
    const a = facts.ingredients.a!;
    a.conversion = { ...a.conversion!, confidence: 0.5 };
    expect(perServing(original, facts)?.notCounted).toContain("flour");
    expect(perServing(original, applySwaps(facts, { a: "rice flour" }))?.notCounted).toContain(
      "rice flour",
    );
  });

  it("leaves out a line with no amount or a conversion below the Confidence Threshold", () => {
    const recipe = servings(2);
    const facts = recipe.facts.ingredients;
    facts.b = {
      ...facts.b!,
      conversion: conversion(true, { ...facts.b!.conversion, confidence: 0.5 }),
    };
    expect(perServingOf(recipe)?.notCounted).toEqual(["eggs", "salt", "milk"]);
    expect(perServingOf(recipe)?.kcal).toBe(100);
  });

  it("counts a volume line an editor kept in its written unit, but none refused otherwise", () => {
    const recipe = servings(2);
    const d = recipe.facts.ingredients.d!;
    const withRefusal = (refused: string | null) => {
      d.conversion = conversion(true, { density_g_per_ml: 1, refused });
      return perServingOf(recipe);
    };
    const counted = withRefusal(null);
    expect(counted?.notCounted).toEqual(["salt"]);
    expect(withRefusal(EDITOR_KEPT)).toEqual(counted);
    expect(withRefusal("the portion has no weight")?.notCounted).toEqual(["salt", "milk"]);
    d.conversion = { ...d.conversion!, refused: EDITOR_KEPT, confidence: 0.5 };
    expect(perServingOf(recipe)?.notCounted).toEqual(["salt", "milk"]);
    d.conversion = { ...d.conversion!, confidence: 0.8, confirmed: false };
    expect(perServingOf(recipe)?.notCounted).toEqual(["salt", "milk"]);
  });

  it("counts the lines left out that have an amount, optional ones too, or none known", () => {
    const recipe = servings(2);
    const lines = recipe.facts.ingredients;
    lines.d!.conversion = conversion(true, { density_g_per_ml: 1 });
    expect(perServingOf(recipe)).toMatchObject({ notCounted: ["salt"], uncountedAmounts: 0 });
    lines.b!.conversion = { ...lines.b!.conversion!, confidence: 0.5 };
    expect(perServingOf(recipe)?.uncountedAmounts).toBe(1);
    lines.c!.parse = null;
    expect(perServingOf(recipe)?.uncountedAmounts).toBe(2);
    delete lines.d;
    expect(perServingOf(recipe)).toMatchObject({
      notCounted: ["eggs", "salt to taste", "1 cup milk"],
      uncountedAmounts: 3,
    });
  });

  it("names a line with no parse by its text", () => {
    const recipe = servings(1);
    recipe.facts.ingredients.c = {
      parse: null,
      match: null,
      conversion: null,
      substitutions: null,
    };
    expect(perServingOf(recipe)?.notCounted).toEqual(["salt to taste", "milk"]);
  });

  it("is unknown for a nutrient a counted line doesn't know, though a later one does", () => {
    const recipe = servings(2);
    const a = recipe.facts.ingredients.a!;
    a.conversion = { ...a.conversion!, per_100g: { ...a.conversion!.per_100g, sodium_mg: null } };
    const result = perServingOf(recipe);
    expect(result?.sodium_mg).toBeNull();
    expect(result?.kcal).toBe(175);
  });

  it("uses the middle of a range", () => {
    const recipe = servings(1);
    const a = recipe.facts.ingredients.a!;
    a.parse = { ...a.parse!, quantity: { low: 100, high: 300 } };
    expect(perServingOf(recipe)?.kcal).toBe(350);
  });

  it("follows Our Version", () => {
    const recipe = servings(2, {
      our_version: {
        ingredients: {
          edit: { a: { text: "100 g flour", component: null } },
          remove: ["b"],
          add: [],
        },
        steps: { edit: {}, remove: [], add: [] },
        facts: { ingredients: { a: flour(true, 100) }, steps: {}, difficulty: null },
        note: "Less flour, no eggs.",
        edited_at: "2026-11-02T00:00:00Z",
      },
    });
    recipe.facts.ingredients.b!.conversion!.confirmed = false;
    expect(perServingOf(recipe, "original")).toMatchObject({ kcal: 100, uncountedAmounts: 2 });
    expect(perServingOf(recipe)).toEqual({
      ...nutrients(50, 5, 2.5, 10, 25),
      notCounted: ["salt", "milk"],
      uncountedAmounts: 1,
    });
  });

  it("doesn't change with the scale, though the amounts do", () => {
    const { original, facts } = effective(servings(2), "ours");
    const line = facts.ingredients.a!;
    expect(lineView(line, AS_WRITTEN).amount).toBe("200 g");
    expect(lineView(line, { ...AS_WRITTEN, scale: 2 }).amount).toBe("400 g");
    expect(perServing(original, facts)?.kcal).toBe(175);
  });

  it("is null when no line is counted", () => {
    const recipe = servings(2);
    for (const id of ["a", "b"]) {
      const line = recipe.facts.ingredients[id]!;
      line.conversion = { ...line.conversion!, confirmed: false };
    }
    expect(perServingOf(recipe)).toBeNull();
  });

  it("is null with no servings", () => {
    expect(perServingOf(servings(null))).toBeNull();
    expect(perServingOf(servings(0))).toBeNull();
  });

  it("is null for a Ratio Recipe, even with servings and a line that could be counted", () => {
    const recipe = servings(2);
    recipe.original.amounts = "ratio";
    recipe.original.ratio_basis = "mass";
    expect(perServingOf(recipe)).toBeNull();
  });
});
