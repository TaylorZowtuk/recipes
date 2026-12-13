import { gramsPerUnit, measure, trusted } from "./adjust";
import type { IngredientFacts, Original, RecipeFacts } from "./api/client";

type Nutrient = "kcal" | "protein_g" | "fat_g" | "carbs_g" | "sodium_mg";
const NUTRIENTS: Nutrient[] = ["kcal", "protein_g", "fat_g", "carbs_g", "sodium_mg"];

// A serving's nutrients, each null when unknown, and the lines left out, by name.
export type PerServing = Record<Nutrient, number | null> & { notCounted: string[] };

type Recipe = {
  ingredients: { id: string; text: string }[];
  yield: Original["yield"];
  amounts?: "absolute" | "ratio";
};

// Grams per one of the line's unit, when its conversion clears the Confidence Threshold.
function grams(line: IngredientFacts): number | undefined {
  if (!line.conversion || !trusted(line.conversion)) return undefined;
  const m = measure(line.parse?.unit ?? null);
  return m?.kind === "mass" ? m.base : gramsPerUnit(line);
}

// One serving's nutrients over the effective lines, optional ones too, from the middle of each
// line's amount; never scaled. A line with no amount, trusted weight or FDC numbers is not
// counted. Null without servings, and for a Ratio Recipe, which has no amounts without a batch.
export function perServing(original: Recipe, facts: RecipeFacts): PerServing | null {
  const servings = original.yield?.servings;
  if (!servings || original.amounts === "ratio") return null;
  const totals: Record<Nutrient, number | null> = {
    kcal: 0,
    protein_g: 0,
    fat_g: 0,
    carbs_g: 0,
    sodium_mg: 0,
  };
  const notCounted: string[] = [];
  for (const { id, text } of original.ingredients) {
    const line = facts.ingredients[id];
    const quantity = line?.parse?.quantity;
    const per = line && grams(line);
    if (!line?.conversion || !quantity || !per) {
      notCounted.push(line?.parse?.name ?? text);
      continue;
    }
    const weight = ((quantity.low + quantity.high) / 2) * per;
    // A nutrient a counted line doesn't know is unknown for the recipe: a sum missing a line
    // would read as the whole.
    for (const n of NUTRIENTS) {
      const value = line.conversion.per_100g[n];
      const total = totals[n];
      totals[n] = value === null || total === null ? null : total + (weight / 100) * value;
    }
  }
  const each = Object.fromEntries(
    NUTRIENTS.map((n) => [n, totals[n] === null ? null : (totals[n] as number) / servings]),
  ) as Record<Nutrient, number | null>;
  return { ...each, notCounted };
}
