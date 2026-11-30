import type { CanonicalIngredient, IngredientOperation, WeekPlan } from "./api/client";

// What sets a Canonical Ingredient back as it was before `operation`.
export function ingredientUndo(
  operation: IngredientOperation,
  before: CanonicalIngredient,
): IngredientOperation {
  return operation.op === "set_pantry_staple"
    ? { op: "set_pantry_staple", pantry_staple: before.pantry_staple }
    : { op: "set_store_category", store_category_id: before.store_category_id };
}

type Extras = WeekPlan["grocery_extras"];
// Extras to put (add or replace) and Extra ids to remove.
export type ExtrasChange = { put: Extras; remove: string[] };

// What puts back the Extras `change` replaced or removed, from the Extras before it.
export function extrasUndo(change: ExtrasChange, before: Extras): ExtrasChange {
  const ids = [...Object.keys(change.put), ...change.remove];
  return {
    put: Object.fromEntries(ids.flatMap((id) => (before[id] ? [[id, before[id]]] : []))),
    remove: ids.filter((id) => !before[id]),
  };
}
