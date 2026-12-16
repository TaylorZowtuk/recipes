import { afterEach, describe, expect, it, vi } from "vitest";
import type { CanonicalIngredient, Recipe } from "./api/client";
import {
  applyDemoOperations,
  createDemoStore,
  demoBatches,
  demoWeek,
  withDemoBatches,
  withDemoChanges,
} from "./demoWeek";
import { parse, recipe } from "./review.fixtures";
import { addDays } from "./weekDates";

const MONDAY = "2026-11-02";

const cards = ["A", "B", "C", "D", "E", "F", "G", "H"].map((letter) => ({
  id: `01K7TEST00000000000000000${letter}`,
  title: `Synthetic Dish ${letter}`,
  status: "ready" as const,
}));

const entries = (plan: ReturnType<typeof demoWeek>) => plan.days.flat();
// The recipes on each day, without the entry ids, which name the week anyway.
const recipes = (plan: ReturnType<typeof demoWeek>) =>
  plan.days.map((day) => day.map((e) => e.recipe_id));

describe("demoWeek", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("is the same plan for the same week, whenever it's made", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 10, 2, 9));
    const first = demoWeek(MONDAY, cards);
    vi.setSystemTime(new Date(2026, 10, 5, 18));
    expect(demoWeek(MONDAY, cards)).toEqual(first);
  });

  it("differs from one week to the next", () => {
    expect(recipes(demoWeek("2026-11-09", cards))).not.toEqual(recipes(demoWeek(MONDAY, cards)));
  });

  it("doesn't depend on the Collection's order", () => {
    expect(demoWeek(MONDAY, [...cards].reverse())).toEqual(demoWeek(MONDAY, cards));
  });

  it("plans the week from the Collection, leaving some days free", () => {
    const plan = demoWeek(MONDAY, cards);
    expect(plan.week_start).toBe(MONDAY);
    expect(plan.days).toHaveLength(7);
    expect(plan.days.some((day) => day.length === 0)).toBe(true);
    expect(entries(plan).length).toBeGreaterThan(0);
    for (const entry of entries(plan)) {
      expect(cards).toContainEqual({
        id: entry.recipe_id,
        title: entry.recipe_title,
        status: "ready",
      });
      expect(entry.entry_id).toMatch(/^demo-2026-11-02-/);
    }
    expect(new Set(entries(plan).map((e) => e.entry_id)).size).toBe(entries(plan).length);
  });

  it("plans four to six days of every week in a year", () => {
    for (let week = 0; week < 52; week++) {
      const planned = demoWeek(addDays(MONDAY, week * 7), cards).days.filter((d) => d.length > 0);
      expect(planned.length).toBeGreaterThanOrEqual(4);
      expect(planned.length).toBeLessThanOrEqual(6);
    }
  });

  it("plans only Ready recipes", () => {
    const waiting = [
      { id: "01K7TEST0000000000000000P1", title: "Pending Dish", status: "pending" as const },
      {
        id: "01K7TEST0000000000000000P2",
        title: "Review Dish",
        status: "awaiting_review" as const,
      },
    ];
    for (let week = 0; week < 8; week++) {
      const monday = addDays(MONDAY, week * 7);
      expect(demoWeek(monday, [...cards, ...waiting])).toEqual(demoWeek(monday, cards));
    }
    expect(entries(demoWeek(MONDAY, waiting))).toEqual([]);
  });

  it("is an empty week for an empty Collection", () => {
    expect(entries(demoWeek(MONDAY, []))).toEqual([]);
  });
});

