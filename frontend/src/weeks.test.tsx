// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Sync, WeekPlan } from "./api/client";

const KEPT = "2026-11-23";
const MONDAY = "2026-11-30";

const plan = (week_start: string, version: number, grocery_version = 0): WeekPlan => ({
  schema_version: 1,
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
          schema_version: 1,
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
  const sessionListeners = new Set<() => void>();
  const engineListeners = new Set<() => void>();
  const fake = {
    isEditor: true,
    sync: undefined as Sync | undefined,
    live: [] as boolean[],
    GET: (() => {}) as (...args: unknown[]) => unknown,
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
    },
    engine: {
      getSnapshot: () => ({ sync: fake.sync }),
      subscribe: (listener: () => void) => void engineListeners.add(listener),
      live: (on: boolean) => void fake.live.push(on),
    },
  };
  return fake;
});
vi.mock("./session", () => ({ session: fake.session }));
vi.mock("./collection", () => ({
  engine: fake.engine,
  forgetCollection: () => {},
  useCollection: () => ({ state: "loading" }),
}));
vi.mock("./api/client", () => ({ api: { GET: (...args: unknown[]) => fake.GET(...args) } }));
vi.mock("./RecipeFields", () => ({ useEditBlock: () => null }));
vi.mock("./kitchenSettings", () => ({ changeIngredient: async () => ({}) }));

import { useWeek, useWeekSource } from "./weeks";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function mounted(Component: () => null) {
  const root = createRoot(document.createElement("div"));
  act(() => root.render(<Component />));
  return () => act(() => root.unmount());
}

const sync = (weeks: Sync["weeks"]): Sync => ({
  collection_version: 1,
  schema_version: 1,
  read_only: null,
  weeks,
});

describe("the app's Week Plans", () => {
  afterEach(() => {
    fake.live = [];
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

  it("removes the kept weeks once this device is no longer an editor's", () => {
    expect(localStorage.getItem("plateful.weeks")).not.toBeNull();
    fake.setEditor(false);
    expect(localStorage.getItem("plateful.weeks")).toBeNull();
  });
});
