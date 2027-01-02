import { decimal, FRACTIONS, formatAmount } from "./amount";
import type {
  ConversionFact,
  EntryAmount,
  Factor,
  IngredientFacts,
  Original,
  RecipeFacts,
  StepFacts,
} from "./api/client";
import { EDITOR_KEPT } from "./factEdits";
import type { Version } from "./ourVersion";

// The Confidence Threshold: a volume or count shows as a weight only when its conversion is
// confirmed with at least this confidence.
export const CONFIDENCE_THRESHOLD = 0.8;

// The unit system a recipe shows its amounts and temperatures in.
export type Units = "written" | "metric" | "us";
// One ingredient's unit, chosen by a tap: a unit system, or a weight (≈ g or ≈ oz) its conversion
// gives a volume or count.
export type UnitChoice = Units | "g" | "oz";

// What a Ratio Recipe's parts are by, and the units its Batch Size is in for each, in the order
// shown, as the API's BATCH_UNITS.
export type RatioBasis = NonNullable<Original["ratio_basis"]>;
export type BatchUnit = Extract<EntryAmount, { kind: "batch" }>["unit"];
export const BATCH_BASIS: Record<BatchUnit, RatioBasis> = {
  tsp: "volume",
  tbsp: "volume",
  cup: "volume",
  ml: "volume",
  l: "volume",
  g: "mass",
  kg: "mass",
  oz: "mass",
  lb: "mass",
};
const unitsOf = (basis: RatioBasis) =>
  (Object.keys(BATCH_BASIS) as BatchUnit[]).filter((unit) => BATCH_BASIS[unit] === basis);
export const BATCH_UNITS: Record<RatioBasis, BatchUnit[]> = {
  volume: unitsOf("volume"),
  mass: unitsOf("mass"),
};
export type Batch = { quantity: number; unit: BatchUnit };
// The quantities the API takes in a Batch Size.
export const isBatchQuantity = (quantity: number) => quantity >= 0.001 && quantity <= 10_000;

// What a recipe's amounts are: a Ratio Recipe's are parts, which only become amounts with a Batch
// Size, and then each line's is batch × part ÷ `total`, the sum of its parts. Without one,
// they're quantities.
export type Amounts = { kind: "parts" } | ({ kind: "batch"; total: number } & Batch);
export const PARTS: Amounts = { kind: "parts" };
export type BatchAmounts = Extract<Amounts, { kind: "batch" }>;

// The Adjust choices: a scale, a unit system, each tapped line's unit, by ingredient ref, the
// version shown (Our Version when there is one, unless the Original is chosen), and what the
// amounts are.
export type AdjustChoices = {
  scale: Factor;
  units: Units;
  taps?: Record<string, UnitChoice>;
  version?: Version;
  amounts?: Amounts;
};
export const AS_WRITTEN: AdjustChoices = { scale: 1, units: "written" };

type Line = IngredientFacts;
type Segment = NonNullable<StepFacts["segments"]>["segments"][number];
type TemperatureSegment = Extract<Segment, { t: "temperature" }>;
export type Range = [number, number];
type Measure = { kind: "mass" | "volume"; base: number; metric: boolean };

export const KEPT = "An editor kept this in the written unit";
export const UNCHECKED = "This conversion hasn't been checked yet";
export const NO_WEIGHT = "No weight known for this ingredient yet";

const TSP = 4.92892159375;
const TBSP = 3 * TSP;
const CUP = 16 * TBSP;
const OZ = 28.349523125;
const LB = 16 * OZ;

