import type { IngredientFacts, RecipeFacts } from "./api/client";

// The swaps chosen while cooking: by line id, the index of the substitute in the line's
// substitutions.
export type Swaps = Record<string, number>;

// The facts with each swapped line as its substitute: the substitute's wording, the line's amount
// × its ratio in the line's unit, and its FDC numbers under the line's trust. Only a Confirmed
// substitution swaps; any other choice, or a stale index, leaves the line as it is.
export function applySwaps(facts: RecipeFacts, swaps: Swaps): RecipeFacts {
  const ingredients = { ...facts.ingredients };
  for (const [id, index] of Object.entries(swaps)) {
    const line = ingredients[id];
    if (line) ingredients[id] = swap(line, index);
  }
  return { ...facts, ingredients };
}

function swap(line: IngredientFacts, index: number): IngredientFacts {
  const substitute = line.substitutions?.confirmed ? line.substitutions.items[index] : undefined;
  if (!substitute || !line.parse) return line;
  const { ratio, fdc } = substitute;
  const q = line.parse.quantity;
  return {
    ...line,
    parse: {
      ...line.parse,
      name: substitute.wording,
      short_name: null,
      quantity: q && { low: q.low * ratio, high: q.high * ratio },
    },
    conversion: line.conversion && { ...line.conversion, ...fdc, fdc_id: substitute.fdc_id },
  };
}
