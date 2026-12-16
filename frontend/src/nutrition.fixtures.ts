import type { IngredientFacts, Recipe } from "./api/client";
import { conversion, recipe, parse as reviewParse, stamp } from "./review.fixtures";

// A synthetic recipe serving 2, for the nutrition and swaps tests: 200 g flour (with a Confirmed
// substitute, 3/4 as much rice flour; its conversion refused, as the API does for a mass portion),
// 2 large eggs (optional), salt to taste and 1 cup milk whose conversion hasn't been checked. Step
// s1 whisks in the flour.

export const nutrients = (
  kcal: number,
  protein_g: number,
  fat_g: number,
  carbs_g: number,
  sodium_mg: number,
) => ({
  kcal,
  protein_g,
  fat_g,
  carbs_g,
  sodium_mg,
});

export const parse = (
  name: string,
  quantity: number | null,
  unit: string | null,
  fields: object = {},
) => ({
  ...reviewParse(name, true, unit),
  quantity: quantity === null ? null : { low: quantity, high: quantity },
  ...fields,
});

export const riceFlour = {
  wording: "rice flour",
  canonical_id: "01K7TESTCANON0000000000003",
  ratio: 0.75,
  note: "",
  fdc_id: 3,
  portion_id: null,
  fdc: {
    dataset: "foundation" as const,
    release: "2025-04",
    per_100g: nutrients(200, 4, 2, 80, 0),
    density_g_per_ml: 0.6,
    count_unit: null,
    grams_per_count: null,
    refused: null,
  },
};

export const substitutions = (confirmed: boolean) => ({
  ...stamp(confirmed),
  items: [riceFlour],
});

export const MASS_REFUSED = "g is a mass, which gives no conversion";

export const flour = (confirmedSubstitutions = true, quantity = 200): IngredientFacts =>
  ({
    parse: parse("flour", quantity, "g"),
    match: null,
    conversion: conversion(true, {
      per_100g: nutrients(100, 10, 5, 20, 50),
      refused: MASS_REFUSED,
    }),
    substitutions: substitutions(confirmedSubstitutions),
  }) as IngredientFacts;

export const servings = (count: number | null, fields: Partial<Recipe> = {}): Recipe => {
  const base = recipe();
  return recipe({
    original: {
      ...base.original,
      ingredients: [
        { id: "a", text: "200 g flour", component: null },
        { id: "b", text: "2 large eggs (optional)", component: null },
        { id: "c", text: "salt to taste", component: null },
        { id: "d", text: "1 cup milk", component: null },
      ],
      steps: [{ id: "s1", text: "Whisk in the flour.", component: null }],
      yield: { text: `Serves ${count}`, servings: count, unit: null },
    },
    facts: {
      ingredients: {
        a: flour(),
        b: {
          parse: parse("eggs", 2, "large", { optional: true }),
          match: null,
          conversion: conversion(true, {
            count_unit: "large",
            grams_per_count: 50,
            per_100g: nutrients(150, 12, 10, 1, 140),
          }),
          substitutions: null,
        },
        c: {
          parse: parse("salt", null, null, { comment: "to taste" }),
          match: null,
          conversion: null,
          substitutions: null,
        },
        d: {
          parse: parse("milk", 1, "cup"),
          match: null,
          conversion: conversion(false, { density_g_per_ml: 1.03 }),
          substitutions: null,
        },
      },
      steps: {
        s1: {
          segments: {
            ...stamp(true),
            segments: [
              { t: "text", v: "Whisk in " },
              { t: "ingredient", ref: "a", written: "the flour", portion: 1 },
              { t: "text", v: "." },
            ],
          },
          uses: { ...stamp(true), uses: [{ ref: "a", portion: 1 }] },
        },
      },
      difficulty: null,
    },
    ...fields,
  } as Partial<Recipe>);
};
