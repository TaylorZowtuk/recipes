// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Recipe, Sync, WeekPlan } from "./api/client";
import { parse, recipe } from "./review.fixtures";
import { SCHEMA_VERSION } from "./schemaVersion";

const KEPT = "2026-11-23";
const MONDAY = "2026-11-30";

const plan = (week_start: string, version: number, grocery_version = 0): WeekPlan => ({
  schema_version: SCHEMA_VERSION,
  week_start,
  days: [[], [], [], [], [], [], []],
  grocery_ticks: [],
  grocery_extras: {},
  grocery_version,
  version,
});

// An editor's phone reloading: the role and a Week Plan kept from last time, before anything loads.
const fake = vi.hoisted(() => {
  localStorage.setItem(
    "plateful.weeks",
    JSON.stringify({
      format: 1,
      plans: {
        "2026-11-23": {
          // SCHEMA_VERSION, which vi.hoisted runs before the imports to read.
          schema_version: 2,
          week_start: "2026-11-23",
          days: [[], [], [], [], [], [], []],
          grocery_ticks: ["c:garlic|count:2"],
          grocery_extras: {},
          grocery_version: 3,
          version: 2,
        },
      },
    }),
  );
  // A tick made offline on that week, still waiting to sync.
  localStorage.setItem(
    "plateful.queue",
    JSON.stringify({
      format: 1,
      changes: [{ monday: "2026-11-23", tick: { op: "tick", tick: "c:onion|count:3" } }],
    }),
  );
  const sessionListeners = new Set<() => void>();
  const engineListeners = new Set<() => void>();
  const fake = {
    isEditor: true,
    loads: 0,
    started: 0,
    sync: undefined as Sync | undefined,
    live: [] as boolean[],
    collection: { state: "loading" } as object,
    recipes: { state: "loading" } as object,
    GET: (() => {}) as (...args: unknown[]) => unknown,
    // Offline, as at start: every send fails.
    offline: async () => {
      fake.started++;
      throw new TypeError("offline");
    },
    POST: (() => {}) as (...args: unknown[]) => unknown,
    setEditor(isEditor: boolean) {
      fake.isEditor = isEditor;
      for (const listener of sessionListeners) listener();
    },
    poll(sync: Sync) {
      fake.sync = sync;
      for (const listener of engineListeners) listener();
    },
    session: {
      getSnapshot: () => ({ isEditor: fake.isEditor }),
      subscribe: (listener: () => void) => void sessionListeners.add(listener),
      load: async () => void fake.loads++,
    },
    engine: {
      getSnapshot: () => ({ sync: fake.sync }),
      subscribe: (listener: () => void) => void engineListeners.add(listener),
      live: (on: boolean) => void fake.live.push(on),
    },
  };
  fake.POST = fake.offline;
  return fake;
});
vi.mock("./session", () => ({ session: fake.session }));
vi.mock("./collection", () => ({
  engine: fake.engine,
  forgetCollection: () => {},
  useCollection: () => fake.collection,
  useRecipes: () => fake.recipes,
}));
vi.mock("./api/client", () => ({
  api: { GET: (...args: unknown[]) => fake.GET(...args) },
  // Queued Changes go out only on their own client.
  queueApi: {
    POST: (...args: unknown[]) => fake.POST(...args),
  },
}));
vi.mock("./RecipeFields", () => ({ useEditBlock: () => null }));
vi.mock("./kitchenSettings", () => ({ changeIngredient: async () => ({}) }));

import type { QueueSnapshot } from "./groceryQueue";
import { forgetSignedOut, groceryQueue, useWeek, useWeekSource } from "./weeks";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function mounted(Component: () => null) {
  const root = createRoot(document.createElement("div"));
  act(() => root.render(<Component />));
  return () => act(() => root.unmount());
}

const onion = { monday: KEPT, tick: { op: "tick", tick: "c:onion|count:3" } } as const;

// The onion tick queued while every send fails, so it waits.
async function queuedOffline() {
  fake.POST = fake.offline;
  await act(async () => groceryQueue.add(onion));
}