describe("applyDemoOperations", () => {
  const empty = demoWeek(MONDAY, []);
  const [noodles, oats] = cards as [(typeof cards)[0], (typeof cards)[0]];

  it("places a recipe at the end of its day, with a new entry and the card's title", () => {
    const once = applyDemoOperations(
      empty,
      [{ op: "place", day: 2, recipe_id: noodles.id }],
      cards,
    );
    const twice = applyDemoOperations(
      once,
      [{ op: "place", day: 2, recipe_id: oats.id, amount: { kind: "scale", factor: 2 } }],
      cards,
    );
    expect(twice.days[2]).toMatchObject([
      { recipe_id: noodles.id, recipe_title: noodles.title, amount: { factor: 1 } },
      { recipe_id: oats.id, recipe_title: oats.title, amount: { factor: 2 } },
    ]);
    expect(twice.days[2]?.[0]?.entry_id).not.toBe(twice.days[2]?.[1]?.entry_id);
    expect(empty.days[2]).toEqual([]);
  });

  it("rescales and removes an entry by its id", () => {
    const placed = applyDemoOperations(
      empty,
      [{ op: "place", day: 0, recipe_id: noodles.id }],
      cards,
    );
    const entryId = placed.days[0]?.[0]?.entry_id ?? "";
    const scaled = applyDemoOperations(
      placed,
      [{ op: "set_amount", entry_id: entryId, amount: { kind: "scale", factor: 0.5 } }],
      cards,
    );
    expect(scaled.days[0]?.[0]?.amount).toEqual({ kind: "scale", factor: 0.5 });
    const removed = applyDemoOperations(scaled, [{ op: "remove", entry_id: entryId }], cards);
    expect(removed.days[0]).toEqual([]);
  });

  it("places nothing for a recipe not in the Collection", () => {
    const plan = applyDemoOperations(empty, [{ op: "place", day: 1, recipe_id: "gone" }], cards);
    expect(plan.days).toEqual(empty.days);
  });
});

describe("the Demo store", () => {
  const generated = demoWeek(MONDAY, cards);
  const tick = { op: "tick", tick: "c:onion|count:3" } as const;
  const oil = { text: "2 L olive oil", canonical_id: "olive", store_category_id: "aisles" };
  const towels = { text: "paper towels", canonical_id: null, store_category_id: "household" };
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
  const garlic = { ...onion, id: "garlic", name: "garlic", family: "garlic" };

  it("holds nothing until changed, so a reload brings back the generated week", () => {
    const store = createDemoStore();
    expect(store.week(MONDAY)).toBeUndefined();
    expect(store.ingredients().size).toBe(0);
  });

  it("ticks and unticks a Grocery Item on the generated week, at the same version", () => {
    const store = createDemoStore();
    store.tick(generated, tick);
    store.tick(generated, { op: "tick", tick: "o:x|" });
    expect(store.week(MONDAY)?.grocery_ticks).toEqual([tick.tick, "o:x|"]);
    expect(store.week(MONDAY)?.version).toBe(generated.version);
    store.tick(generated, { op: "untick", tick: tick.tick });
    expect(store.week(MONDAY)?.grocery_ticks).toEqual(["o:x|"]);
    expect(store.week(MONDAY)?.days).toEqual(generated.days);
  });

  it("puts, replaces and removes Extras, keeping the week's ticks and plan", () => {
    const store = createDemoStore();
    store.tick(generated, tick);
    store.edit(generated, [{ op: "place", day: 0, recipe_id: cards[0]?.id ?? "" }], cards);
    store.putExtra(generated, "e1", oil);
    store.putExtra(generated, "e2", towels);
    store.putExtra(generated, "e2", { ...towels, store_category_id: "aisles" });
    store.removeExtra(generated, "e1");
    const week = store.week(MONDAY);
    expect(week?.grocery_extras).toEqual({ e2: { ...towels, store_category_id: "aisles" } });
    expect(week?.grocery_ticks).toEqual([tick.tick]);
    expect(week?.version).toBe(generated.version + 1);
    expect(week?.days[0]?.at(-1)?.recipe_id).toBe(cards[0]?.id);
  });

  it("keeps each week apart and tells its listeners of every change", () => {
    const store = createDemoStore();
    const heard = vi.fn();
    const stop = store.subscribe(heard);
    store.tick(generated, tick);
    store.changeIngredient(onion, { op: "set_pantry_staple", pantry_staple: true });
    expect(heard).toHaveBeenCalledTimes(2);
    expect(store.week("2026-11-09")).toBeUndefined();
    stop();
    store.tick(generated, { op: "untick", tick: tick.tick });
    expect(heard).toHaveBeenCalledTimes(2);
  });

  it("changes Canonical Ingredients over the Collection's, each change on the last", () => {
    const store = createDemoStore();
    const staple = store.changeIngredient(onion, {
      op: "set_pantry_staple",
      pantry_staple: true,
    });
    expect(staple).toEqual({ ...onion, pantry_staple: true });
    const moved = store.changeIngredient(onion, {
      op: "set_store_category",
      store_category_id: "aisles",
    });
    expect(moved).toEqual({ ...onion, pantry_staple: true, store_category_id: "aisles" });
    expect(withDemoChanges([garlic, onion], store.ingredients())).toEqual([garlic, moved]);
  });

  it("keeps only the changed fields, so the Collection's later changes show through", () => {
    const store = createDemoStore();
    store.changeIngredient(onion, { op: "set_pantry_staple", pantry_staple: true });
    const renamed = { ...onion, name: "red onion", store_category_id: "aisles", version: 4 };
    expect(withDemoChanges([renamed], store.ingredients())).toEqual([
      { ...renamed, pantry_staple: true },
    ]);
    const moved = store.changeIngredient(renamed, {
      op: "set_store_category",
      store_category_id: "produce",
    });
    expect(moved).toEqual({ ...renamed, pantry_staple: true, store_category_id: "produce" });
  });

  it("forgets a change that its Undo puts back, so the Collection's later changes show through", () => {
    const store = createDemoStore();
    store.changeIngredient(onion, { op: "set_pantry_staple", pantry_staple: !onion.pantry_staple });
    const undone = store.changeIngredient(onion, {
      op: "set_pantry_staple",
      pantry_staple: onion.pantry_staple,
    });
    expect(undone).toEqual(onion);
    expect(store.ingredients().size).toBe(0);
    const synced = { ...onion, pantry_staple: !onion.pantry_staple, version: 5 };
    expect(withDemoChanges([synced], store.ingredients())).toEqual([synced]);
  });
});

