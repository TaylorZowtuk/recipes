import { describe, expect, it } from "vitest";
import {
  type AdjustChoices,
  AS_WRITTEN,
  assumedScale,
  BATCH_UNITS,
  type Batch,
  type BatchUnit,
  batchAmounts,
  CONFIDENCE_THRESHOLD,
  lineView,
  PARTS,
  partsTotal,
  type RatioBasis,
  startingBatch,
  temperature,
  type UnitChoice,
  type Units,
  weightRefusal,
} from "./adjust";
import type { ConversionFact, Factor, IngredientFacts, ParseFact, RecipeFacts } from "./api/client";
import { applySwaps } from "./swaps";

const parse = (fact: Partial<ParseFact>): ParseFact => ({
  quantity: null,
  unit: null,
  unit_kind: null,
  name: "ingredient",
  short_name: null,
  preparation: null,
  comment: null,
  optional: false,
  provenance: "parser",
  confidence: 0.9,
  estimated: false,
  confirmed: false,
  confirmed_by: null,
  confirmed_at: null,
  confirm_batch: null,
  ...fact,
});

const conversion = (fact: Partial<ConversionFact>): ConversionFact => ({
  provenance: "fdc",
  confidence: 0.9,
  estimated: false,
  confirmed: true,
  confirmed_by: "editor",
  confirmed_at: "2026-11-01T00:00:00Z",
  confirm_batch: null,
  dataset: "foundation",
  fdc_id: 1,
  release: "2025-04",
  per_100g: {} as ConversionFact["per_100g"],
  density_g_per_ml: null,
  grams_per_count: null,
  count_unit: null,
  refused: null,
  ...fact,
});

// A line of `amount` `unit` (a number, or [low, high]), with an optional conversion.
function line(
  amount: number | [number, number] | null,
  unit: string | null,
  unit_kind: ParseFact["unit_kind"],
  conv: ConversionFact | null = null,
): IngredientFacts {
  const [low, high] = typeof amount === "number" ? [amount, amount] : (amount ?? [0, 0]);
  return {
    parse: parse({ quantity: amount === null ? null : { low, high }, unit, unit_kind }),
    match: null,
    conversion: conv,
    substitutions: null,
  };
}

const at = (units: Units, scale: Factor = 1): AdjustChoices => ({ scale, units });
const show = (l: IngredientFacts, units: Units, scale: Factor = 1) =>
  lineView(l, at(units, scale)).amount;
const amountOf = (l: IngredientFacts, choices: AdjustChoices, tap?: UnitChoice) =>
  lineView(l, choices, tap).amount;

// The units taps cycle a line through, from the unit system's, following each view's next.
function unitsCycled(l: IngredientFacts, choices: AdjustChoices): UnitChoice[] {
  const seen: UnitChoice[] = [choices.units];
  let next = lineView(l, choices).next;
  while (next && next !== choices.units) {
    seen.push(next);
    next = lineView(l, choices, next).next;
  }
  return seen;
}

const flour = conversion({ density_g_per_ml: 0.5 }); // 1 cup ≈ 118 g
const eggs = conversion({ grams_per_count: 50, count_unit: "large" });
const cloves = conversion({ grams_per_count: 3, count_unit: "clove" });

describe("As written", () => {
  it("shows exactly the written unit at 1×", () => {
    expect(show(line(3, "tsp", "volume"), "written")).toBe("3 tsp");
    expect(show(line(16, "tbsp", "volume"), "written")).toBe("16 tbsp");
    expect(show(line(1.5, "cup", "volume"), "written")).toBe("1½ cups");
    expect(show(line(400, "g", "mass"), "written")).toBe("400 g");
  });

  it("scales in kitchen fractions", () => {
    expect(show(line(4, "cloves", "count"), "written", 3)).toBe("12 cloves");
    expect(show(line(2, null, "count"), "written", 0.5)).toBe("1");
    expect(show(line(400, "g", "mass"), "written", 1.5)).toBe("600 g");
    expect(show(line(1, "lb", "mass"), "written", 1.5)).toBe("1½ lb");
  });

  it("tidies scaled spoons and cups to the friendliest kitchen unit", () => {
    expect(show(line(1, "tsp", "volume"), "written", 3)).toBe("1 tbsp");
    expect(show(line(8, "tbsp", "volume"), "written", 2)).toBe("1 cup");
    expect(show(line(16, "tsp", "volume"), "written", 3)).toBe("1 cup");
    expect(show(line(1 / 3, "cup", "volume"), "written", 1.5)).toBe("½ cup");
    expect(show(line(2, "tsp", "volume"), "written", 3)).toBe("2 tbsp");
    // A small cup amount falls back to spoons.
    expect(show(line(1 / 4, "cup", "volume"), "written", 0.5)).toBe("2 tbsp");
    expect(show(line(1 / 3, "cup", "volume"), "written", 0.5)).toBe("2⅔ tbsp");
    expect(show(line(1, "tsp", "volume"), "written", 0.5)).toBe("½ tsp");
  });

  it("tidies a range by its high end", () => {
    expect(show(line([0.5, 3], "tbsp", "volume"), "written", 1.5)).toBe("¾–4½ tbsp");
    expect(show(line([0.75, 1.25], "cup", "volume"), "written", 1.5)).toBe("1⅛–1⅞ cups");
    expect(show(line([100, 500], "ml", "volume"), "us", 0.5)).toBe("¼–1 cup");
    // A low end under ⅛ of the larger unit keeps the smaller one.
    expect(show(line([1, 50], "ml", "volume"), "us")).toBe("¼–10⅛ tsp");
  });

  it("measures cups in ⅛ steps, like spoons", () => {
    expect(show(line(0.75, "cup", "volume"), "written", 1.5)).toBe("1⅛ cups");
    expect(show(line(0.75, "cup", "volume"), "us", 1.5)).toBe("1⅛ cups");
    expect(show(line(6, "tbsp", "volume"), "written", 3)).toBe("1⅛ cups");
    expect(show(line(2, "tbsp", "volume"), "written", 3)).toBe("⅜ cup");
  });

  it("rounds a converted cup amount to the nearest ⅛ cup", () => {
    expect(show(line(75, "ml", "volume"), "us")).toBe("⅓ cup");
    expect(show(line(158, "ml", "volume"), "us")).toBe("⅔ cup");
    expect(show(line(100, "ml", "volume"), "us")).toBe("⅜ cup");
    expect(show(line(200, "ml", "volume"), "us")).toBe("⅞ cup");
    expect(show(line(300, "ml", "volume"), "us")).toBe("1¼ cups");
    expect(show(line(500, "ml", "volume"), "us")).toBe("2⅛ cups");
    expect(show(line(4, "l", "volume"), "us")).toBe("16⅞ cups");
  });

  it("shows a range past 1 cup in cups, with a low end of at least ⅛ cup", () => {
    expect(show(line([5, 250], "ml", "volume"), "us")).toBe("⅛–1 cup");
    expect(show(line([1 / 48, 2], "cup", "volume"), "written", 2)).toBe("⅛–4 cups");
    expect(show(line([1, 32], "tsp", "volume"), "written", 2)).toBe("⅛–1⅓ cups");
  });
});