// Has POST save each tick, and gives back the ticks it sent.
function saving() {
  const sent: unknown[] = [];
  fake.POST = async (_path, init) => {
    sent.push((init as { body: unknown }).body);
    return { data: plan(KEPT, 2), response: new Response() };
  };
  return sent;
}

const sync = (weeks: Sync["weeks"]): Sync => ({
  collection_version: 1,
  schema_version: SCHEMA_VERSION,
  read_only: null,
  weeks,
});

describe("the app's Week Plans", () => {
  // The queue as the replay at start left it, before any test clears it.
  let atStart: QueueSnapshot;
  beforeAll(async () => {
    await vi.waitFor(() => expect(groceryQueue.getSnapshot().stalled).toBe(true));
    atStart = groceryQueue.getSnapshot();
  });
  // Each test starts with nothing queued and every send failing, so it can run alone.
  beforeEach(() => {
    groceryQueue.clear();
    fake.POST = fake.offline;
  });
  afterEach(() => {
    fake.live = [];
  });

  it("replays the kept queue at start", () => {
    expect(fake.started).toBe(1);
    expect(atStart).toMatchObject({
      changes: [{ monday: KEPT }],
      stalled: true,
    });
  });

  it("shows an editor's kept week at once on a cold start", async () => {
    let shown: WeekPlan | undefined;
    fake.GET = async () => ({
      error: { detail: "offline" },
      response: new Response(null, { status: 503 }),
    });
    const unmount = mounted(() => {
      shown = useWeek(KEPT).plan;
      return null;
    });
    expect(shown?.grocery_ticks).toEqual(["c:garlic|count:2"]);
    unmount();
    await act(async () => {});
  });

  it("reads a watched week again when a poll says it moved", async () => {
    const reads: string[] = [];
    fake.GET = async (_path, init) => {
      const { monday } = (init as { params: { path: { monday: string } } }).params.path;
      reads.push(monday);
      return { data: plan(monday, monday === KEPT ? 2 : 0, 4), response: new Response() };
    };
    await act(async () => {
      fake.poll(
        sync({
          [KEPT]: { version: 2, grocery_version: 4 },
          [MONDAY]: { version: 0, grocery_version: 4 },
        }),
      );
    });
    expect(reads.sort()).toEqual([KEPT, MONDAY]);
    reads.length = 0;
    await act(async () => {
      fake.poll(
        sync({
          [KEPT]: { version: 2, grocery_version: 4 },
          [MONDAY]: { version: 0, grocery_version: 4 },
        }),
      );
    });
    expect(reads).toEqual([]);
  });

  it("polls every 3 s while an editor's Week or Grocery List is shown, and never for a Demo", () => {
    const household = mounted(() => {
      useWeekSource(MONDAY, false);
      return null;
    });
    expect(fake.live).toEqual([true]);
    household();
    expect(fake.live).toEqual([true, false]);

    fake.live = [];
    mounted(() => {
      useWeekSource(MONDAY, true);
      return null;
    })();
    expect(fake.live).toEqual([]);
  });

  it("draws a change waiting to sync on top of the server's Week Plan", async () => {
    await queuedOffline();
    let server: WeekPlan | undefined;
    let shown: WeekPlan | undefined;
    const unmount = mounted(() => {
      server = useWeek(KEPT).plan;
      shown = useWeekSource(KEPT, false).plan;
      return null;
    });
    expect(server?.grocery_ticks).not.toContain("c:onion|count:3");
    expect(shown?.grocery_ticks).toEqual([...(server?.grocery_ticks ?? []), "c:onion|count:3"]);
    unmount();
  });

  it("loads the session again when the API asks to sign in, so it loads as a visitor's", async () => {
    fake.POST = async () => ({
      error: { detail: "Only an editor can do that" },
      response: new Response(null, { status: 403 }),
    });
    await act(async () => groceryQueue.add(onion));
    expect(groceryQueue.getSnapshot()).toMatchObject({ signIn: true });
    expect(groceryQueue.getSnapshot().changes).toHaveLength(1);
    expect(fake.loads).toBe(1);
    await act(async () => groceryQueue.flush());
    expect(fake.loads).toBe(1);
  });

  it("removes the kept weeks once this device is no longer an editor's, but keeps the queue", async () => {
    await queuedOffline();
    expect(localStorage.getItem("plateful.weeks")).not.toBeNull();
    fake.setEditor(false);
    expect(localStorage.getItem("plateful.weeks")).toBeNull();
    expect(groceryQueue.getSnapshot().changes).toHaveLength(1);
    expect(localStorage.getItem("plateful.queue")).toContain("c:onion|count:3");
  });

  it("replays the queue once an editor signs in", async () => {
    fake.setEditor(false);
    await queuedOffline();
    const sent = saving();
    await act(async () => fake.setEditor(true));
    await vi.waitFor(() => expect(groceryQueue.getSnapshot().changes).toEqual([]));
    expect(sent).toEqual([{ op: "tick", tick: "c:onion|count:3" }]);
  });

  it("forgets the Queued Changes and the kept weeks at sign-out", async () => {
    await queuedOffline();
    expect(localStorage.getItem("plateful.queue")).not.toBeNull();
    // Signing out ends the session first, then forgets.
    fake.setEditor(false);
    forgetSignedOut();
    expect(groceryQueue.getSnapshot().changes).toEqual([]);
    expect(localStorage.getItem("plateful.queue")).toBeNull();
    expect(localStorage.getItem("plateful.weeks")).toBeNull();
  });

  it("replays the queue after a poll with editing open, and not in a read-only mode", async () => {
    await act(async () => fake.setEditor(true));
    await queuedOffline();
    const sent = saving();
    await act(async () => fake.poll({ ...sync({}), read_only: "updating" }));
    expect(sent).toEqual([]);
    await act(async () => fake.poll(sync({})));
    await vi.waitFor(() => expect(groceryQueue.getSnapshot().changes).toEqual([]));
    expect(sent).toEqual([{ op: "tick", tick: "c:onion|count:3" }]);
  });

  it("replays the queue once the device is back online", async () => {
    await queuedOffline();
    const sent = saving();
    await act(async () => void window.dispatchEvent(new Event("online")));
    await vi.waitFor(() => expect(groceryQueue.getSnapshot().changes).toEqual([]));
    expect(sent).toEqual([{ op: "tick", tick: "c:onion|count:3" }]);
  });
});

