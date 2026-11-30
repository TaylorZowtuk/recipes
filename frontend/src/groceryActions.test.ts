import { describe, expect, it } from "vitest";
import type { CanonicalIngredient } from "./api/client";
import { extrasUndo, ingredientUndo } from "./groceryActions";

const onion: CanonicalIngredient = {
  id: "onion",
  name: "onion",
  family: "onion",
  store_category_id: "produce",
  pantry_staple: false,
  confirmed: true,
  confirm_batch: null,
  version: 3,
  schema_version: 1,
};
const oil = { text: "2 L olive oil", canonical_id: "olive", store_category_id: "aisles" };
const towels = { text: "paper towels", canonical_id: null, store_category_id: "household" };

describe("ingredientUndo", () => {
  it("puts back the staple setting the ingredient had", () => {
    expect(ingredientUndo({ op: "set_pantry_staple", pantry_staple: true }, onion)).toEqual({
      op: "set_pantry_staple",
      pantry_staple: false,
    });
  });

  it("moves the ingredient back to the category it was in", () => {
    expect(
      ingredientUndo({ op: "set_store_category", store_category_id: "aisles" }, onion),
    ).toEqual({ op: "set_store_category", store_category_id: "produce" });
  });
});

describe("extrasUndo", () => {
  it("puts back an Extra as it was before a move", () => {
    const moved = { put: { e1: { ...towels, store_category_id: "aisles" } }, remove: [] };
    expect(extrasUndo(moved, { e1: towels, e2: oil })).toEqual({ put: { e1: towels }, remove: [] });
  });

  it("puts back each removed Extra", () => {
    expect(extrasUndo({ put: {}, remove: ["e1", "e2"] }, { e1: towels, e2: oil })).toEqual({
      put: { e1: towels, e2: oil },
      remove: [],
    });
  });

  it("removes an Extra the change added", () => {
    expect(extrasUndo({ put: { e3: oil }, remove: [] }, { e1: towels })).toEqual({
      put: {},
      remove: ["e3"],
    });
  });
});
