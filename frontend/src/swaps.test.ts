import { describe, expect, it } from "vitest";
import { AS_WRITTEN, KEPT, lineView } from "./adjust";
import type { RecipeFacts } from "./api/client";
import { EDITOR_KEPT } from "./factEdits";
import { perServing } from "./nutrition";
import { flour, nutrients, riceFlour, servings, substitutions } from "./nutrition.fixtures";
import { effective } from "./ourVersion";
import { conversion } from "./review.fixtures";
import { stepText } from "./stepText";
import { applySwaps } from "./swaps";

describe("applySwaps", () => {
  it("swaps a line for its Confirmed substitute: name, amount, step text and nutrition", () => {
    const recipe = servings(2);
    const { original, facts } = effective(recipe, "ours");
    const swapped = applySwaps(facts, { a: "rice flour" });
    const line = swapped.ingredients.a!;
    expect(line.parse?.name).toBe("rice flour");
    expect(line.parse?.quantity).toEqual({ low: 150, high: 150 });
    expect(lineView(line, AS_WRITTEN).amount).toBe("150 g");
    expect(stepText(original.steps[0]!, swapped, AS_WRITTEN)).toEqual([
      "Whisk in ",
      { amount: "150 g", name: "rice flour" },
      ".",
    ]);
    // 150 g rice flour and 100 g eggs, serving 2.
    expect(perServing(original, swapped)).toEqual({
      ...nutrients(225, 9, 6.5, 60.5, 70),
      notCounted: ["salt", "milk"],
      uncountedAmounts: 1,
    });
    expect(facts.ingredients.a?.parse?.name).toBe("flour");
  });

  it("weighs a volume range by its line's density, then by the substitute's", () => {
    const recipe = servings(1);
    // Only the milk counts: 1 to 3 cups of a food with 1 g per ml.
    const line = recipe.facts.ingredients.d!;
    recipe.facts.ingredients = {
      d: {
        ...line,
        parse: { ...line.parse!, quantity: { low: 1, high: 3 } },
        conversion: conversion(true, {
          density_g_per_ml: 1,
          per_100g: nutrients(100, 10, 5, 20, 50),
        }),
        substitutions: substitutions(true),
      },
    };
    const { original, facts } = effective(recipe, "ours");
    const cup = 236.5882365;
    expect(perServing(original, facts)?.kcal).toBeCloseTo(2 * cup);
    // ¾ as much rice flour, with 0.6 g per ml and 200 kcal per 100 g.
    const swapped = applySwaps(facts, { d: "rice flour" });
    expect(perServing(original, swapped)?.kcal).toBeCloseTo(2 * cup * 0.75 * 0.6 * 2);
  });

  it("shows the substitute's name in step text over the line's short name", () => {
    const { facts } = effective(servings(2), "ours");
    facts.ingredients.a!.parse!.short_name = "flour";
    expect(applySwaps(facts, { a: "rice flour" }).ingredients.a?.parse?.short_name).toBeNull();
  });

  it("leaves a line with no conversion and no amount Not counted when swapped", () => {
    const recipe = servings(2);
    recipe.facts.ingredients.c!.substitutions = {
      ...substitutions(true),
      items: [{ ...riceFlour, wording: "celery salt" }],
    };
    const { original, facts } = effective(recipe, "ours");
    const line = applySwaps(facts, { c: "celery salt" }).ingredients.c!;
    expect(line.parse?.name).toBe("celery salt");
    expect(line.parse?.quantity).toBeNull();
    expect(line.conversion).toBeNull();
    expect(perServing(original, applySwaps(facts, { c: "celery salt" }))).toMatchObject({
      notCounted: ["celery salt", "milk"],
      uncountedAmounts: 1,
    });
  });

  it("keeps a line an editor kept in its written unit that way, counting the substitute", () => {
    const recipe = servings(1);
    const d = recipe.facts.ingredients.d!;
    const noWeight = { ...riceFlour.fdc, density_g_per_ml: null, refused: "no weight" };
    d.substitutions = {
      ...substitutions(true),
      items: [
        { ...riceFlour, wording: "oat milk" },
        { ...riceFlour, wording: "soy milk", fdc: noWeight },
      ],
    };
    const milk = (refused: string | null, wording: string) => {
      d.conversion = conversion(true, { density_g_per_ml: 1, refused });
      const { original, facts } = effective(recipe, "ours");
      const swapped = applySwaps(facts, { d: wording });
      const view = lineView(swapped.ingredients.d!, AS_WRITTEN, "g");
      return { view, nutrition: perServing(original, swapped) };
    };
    const kept = milk(EDITOR_KEPT, "oat milk");
    expect(kept.view).toMatchObject({ amount: "¾ cup", reason: KEPT });
    expect(kept.nutrition).toMatchObject({ notCounted: ["salt"], uncountedAmounts: 0 });
    expect(kept.nutrition).toEqual(milk(null, "oat milk").nutrition);
    expect(milk(EDITOR_KEPT, "soy milk").nutrition).toMatchObject({
      notCounted: ["salt", "soy milk"],
      uncountedAmounts: 1,
    });
  });

  it("ignores an unconfirmed substitution, an unknown wording and a line with none", () => {
    const { facts } = effective(servings(2), "ours");
    const unconfirmed = { ...facts, ingredients: { ...facts.ingredients, a: flour(false) } };
    expect(applySwaps(unconfirmed, { a: "rice flour" }).ingredients.a).toBe(
      unconfirmed.ingredients.a,
    );
    expect(applySwaps(facts, { a: "oat flour" }).ingredients.a).toBe(facts.ingredients.a);
    expect(applySwaps(facts, { b: "rice flour", gone: "rice flour" }).ingredients.b).toBe(
      facts.ingredients.b,
    );
  });

  it("finds the chosen substitute by its wording after the substitutes are reordered", () => {
    const { facts } = effective(servings(2), "ours");
    const swapped = applySwaps(withSubstitutes(facts, ["oat flour", "rice flour"]), {
      a: "rice flour",
    });
    expect(swapped.ingredients.a?.parse?.name).toBe("rice flour");
    expect(swapped.ingredients.a?.parse?.quantity).toEqual({ low: 150, high: 150 });
  });

  it("leaves the line as it is when the chosen wording is no longer a substitute", () => {
    const { facts } = effective(servings(2), "ours");
    const changed = withSubstitutes(facts, ["oat flour"]);
    expect(applySwaps(changed, { a: "rice flour" }).ingredients.a).toBe(changed.ingredients.a);
  });
});

// The facts with the flour's Confirmed substitutes worded as given, in that order.
function withSubstitutes(facts: RecipeFacts, wordings: string[]): RecipeFacts {
  const a = facts.ingredients.a!;
  const items = wordings.map((wording) => ({ ...riceFlour, wording }));
  return {
    ...facts,
    ingredients: {
      ...facts.ingredients,
      a: { ...a, substitutions: { ...substitutions(true), items } },
    },
  };
}