// Each unit as the parser writes it (pint's short symbols) or an editor spells it, in g or ml.
const MEASURES = new Map<string, Measure>();
const add = (kind: Measure["kind"], names: string, base: number, metric: boolean) => {
  for (const name of names.split("|")) MEASURES.set(name, { kind, base, metric });
};
add("mass", "g|gram|grams", 1, true);
add("mass", "kg|kilogram|kilograms", 1000, true);
add("mass", "mg|milligram|milligrams", 0.001, true);
add("mass", "oz|ounce|ounces", OZ, false);
add("mass", "lb|lbs|pound|pounds", LB, false);
add("volume", "ml|milliliter|milliliters|millilitre|millilitres|cc|cm3", 1, true);
add("volume", "cl|centiliter|centiliters|centilitre|centilitres", 10, true);
add("volume", "dl|deciliter|deciliters|decilitre|decilitres", 100, true);
add("volume", "l|liter|liters|litre|litres", 1000, true);
add("volume", "tsp|tsps|teaspoon|teaspoons", TSP, false);
add("volume", "tbsp|tbsps|tablespoon|tablespoons", TBSP, false);
add("volume", "cup|cups", CUP, false);
add("volume", "floz|fl oz|fl|fluid ounce|fluid ounces", CUP / 8, false);
add("volume", "pt|pint|pints", 2 * CUP, false);
add("volume", "qt|quart|quarts", 4 * CUP, false);
add("volume", "gal|gallon|gallons", 16 * CUP, false);

export const measure = (unit: string | null) => MEASURES.get((unit ?? "").trim().toLowerCase());

// The kitchen measures a tidied volume shows in, largest first.
export const SPOONS_AND_CUPS: [number, string][] = [
  [CUP, "cup"],
  [TBSP, "tbsp"],
  [TSP, "tsp"],
];
const SPOONS = SPOONS_AND_CUPS.slice(1);
const inSet = (m: Measure | undefined, set: [number, string][]) =>
  !!m && !m.metric && set.some(([size]) => size === m.base);

const METRIC = { mass: ["g", "kg"], volume: ["ml", "l"] } as const;

// An amount in g or ml, as kg or l from 1000: whole from 10, else a decimal, as a kitchen scale or
// jug reads, never a fraction. Under 10, one written in a metric unit (`exact`) keeps two places
// and a converted one shows one.
export function inMetric(values: Range, kind: Measure["kind"], exact: boolean): string {
  const [small, large] = METRIC[kind];
  if (Math.round(values[1]) >= 1000)
    return decimals(
      values.map((v) => decimal(v / 1000)),
      large,
    );
  const underTen = (v: number) => (exact ? decimal(v) : String(Math.round(v * 10) / 10));
  return decimals(
    values.map((v) => (v < 10 ? underTen(v) : String(Math.round(v)))),
    small,
  );
}

// An amount in grams in US weights: oz, or lb from 16 oz. One that rounds below ⅛ oz at its high
// end is "under ⅛ oz"; else neither end shows under ⅛.
export function us(grams: Range): string {
  if (Math.round((grams[1] / OZ) * 8) === 0) return "under ⅛ oz";
  const oz = grams.map((g) => eighths(g / OZ)) as Range;
  if (oz[1] >= 16) return fractions(grams.map((g) => eighths(g / LB)) as Range, "lb");
  return fractions(oz, "oz");
}

const decimals = ([low, high]: string[], unit: string) =>
  `${low === high ? low : `${low}–${high}`} ${unit}`;
const fractions = ([low, high]: Range, unit: string | null) => formatAmount({ low, high }, unit);
// To the nearest ⅛, and never less than ⅛.
const eighths = (value: number) => Math.max(Math.round(value * 8) / 8, 1 / 8);

// Whether a number of spoons or cups is whole or a kitchen fraction: any ⅛, or a third.
function isKitchen(value: number): boolean {
  const rest = value - Math.floor(value);
  return rest < 0.01 || rest > 0.99 || FRACTIONS.some(([part]) => Math.abs(rest - part) < 0.01);
}

// A number of spoons or cups kept as a third when nearer it than any ⅛, else to the nearest ⅛ and never less.
function toKitchen(value: number): number {
  const third = Math.round(value * 3) / 3;
  return third > 0 && Math.abs(value - third) < 1 / 48 ? third : eighths(value);
}

