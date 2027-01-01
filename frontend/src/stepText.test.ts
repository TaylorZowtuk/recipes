import { describe, expect, it } from "vitest";
import { AS_WRITTEN, batchAmounts } from "./adjust";
import type { ParseFact, RecipeFacts, Step, StepFacts } from "./api/client";
import { stepText } from "./stepText";

type Segment = NonNullable<StepFacts["segments"]>["segments"][number];

const step: Step = { id: "s1", component: null, text: "Add half the garlic and simmer." };

const fact = { provenance: "llm", confidence: 0.8, estimated: false } as const;
const confirmation = {
  confirmed: false,
  confirmed_by: null,
  confirmed_at: null,
  confirm_batch: null,
};

// A step's facts from its segments (a string is a text segment) and its uses, ref to portion.
function stepFacts(segments: (string | Segment)[] | null, uses: Record<string, number>): StepFacts {
  return {
    segments: segments && {
      ...fact,
      ...confirmation,
      segments: segments.map((s) => (typeof s === "string" ? { t: "text", v: s } : s)),
    },
    uses: {
      ...fact,
      ...confirmation,
      uses: Object.entries(uses).map(([ref, portion]) => ({ ref, portion })),
    },
  };
}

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

const garlic = parse({ quantity: { low: 4, high: 4 }, unit: "cloves", name: "garlic" });

function facts(ingredients: Record<string, ParseFact | null>, s1?: StepFacts): RecipeFacts {
  return {
    ingredients: Object.fromEntries(
      Object.entries(ingredients).map(([ref, p]) => [
        ref,
        { parse: p, match: null, conversion: null, substitutions: null },
      ]),
    ),
    steps: s1 ? { s1 } : {},
    difficulty: null,
  };
}

const halfTheGarlic = (portion: number) =>
  stepFacts(
    ["Add ", { t: "ingredient", ref: "i1", written: "half the garlic", portion }, " and simmer."],
    { i1: portion },
  );