describe("Metric", () => {
  it("converts weights to g, and kg from 1000 g", () => {
    expect(show(line(8, "oz", "mass"), "metric")).toBe("227 g");
    expect(show(line(1, "lb", "mass"), "metric", 3)).toBe("1.36 kg");
    expect(show(line(2.2046226, "lb", "mass"), "metric")).toBe("1 kg");
  });

  it("reads the plural and spelled-out measures the API knows", () => {
    expect(show(line(2, "tsps", "volume"), "written", 3)).toBe("2 tbsp");
    expect(show(line(8, "tbsps", "volume"), "written", 2)).toBe("1 cup");
    expect(show(line(1, "fluid ounce", "volume"), "metric")).toBe("30 ml");
    expect(show(line(2, "fluid ounces", "volume"), "metric")).toBe("59 ml");
  });

  it("converts cups, fl oz, pints, quarts and gallons to ml, and l from 1000 ml", () => {
    expect(show(line(1, "cup", "volume"), "metric")).toBe("237 ml");
    expect(show(line(2, "floz", "volume"), "metric")).toBe("59 ml");
    expect(show(line(1, "pt", "volume"), "metric")).toBe("473 ml");
    expect(show(line(1, "qt", "volume"), "metric", 2)).toBe("1.89 l");
    expect(show(line(1, "gal", "volume"), "metric")).toBe("3.79 l");
  });

  it("keeps spoons as spoons, tidied when scaled", () => {
    expect(show(line(1, "tbsp", "volume"), "metric")).toBe("1 tbsp");
    expect(show(line(1, "tsp", "volume"), "metric", 3)).toBe("1 tbsp");
    expect(show(line(8, "tbsp", "volume"), "metric", 2)).toBe("16 tbsp");
  });

  it("keeps counts and metric units", () => {
    expect(show(line(4, "cloves", "count"), "metric", 2)).toBe("8 cloves");
    expect(show(line(250, "ml", "volume"), "metric")).toBe("250 ml");
  });

  it("shows metric units as decimals, rescaled between g and kg, ml and l", () => {
    expect(show(line(1.5, "kg", "mass"), "metric", 0.5)).toBe("750 g");
    expect(show(line(600, "ml", "volume"), "metric", 2)).toBe("1.2 l");
    expect(show(line(1.5, "kg", "mass"), "metric")).toBe("1.5 kg");
    expect(show(line(2.5, "g", "mass"), "metric")).toBe("2.5 g");
    expect(show(line(1.25, "ml", "volume"), "metric")).toBe("1.25 ml");
    expect(show(line(250, "g", "mass"), "metric", 1.5)).toBe("375 g");
  });
});

