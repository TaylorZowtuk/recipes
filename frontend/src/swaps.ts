import type { IngredientFacts, RecipeFacts } from "./api/client";
import { EDITOR_KEPT } from "./factEdits";

// The swaps chosen while cooking: by line id, the wording of the chosen substitute, so a newer
// recipe that reorders or changes a line's substitutes can't swap in one nobody chose.
export type Swaps = Record<string, string>;

// The facts with each swapped line as its substitute: the substitute's wording, the line's amount
// × its ratio in the line's unit, and its FDC numbers under the line's trust. A line an editor kept
// in its written unit stays kept. Only a Confirmed substitution swaps; any other choice, or a
// wording no longer among them, leaves the line as it is.
export function applySwaps(facts: RecipeFacts, swaps: Swaps): RecipeFacts {
  const ingredients = { ...facts.ingredients };
  for (const [id, wording] of Object.entries(swaps)) {
    const line = ingredients[id];
    if (line) ingredients[id] = swap(line, wording);
  }
  return { ...facts, ingredients };
}

function swap(line: IngredientFacts, wording: string): IngredientFacts {
  const substitutes = line.substitutions?.confirmed ? line.substitutions.items : [];
  const substitute = substitutes.find((item) => item.wording === wording);
  if (!substitute || !line.parse) return line;
  const { ratio, fdc } = substitute;
  const q = line.parse.quantity;
  const refused = line.conversion?.refused === EDITOR_KEPT ? EDITOR_KEPT : fdc.refused;
  return {
    ...line,
    parse: {
      ...line.parse,
      name: substitute.wording,
      short_name: null,
      quantity: q && { low: q.low * ratio, high: q.high * ratio },
    },
    conversion: line.conversion && {
      ...line.conversion,
      ...fdc,
      fdc_id: substitute.fdc_id,
      refused,
    },
  };
}
