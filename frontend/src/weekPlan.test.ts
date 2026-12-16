import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  createApi,
  GroceryExtra,
  GroceryTick,
  Recipe,
  WeekPlan,
  WeekPlanEntry,
} from "./api/client";
import { parse, recipe } from "./review.fixtures";
import { SCHEMA_VERSION } from "./schemaVersion";
import {
  amountLabel,
  CHANGED_ELSEWHERE,
  CHANGED_NOT_REFRESHED,
  createWeekStore,
  dayOperations,
  dayRowName,
  noticedWrite,
  placing,
  plannedLabel,
  RECIPE_GONE,
  RECIPE_GONE_NOT_REFRESHED,
  STILL_SAVING,
  scaleLabel,
  type WeekWrite,
  writeNotice,
  writeToast,
} from "./weekPlan";

const MONDAY = "2026-11-02";

const entry = (recipe_id: string, entry_id = `${recipe_id}-entry`): WeekPlanEntry => ({
  entry_id,
  recipe_id,
  recipe_title: `Synthetic ${recipe_id}`,
  amount: { kind: "scale", factor: 1 },
});

const plan = (version: number, days: Record<number, WeekPlanEntry[]> = {}): WeekPlan => ({
  schema_version: SCHEMA_VERSION,
  week_start: MONDAY,
  days: [0, 1, 2, 3, 4, 5, 6].map((day) => days[day] ?? []),
  grocery_ticks: [],
  grocery_extras: {},
  grocery_version: 0,
  version,
});

// A promise and the function that settles it, so a test decides when the API answers.
function later<T>() {
  let settle: (value: T) => void = () => {};
  const promise = new Promise<T>((resolve) => {
    settle = resolve;
  });
  return { promise, settle };
}

const ok = (data: WeekPlan) => ({ data, response: new Response(null, { status: 200 }) });
const refused = (status: number) => ({
  error: { detail: "No" },
  response: new Response(null, { status }),
});

type Answer = { data?: WeekPlan; error?: unknown; response: Response };

function fakeApi() {
  const GET = vi.fn<() => Promise<Answer>>();
  const PATCH = vi.fn<(path: string, init: { body: unknown }) => Promise<Answer>>();
  const POST =
    vi.fn<(path: string, init: { body: unknown; signal?: AbortSignal }) => Promise<Answer>>();
  type Init = { params: { path: { extra_id: string } }; body?: unknown; signal?: AbortSignal };
  const PUT = vi.fn<(path: string, init: Init) => Promise<Answer>>();
  const DELETE = vi.fn<(path: string, init: Init) => Promise<Answer>>();
  return {
    GET,
    PATCH,
    POST,
    PUT,
    DELETE,
    api: { GET, PATCH, POST, PUT, DELETE } as unknown as ReturnType<typeof createApi>,
  };
}

// One fake serves the store's reads and writes and its Queued Changes alike.
const both = (api: ReturnType<typeof createApi>) => [api, api] as const;

async function loaded(week: WeekPlan) {
  const fake = fakeApi();
  const onGone = vi.fn();
  const store = createWeekStore(fake.api, fake.api, onGone);
  fake.GET.mockResolvedValueOnce(ok(week));
  await store.load(MONDAY);
  return { ...fake, store, onGone };
}

const place = { op: "place", day: 2, recipe_id: "a" } as const;

describe("plannedLabel", () => {
  it("is nothing when the recipe isn't in the week", () => {
    expect(plannedLabel(plan(1, { 0: [entry("b")] }), "a")).toBeUndefined();
    expect(plannedLabel(undefined, "a")).toBeUndefined();
  });

  it("names the day it's on", () => {
    expect(plannedLabel(plan(1, { 2: [entry("b"), entry("a")] }), "a")).toBe("✓ Wed");
  });

  it("names several days in order, and a day holding it twice once", () => {
    const week = plan(1, { 4: [entry("a")], 2: [entry("a", "x"), entry("a", "y")] });
    expect(plannedLabel(week, "a")).toBe("✓ Wed, Fri");
  });
});

describe("scaleLabel", () => {
  it.each([
    [0.5, "½×"],
    [1, "1×"],
    [1.5, "1½×"],
    [2, "2×"],
    [3, "3×"],
  ] as const)("writes %d as %s", (factor, label) => {
    expect(scaleLabel(factor)).toBe(label);
  });
});

describe("dayOperations", () => {
  it("places the recipe on a day it isn't on, at the amount given", () => {
    expect(dayOperations(plan(1, { 2: [entry("b")] }), 2, "a")).toEqual([
      { op: "place", day: 2, recipe_id: "a" },
    ]);
    const batch = { kind: "batch", quantity: 6, unit: "tbsp" } as const;
    expect(dayOperations(plan(1), 2, "a", batch)).toEqual([
      { op: "place", day: 2, recipe_id: "a", amount: batch },
    ]);
  });

  it("removes each of its entries on a day it's on, and no other entry", () => {
    const week = plan(1, {
      2: [entry("a", "x"), entry("b"), entry("a", "y")],
      3: [entry("a", "z")],
    });
    expect(dayOperations(week, 2, "a")).toEqual([
      { op: "remove", entry_id: "x" },
      { op: "remove", entry_id: "y" },
    ]);
  });
});