describe("US", () => {
  it("converts weights to oz, and lb from 16 oz", () => {
    expect(show(line(100, "g", "mass"), "us")).toBe("3½ oz");
    expect(show(line(1, "kg", "mass"), "us")).toBe("2¼ lb");
    expect(show(line(454, "g", "mass"), "us")).toBe("1 lb");
  });

  it("converts ml and l to spoons and cups", () => {
    expect(show(line(250, "ml", "volume"), "us")).toBe("1 cup");
    expect(show(line(15, "ml", "volume"), "us")).toBe("1 tbsp");
    expect(show(line(5, "ml", "volume"), "us")).toBe("1 tsp");
    expect(show(line(2, "l", "volume"), "us")).toBe("8½ cups");
  });

  it("keeps US units", () => {
    expect(show(line(1, "lb", "mass"), "us")).toBe("1 lb");
    expect(show(line(1 / 3, "cup", "volume"), "us")).toBe("⅓ cup");
  });

  it("keeps US units in kitchen fractions, with oz to lb from 16 oz", () => {
    expect(show(line(8, "oz", "mass"), "us", 2)).toBe("1 lb");
    expect(show(line(12, "oz", "mass"), "us", 3)).toBe("2¼ lb");
    expect(show(line(6, "oz", "mass"), "us", 0.5)).toBe("3 oz");
    expect(show(line(1, "lb", "mass"), "us", 0.5)).toBe("½ lb");
  });
});

describe("As written, scaled", () => {
  it("keeps the written unit", () => {
    expect(show(line(8, "oz", "mass"), "written", 2)).toBe("16 oz");
  });

  it("shows a metric unit as decimals, rescaled between g and kg, ml and l", () => {
    expect(show(line(125, "g", "mass"), "written", 1.5)).toBe("188 g");
    expect(show(line(1.5, "kg", "mass"), "written", 0.5)).toBe("750 g");
    expect(show(line(5, "ml", "volume"), "written", 0.5)).toBe("2.5 ml");
    expect(show(line(2.5, "g", "mass"), "written", 0.5)).toBe("1.25 g");
  });

  it("makes a count unit plural or singular as the amount is, in every unit system", () => {
    for (const units of ["written", "metric", "us"] as const) {
      expect(show(line(1, "clove", "count"), units, 2)).toBe("2 cloves");
      expect(show(line(2, "cloves", "count"), units, 0.5)).toBe("1 clove");
      expect(show(line([1, 2], "cloves", "count"), units, 0.5)).toBe("½–1 clove");
      expect(show(line([1, 2], "clove", "count"), units, 1.5)).toBe("1½–3 cloves");
    }
  });

  it("makes a plural with es after s, sh, ch, x or z, and leaf leaves", () => {
    expect(show(line(1, "pinch", "count"), "written", 2)).toBe("2 pinches");
    expect(show(line(2, "pinches", "count"), "written", 0.5)).toBe("1 pinch");
    expect(show(line(1, "bunch", "count"), "written", 2)).toBe("2 bunches");
    expect(show(line(1, "glass", "count"), "written", 2)).toBe("2 glasses");
    expect(show(line(2, "leaves", "count"), "written", 0.5)).toBe("1 leaf");
    expect(show(line(1, "leaf", "count"), "written", 2)).toBe("2 leaves");
    expect(show(line(2, "slices", "count"), "written", 0.5)).toBe("1 slice");
    expect(show(line([1, 3], "cloves", "count"), "written", 0.5)).toBe("½–1½ cloves");
  });

  it("swaps ves and f, and ies and y, and leaves dozen and a hyphenated unit as written", () => {
    expect(show(line(2, "loaves", "count"), "written", 0.5)).toBe("1 loaf");
    expect(show(line(1, "loaf", "count"), "written", 2)).toBe("2 loaves");
    expect(show(line(2, "berries", "count"), "written", 0.5)).toBe("1 berry");
    expect(show(line(1, "berry", "count"), "written", 2)).toBe("2 berries");
    expect(show(line(2, "halves", "count"), "written", 0.5)).toBe("1 half");
    expect(show(line(1, "dozen", "count"), "written", 2)).toBe("2 dozen");
    expect(show(line(1, "medium-sized", "count"), "written", 2)).toBe("2 medium-sized");
    expect(show(line(2, "cloves", "count"), "written", 0.5)).toBe("1 clove");
  });

  it("leaves an adjective or a unit with a parenthesis as it is", () => {
    expect(show(line(1, "whole", "count"), "written", 2)).toBe("2 whole");
    expect(show(line(1, "large", "count"), "written", 2)).toBe("2 large");
    expect(show(line(1, "package (8 oz)", "count"), "written", 2)).toBe("2 package (8 oz)");
  });

  it("leaves the written unit at 1×", () => {
    expect(show(line(1, "cloves", "count"), "written")).toBe("1 cloves");
  });

  it("follows a step's portion of the line, at 1× too", () => {
    const portion = (l: IngredientFacts, share: number) =>
      lineView(l, at("written"), undefined, share).amount;
    expect(portion(line(2, "cloves", "count"), 0.5)).toBe("1 clove");
    expect(portion(line(125, "g", "mass"), 1 / 3)).toBe("42 g");
  });
});

describe("unit systems", () => {
  it("never turn a volume into a weight or a weight into a volume", () => {
    for (const units of ["written", "metric", "us"] as const) {
      expect(show(line(1, "cup", "volume", flour), units)).not.toMatch(/g$|oz$/);
      expect(show(line(100, "g", "mass", flour), units)).not.toMatch(/ml|cup|tsp|tbsp/);
    }
  });

  it("never mark a same-kind conversion ≈", () => {
    expect(show(line(8, "oz", "mass"), "metric")).not.toContain("≈");
    expect(show(line(250, "ml", "volume"), "us")).not.toContain("≈");
  });

  it("scale and convert both ends of a range", () => {
    expect(show(line([1, 2], "cup", "volume"), "metric")).toBe("237–473 ml");
    expect(show(line([1, 2], null, "count"), "written", 2)).toBe("2–4");
    expect(show(line([1, 2], "tsp", "volume"), "written", 3)).toBe("1–2 tbsp");
  });

  it("leave a line with no amount as its unit, or nothing", () => {
    expect(show(line(null, null, null), "metric", 2)).toBe("");
    expect(show(line(null, "pinch", "count"), "us", 2)).toBe("pinch");
    expect(
      amountOf({ parse: null, match: null, conversion: null, substitutions: null }, at("us")),
    ).toBe("");
  });
});