describe("stepText", () => {
  it("shows the step's portion of the line's amount in place of the words", () => {
    expect(stepText(step, facts({ i1: garlic }, halfTheGarlic(0.5)), AS_WRITTEN)).toEqual([
      "Add ",
      { amount: "2 cloves", name: "garlic" },
      " and simmer.",
    ]);
  });

  it("scales the portion", () => {
    expect(
      stepText(step, facts({ i1: garlic }, halfTheGarlic(0.5)), { scale: 3, units: "written" }),
    ).toEqual(["Add ", { amount: "6 cloves", name: "garlic" }, " and simmer."]);
  });

  it("scales both ends of a range, in kitchen fractions", () => {
    const onions = parse({ quantity: { low: 1, high: 2 }, name: "green onions" });
    expect(stepText(step, facts({ i1: onions }, halfTheGarlic(0.5)), AS_WRITTEN)[1]).toEqual({
      amount: "½–1",
      name: "green onions",
    });
    const vinegar = parse({ quantity: { low: 1.5, high: 1.5 }, unit: "tbsp", name: "vinegar" });
    expect(stepText(step, facts({ i1: vinegar }, halfTheGarlic(0.5)), AS_WRITTEN)[1]).toEqual({
      amount: "¾ tbsp",
      name: "vinegar",
    });
  });

  it("prefers the line's short name", () => {
    const tofu = parse({
      quantity: { low: 400, high: 400 },
      unit: "g",
      name: "extra-firm tofu",
      short_name: "tofu",
    });
    expect(stepText(step, facts({ i1: tofu }, halfTheGarlic(1)), AS_WRITTEN)[1]).toEqual({
      amount: "400 g",
      name: "tofu",
    });
  });

  it("shows each mention's own portion of a line the step names twice", () => {
    const butter = parse({ quantity: { low: 4, high: 4 }, unit: "tbsp", name: "butter" });
    const melt = stepFacts(
      [
        "Melt ",
        { t: "ingredient", ref: "i1", written: "half the butter", portion: 0.5 },
        ", add the onions, then stir in ",
        { t: "ingredient", ref: "i1", written: "the rest of the butter", portion: 0.5 },
        ".",
      ],
      { i1: 1 },
    );
    expect(stepText(step, facts({ i1: butter }, melt), AS_WRITTEN)).toEqual([
      "Melt ",
      { amount: "2 tbsp", name: "butter" },
      ", add the onions, then stir in ",
      { amount: "2 tbsp", name: "butter" },
      ".",
    ]);
  });

  it("keeps the words as written when the line has no amount or no parse", () => {
    const salt = parse({ name: "salt" });
    expect(stepText(step, facts({ i1: salt }, halfTheGarlic(1)), AS_WRITTEN)[1]).toBe(
      "half the garlic",
    );
    expect(stepText(step, facts({ i1: null }, halfTheGarlic(1)), AS_WRITTEN)[1]).toBe(
      "half the garlic",
    );
    expect(stepText(step, facts({}, halfTheGarlic(1)), AS_WRITTEN)[1]).toBe("half the garlic");
  });

  it("gives a duration as its segment, and keeps a temperature as written", () => {
    const roast = stepFacts(
      [
        "Roast ",
        { t: "duration", low_s: 4200, high_s: 4800, written: "70-80 minutes" },
        " at ",
        { t: "temperature", c: 218, second_c: null, written: "425°F" },
        ".",
      ],
      {},
    );
    expect(stepText(step, facts({}, roast), AS_WRITTEN)).toEqual([
      "Roast ",
      { t: "duration", low_s: 4200, high_s: 4800, written: "70-80 minutes" },
      " at ",
      "425°F",
      ".",
    ]);
  });

  it("names the scale a temperature written with none was read in", () => {
    const rest = stepFacts(
      ["Cook to ", { t: "temperature", c: 74, second_c: null, written: "165 degrees" }, "."],
      {},
    );
    const inUnits = (units: "written" | "metric" | "us") =>
      stepText(step, facts({}, rest), { scale: 1, units }).join("");
    expect(inUnits("written")).toBe("Cook to 165 degrees (°F).");
    expect(inUnits("metric")).toBe("Cook to 75°C.");
    expect(inUnits("us")).toBe("Cook to 165°F.");
  });

  it("converts both of two temperatures that share a scale, around the words the step has", () => {
    const pair = { t: "temperature", c: 177, second_c: 191, written: "350 and 375°F" } as const;
    const bake = stepFacts(["Bake between ", pair, "."], {});
    const inUnits = (units: "written" | "metric" | "us") =>
      stepText(step, facts({}, bake), { scale: 1, units }).join("");
    expect(inUnits("written")).toBe("Bake between 350 and 375°F.");
    expect(inUnits("metric")).toBe("Bake between 175 and 190°C.");
    expect(inUnits("us")).toBe("Bake between 350 and 375°F.");
  });

  it("renders amounts and temperatures in the chosen units, with each line's tap", () => {
    const cup = parse({ quantity: { low: 1, high: 1 }, unit: "cup", name: "flour" });
    const flour = { parse: cup, match: null, substitutions: null, conversion: null };
    const roast = stepFacts(
      [
        { t: "ingredient", ref: "i1", written: "the flour", portion: 1 },
        " at ",
        { t: "temperature", c: 218, second_c: null, written: "425°F" },
      ],
      { i1: 1 },
    );
    const recipe = { ...facts({}, roast), ingredients: { i1: flour } };
    expect(stepText(step, recipe, { scale: 2, units: "metric" })).toEqual([
      { amount: "473 ml", name: "flour" },
      " at ",
      "220°C",
    ]);
    expect(stepText(step, recipe, { scale: 1, units: "metric", taps: { i1: "us" } })[0]).toEqual({
      amount: "1 cup",
      name: "flour",
    });
  });

  it("shows a Ratio Recipe's portion of a line in parts, never scaled", () => {
    const chili = parse({ quantity: { low: 3, high: 3 }, name: "chili powder" });
    expect(
      stepText(step, facts({ i1: chili }, halfTheGarlic(0.5)), {
        scale: 2,
        units: "metric",
        amounts: { kind: "parts" },
      })[1],
    ).toEqual({ amount: "1½ parts", name: "chili powder" });
  });

  it("shows a Ratio Recipe's portion of a line's amount for its Batch Size", () => {
    // 3 parts chili powder and 1 part cumin, in a 4 tbsp batch: 3 tbsp chili powder.
    const chili = parse({ quantity: { low: 3, high: 3 }, name: "chili powder" });
    const cumin = parse({ quantity: { low: 1, high: 1 }, name: "cumin" });
    const recipe = facts({ i1: chili, i2: cumin }, halfTheGarlic(0.5));
    const original = {
      amounts: "ratio" as const,
      ratio_basis: "volume" as const,
      ingredients: [{ id: "i1" }, { id: "i2" }],
    };
    const amounts = batchAmounts(original, recipe, { quantity: 4, unit: "tbsp" });
    expect(stepText(step, recipe, { scale: 1, units: "written", amounts })[1]).toEqual({
      amount: "1½ tbsp",
      name: "chili powder",
    });
  });

  it("shows the raw text of a step with no segments", () => {
    expect(stepText(step, facts({ i1: garlic }, stepFacts(null, { i1: 1 })), AS_WRITTEN)).toEqual([
      step.text,
    ]);
    expect(stepText(step, facts({ i1: garlic }), AS_WRITTEN)).toEqual([step.text]);
    expect(stepText(step, undefined, AS_WRITTEN)).toEqual([step.text]);
  });
});