describe("dayRowName", () => {
  it("states what a tap does to the recipe on that day", () => {
    expect(dayRowName("Synthetic Soup", "Wed 4", { on: false, past: false })).toBe(
      "Add Synthetic Soup to Wed 4",
    );
    expect(dayRowName("Synthetic Soup", "Mon 2", { on: false, past: true })).toBe(
      "Log Synthetic Soup on Mon 2",
    );
    expect(dayRowName("Synthetic Soup", "Mon 2", { on: true, past: true })).toBe(
      "Remove Synthetic Soup from Mon 2",
    );
  });
});

describe("writeNotice", () => {
  it("says nothing of a write that went through or was held back", () => {
    expect(writeNotice({ kind: "saved" })).toBeUndefined();
    expect(writeNotice({ kind: "skipped" })).toBeUndefined();
  });

  it("says the week changed, and whether the newer one is showing", () => {
    expect(writeNotice({ kind: "conflict", refreshed: true })).toBe(CHANGED_ELSEWHERE);
    expect(writeNotice({ kind: "conflict", refreshed: false })).toBe(CHANGED_NOT_REFRESHED);
  });

  it("says the recipe is gone, and whether the latest plan is showing", () => {
    expect(writeNotice({ kind: "gone", refreshed: true })).toBe(RECIPE_GONE);
    expect(writeNotice({ kind: "gone", refreshed: false })).toBe(RECIPE_GONE_NOT_REFRESHED);
  });

  it("tells someone no longer an editor to sign in, and anyone else to try again", () => {
    expect(writeNotice({ kind: "not-an-editor" })).toMatch(/Sign in again/);
    expect(writeNotice({ kind: "failed" })).toMatch(/Try again/);
  });

  it("tells an editor whose tap was refused to tap again, briefly", () => {
    expect(writeNotice({ kind: "busy" })).toBe(STILL_SAVING);
    expect(writeToast({ kind: "busy" })).toEqual({ text: STILL_SAVING, brief: true });
    expect(writeToast({ kind: "failed" })?.brief).toBe(false);
    expect(writeToast({ kind: "saved" })).toBeNull();
  });
});

describe("noticedWrite", () => {
  const shown = () => {
    const show = vi.fn();
    return { show, last: () => show.mock.lastCall?.[0] };
  };

  it("keeps the notice of a refused tap when the write before it succeeds", async () => {
    const { show, last } = shown();
    const first = later<WeekWrite>();
    const writing = noticedWrite(() => first.promise, show);
    await noticedWrite(async () => ({ kind: "busy" }), show);
    expect(last()?.text).toBe(STILL_SAVING);
    first.settle({ kind: "saved" });
    await writing;
    expect(last()?.text).toBe(STILL_SAVING);
  });

  it("replaces that notice when the write before it fails", async () => {
    const { show, last } = shown();
    const first = later<WeekWrite>();
    const writing = noticedWrite(() => first.promise, show);
    await noticedWrite(async () => ({ kind: "busy" }), show);
    first.settle({ kind: "failed" });
    await writing;
    expect(last()?.text).toMatch(/Try again/);
  });

  it("clears an earlier notice as the next tap lands", async () => {
    const { show, last } = shown();
    await noticedWrite(async () => ({ kind: "failed" }), show);
    await noticedWrite(async () => ({ kind: "saved" }), show);
    expect(last()).toBeNull();
  });
});