describe("a tap on a line", () => {
  it("cycles a volume through both systems' volumes, then ≈ g and ≈ oz", () => {
    const l = line(1, "cup", "volume", flour);
    expect(unitsCycled(l, at("written"))).toEqual(["written", "metric", "g", "oz"]);
    expect(unitsCycled(l, at("metric"))).toEqual(["metric", "us", "g", "oz"]);
    expect(amountOf(l, at("written"), "g")).toBe("≈ 118 g");
    expect(amountOf(l, at("written"), "oz")).toBe("≈ 4⅛ oz");
    expect(lineView(l, at("written")).next).toBe("metric");
    expect(lineView(l, at("written"), "metric").next).toBe("g");
    expect(lineView(l, at("written"), "oz").next).toBe("written");
  });

  it("never offers ml for spoons", () => {
    const l = line(1, "tbsp", "volume", flour);
    expect(unitsCycled(l, at("written"))).toEqual(["written", "g", "oz"]);
    expect(unitsCycled(line(1, "tbsp", "volume"), at("metric"))).toEqual(["metric"]);
  });

  it("cycles a weight between g and oz", () => {
    expect(unitsCycled(line(100, "g", "mass"), at("written"))).toEqual(["written", "us"]);
    expect(unitsCycled(line(8, "oz", "mass"), at("us"))).toEqual(["us", "metric"]);
  });

  it("cycles a count to ≈ g and ≈ oz when its count fits", () => {
    const egg = line(2, null, "count", eggs);
    expect(unitsCycled(egg, at("written"))).toEqual(["written", "g", "oz"]);
    expect(amountOf(egg, at("written", 2), "g")).toBe("≈ 200 g");
    const garlic = line(4, "cloves", "count", cloves);
    expect(unitsCycled(garlic, at("us"))).toEqual(["us", "g", "oz"]);
    expect(amountOf(garlic, at("us"), "g")).toBe("≈ 12 g");
    const can = line(1, "can", "count", cloves);
    expect(unitsCycled(can, at("us"))).toEqual(["us"]);
  });

  it("counts as the API does: in the line's own unit, or a bare count for a line with none", () => {
    const options = (amount: IngredientFacts) => unitsCycled(amount, at("written"));
    expect(options(line(3, "Clove(s)", "count", cloves))).toContain("g");
    expect(options(line(3, "cloves", "count", cloves))).toContain("g");
    expect(
      options(line(2, null, "count", conversion({ grams_per_count: 9, count_unit: "medium" }))),
    ).toContain("g");
    expect(options(line(2, null, "count", cloves))).toEqual(["written"]);
    expect(weightRefusal(line(2, null, "count", cloves))).toBe(
      "No weight known for this ingredient yet",
    );
    const uncounted = conversion({ grams_per_count: 50, count_unit: null });
    expect(options(line(2, null, "count", uncounted))).toEqual(["written"]);
  });

  it("matches fdc._counts_in on plurals and whole units", () => {
    const counts = (countUnit: string, unit: string) =>
      unitsCycled(
        line(2, unit, "count", conversion({ grams_per_count: 5, count_unit: countUnit })),
        at("written"),
      ).includes("g");
    expect(counts("berry", "berries")).toBe(true);
    expect(counts("clove", "garlic clove")).toBe(false);
    expect(counts("glass", "glass")).toBe(true);
  });

  it("has one option when nothing converts", () => {
    expect(unitsCycled(line(1, "cup", "volume"), at("written"))).toEqual(["written", "metric"]);
    expect(unitsCycled(line(3, "cloves", "count"), at("written"))).toEqual(["written"]);
    expect(lineView(line(3, "cloves", "count"), at("written")).next).toBeUndefined();
  });

  it("falls back to the system's unit for a choice no longer offered", () => {
    expect(lineView(line(1, "cup", "volume"), at("written"), "g")).toEqual({
      amount: "1 cup",
      next: "metric",
      reason: "No weight known for this ingredient yet",
    });
  });

  it("moves a line to another unit, says why it can't be a weight, or both", () => {
    const none = "No weight known for this ingredient yet";
    expect(lineView(line(1, "cup", "volume", flour), at("written"))).toEqual({
      amount: "1 cup",
      next: "metric",
    });
    expect(lineView(line(3, "cloves", "count"), at("written"))).toEqual({
      amount: "3 cloves",
      reason: none,
    });
    expect(lineView(line(1, "cup", "volume"), at("metric"), "us")).toEqual({
      amount: "1 cup",
      next: "metric",
      reason: none,
    });
    expect(lineView(line(100, "g", "mass"), at("written"))).toEqual({
      amount: "100 g",
      next: "us",
    });
    expect(lineView(line(1, "tbsp", "volume"), at("metric")).next).toBeUndefined();
  });
});