// A volume in ml in one kitchen unit of `set`: a spoon fits from 1 of it with a low end of ⅛ (tsp
// always) but carries at most 1 cup when `set` has cups; cups fit from ¼ with a low end of ⅛, or
// past 1 cup. The largest fitting unit exact in kitchen fractions wins (unless `converted`), else
// the largest fitting unit, to the nearest ⅛ (or an exact third).
export function tidy(ml: Range, set: [number, string][], converted = false): string {
  const cups = set.some(([size]) => size === CUP);
  const fits = set.filter(([size]) => {
    if (size === CUP) return (ml[1] >= CUP / 4 && ml[0] >= CUP / 8) || ml[1] > CUP;
    if (cups && ml[1] > CUP) return false;
    return size === TSP || (ml[1] >= size && ml[0] >= size / 8);
  });
  if (!converted) {
    for (const [size, unit] of fits) {
      const values = ml.map((v) => v / size) as Range;
      if (values.every(isKitchen)) return fractions(values, unit);
    }
  }
  const [size, unit] = fits[0] as [number, string];
  return fractions(ml.map((v) => toKitchen(v / size)) as Range, unit);
}

// Whether a conversion clears the Confidence Threshold: confirmed, confident enough, not refused.
const trusted = (c: ConversionFact) =>
  c.confirmed && c.confidence >= CONFIDENCE_THRESHOLD && !c.refused;

// Whether a portion counted in `countUnit` counts in a line's unit, ignoring case and plurals: a
// line with no unit fits only a bare count ("large" egg). Mirrors the API's fdc._counts_in.
const BARE_COUNTS = new Set([
  "each",
  "piece",
  "unit",
  "item",
  "small",
  "medium",
  "large",
  "extra large",
  "jumbo",
]);
const words = (text: string) =>
  new Set(
    (text.toLowerCase().match(/[a-z]+/g) ?? []).map((word) =>
      word.replace(/(?<=..)ies$/, "y").replace(/(?<=...)(?<!s)s$/, ""),
    ),
  );
function countsIn(countUnit: string | null, unit: string | null): boolean {
  if (!countUnit) return false;
  if (!unit) return BARE_COUNTS.has(countUnit);
  const [a, b] = [words(countUnit), words(unit.replace(/\((?:e?s)\)/i, ""))];
  return a.size === b.size && [...a].every((word) => b.has(word));
}

// Grams per one of the line's written unit that its conversion gives a volume or count, checked
// or not.
export function gramsPerUnit(line: Line): number | undefined {
  const { parse, conversion: c } = line;
  if (!parse || !c) return undefined;
  const m = measure(parse.unit);
  if (m) return m.kind === "volume" && c.density_g_per_ml ? c.density_g_per_ml * m.base : undefined;
  if (parse.unit_kind === "mass" || parse.unit_kind === "volume") return undefined;
  return countsIn(c.count_unit, parse.unit) && c.grams_per_count ? c.grams_per_count : undefined;
}

export const weighs = (line: Line) =>
  !!line.conversion && trusted(line.conversion) && !!gramsPerUnit(line);

// Why a volume or count line offers no weight, or undefined when it does or is a weight already.
export function weightRefusal(line: Line): string | undefined {
  const { parse, conversion: c } = line;
  if (!parse || measure(parse.unit)?.kind === "mass" || parse.unit_kind === "mass")
    return undefined;
  if (weighs(line)) return undefined;
  if (c?.refused === EDITOR_KEPT) return KEPT;
  if (c && !c.refused && gramsPerUnit(line)) return UNCHECKED;
  return NO_WEIGHT;
}

type Render = (line: Line, choice: UnitChoice, scale: number, portion: number) => string;