describe("the week store", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("has nothing before a load, and the plan after it", async () => {
    const { GET, api } = fakeApi();
    const store = createWeekStore(api, api, () => {});
    expect(store.week(MONDAY).plan).toBeUndefined();
    GET.mockResolvedValueOnce(ok(plan(0)));
    await store.load(MONDAY);
    expect(store.week(MONDAY).plan?.version).toBe(0);
  });

  it("says a load failed, on a refusal or with no network, and a later one clears it", async () => {
    const { GET, api } = fakeApi();
    const store = createWeekStore(api, api, () => {});
    GET.mockResolvedValueOnce(refused(403));
    await store.load(MONDAY);
    expect(store.week(MONDAY).failed).toBe(true);
    GET.mockRejectedValueOnce(new TypeError("offline"));
    await store.load(MONDAY);
    expect(store.week(MONDAY).failed).toBe(true);
    GET.mockResolvedValueOnce(ok(plan(3)));
    await store.load(MONDAY);
    expect(store.week(MONDAY)).toMatchObject({ failed: false, plan: { version: 3 } });
  });

  it("keeps the plan on screen when a reload fails", async () => {
    const { store, GET } = await loaded(plan(3));
    GET.mockRejectedValueOnce(new TypeError("offline"));
    await store.load(MONDAY);
    expect(store.week(MONDAY).plan?.version).toBe(3);
  });

  it("shares one load in flight between its callers", async () => {
    const { GET, api } = fakeApi();
    const store = createWeekStore(api, api, () => {});
    GET.mockResolvedValue(ok(plan(1)));
    await Promise.all([store.load(MONDAY), store.load(MONDAY)]);
    expect(GET).toHaveBeenCalledTimes(1);
  });

  it("tells its listeners, and stops once they leave", async () => {
    const { GET, api } = fakeApi();
    const store = createWeekStore(api, api, () => {});
    const listener = vi.fn();
    const leave = store.subscribe(listener);
    GET.mockResolvedValue(ok(plan(1)));
    await store.load(MONDAY);
    expect(listener).toHaveBeenCalled();
    listener.mockClear();
    leave();
    await store.load(MONDAY);
    expect(listener).not.toHaveBeenCalled();
  });

  it("gives an unchanged week the same snapshot, as useSyncExternalStore needs", async () => {
    const { store } = await loaded(plan(1));
    expect(store.week(MONDAY)).toBe(store.week(MONDAY));
    expect(store.week("2026-11-09")).toBe(store.week("2026-11-09"));
  });

  it("writes at the version it last read and adopts the plan the API returns", async () => {
    vi.useFakeTimers();
    const { store, PATCH } = await loaded(plan(4));
    PATCH.mockResolvedValueOnce(ok(plan(5, { 2: [entry("a")] })));
    expect(await store.write(MONDAY, [place])).toEqual({ kind: "saved" });
    expect(PATCH.mock.calls[0]?.[1].body).toEqual({ version: 4, operations: [place] });
    expect(store.week(MONDAY).plan?.version).toBe(5);
    vi.runAllTimers();
    PATCH.mockResolvedValueOnce(ok(plan(6)));
    await store.write(MONDAY, [{ op: "remove", entry_id: "a-entry" }]);
    expect(PATCH.mock.calls[1]?.[1].body).toMatchObject({ version: 5 });
  });

  it("refuses a second write while one is in flight, so none goes out at a stale version", async () => {
    vi.useFakeTimers();
    const { store, PATCH } = await loaded(plan(4));
    const answer = later<Answer>();
    PATCH.mockReturnValueOnce(answer.promise);
    const first = store.write(MONDAY, [place]);
    expect(store.week(MONDAY).writing).toBe(true);
    expect(await store.write(MONDAY, [place])).toEqual({ kind: "busy" });
    expect(PATCH).toHaveBeenCalledTimes(1);
    answer.settle(ok(plan(5)));
    await first;
    vi.runAllTimers();
    expect(store.week(MONDAY).writing).toBe(false);
  });

  it("stays busy just after a save, so the second tap of a double-tap can't hit what moved", async () => {
    vi.useFakeTimers();
    const { store, PATCH } = await loaded(plan(4));
    PATCH.mockResolvedValueOnce(ok(plan(5)));
    await store.write(MONDAY, [place]);
    expect(store.week(MONDAY)).toMatchObject({ writing: true, plan: { version: 5 } });
    expect(await store.write(MONDAY, [place])).toEqual({ kind: "busy" });
    expect(PATCH).toHaveBeenCalledTimes(1);
    vi.runAllTimers();
    expect(store.week(MONDAY).writing).toBe(false);
  });

  it("doesn't stay busy after a refused write, so a retry goes straight out", async () => {
    const { store, PATCH } = await loaded(plan(4));
    PATCH.mockRejectedValueOnce(new TypeError("offline"));
    await store.write(MONDAY, [place]);
    expect(store.week(MONDAY).writing).toBe(false);
  });

  it("writes nothing before the week has loaded", async () => {
    const { PATCH, api } = fakeApi();
    expect(await createWeekStore(api, api, () => {}).write(MONDAY, [place])).toEqual({
      kind: "skipped",
    });
    expect(PATCH).not.toHaveBeenCalled();
  });

  it("on a 409 reloads the week, says so, and doesn't retry", async () => {
    const { store, GET, PATCH } = await loaded(plan(4));
    PATCH.mockResolvedValueOnce(refused(409));
    GET.mockResolvedValueOnce(ok(plan(7)));
    expect(await store.write(MONDAY, [place])).toEqual({ kind: "conflict", refreshed: true });
    expect(store.week(MONDAY)).toMatchObject({ writing: false, plan: { version: 7 } });
    expect(PATCH).toHaveBeenCalledTimes(1);
  });

  it("on a 404 reloads the week, says the recipe is gone, and forgets the Collection", async () => {
    const { store, GET, PATCH, onGone } = await loaded(plan(4));
    PATCH.mockResolvedValueOnce(refused(404));
    GET.mockResolvedValueOnce(ok(plan(4, { 1: [entry("b")] })));
    expect(await store.write(MONDAY, [place])).toEqual({ kind: "gone", refreshed: true });
    expect(onGone).toHaveBeenCalledTimes(1);
    expect(store.week(MONDAY).writing).toBe(false);
    expect(store.week(MONDAY).plan?.days[1]).toHaveLength(1);
  });

  it("says when the reload after a 404 failed", async () => {
    const { store, GET, PATCH } = await loaded(plan(4));
    PATCH.mockResolvedValueOnce(refused(404));
    GET.mockRejectedValueOnce(new TypeError("offline"));
    expect(await store.write(MONDAY, [place])).toEqual({ kind: "gone", refreshed: false });
  });

  it("takes a 404 for an entry as a conflict, as the recipe may well still exist", async () => {
    const { store, GET, PATCH, onGone } = await loaded(plan(4));
    PATCH.mockResolvedValueOnce(refused(404));
    GET.mockResolvedValueOnce(ok(plan(5)));
    const remove = { op: "remove", entry_id: "e" } as const;
    expect(await store.write(MONDAY, [remove])).toEqual({ kind: "conflict", refreshed: true });
    expect(onGone).not.toHaveBeenCalled();
  });

  it("takes a 404 with no API body as a failure, not a missing recipe", async () => {
    const { store, PATCH, onGone } = await loaded(plan(4));
    PATCH.mockResolvedValueOnce({ response: new Response(null, { status: 404 }) });
    expect(await store.write(MONDAY, [place])).toEqual({ kind: "failed" });
    expect(onGone).not.toHaveBeenCalled();
  });

  it("says when the reload after a conflict failed", async () => {
    const { store, GET, PATCH } = await loaded(plan(4));
    PATCH.mockResolvedValueOnce(refused(409));
    GET.mockRejectedValueOnce(new TypeError("offline"));
    expect(await store.write(MONDAY, [place])).toEqual({ kind: "conflict", refreshed: false });
  });

  it("holds writes back until the reload after a conflict has answered", async () => {
    const { store, GET, PATCH } = await loaded(plan(4));
    const reload = later<Answer>();
    PATCH.mockResolvedValueOnce(refused(409));
    GET.mockReturnValueOnce(reload.promise);
    const first = store.write(MONDAY, [place]);
    await vi.waitFor(() => expect(GET).toHaveBeenCalledTimes(2));
    expect(await store.write(MONDAY, [place])).toEqual({ kind: "busy" });
    reload.settle(ok(plan(5)));
    await first;
  });

  it("reports a refusal and a lost network, keeping the plan", async () => {
    const { store, PATCH } = await loaded(plan(4));
    PATCH.mockResolvedValueOnce(refused(403));
    expect(await store.write(MONDAY, [place])).toEqual({ kind: "not-an-editor" });
    PATCH.mockRejectedValueOnce(new TypeError("offline"));
    expect(await store.write(MONDAY, [place])).toEqual({ kind: "failed" });
    expect(store.week(MONDAY)).toMatchObject({ writing: false, plan: { version: 4 } });
  });

  it("ignores a read that started before a write and answers after it", async () => {
    const { store, GET, PATCH } = await loaded(plan(4));
    const read = later<Answer>();
    GET.mockReturnValueOnce(read.promise);
    const reading = store.load(MONDAY);
    PATCH.mockResolvedValueOnce(ok(plan(5)));
    await store.write(MONDAY, [place]);
    read.settle(ok(plan(4)));
    await reading;
    expect(store.week(MONDAY).plan?.version).toBe(5);
  });

  it("keeps a newer plan a read brought while the write was in flight", async () => {
    const { store, GET, PATCH } = await loaded(plan(4));
    const write = later<Answer>();
    PATCH.mockReturnValueOnce(write.promise);
    const writing = store.write(MONDAY, [place]);
    GET.mockResolvedValueOnce(ok(plan(6)));
    await store.load(MONDAY);
    write.settle(ok(plan(5)));
    expect(await writing).toEqual({ kind: "saved" });
    expect(store.week(MONDAY).plan?.version).toBe(6);
  });

  it("keeps each week's plan and its writes apart", async () => {
    const { store, GET, PATCH } = await loaded(plan(4));
    const answer = later<Answer>();
    PATCH.mockReturnValueOnce(answer.promise);
    const first = store.write(MONDAY, [place]);
    GET.mockResolvedValueOnce(ok({ ...plan(9), week_start: "2026-11-09" }));
    await store.load("2026-11-09");
    PATCH.mockResolvedValueOnce(ok({ ...plan(10), week_start: "2026-11-09" }));
    expect(await store.write("2026-11-09", [place])).toEqual({ kind: "saved" });
    answer.settle(ok(plan(5)));
    await first;
    expect(store.week(MONDAY).plan?.version).toBe(5);
  });

  describe("a Queued Change sent", () => {
    const tick = { op: "tick", tick: "c:onion|count:3" } as const;
    const ticked = (change: GroceryTick) => ({ monday: MONDAY, tick: change });
    const oil = { text: "2 L olive oil", canonical_id: "olive", store_category_id: "aisles" };
    const towels = { text: "paper towels", canonical_id: null, store_category_id: "household" };
    const extra = (id: string, value: GroceryExtra | null) => ({
      monday: MONDAY,
      extraId: id,
      extra: value,
    });
    const withExtras = (version: number, grocery_extras: WeekPlan["grocery_extras"]) => ({
      ...plan(version),
      grocery_extras,
    });

    it("sends a tick at no version, gives back the answer, and adopts the plan", async () => {
      const { store, POST } = await loaded(plan(4));
      const answer = ok({ ...plan(4), grocery_ticks: [tick.tick], grocery_version: 1 });
      POST.mockResolvedValueOnce(answer);
      expect(await store.send(ticked(tick))).toBe(answer);
      expect(POST.mock.calls[0]?.[1].body).toEqual(tick);
      expect(store.week(MONDAY).plan?.grocery_ticks).toEqual([tick.tick]);
    });

    it("goes out while a plan write is in flight", async () => {
      const { store, PATCH, POST } = await loaded(plan(4));
      PATCH.mockReturnValueOnce(later<Answer>().promise);
      void store.write(MONDAY, [place]);
      POST.mockResolvedValueOnce(ok(plan(4)));
      expect((await store.send(ticked(tick)))?.response.status).toBe(200);
    });

    it("removes an untick's tick from the held set", async () => {
      const { store, POST } = await loaded({ ...plan(4), grocery_ticks: [tick.tick, "o:x|"] });
      POST.mockResolvedValueOnce(ok({ ...plan(4), grocery_ticks: ["o:x|"], grocery_version: 1 }));
      await store.send(ticked({ op: "untick", tick: tick.tick }));
      expect(store.week(MONDAY).plan?.grocery_ticks).toEqual(["o:x|"]);
    });

    it("keeps a tick when a plan write's answer, read before it, lands after", async () => {
      const { store, PATCH, POST } = await loaded(plan(4));
      const answer = later<Answer>();
      PATCH.mockReturnValueOnce(answer.promise);
      const writing = store.write(MONDAY, [place]);
      POST.mockResolvedValueOnce(
        ok({ ...plan(4), grocery_ticks: [tick.tick], grocery_version: 1 }),
      );
      await store.send(ticked(tick));
      answer.settle(ok(plan(5)));
      await writing;
      expect(store.week(MONDAY).plan?.version).toBe(5);
      expect(store.week(MONDAY).plan?.grocery_ticks).toEqual([tick.tick]);
    });

    it("takes another device's tick from an answer at a newer grocery version", async () => {
      // Two phones tick at once: this one's answer already carries the other's tick, at the
      // grocery version the next poll reports, so that poll won't read the week again.
      const { store, POST } = await loaded(plan(4));
      POST.mockResolvedValueOnce(
        ok({ ...plan(4), grocery_ticks: ["c:garlic|count:2", tick.tick], grocery_version: 2 }),
      );
      await store.send(ticked(tick));
      expect(store.week(MONDAY).plan).toMatchObject({
        grocery_ticks: ["c:garlic|count:2", tick.tick],
        grocery_version: 2,
      });
    });

    it("keeps the held ticks and grocery version over an answer at an older one", async () => {
      const held = { ...plan(4), grocery_ticks: ["c:garlic|count:2"], grocery_version: 3 };
      const { store, POST } = await loaded(held);
      POST.mockResolvedValueOnce(
        ok({ ...plan(4), grocery_ticks: [tick.tick], grocery_version: 1 }),
      );
      await store.send(ticked(tick));
      expect(store.week(MONDAY).plan).toMatchObject({
        grocery_ticks: ["c:garlic|count:2"],
        grocery_version: 3,
      });
    });

    it("doesn't bring back a tick another device undid before the answer landed", async () => {
      // This phone's tick answers late, at grocery version 2. Meanwhile a read brought version 3,
      // where the other phone had unticked it, so the tick must stay off.
      const { store, GET, POST } = await loaded({ ...plan(4), grocery_version: 1 });
      const answer = later<Answer>();
      POST.mockReturnValueOnce(answer.promise);
      const sending = store.send(ticked(tick));
      GET.mockResolvedValueOnce(ok({ ...plan(4), grocery_version: 3 }));
      await store.load(MONDAY);
      answer.settle(ok({ ...plan(4), grocery_ticks: [tick.tick], grocery_version: 2 }));
      await sending;
      expect(store.week(MONDAY).plan).toMatchObject({ grocery_ticks: [], grocery_version: 3 });
    });

    it("takes another device's ticks and Extras from a read", async () => {
      const { store, GET } = await loaded(withExtras(4, { e1: oil }));
      GET.mockResolvedValueOnce(
        ok({
          ...withExtras(4, { e2: towels }),
          grocery_ticks: ["c:garlic|count:2"],
          grocery_version: 3,
        }),
      );
      await store.load(MONDAY);
      expect(store.week(MONDAY).plan).toMatchObject({
        grocery_ticks: ["c:garlic|count:2"],
        grocery_extras: { e2: towels },
      });
    });

    it("keeps a saved tick when a read served before it answers after it", async () => {
      const { store, GET, POST } = await loaded({ ...plan(4), grocery_version: 1 });
      const read = later<Answer>();
      GET.mockReturnValueOnce(read.promise);
      const reading = store.load(MONDAY);
      POST.mockResolvedValueOnce(
        ok({ ...plan(4), grocery_ticks: ["c:garlic|count:2", tick.tick], grocery_version: 3 }),
      );
      await store.send(ticked(tick));
      read.settle(ok({ ...plan(4), grocery_ticks: ["c:garlic|count:2"], grocery_version: 2 }));
      await reading;
      expect(store.week(MONDAY).plan).toMatchObject({
        grocery_ticks: ["c:garlic|count:2", tick.tick],
        grocery_version: 3,
      });
    });

    it("takes a read's newer days and a send's newer ticks, whichever answers first", async () => {
      const { store, GET, POST } = await loaded(plan(4));
      const read = later<Answer>();
      GET.mockReturnValueOnce(read.promise);
      const reading = store.load(MONDAY);
      POST.mockResolvedValueOnce(
        ok({ ...plan(4), grocery_ticks: [tick.tick], grocery_version: 1 }),
      );
      await store.send(ticked(tick));
      read.settle(ok(plan(5)));
      await reading;
      expect(store.week(MONDAY).plan).toMatchObject({
        version: 5,
        grocery_ticks: [tick.tick],
        grocery_version: 1,
      });
    });

    it("puts an Extra at no version and adopts the plan the API returns", async () => {
      const { store, PUT } = await loaded(plan(4));
      PUT.mockResolvedValueOnce(ok({ ...withExtras(4, { e1: oil }), grocery_version: 1 }));
      await store.send(extra("e1", oil));
      expect(PUT.mock.calls[0]?.[1]).toMatchObject({ params: { path: { extra_id: "e1" } } });
      expect(PUT.mock.calls[0]?.[1].body).toEqual(oil);
      expect(store.week(MONDAY).plan?.grocery_extras).toEqual({ e1: oil });
    });

    it("sends ticks and Extras on the queue client, never the plain one", async () => {
      const plain = fakeApi();
      const queue = fakeApi();
      const store = createWeekStore(plain.api, queue.api, vi.fn());
      plain.GET.mockResolvedValueOnce(ok(plan(4)));
      await store.load(MONDAY);
      for (const fake of [plain, queue]) {
        fake.POST.mockResolvedValue(ok(plan(4)));
        fake.PUT.mockResolvedValue(ok(plan(4)));
        fake.DELETE.mockResolvedValue(ok(plan(4)));
      }
      await store.send(ticked(tick));
      await store.send(extra("e1", oil));
      await store.send(extra("e1", null));
      expect(queue.POST).toHaveBeenCalledTimes(1);
      expect(queue.PUT).toHaveBeenCalledTimes(1);
      expect(queue.DELETE).toHaveBeenCalledTimes(1);
      expect(plain.POST).not.toHaveBeenCalled();
      expect(plain.PUT).not.toHaveBeenCalled();
      expect(plain.DELETE).not.toHaveBeenCalled();
    });

    it("removes an Extra from the held map, keeping the others", async () => {
      const { store, DELETE } = await loaded(withExtras(4, { e1: oil, e2: towels }));
      DELETE.mockResolvedValueOnce(ok({ ...withExtras(4, { e2: towels }), grocery_version: 1 }));
      await store.send(extra("e1", null));
      expect(DELETE.mock.calls[0]?.[1]).toMatchObject({ params: { path: { extra_id: "e1" } } });
      expect(store.week(MONDAY).plan?.grocery_extras).toEqual({ e2: towels });
    });

    it("keeps an Extra when a plan write's answer, read before it, lands after", async () => {
      const { store, PATCH, PUT } = await loaded(plan(4));
      const answer = later<Answer>();
      PATCH.mockReturnValueOnce(answer.promise);
      const writing = store.write(MONDAY, [place]);
      PUT.mockResolvedValueOnce(ok({ ...withExtras(4, { e1: oil }), grocery_version: 1 }));
      await store.send(extra("e1", oil));
      answer.settle(ok(plan(5)));
      await writing;
      expect(store.week(MONDAY).plan).toMatchObject({ version: 5, grocery_extras: { e1: oil } });
    });

    it("gives up on a request that doesn't answer in time, as when offline", async () => {
      const { store, POST, PUT, DELETE } = await loaded(plan(4));
      // The timeout's signal, already fired, so each request fails the way a timed-out one does.
      const timeout = vi
        .spyOn(AbortSignal, "timeout")
        .mockImplementation(() => AbortSignal.abort());
      const hung = async (_path: string, { signal }: { signal?: AbortSignal }) => {
        if (signal?.aborted) throw signal.reason;
        return new Promise<Answer>(() => {});
      };
      POST.mockImplementationOnce(hung);
      PUT.mockImplementationOnce(hung);
      DELETE.mockImplementationOnce(hung);
      expect(await store.send(ticked(tick))).toBeUndefined();
      expect(await store.send(extra("e1", oil))).toBeUndefined();
      expect(await store.send(extra("e1", null))).toBeUndefined();
      expect(timeout.mock.calls).toEqual([[15_000], [15_000], [15_000]]);
    });

    it("gives back a refusal untouched, keeping the plan, and nothing when offline", async () => {
      const { store, PUT, DELETE } = await loaded(plan(4));
      const refusal = refused(404);
      PUT.mockResolvedValueOnce(refusal);
      expect(await store.send(extra("e1", oil))).toBe(refusal);
      expect(store.week(MONDAY).plan).toEqual(plan(4));
      DELETE.mockRejectedValueOnce(new TypeError("offline"));
      expect(await store.send(extra("e1", null))).toBeUndefined();
    });
  });

  describe("on clear, as at sign-out", () => {
    it("forgets every week", async () => {
      const { store } = await loaded(plan(4));
      store.clear();
      expect(store.week(MONDAY).plan).toBeUndefined();
    });

    it("tells its listeners", async () => {
      const { store } = await loaded(plan(4));
      const listener = vi.fn();
      store.subscribe(listener);
      store.clear();
      expect(listener).toHaveBeenCalled();
    });

    it("drops a load in flight, so its answer can't bring the week back", async () => {
      const { GET, api } = fakeApi();
      const store = createWeekStore(api, api, () => {});
      const read = later<Answer>();
      GET.mockReturnValueOnce(read.promise);
      const reading = store.load(MONDAY);
      store.clear();
      read.settle(ok(plan(4)));
      await reading;
      expect(store.week(MONDAY).plan).toBeUndefined();
    });

    it("drops a write in flight the same way", async () => {
      const { store, PATCH } = await loaded(plan(4));
      const answer = later<Answer>();
      PATCH.mockReturnValueOnce(answer.promise);
      const writing = store.write(MONDAY, [place]);
      store.clear();
      answer.settle(ok(plan(5)));
      expect(await writing).toEqual({ kind: "skipped" });
      expect(store.week(MONDAY).plan).toBeUndefined();
    });

    it("can't bring a week back from the pause after a save", async () => {
      vi.useFakeTimers();
      const { store, PATCH } = await loaded(plan(4));
      PATCH.mockResolvedValueOnce(ok(plan(5)));
      await store.write(MONDAY, [place]);
      store.clear();
      vi.runAllTimers();
      expect(store.week(MONDAY)).toEqual({ failed: false, writing: false });
    });

    it("loads afresh afterwards, not joining a dropped load", async () => {
      const { GET, api } = fakeApi();
      const store = createWeekStore(api, api, () => {});
      const read = later<Answer>();
      GET.mockReturnValueOnce(read.promise);
      void store.load(MONDAY);
      store.clear();
      GET.mockResolvedValueOnce(ok(plan(2)));
      await store.load(MONDAY);
      expect(store.week(MONDAY).plan?.version).toBe(2);
    });
  });
});