describe("a Ratio Recipe's parts", () => {
  const parts = (units: Units, scale: Factor = 1): AdjustChoices => ({
    scale,
    units,
    amounts: { kind: "parts" },
  });

  it("shows each line's parts as written, a part where no unit is named", () => {
    expect(amountOf(line(0.125, null, null), parts("written"))).toBe("⅛ part");
    expect(amountOf(line(3, null, null), parts("written"))).toBe("3 parts");
    expect(amountOf(line(3, "parts", null), parts("written"))).toBe("3 parts");
    expect(amountOf(line(1, "Tbsp", "volume"), parts("written"))).toBe("1 Tbsp");
  });

  it("never scales, converts, cycles or offers a weight", () => {
    const flourCup = line(1, "cup", "volume", flour);
    expect(lineView(flourCup, parts("metric", 2))).toEqual({ amount: "1 cup" });
    expect(lineView(flourCup, parts("written", 2), "g")).toEqual({ amount: "1 cup" });
    expect(amountOf(line(250, "g", "mass"), parts("us", 2))).toBe("250 g");
  });

  it("counts a step's portion of a line in parts, leaving a measure's unit as written", () => {
    const twoParts = line(2, "parts", null);
    expect(lineView(twoParts, parts("written"), undefined, 0.5).amount).toBe("1 part");
    expect(lineView(twoParts, parts("written"), undefined, 1).amount).toBe("2 parts");
    expect(lineView(line(1, "Tbsp", "volume"), parts("written"), undefined, 1).amount).toBe(
      "1 Tbsp",
    );
    expect(lineView(line(2, "Tbsp", "volume"), parts("written"), undefined, 1).amount).toBe(
      "2 Tbsp",
    );
  });

  it("shows a step's portion of a line in parts", () => {
    expect(lineView(line(3, null, null), parts("written"), undefined, 0.5).amount).toBe("1½ parts");
  });
});

describe("a tiny amount", () => {
  const yeast = line(1 / 8, "tsp", "volume", conversion({ density_g_per_ml: 0.6 }));

  it("shows grams under 10 to one decimal place", () => {
    expect(amountOf(yeast, at("written"), "g")).toBe("≈ 0.4 g");
    expect(show(line(0.1, "oz", "mass"), "metric")).toBe("2.8 g");
    expect(show(line(0.35, "oz", "mass"), "metric")).toBe("9.9 g");
  });

  it("shows under ⅛ oz when it rounds below ⅛ oz", () => {
    expect(amountOf(yeast, at("written"), "oz")).toBe("under ⅛ oz");
    expect(show(line(200, "mg", "mass"), "us")).toBe("under ⅛ oz");
    expect(show(line(1, "g", "mass"), "us")).toBe("under ⅛ oz");
    expect(show(line(3, "g", "mass"), "us")).toBe("⅛ oz");
    expect(show(line([1, 10], "g", "mass"), "us")).toBe("⅛–⅜ oz");
  });

  it("shows a volume of at least ⅛ tsp", () => {
    expect(show(line(0.5, "ml", "volume"), "us")).toBe("⅛ tsp");
  });
});

describe("the Confidence Threshold", () => {
  it("is confirmed and a confidence of at least 0.8", () => {
    expect(CONFIDENCE_THRESHOLD).toBe(0.8);
    const weighs = (c: ConversionFact) => unitsCycled(line(1, "cup", "volume", c), at("written"));
    expect(weighs(conversion({ density_g_per_ml: 0.5, confidence: 0.8 }))).toContain("g");
    expect(weighs(conversion({ density_g_per_ml: 0.5, confidence: 0.79 }))).not.toContain("g");
    expect(weighs(conversion({ density_g_per_ml: 0.5, confirmed: false }))).not.toContain("g");
    expect(weighs(conversion({ density_g_per_ml: 0.5, refused: "no" }))).not.toContain("g");
    expect(weighs(conversion({ grams_per_count: 50 }))).not.toContain("g");
  });
});

describe("weightRefusal", () => {
  const cup = (c: ConversionFact | null) => weightRefusal(line(1, "cup", "volume", c));

  it("says nothing when a weight is offered, or the line is a weight", () => {
    expect(cup(flour)).toBeUndefined();
    expect(weightRefusal(line(100, "g", "mass"))).toBeUndefined();
  });

  it("says an editor kept it in the written unit", () => {
    expect(cup(conversion({ refused: "kept in the written unit by an editor" }))).toBe(
      "An editor kept this in the written unit",
    );
  });

  it("says the conversion hasn't been checked", () => {
    expect(cup(conversion({ density_g_per_ml: 0.5, confirmed: false }))).toBe(
      "This conversion hasn't been checked yet",
    );
    expect(cup(conversion({ density_g_per_ml: 0.5, confidence: 0.5 }))).toBe(
      "This conversion hasn't been checked yet",
    );
  });

  it("says no weight is known otherwise", () => {
    const none = "No weight known for this ingredient yet";
    expect(cup(null)).toBe(none);
    expect(cup(conversion({ refused: "no portion chosen" }))).toBe(none);
    expect(cup(conversion({ density_g_per_ml: 0.5, refused: "no portion chosen" }))).toBe(none);
    expect(cup(conversion({ grams_per_count: 50 }))).toBe(none);
  });
});

