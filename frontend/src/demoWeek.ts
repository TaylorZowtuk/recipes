import type { Batch, RatioBasis } from "./adjust";
import type {
  CanonicalIngredient,
  Card,
  Factor,
  GroceryExtra,
  GroceryTick,
  IngredientOperation,
  Recipe,
  WeekOperation,
  WeekPlan,
  WeekPlanEntry,
} from "./api/client";
import { SCHEMA_VERSION } from "./schemaVersion";
import { placing, withExtra, withTick } from "./weekPlan";

type DemoCard = Pick<Card, "id" | "title" | "status">;

// A small seeded generator (mulberry32), so a week's Demo is the same on every device and visit.
function random(seed: string): () => number {
  let state = 0;
  for (const char of seed) state = (Math.imul(state, 31) + char.charCodeAt(0)) | 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ODD_SCALES: Factor[] = [0.5, 1.5, 2];

// A Fisher–Yates shuffle drawing from `next`, so the same seed gives the same order.
function shuffle<T>(items: T[], next: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [out[i], out[j]] = [out[j] as T, out[i] as T];
  }
  return out;
}

// The Demo Week Plan for the week starting `monday`: one to three days free, the others one
// recipe, now and then two, mostly at 1×. Recipes go round in a shuffled order, so a week rarely
// repeats one. Only Ready recipes are planned, so the whole week is on its Grocery List.
export function demoWeek(monday: string, cards: DemoCard[]): WeekPlan {
  const next = random(monday);
  const sorted = cards
    .filter((c) => c.status === "ready")
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const order = shuffle(sorted, next);
  const free = new Set(shuffle([0, 1, 2, 3, 4, 5, 6], next).slice(0, 1 + Math.floor(next() * 3)));
  let count = 0;
  const entry = (): WeekPlanEntry => {
    const card = order[count % order.length] as DemoCard;
    const factor = next() < 0.8 ? 1 : (ODD_SCALES[Math.floor(next() * ODD_SCALES.length)] ?? 1);
    return {
      entry_id: `demo-${monday}-${count++}`,
      recipe_id: card.id,
      recipe_title: card.title,
      amount: { kind: "scale", factor },
    };
  };
  const days = Array.from({ length: 7 }, (_, day) => {
    if (order.length === 0 || free.has(day)) return [];
    return next() < 0.15 ? [entry(), entry()] : [entry()];
  });
  return {
    schema_version: SCHEMA_VERSION,
    week_start: monday,
    version: 0,
    grocery_ticks: [],
    grocery_extras: {},
    grocery_version: 0,
    days,
  };
}

const DEMO_BATCH: Record<RatioBasis, Batch> = {
  volume: { quantity: 6, unit: "tbsp" },
  mass: { quantity: 100, unit: "g" },
};

// The Batch Size a Demo plans each blend that has one at, by recipe id: its default, else 6 tbsp
// or 100 g. A mixed blend has none, and keeps its scale.
export function demoBatches(recipes: Recipe[]): Record<string, Batch> {
  const batches: Record<string, Batch> = {};
  for (const recipe of recipes) {
    const how = placing(recipe);
    if ("ask" in how) batches[recipe.id] = DEMO_BATCH[how.ask];
    else if (how.amount?.kind === "batch")
      batches[recipe.id] = { quantity: how.amount.quantity, unit: how.amount.unit };
  }
  return batches;
}

// A Demo week with the entries of each blend in `batches` planned at its Batch Size.
export function withDemoBatches(plan: WeekPlan, batches: Record<string, Batch>): WeekPlan {
  if (Object.keys(batches).length === 0) return plan;
  const days = plan.days.map((entries) =>
    entries.map((entry): WeekPlanEntry => {
      const batch = batches[entry.recipe_id];
      return batch ? { ...entry, amount: { kind: "batch", ...batch } } : entry;
    }),
  );
  return { ...plan, days };
}

// A write to a Demo, as the API would apply it: a placement goes at the end of its day as a new
// entry, titled from its card, and does nothing if the recipe isn't in the Collection.
export function applyDemoOperations(
  plan: WeekPlan,
  operations: WeekOperation[],
  cards: DemoCard[],
): WeekPlan {
  const version = plan.version + 1;
  let days = plan.days;
  operations.forEach((operation, n) => {
    if (operation.op === "place") {
      const card = cards.find((c) => c.id === operation.recipe_id);
      if (!card) return;
      const placed: WeekPlanEntry = {
        entry_id: `demo-${plan.week_start}-v${version}-${n}`,
        recipe_id: card.id,
        recipe_title: card.title,
        amount: operation.amount ?? { kind: "scale", factor: 1 },
      };
      days = days.map((entries, day) => (day === operation.day ? [...entries, placed] : entries));
    } else if (operation.op === "remove") {
      days = days.map((entries) => entries.filter((e) => e.entry_id !== operation.entry_id));
    } else {
      days = days.map((entries) =>
        entries.map((e) =>
          e.entry_id === operation.entry_id ? { ...e, amount: operation.amount } : e,
        ),
      );
    }
  });
  return { ...plan, version, days };
}

// A Canonical Ingredient's fields as a visitor changed them in the Demo.
type IngredientChanges = Partial<Pick<CanonicalIngredient, "pantry_staple" | "store_category_id">>;

// A visitor's changes to the Demo, in memory only, so a reload brings back each week as generated
// and the Collection's Canonical Ingredients as they are. Each change applies to the week as last
// changed, or else to `from`, the week as generated.
export function createDemoStore() {
  const weeks = new Map<string, WeekPlan>();
  let ingredients: ReadonlyMap<string, IngredientChanges> = new Map();
  const listeners = new Set<() => void>();
  const change = (from: WeekPlan, apply: (plan: WeekPlan) => WeekPlan) => {
    weeks.set(from.week_start, apply(weeks.get(from.week_start) ?? from));
    for (const listener of listeners) listener();
  };
  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    week: (monday: string) => weeks.get(monday),
    ingredients: () => ingredients,
    edit: (from: WeekPlan, operations: WeekOperation[], cards: DemoCard[]) =>
      change(from, (plan) => applyDemoOperations(plan, operations, cards)),
    tick: (from: WeekPlan, tick: GroceryTick) => change(from, (plan) => withTick(plan, tick)),
    putExtra: (from: WeekPlan, id: string, extra: GroceryExtra) =>
      change(from, (plan) => withExtra(plan, id, extra)),
    removeExtra: (from: WeekPlan, id: string) => change(from, (plan) => withExtra(plan, id, null)),
    // Keeps only the fields `operation` changes to something other than the Collection's `ingredient`
    // has, and returns it as changed. The rest of it, an Undo's fields too, keeps following the Collection.
    changeIngredient(ingredient: CanonicalIngredient, operation: IngredientOperation) {
      const { op: _, ...fields } = operation;
      const changed: IngredientChanges = { ...ingredients.get(ingredient.id), ...fields };
      for (const key of Object.keys(changed) as (keyof IngredientChanges)[]) {
        if (changed[key] === ingredient[key]) delete changed[key];
      }
      const next = new Map(ingredients);
      if (Object.keys(changed).length > 0) next.set(ingredient.id, changed);
      else next.delete(ingredient.id);
      ingredients = next;
      for (const listener of listeners) listener();
      return { ...ingredient, ...changed };
    },
  };
}

// The Collection's Canonical Ingredients with the Demo's changes over them.
export const withDemoChanges = (
  canonical: CanonicalIngredient[],
  changes: ReadonlyMap<string, IngredientChanges>,
) => canonical.map((ingredient) => ({ ...ingredient, ...changes.get(ingredient.id) }));