describe("watched weeks", () => {
  const NEXT = "2026-11-09";
  const versions = (version: number, grocery_version: number) => ({ version, grocery_version });

  it("refetches a held week once its version or grocery version moves, and not before", async () => {
    const { store, GET } = await loaded(plan(4));
    GET.mockClear();
    store.refetchMoved({ [MONDAY]: versions(4, 0) });
    expect(GET).not.toHaveBeenCalled();

    GET.mockResolvedValueOnce(
      ok({ ...plan(4), grocery_ticks: ["c:garlic|count:2"], grocery_version: 1 }),
    );
    store.refetchMoved({ [MONDAY]: versions(4, 1) });
    await vi.waitFor(() => expect(store.week(MONDAY).plan?.grocery_ticks).toHaveLength(1));

    GET.mockResolvedValueOnce(ok({ ...plan(5, { 2: [entry("a")] }), grocery_version: 1 }));
    store.refetchMoved({ [MONDAY]: versions(5, 1) });
    await vi.waitFor(() => expect(store.week(MONDAY).plan?.version).toBe(5));
    expect(GET).toHaveBeenCalledTimes(2);
  });

  it("loads a watched week it doesn't hold yet", async () => {
    const { GET, api } = fakeApi();
    const store = createWeekStore(api, api, () => {});
    GET.mockResolvedValue(ok(plan(0)));
    store.refetchMoved({ [MONDAY]: versions(0, 0), [NEXT]: versions(0, 0) });
    expect(GET).toHaveBeenCalledTimes(2);
  });
});