function render(line: Line, choice: UnitChoice, scale: number, portion: number): string {
  const parse = line.parse;
  if (!parse) return "";
  if (!parse.quantity) return parse.unit ?? "";
  const factor = scale * portion;
  const q: Range = [parse.quantity.low * factor, parse.quantity.high * factor];
  const m = measure(parse.unit);
  const base = (per: number) => q.map((v) => v * per) as Range;
  if (choice === "g" || choice === "oz") {
    // "Under ⅛ oz" is already approximate, so it takes no "≈".
    const grams = base(gramsPerUnit(line) ?? 0);
    const weight = choice === "g" ? inMetric(grams, "mass", false) : us(grams);
    return weight.startsWith("under") ? weight : `≈ ${weight}`;
  }
  if (m && choice === "metric" && !m.metric) {
    if (!inSet(m, SPOONS)) return inMetric(base(m.base), m.kind, false);
    if (scale !== 1) return tidy(base(m.base), SPOONS);
  }
  if (m?.metric && m.base >= 1 && (choice === "metric" || (choice === "written" && factor !== 1)))
    return inMetric(base(m.base), m.kind, true);
  if (m && choice === "us" && m.metric) {
    return m.kind === "mass" ? us(base(m.base)) : tidy(base(m.base), SPOONS_AND_CUPS, true);
  }
  if (m && choice === "us" && m.base === OZ && q[1] >= 16) return us(base(m.base));
  if (m && scale !== 1 && inSet(m, SPOONS_AND_CUPS)) return tidy(base(m.base), SPOONS_AND_CUPS);
  return fractions(q, m || factor === 1 ? parse.unit : counted(parse.unit, q[1]));
}

