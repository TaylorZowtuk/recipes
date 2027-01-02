import { CONFIDENCE_THRESHOLD, gramsPerUnit, measure } from "./adjust";
import type { IngredientFacts, Original, RecipeFacts } from "./api/client";
import { EDITOR_KEPT } from "./factEdits";

type Nutrient = "kcal" | "protein_g" | "fat_g" | "carbs_g" | "sodium_mg";
const NUTRIENTS: Nutrient[] = ["kcal", "protein_g", "fat_g", "carbs_g", "sodium_mg"];

// A serving's nutrients, each null when unknown, and the lines left out, by name.
// `uncountedAmounts` is how many of those have an amount, or may have one: no parse to tell.
export type PerServing = Record<Nutrient, number | null> & {
  notCounted: string[];
  uncountedAmounts: number;
};

type Recipe = {
  ingredients: { id: string; text: string }[];
  yield: Original["yield"];
  amounts: Original["amounts"];
};

// Grams per one of the line's unit, when its conversion is Confirmed and confident enough. A
// refusal leaves a volume or count out, unless an editor kept the written unit, which keeps its
// weight. A mass line needs no portion, so it counts whether or not it's refused.
function grams(line: IngredientFacts): number | undefined {
  const c = line.conversion;
  if (!c?.confirmed || c.confidence < CONFIDENCE_THRESHOLD) return undefined;
  const m = measure(line.parse?.unit ?? null);
  if (m?.kind === "mass") return m.base;
  return !c.refused || c.refused === EDITOR_KEPT ? gramsPerUnit(line) : undefined;
}

// One serving's nutrients over the effective lines, optional ones too, from the middle of each
// line's amount; never scaled. A line with no amount, usable weight or FDC numbers is not
// counted. Null without servings, or when no line is counted: 0 kcal from nothing isn't an estimate.
// Null for a Ratio Recipe too, even at a Batch Size.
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
  let uncountedAmounts = 0;
  for (const { id, text } of original.ingredients) {
    const line = facts.ingredients[id];
    const quantity = line?.parse?.quantity;
    const per = line && grams(line);
    if (!line?.conversion || !quantity || !per) {
      notCounted.push(line?.parse?.name ?? text);
      if (quantity || !line?.parse) uncountedAmounts++;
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
  if (notCounted.length === original.ingredients.length) return null;
  const each = Object.fromEntries(
    NUTRIENTS.map((n) => [n, totals[n] === null ? null : (totals[n] as number) / servings]),
  ) as Record<Nutrient, number | null>;
  return { ...each, notCounted, uncountedAmounts };
}