describe("Week Plans kept on the device", () => {
  function memoryStorage() {
    const items = new Map<string, string>();
    return {
      items,
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, value: string) => void items.set(key, value),
      removeItem: (key: string) => void items.delete(key),
    };
  }

  it("starts a new store, as after a reload, with the plans read and the ticks written", async () => {
    const storage = memoryStorage();
    const fake = fakeApi();
    const store = createWeekStore(fake.api, fake.api, () => {}, storage);
    fake.GET.mockResolvedValueOnce(ok(plan(4, { 0: [entry("a")] })));
    await store.load(MONDAY);
    fake.POST.mockResolvedValueOnce(
      ok({
        ...plan(4, { 0: [entry("a")] }),
        grocery_ticks: ["c:garlic|count:2"],
        grocery_version: 1,
      }),
    );
    await store.send({ monday: MONDAY, tick: { op: "tick", tick: "c:garlic|count:2" } });

    const reloaded = createWeekStore(...both(fakeApi().api), () => {}, storage);
    expect(reloaded.week(MONDAY)).toMatchObject({
      failed: false,
      writing: false,
      plan: { version: 4, grocery_ticks: ["c:garlic|count:2"] },
    });
    expect(reloaded.week(MONDAY).plan?.days[0]).toHaveLength(1);
  });

  it("keeps a viewed week's plan when the reload after a cold start fails", async () => {
    const storage = memoryStorage();
    const first = await (async () => {
      const fake = fakeApi();
      const store = createWeekStore(fake.api, fake.api, () => {}, storage);
      fake.GET.mockResolvedValueOnce(ok(plan(3)));
      await store.load("2026-10-05");
      return store;
    })();
    expect(first.week("2026-10-05").plan).toBeDefined();
    const offline = fakeApi();
    offline.GET.mockRejectedValue(new TypeError("offline"));
    const reloaded = createWeekStore(offline.api, offline.api, () => {}, storage);
    await reloaded.load("2026-10-05");
    expect(reloaded.week("2026-10-05")).toMatchObject({ failed: true, plan: { version: 3 } });
  });

  it("ignores what another format or schema version kept, and unreadable storage", () => {
    const storage = memoryStorage();
    storage.items.set(
      "plateful.weeks",
      JSON.stringify({ format: 0, plans: { [MONDAY]: plan(4) } }),
    );
    expect(
      createWeekStore(...both(fakeApi().api), () => {}, storage).week(MONDAY).plan,
    ).toBeUndefined();
    const otherSchema = { ...plan(4), schema_version: 999 };
    storage.items.set(
      "plateful.weeks",
      JSON.stringify({ format: 1, plans: { [MONDAY]: otherSchema } }),
    );
    expect(
      createWeekStore(...both(fakeApi().api), () => {}, storage).week(MONDAY).plan,
    ).toBeUndefined();
    storage.items.set("plateful.weeks", "{not json");
    expect(
      createWeekStore(...both(fakeApi().api), () => {}, storage).week(MONDAY).plan,
    ).toBeUndefined();
  });

  it("still works in memory when storage throws", async () => {
    const broken = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
      removeItem: () => {
        throw new Error("blocked");
      },
    };
    const fake = fakeApi();
    const store = createWeekStore(fake.api, fake.api, () => {}, broken);
    fake.GET.mockResolvedValueOnce(ok(plan(4)));
    await store.load(MONDAY);
    expect(store.week(MONDAY).plan?.version).toBe(4);
    store.clear();
  });

  it("removes them on clear", async () => {
    const storage = memoryStorage();
    const fake = fakeApi();
    const store = createWeekStore(fake.api, fake.api, () => {}, storage);
    fake.GET.mockResolvedValueOnce(ok(plan(4)));
    await store.load(MONDAY);
    store.clear();
    expect(storage.items.has("plateful.weeks")).toBe(false);
    expect(
      createWeekStore(...both(fakeApi().api), () => {}, storage).week(MONDAY).plan,
    ).toBeUndefined();
  });
});