// A count unit made plural or singular as `amount` is: "es" after s, sh, ch, x or z, loaves and
// loaf (also halves, leaves, shelves), berries and berry (a consonant before "ries"), else "s".
// An adjective ("whole"), "dozen", a hyphenated unit or one with a parenthesis stays as written.
const ADJECTIVES = new Set(["whole", "large", "medium", "small", "extra large", "jumbo", "dozen"]);
export function counted(unit: string | null, amount: number): string | null {
  if (!unit || /[(-]/.test(unit) || ADJECTIVES.has(unit.toLowerCase())) return unit;
  const singular = unit
    .replace(/(lea|loa|hal|shel)ves$/i, "$1f")
    .replace(/([^aeiou])ries$/i, "$1ry")
    .replace(/(ss|sh|ch|x|z)es$/i, "$1")
    .replace(/(?<!s)s$/i, "");
  if (amount <= 1) return singular;
  if (/(lea|loa|hal|shel)f$/i.test(singular)) return singular.replace(/f$/i, "ves");
  if (/[^aeiou]ry$/i.test(singular)) return singular.replace(/y$/i, "ies");
  return /(s|sh|ch|x|z)$/i.test(singular) ? `${singular}es` : `${singular}s`;
}

// The units a line can honestly take, in the order a tap cycles them: the unit system's, the
// other system's where it shows differently, then ≈ g and ≈ oz when its conversion clears the
// Confidence Threshold.
function unitOptions(
  line: Line,
  { scale, units, amounts }: AdjustChoices,
  shown: Render,
): [UnitChoice, ...UnitChoice[]] {
  const parse = line.parse;
  if (!parse?.quantity) return [units];
  const unit = amounts?.kind === "batch" ? amounts.unit : parse.unit;
  const metricUnit = measure(unit)?.metric;
  const other = units === "metric" || (units === "written" && metricUnit) ? "us" : "metric";
  const options: [UnitChoice, ...UnitChoice[]] = [units];
  if (shown(line, other, scale, 1) !== shown(line, units, scale, 1)) options.push(other);
  if (weighs(line)) options.push("g", "oz");
  return options;
}

// A line's amount × `portion` (a step's share of it) × the scale, in the tapped unit if the line
// still offers it, else the unit system's; the unit a tap moves it to, when it has another; and
// why it can't be a weight, when it can't. A line with no amount is its unit, or nothing. A Ratio
// Recipe's line without a Batch Size is its parts × `portion` in the unit as written, a part where
// none is named: it never scales, converts or takes a tap. With one, it is its batch amount ×
// `portion`, which converts and takes a tap as any line's amount does.
export type LineView = { amount: string; next?: UnitChoice; reason?: string };
export function lineView(
  line: Line,
  choices: AdjustChoices,
  tap?: UnitChoice,
  portion = 1,
): LineView {
  const amounts = choices.amounts;
  if (amounts?.kind === "parts") return { amount: parts(line, portion) };
  const shown: Render =
    amounts?.kind === "batch"
      ? (l, choice, _scale, p) => inBatchUnits(l, choice, amounts.unit, p)
      : render;
  const shownLine = amounts?.kind === "batch" ? inBatch(line, amounts) : line;
  const options = unitOptions(shownLine, choices, shown);
  const at = Math.max(tap ? options.indexOf(tap) : 0, 0);
  const view: LineView = {
    amount: shown(shownLine, options[at] ?? options[0], choices.scale, portion),
  };
  if (options.length > 1) view.next = options[(at + 1) % options.length];
  const reason = weightRefusal(shownLine);
  if (reason) view.reason = reason;
  return view;
}

function parts(line: Line, portion: number): string {
  const parse = line.parse;
  if (!parse?.quantity) return parse?.unit ?? "";
  const q: Range = [parse.quantity.low * portion, parse.quantity.high * portion];
  // Only "part" is counted: counted() would turn a measure like "Tbsp" into "Tbsps".
  const unit = parse.unit ?? "part";
  return fractions(q, /^parts?$/i.test(unit) ? counted(unit, q[1]) : unit);
}

// A line's part of a Ratio Recipe: what it's counted in ("parts" for a bare number or a part, else
// its measure's kind) and how many ml or g one of its unit is (1 for a part). Undefined for a count.
function partOf(
  unit: string | null,
): { kind: "parts" | Measure["kind"]; base: number } | undefined {
  if (!unit || /^parts?$/i.test(unit.trim())) return { kind: "parts", base: 1 };
  const m = measure(unit);
  return m && { kind: m.kind, base: m.base };
}

// A Ratio Recipe's Σparts over its effective lines, read with their parses, when it has a Batch
// Size: a parts blend's sum of parts, or a measured blend's total in ml or g, every measure of the
// kind its basis names. A range counts at its midpoint, and a line without a quantity not at all.
// Undefined for a mixed blend, a measure of the other kind or a count, a line not yet parsed, no
// parts, or a recipe that isn't a Ratio Recipe.
export function partsTotal(
  original: Pick<Original, "amounts" | "ratio_basis"> & { ingredients: { id: string }[] },
  facts: RecipeFacts,
): number | undefined {
  const basis = original.ratio_basis;
  if (original.amounts !== "ratio" || !basis) return undefined;
  const kinds = new Set<string>();
  let total = 0;
  for (const { id } of original.ingredients) {
    const parse = facts.ingredients[id]?.parse;
    if (!parse) return undefined;
    if (!parse.quantity) continue;
    const part = partOf(parse.unit);
    if (!part || (part.kind !== "parts" && part.kind !== basis)) return undefined;
    kinds.add(part.kind);
    total += ((parse.quantity.low + parse.quantity.high) / 2) * part.base;
  }
  return kinds.size === 1 && total > 0 ? total : undefined;
}

// The Adjust choices' amounts for `batch` of a Ratio Recipe, or undefined when it has no Batch Size
// or the batch's unit isn't one of its basis's.
export function batchAmounts(
  original: Parameters<typeof partsTotal>[0],
  facts: RecipeFacts,
  batch: Batch,
): BatchAmounts | undefined {
  const total = partsTotal(original, facts);
  const basis = original.ratio_basis;
  if (total === undefined || !basis || !BATCH_UNITS[basis].includes(batch.unit)) return undefined;
  return { kind: "batch", quantity: batch.quantity, unit: batch.unit, total };
}

// The line with its part turned into its batch amount, batch × part ÷ Σparts, in the batch's
// unit. A swapped line's part is already its ratio's share. A line without a quantity stays as it is.
export function inBatch(line: Line, batch: BatchAmounts): Line {
  const parse = line.parse;
  const part = parse?.quantity && partOf(parse.unit);
  if (!parse?.quantity || !part) return line;
  const per = (batch.quantity * part.base) / batch.total;
  return {
    ...line,
    parse: {
      ...parse,
      quantity: { low: parse.quantity.low * per, high: parse.quantity.high * per },
      unit: batch.unit,
      unit_kind: (measure(batch.unit) as Measure).kind,
    },
  };
}

// A batch amount (a line from inBatch) × `portion`: in the unit system's units, spoons and cups no
// larger than the batch's unit, staying spoons in metric; or a weight from its conversion.
function inBatchUnits(line: Line, choice: UnitChoice, unit: BatchUnit, portion: number): string {
  const quantity = line.parse?.quantity;
  if (!quantity) return line.parse?.unit ?? "";
  const m = measure(unit) as Measure;
  const q: Range = [quantity.low * portion * m.base, quantity.high * portion * m.base];
  if (choice === "g" || choice === "oz") return render(line, choice, 1, portion);
  if (m.kind === "mass") {
    const metric = choice === "metric" || (choice === "written" && m.metric);
    return metric ? inMetric(q, "mass", m.metric) : us(q);
  }
  if (m.metric ? choice !== "us" : choice === "metric" && !inSet(m, SPOONS))
    return inMetric(q, "volume", m.metric);
  const set = m.metric ? SPOONS_AND_CUPS : SPOONS_AND_CUPS.filter(([size]) => size <= m.base);
  return tidy(q, set, m.metric);
}

// The Batch Size a Ratio Recipe opens at: the link's (`?batch=6 tbsp`, as a Week Plan day's links
// give an entry's) in a unit of its basis, else its default Batch Size, else none.
export function startingBatch(
  original: Pick<Original, "ratio_basis" | "default_batch">,
  search: string,
): Batch | undefined {
  const basis = original.ratio_basis;
  if (!basis) return undefined;
  const units = BATCH_UNITS[basis];
  const linked = new URLSearchParams(search).get("batch")?.trim().split(/\s+/);
  const asked = Number(linked?.[0]);
  const unit = units.find((u) => u === linked?.[1]?.toLowerCase());
  if (linked?.length === 2 && isBatchQuantity(asked) && unit) return { quantity: asked, unit };
  return original.default_batch ?? undefined;
}

// The scale a step's temperature was read in when its words state none ("165 degrees", "350°"):
// °C when the stored °C is the number written, the first of two, else °F. Undefined when they state
// a scale.
export function assumedScale({ c, written }: TemperatureSegment): "°F" | "°C" | undefined {
  if (/[fc]/i.test(written)) return undefined;
  return Number.parseFloat(written) === c ? "°C" : "°F";
}

// The first of two numbers that share a scale, its own degrees, the words between them, captured,
// and the second number, captured: "350° to 375°F".
const PAIR = /^\d+(?:\s*[°º]|\s+degrees?\b)?(\D+)(\d+)/i;

// A step's temperature as written when it's already in the unit system's scale, else converted to
// the nearest 5, as an oven dial reads. One written with no scale names the scale it was read in,
// and in that scale shows its number exactly. Two that share a scale both convert, keep the words
// between them, and show once when they come out the same.
export function temperature(segment: TemperatureSegment, units: Units): string {
  const { c, second_c, written } = segment;
  const assumed = assumedScale(segment);
  const fahrenheit = assumed ? assumed === "°F" : /f/i.test(written);
  const converts = units === (fahrenheit ? "metric" : "us");
  if (!converts && !assumed) return written;
  if (units === "written") return `${written} (${assumed})`;
  const shown = (celsius: number, number: string) =>
    converts
      ? Math.round((units === "us" ? (celsius * 9) / 5 + 32 : celsius) / 5) * 5
      : Number.parseFloat(number);
  const scale = units === "us" ? "°F" : "°C";
  const first = shown(c, written);
  // A recipe cached before temperatures had a second number has no second_c.
  const pair = second_c == null ? null : PAIR.exec(written);
  if (second_c == null || !pair) return `${first}${scale}`;
  const [, between = "", number = ""] = pair;
  const second = shown(second_c, number);
  return first === second ? `${first}${scale}` : `${first}${between}${second}${scale}`;
}