describe("temperature", () => {
  const oven = { t: "temperature", c: 218, second_c: null, written: "425°F" } as const;

  it("shows it as written, in °C or in °F, to the nearest 5", () => {
    expect(temperature(oven, "written")).toBe("425°F");
    expect(temperature(oven, "metric")).toBe("220°C");
    expect(temperature(oven, "us")).toBe("425°F");
    expect(temperature({ t: "temperature", c: 180, second_c: null, written: "180°C" }, "us")).toBe(
      "355°F",
    );
  });

  it("keeps a temperature already in the chosen system as written", () => {
    expect(
      temperature({ t: "temperature", c: 63, second_c: null, written: "63°C" }, "metric"),
    ).toBe("63°C");
    expect(
      temperature({ t: "temperature", c: 114.4, second_c: null, written: "238°F" }, "us"),
    ).toBe("238°F");
    expect(
      temperature({ t: "temperature", c: 63, second_c: null, written: "63°C" }, "written"),
    ).toBe("63°C");
    expect(
      temperature({ t: "temperature", c: 218, second_c: null, written: "425 degrees f" }, "us"),
    ).toBe("425 degrees f");
  });

  it("names the scale one written with none was read in, and converts from that scale", () => {
    const shown = (c: number, written: string) =>
      (["written", "metric", "us"] as const).map((units) =>
        temperature({ t: "temperature", c, second_c: null, written }, units),
      );
    expect(shown(74, "165 degrees")).toEqual(["165 degrees (°F)", "75°C", "165°F"]);
    expect(shown(180, "180 degrees")).toEqual(["180 degrees (°C)", "180°C", "355°F"]);
    expect(shown(177, "350°")).toEqual(["350° (°F)", "175°C", "350°F"]);
  });

  it("keeps the number written with no scale exact in the scale it was read in", () => {
    expect(
      temperature({ t: "temperature", c: 73, second_c: null, written: "163 degrees" }, "us"),
    ).toBe("163°F");
    expect(
      temperature({ t: "temperature", c: 63, second_c: null, written: "63 degrees" }, "metric"),
    ).toBe("63°C");
  });

  describe("of two numbers that share a scale", () => {
    const shown = (c: number, second_c: number, written: string) =>
      (["written", "metric", "us"] as const).map((units) =>
        temperature({ t: "temperature", c, second_c, written }, units),
      );

    it.each([
      [177, 191, "350-375°F", "175-190°C"],
      [177, 191, "350–375°F", "175–190°C"],
      [177, 191, "350 to 375 degrees F", "175 to 190°C"],
      [177, 191, "350 and 375°F", "175 and 190°C"],
      [177, 191, "350 or 375°F", "175 or 190°C"],
      [218, 177, "425 to 350°F", "220 to 175°C"],
      [177, 191, "350°-375°F", "175-190°C"],
      [177, 191, "350º-375ºF", "175-190°C"],
      [177, 191, "350 DEGREES TO 375 DEGREES F", "175 TO 190°C"],
      [177, 191, "350 degrees to 375 degrees F", "175 to 190°C"],
    ])(
      "converts both of %d and %d °C, %s, and keeps the words between",
      (c, second, written, metric) => {
        expect(shown(c, second, written)).toEqual([written, metric, written]);
      },
    );

    it("converts both of a °C pair to °F", () => {
      expect(shown(180, 190, "180-190°C")).toEqual(["180-190°C", "180-190°C", "355-375°F"]);
      expect(shown(220, 180, "220° to 180°C")).toEqual([
        "220° to 180°C",
        "220° to 180°C",
        "430 to 355°F",
      ]);
    });

    it("shows two that round to the same number once", () => {
      expect(shown(174, 177, "345-350°F")).toEqual(["345-350°F", "175°C", "345-350°F"]);
      expect(shown(63, 64, "63-64°C")).toEqual(["63-64°C", "63-64°C", "145°F"]);
    });

    it("names the scale a pair written with none was read in, and keeps its numbers exact there", () => {
      expect(shown(177, 191, "350 to 375 degrees")).toEqual([
        "350 to 375 degrees (°F)",
        "175 to 190°C",
        "350 to 375°F",
      ]);
      expect(shown(180, 190, "180 to 190 degrees")).toEqual([
        "180 to 190 degrees (°C)",
        "180 to 190°C",
        "355 to 375°F",
      ]);
      expect(shown(73, 71, "163° or 159°")).toEqual([
        "163° or 159° (°F)",
        "75 or 70°C",
        "163 or 159°F",
      ]);
      expect(shown(63, 66, "63°-66°")).toEqual(["63°-66° (°C)", "63-66°C", "145-150°F"]);
    });
  });

  it("shows one stored without a second number as a single temperature", () => {
    const stored = { t: "temperature", c: 218, written: "425°F" } as Parameters<
      typeof temperature
    >[0];
    expect(temperature(stored, "written")).toBe("425°F");
    expect(temperature(stored, "metric")).toBe("220°C");
    expect(temperature({ ...stored, written: "425°" }, "us")).toBe("425°F");
  });
});