describe("amountLabel", () => {
  it("shows a scale, or a Batch Size in kitchen fractions", () => {
    expect(amountLabel({ kind: "scale", factor: 1.5 })).toBe("1½×");
    expect(amountLabel({ kind: "batch", quantity: 1.5, unit: "tbsp" })).toBe("1½ tbsp");
    expect(amountLabel({ kind: "batch", quantity: 2, unit: "cup" })).toBe("2 cups");
    expect(amountLabel({ kind: "batch", quantity: 0.3, unit: "kg" })).toBe("0.3 kg");
  });
});

// A synthetic blend by volume whose lines are read as `units`, each 2 of it.
function blend(
  units: (string | null)[],
  default_batch: Recipe["original"]["default_batch"] = null,
) {
  const r = recipe({ status: "ready" });
  const lines = units.map((unit, n) => ({ id: `i${n + 1}`, text: `2 ${unit}`, component: null }));
  r.original = {
    ...r.original,
    ingredients: lines,
    amounts: "ratio",
    ratio_basis: "volume",
    default_batch,
  };
  r.facts.ingredients = Object.fromEntries(
    lines.map(({ id }, n) => [
      id,
      {
        parse: parse(`spice ${n}`, true, units[n]),
        match: null,
        conversion: null,
        substitutions: null,
      },
    ]),
  );
  return r;
}

describe("placing", () => {
  it("places an ordinary recipe as the API starts it", () => {
    expect(placing(recipe())).toEqual({});
  });

  it("asks for a Batch Size of a blend with one and no default", () => {
    expect(placing(blend(["parts", "part"]))).toEqual({ ask: "volume" });
  });

  it("places a blend with a default Batch Size at it", () => {
    expect(placing(blend(["tbsp", "tsp"], { quantity: 7, unit: "tsp" }))).toEqual({
      amount: { kind: "batch", quantity: 7, unit: "tsp" },
    });
  });

  it("places a mixed blend at 1×, even with a default", () => {
    expect(placing(blend(["tbsp", "parts"], { quantity: 7, unit: "tsp" }))).toEqual({
      amount: { kind: "scale", factor: 1 },
    });
  });

  it("goes by Our Version's lines", () => {
    const mixed = blend(["tbsp", "parts"]);
    mixed.our_version = {
      ingredients: { edit: {}, remove: ["i1"], add: [] },
      steps: { edit: {}, remove: [], add: [] },
      facts: { ingredients: {}, steps: {}, difficulty: null },
      note: null,
      edited_at: "2026-11-02T00:00:00Z",
    };
    expect(placing(mixed)).toEqual({ ask: "volume" });
  });
});
