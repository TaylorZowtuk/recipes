import { describe, expect, it } from "vitest";
import { AS_WRITTEN, lineView } from "./adjust";
import { perServing } from "./nutrition";
import { flour, nutrients, riceFlour, servings, substitutions } from "./nutrition.fixtures";
import { effective } from "./ourVersion";
import { stepText } from "./stepText";
import { applySwaps } from "./swaps";

describe("applySwaps", () => {
  it("swaps a line for its Confirmed substitute: name, amount, step text and nutrition", () => {
    const recipe = servings(2);
    const { original, facts } = effective(recipe, "ours");
    const swapped = applySwaps(facts, { a: 0 });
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
    });
    expect(facts.ingredients.a?.parse?.name).toBe("flour");
  });

  it("shows the substitute's name in step text over the line's short name", () => {
    const { facts } = effective(servings(2), "ours");
    facts.ingredients.a!.parse!.short_name = "flour";
    expect(applySwaps(facts, { a: 0 }).ingredients.a?.parse?.short_name).toBeNull();
  });

  it("leaves a line with no conversion and no amount Not counted when swapped", () => {
    const recipe = servings(2);
    recipe.facts.ingredients.c!.substitutions = {
      ...substitutions(true),
      items: [{ ...riceFlour, wording: "celery salt" }],
    };
    const { original, facts } = effective(recipe, "ours");
    const line = applySwaps(facts, { c: 0 }).ingredients.c!;
    expect(line.parse?.name).toBe("celery salt");
    expect(line.parse?.quantity).toBeNull();
    expect(line.conversion).toBeNull();
    expect(perServing(original, applySwaps(facts, { c: 0 }))?.notCounted).toEqual([
      "celery salt",
      "milk",
    ]);
  });

  it("ignores an unconfirmed substitution, a stale index and a line with none", () => {
    const { facts } = effective(servings(2), "ours");
    const unconfirmed = { ...facts, ingredients: { ...facts.ingredients, a: flour(false) } };
    expect(applySwaps(unconfirmed, { a: 0 }).ingredients.a).toBe(unconfirmed.ingredients.a);
    expect(applySwaps(facts, { a: 1 }).ingredients.a).toBe(facts.ingredients.a);
    expect(applySwaps(facts, { b: 0, gone: 0 }).ingredients.b).toBe(facts.ingredients.b);
  });
});