describe("assumedScale", () => {
  it("compares the first of two numbers with the stored °C", () => {
    const scale = (c: number, second_c: number, written: string) =>
      assumedScale({ t: "temperature", c, second_c, written });
    expect(scale(177, 191, "350 to 375 degrees")).toBe("°F");
    expect(scale(180, 190, "180 to 190 degrees")).toBe("°C");
    expect(scale(218, 177, "425° to 350°")).toBe("°F");
    expect(scale(177, 191, "350-375°F")).toBeUndefined();
  });
});

describe("The domain core turns parts into amounts for a Batch Size", () => {
  // A synthetic Ratio Recipe by `basis` of the given lines, as RecipeScreen and the Grocery List
  // read one: its effective lines and their facts.
  function blend(basis: RatioBasis, ...lines: IngredientFacts[]) {
    const ids = lines.map((_, i) => `i${i + 1}`);
    return {
      original: {
        amounts: "ratio" as const,
        ratio_basis: basis,
        ingredients: ids.map((id) => ({ id })),
      },
      facts: {
        ingredients: Object.fromEntries(lines.map((l, i) => [ids[i], l])),
        steps: {},
      } as RecipeFacts,
    };
  }
  const batch = (
    recipe: ReturnType<typeof blend>,
    quantity: number,
    unit: BatchUnit,
    units: Units = "written",
  ): AdjustChoices => {
    const amounts = batchAmounts(recipe.original, recipe.facts, { quantity, unit });
    if (!amounts) throw new Error("no Batch Size");
    return { scale: 1, units, amounts };
  };
  const shown = (recipe: ReturnType<typeof blend>, choices: AdjustChoices, tap?: UnitChoice) =>
    Object.values(recipe.facts.ingredients).map((l) => lineView(l, choices, tap).amount);

  const toTaste = line(null, "to taste", null);
  // 2 parts paprika, 1 part cumin and salt to taste.
  const paprikaCumin = () => blend("volume", line(2, "parts", null), line(1, null, null), toTaste);

  it("turns a parts blend's parts into batch × part ÷ Σparts, leaving a to-taste line as written", () => {
    const recipe = paprikaCumin();
    expect(partsTotal(recipe.original, recipe.facts)).toBe(3);
    expect(shown(recipe, batch(recipe, 6, "tbsp"))).toEqual(["4 tbsp", "2 tbsp", "to taste"]);
    expect(shown(recipe, batch(recipe, 1, "cup"))).toEqual(["⅔ cup", "⅓ cup", "to taste"]);
    expect(shown(recipe, batch(recipe, 90, "ml"))).toEqual(["60 ml", "30 ml", "to taste"]);
  });

  it("shows parts when no Batch Size is chosen", () => {
    const recipe = paprikaCumin();
    expect(shown(recipe, { ...AS_WRITTEN, amounts: PARTS })).toEqual([
      "2 parts",
      "1 part",
      "to taste",
    ]);
  });

  it("turns a measured blend's measures into parts in ml, never a unit past the batch's", () => {
    // 1 Tbsp paprika and 1 tsp salt: 4 tsp as written.
    const recipe = blend("volume", line(1, "Tbsp", "volume"), line(1, "tsp", "volume"));
    expect(partsTotal(recipe.original, recipe.facts)).toBeCloseTo(4 * 4.92892159375);
    expect(shown(recipe, batch(recipe, 8, "tsp"))).toEqual(["6 tsp", "2 tsp"]);
    expect(shown(recipe, batch(recipe, 2, "tbsp"))).toEqual(["1½ tbsp", "1½ tsp"]);
  });

  it("has no Batch Size for a mixed blend, a measure of the other kind or a count", () => {
    const mixed = blend("volume", line(1, "Tbsp", "volume"), line(2, null, null));
    expect(partsTotal(mixed.original, mixed.facts)).toBeUndefined();
    expect(
      batchAmounts(mixed.original, mixed.facts, { quantity: 6, unit: "tbsp" }),
    ).toBeUndefined();
    const otherKind = blend("mass", line(1, "tsp", "volume"), line(2, "tsp", "volume"));
    expect(partsTotal(otherKind.original, otherKind.facts)).toBeUndefined();
    const count = blend("volume", line(2, "cloves", "count"), line(1, null, null));
    expect(partsTotal(count.original, count.facts)).toBeUndefined();
    const unparsed = blend("volume", line(2, null, null), { ...line(1, null, null), parse: null });
    expect(partsTotal(unparsed.original, unparsed.facts)).toBeUndefined();
    const noParts = blend("volume", toTaste);
    expect(partsTotal(noParts.original, noParts.facts)).toBeUndefined();
  });

  it("refuses a batch in a unit of the other kind", () => {
    const recipe = paprikaCumin();
    expect(batchAmounts(recipe.original, recipe.facts, { quantity: 6, unit: "g" })).toBeUndefined();
  });

  it("counts a range at its midpoint in Σparts, its amount staying a range", () => {
    const recipe = blend("volume", line([1, 3], "parts", null), line(2, null, null));
    expect(partsTotal(recipe.original, recipe.facts)).toBe(4);
    expect(shown(recipe, batch(recipe, 8, "tbsp"))).toEqual(["2–6 tbsp", "4 tbsp"]);
  });

  it("multiplies a swapped line's part by its ratio, Σparts staying the sum before the swap", () => {
    const paprika = {
      ...line(2, "parts", null),
      substitutions: {
        confirmed: true,
        items: [{ wording: "smoked paprika", ratio: 0.5, fdc_id: null, fdc: {} }],
      } as unknown as IngredientFacts["substitutions"],
    };
    const recipe = blend("volume", paprika, line(1, null, null));
    const choices = batch(recipe, 6, "tbsp");
    const swapped = applySwaps(recipe.facts, { i1: "smoked paprika" });
    expect(Object.values(swapped.ingredients).map((l) => lineView(l, choices).amount)).toEqual([
      "2 tbsp",
      "2 tbsp",
    ]);
  });

  it("makes a mass blend's parts into weights, metric or US", () => {
    const recipe = blend("mass", line(3, "parts", null), line(1, "part", null));
    expect(shown(recipe, batch(recipe, 100, "g"))).toEqual(["75 g", "25 g"]);
    expect(shown(recipe, batch(recipe, 100, "g", "us"))).toEqual(["2⅝ oz", "⅞ oz"]);
    expect(shown(recipe, batch(recipe, 4, "oz"))).toEqual(["3 oz", "1 oz"]);
    expect(shown(recipe, batch(recipe, 4, "oz", "metric"))).toEqual(["85 g", "28 g"]);
    // A measured mass blend: 1 oz and 1 g.
    const measured = blend("mass", line(3, "g", "mass"), line(1, "g", "mass"));
    expect(shown(measured, batch(measured, 1, "kg"))).toEqual(["750 g", "250 g"]);
  });

  it("keeps two places of a trace part of a metric batch", () => {
    const mass = blend("mass", line(300, "parts", null), line(1, "part", null));
    expect(shown(mass, batch(mass, 10, "g"))).toEqual(["9.97 g", "0.03 g"]);
    const volume = blend("volume", line(300, "parts", null), line(1, "part", null));
    expect(shown(volume, batch(volume, 10, "ml"))).toEqual(["9.97 ml", "0.03 ml"]);
  });

  it("keeps one place of a small part of a US batch shown in metric", () => {
    const mass = blend("mass", line(9, "parts", null), line(1, "part", null));
    expect(shown(mass, batch(mass, 1, "oz", "metric"))).toEqual(["26 g", "2.8 g"]);
    const volume = blend("volume", line(49, "parts", null), line(1, "part", null));
    expect(shown(volume, batch(volume, 1, "cup", "metric"))).toEqual(["232 ml", "4.7 ml"]);
  });

  it("applies the Units choice to a volume batch, and a tap to a line with a density", () => {
    const recipe = paprikaCumin();
    expect(shown(recipe, batch(recipe, 1, "cup", "metric"))).toEqual([
      "158 ml",
      "79 ml",
      "to taste",
    ]);
    expect(shown(recipe, batch(recipe, 90, "ml", "us"))).toEqual(["¼ cup", "2 tbsp", "to taste"]);
    // Spoons stay spoons.
    expect(shown(recipe, batch(recipe, 6, "tbsp", "metric"))).toEqual([
      "4 tbsp",
      "2 tbsp",
      "to taste",
    ]);
    const dense = blend("volume", line(2, "parts", null, flour), line(1, null, null));
    const choices = batch(dense, 6, "tbsp");
    expect(unitsCycled(dense.facts.ingredients.i1 as IngredientFacts, choices)).toEqual([
      "written",
      "g",
      "oz",
    ]);
    expect(amountOf(dense.facts.ingredients.i1 as IngredientFacts, choices, "g")).toBe("≈ 30 g");
    expect(lineView(dense.facts.ingredients.i1 as IngredientFacts, choices).reason).toBeUndefined();
    expect(amountOf(dense.facts.ingredients.i1 as IngredientFacts, choices, "oz")).toBe("≈ 1 oz");
  });

  it("shows a step's portion of a line's batch amount", () => {
    const recipe = paprikaCumin();
    const half = lineView(
      recipe.facts.ingredients.i1 as IngredientFacts,
      batch(recipe, 6, "tbsp"),
      undefined,
      0.5,
    );
    expect(half.amount).toBe("2 tbsp");
  });

  it("lists the batch units for each basis", () => {
    expect(BATCH_UNITS).toEqual({
      volume: ["tsp", "tbsp", "cup", "ml", "l"],
      mass: ["g", "kg", "oz", "lb"],
    });
  });
});

describe("startingBatch", () => {
  const original = (basis: RatioBasis, default_batch: Batch | null = null) => ({
    ratio_basis: basis,
    default_batch,
  });

  it("starts at the link's batch, in a unit of the basis", () => {
    expect(startingBatch(original("volume"), "?batch=6+tbsp")).toEqual({
      quantity: 6,
      unit: "tbsp",
    });
    expect(
      startingBatch(original("volume", { quantity: 7, unit: "tsp" }), "?batch=1.5%20cup"),
    ).toEqual({ quantity: 1.5, unit: "cup" });
  });

  it("else at the default Batch Size", () => {
    const seven = { quantity: 7, unit: "tsp" } as const;
    for (const search of [
      "",
      "?batch=6+g",
      "?batch=0+tsp",
      "?batch=0.0009+tsp",
      "?batch=10001+tsp",
    ])
      expect(startingBatch(original("volume", seven), search)).toEqual(seven);
  });

  it("else with no batch", () => {
    expect(startingBatch(original("volume"), "?batch=lots")).toBeUndefined();
  });
});