// A synthetic Ready recipe as card `n`, a blend of the line units given when there are any.
function dish(n: number, units: (string | null)[] = [], fields: Partial<Recipe["original"]> = {}) {
  const r = recipe({ id: cards[n]?.id, status: "ready" });
  if (units.length === 0) return r;
  const lines = units.map((unit, i) => ({ id: `i${i + 1}`, text: `1 ${unit}`, component: null }));
  r.original = {
    ...r.original,
    ingredients: lines,
    amounts: "ratio",
    ratio_basis: "volume",
    ...fields,
  };
  r.facts.ingredients = Object.fromEntries(
    lines.map(({ id }, i) => [
      id,
      {
        parse: parse(`spice ${i}`, true, units[i]),
        match: null,
        conversion: null,
        substitutions: null,
      },
    ]),
  );
  return r;
}

describe("demoBatches", () => {
  it("plans a blend with a Batch Size at its default, else at 6 tbsp or 100 g", () => {
    const recipes = [
      dish(0),
      dish(1, ["parts", "part"]),
      dish(2, ["tsp", "tbsp"], { default_batch: { quantity: 4, unit: "tsp" } }),
      dish(3, ["tsp", "parts"]),
      dish(4, ["g"], { ratio_basis: "mass" }),
    ];
    expect(demoBatches(recipes)).toEqual({
      [cards[1]?.id as string]: { quantity: 6, unit: "tbsp" },
      [cards[2]?.id as string]: { quantity: 4, unit: "tsp" },
      [cards[4]?.id as string]: { quantity: 100, unit: "g" },
    });
  });
});

describe("withDemoBatches", () => {
  it("plans each entry of a blend with a Batch Size at it, and leaves the rest", () => {
    const plan = demoWeek(MONDAY, cards);
    const blend = entries(plan)[0]?.recipe_id as string;
    const batched = withDemoBatches(plan, { [blend]: { quantity: 6, unit: "tbsp" } });
    for (const entry of entries(batched))
      expect(entry.amount).toEqual(
        entry.recipe_id === blend
          ? { kind: "batch", quantity: 6, unit: "tbsp" }
          : entries(plan).find((e) => e.entry_id === entry.entry_id)?.amount,
      );
    expect(withDemoBatches(plan, {})).toEqual(plan);
  });
});