describe("the Demo week", () => {
  // A synthetic blend of two equal parts, the only card, so every entry planned is it.
  function blend(): Recipe {
    const r = recipe({ status: "ready" });
    const ingredients = ["i1", "i2"].map((id) => ({ id, text: "2 parts spice", component: null }));
    r.original = { ...r.original, ingredients, amounts: "ratio", ratio_basis: "volume" };
    const line = { match: null, conversion: null, substitutions: null };
    r.facts.ingredients = Object.fromEntries(
      ingredients.map(({ id }) => [id, { ...line, parse: parse("spice", true, "parts") }]),
    );
    return r;
  }
  function demoAmounts(recipes: object) {
    const r = blend();
    const card = { id: r.id, title: r.original.title, status: "ready" };
    fake.collection = { state: "ready", value: { cards: [card], canonical_ingredients: [] } };
    fake.recipes = recipes;
    let shown: WeekPlan | undefined;
    mounted(() => {
      shown = useWeekSource(MONDAY, true).plan;
      return null;
    })();
    return shown?.days.flat().map((entry) => entry.amount);
  }
  afterEach(() => {
    fake.collection = { state: "loading" };
    fake.recipes = { state: "loading" };
  });

  it("waits for the planned recipes, then plans a blend by Batch Size", () => {
    expect(demoAmounts({ state: "loading" })).toBeUndefined();
    const amounts = demoAmounts({ state: "ready", value: [blend()] });
    expect(amounts?.length).toBeGreaterThan(0);
    expect(new Set(amounts?.map((a) => JSON.stringify(a)))).toEqual(
      new Set([JSON.stringify({ kind: "batch", quantity: 6, unit: "tbsp" })]),
    );
  });

  it("keeps the scales planned when the recipes can't be loaded", () => {
    const amounts = demoAmounts({ state: "failed" });
    expect(amounts?.length).toBeGreaterThan(0);
    expect(amounts?.every((a) => a.kind === "scale")).toBe(true);
  });
});
