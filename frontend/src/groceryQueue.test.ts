import { describe, expect, it, vi } from "vitest";
import type { WeekPlan } from "./api/client";
import {
  changeCount,
  createGroceryQueue,
  droppedNotice,
  type QueuedChange,
  withQueued,
} from "./groceryQueue";
import type { Answer } from "./writeOutcome";

const MONDAY = "2026-11-02";
const towels = { text: "paper towels", canonical_id: null, store_category_id: "household" };

const tick: QueuedChange = { monday: MONDAY, tick: { op: "tick", tick: "c:onion|count:3" } };
const untick: QueuedChange = { monday: MONDAY, tick: { op: "untick", tick: "c:onion|count:3" } };
const put: QueuedChange = { monday: MONDAY, extraId: "e1", extra: towels };
const remove: QueuedChange = { monday: MONDAY, extraId: "e1", extra: null };

const plan = (fields: Partial<WeekPlan> = {}): WeekPlan => ({
  schema_version: 1,
  week_start: MONDAY,
  days: [[], [], [], [], [], [], []],
  grocery_ticks: [],
  grocery_extras: {},
  grocery_version: 0,
  version: 1,
  ...fields,
});

const answer = (status: number, error?: unknown): Answer<WeekPlan> => ({
  data: status < 300 ? plan() : undefined,
  error,
  response: new Response(null, { status }),
});
const ok = answer(200);
const apiRefusal = (status: number) => answer(status, { detail: "No" });

function memoryStorage() {
  const items = new Map<string, string>();
  return {
    items,
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  };
}

// A queue over a fake transport, which answers each change with the next of `answers`, and
// `undefined` (the network failed) once they run out.
function queueOf(answers: (Answer<WeekPlan> | undefined)[] = [], storage = memoryStorage()) {
  const sent: QueuedChange[] = [];
  const send = vi.fn(async (change: QueuedChange) => {
    sent.push(change);
    return answers.shift();
  });
  return { queue: createGroceryQueue({ send, storage }), sent, send, storage };
}

describe("withQueued", () => {
  it("draws the week's Queued Changes in order on top of the server's plan", () => {
    const server = plan({ grocery_ticks: ["o:salt|"] });
    const other = { ...tick, monday: "2026-11-09", tick: { op: "tick", tick: "x" } } as const;
    expect(withQueued(server, [tick, put, other])).toEqual(
      plan({ grocery_ticks: ["o:salt|", "c:onion|count:3"], grocery_extras: { e1: towels } }),
    );
    expect(withQueued(server, [tick, untick, put, remove])).toEqual(server);
  });

  it("gives back the same plan when nothing is queued for its week", () => {
    const server = plan();
    expect(withQueued(server, [])).toBe(server);
  });
});

describe("the notices", () => {
  it("count changes, one or several", () => {
    expect(changeCount(1)).toBe("1 change");
    expect(changeCount(3)).toBe("3 changes");
    expect(droppedNotice(1)).toBe("1 offline change couldn’t be saved.");
    expect(droppedNotice(2)).toBe("2 offline changes couldn’t be saved.");
  });

  it("give the API's reason for one change dropped, and the count for several", () => {
    const full = "A week's Grocery List holds at most 200 Extras: remove one first";
    expect(droppedNotice(1, full)).toBe(
      "1 offline change couldn’t be saved: A week's Grocery List holds at most 200 Extras: remove one first.",
    );
    expect(droppedNotice(1, "Gone.")).toBe("1 offline change couldn’t be saved: Gone.");
    expect(droppedNotice(2, full)).toBe("2 offline changes couldn’t be saved.");
  });
});

describe("the queue", () => {
  it("shows a change as soon as it's added, and sends it at once", async () => {
    const { queue, sent } = queueOf([ok]);
    queue.add(tick);
    expect(queue.getSnapshot().changes).toEqual([tick]);
    await queue.flush();
    expect(sent).toEqual([tick]);
    expect(queue.getSnapshot().changes).toEqual([]);
  });

  it("replays in order, one at a time: a tick before the untick of the same item", async () => {
    const { queue, sent, send } = queueOf([undefined]);
    queue.add(tick);
    await queue.flush();
    queue.add(untick);
    queue.add(put);
    await queue.flush();
    expect(sent).toEqual([tick, tick]);
    let inFlight = 0;
    let most = 0;
    send.mockImplementation(async (change) => {
      sent.push(change);
      most = Math.max(most, ++inFlight);
      await Promise.resolve();
      inFlight--;
      return ok;
    });
    await Promise.all([queue.flush(), queue.flush()]);
    expect(sent).toEqual([tick, tick, tick, untick, put]);
    expect(most).toBe(1);
    expect(queue.getSnapshot().changes).toEqual([]);
  });

  it.each([
    ["the network fails", undefined],
    ["the API errs", answer(500, { detail: "Internal" })],
    ["it's throttled", answer(429)],
    ["the WAF blocks it", answer(403)],
  ])("keeps every change and stops when %s, to retry later", async (_, refusal) => {
    const { queue, sent } = queueOf([refusal]);
    queue.add(tick);
    await queue.flush();
    queue.add(put);
    await queue.flush();
    expect(sent).toEqual([tick, tick]);
    expect(queue.getSnapshot()).toMatchObject({
      changes: [tick, put],
      signIn: false,
      dropped: null,
    });
  });

  it("says it's stalled once a replay couldn't get through, until nothing is left", async () => {
    const { queue } = queueOf([undefined, ok]);
    queue.add(tick);
    expect(queue.getSnapshot().stalled).toBe(false);
    await queue.flush();
    expect(queue.getSnapshot().stalled).toBe(true);
    await queue.flush();
    expect(queue.getSnapshot()).toMatchObject({ changes: [], stalled: false });
  });

  it("asks to sign in on the API's 403, holds the changes until then, and replays after", async () => {
    const { queue, sent } = queueOf([apiRefusal(403)]);
    queue.add(tick);
    await queue.flush();
    expect(queue.getSnapshot()).toMatchObject({ changes: [tick], signIn: true });
    queue.add(put);
    await queue.flush();
    expect(sent).toEqual([tick]);

    sent.length = 0;
    await queue.signedIn();
    // The transport has no answers left, so the network fails: still queued, no longer asking.
    expect(sent).toEqual([tick]);
    expect(queue.getSnapshot()).toMatchObject({ changes: [tick, put], signIn: false });
  });

  it("replays everything once signed in", async () => {
    const { queue, sent } = queueOf([apiRefusal(403), ok, ok]);
    queue.add(tick);
    queue.add(put);
    await queue.flush();
    await queue.signedIn();
    expect(sent).toEqual([tick, tick, put]);
    expect(queue.getSnapshot()).toMatchObject({ changes: [], signIn: false });
  });

  it.each([404, 422, 400])(
    "drops a change the API refuses for good (%i), counts it, and goes on",
    async (status) => {
      const { queue, sent } = queueOf([apiRefusal(status), ok, apiRefusal(status)]);
      queue.add(put);
      queue.add(tick);
      queue.add(remove);
      await queue.flush();
      expect(sent).toEqual([put, tick, remove]);
      expect(queue.getSnapshot()).toMatchObject({ changes: [], dropped: { count: 2 } });
      queue.dismissDropped();
      expect(queue.getSnapshot().dropped).toBeNull();
    },
  );

  it("tells each replay's drops apart, each with its own count and the API's reason for one", async () => {
    const full = "A week's Grocery List holds at most 200 Extras: remove one first";
    const { queue } = queueOf([
      answer(422, { detail: full }),
      answer(422, { detail: "Gone" }),
      answer(404, { detail: "No" }),
      answer(422, { detail: "Gone" }),
    ]);
    queue.add(put);
    await queue.flush();
    const first = queue.getSnapshot().dropped;
    expect(first).toEqual({ count: 1, reason: full });
    // A second batch while the first is still being told: its own count and reason.
    queue.add(remove);
    await queue.flush();
    expect(queue.getSnapshot().dropped).toEqual({ count: 1, reason: "Gone" });
    expect(queue.getSnapshot().dropped).not.toBe(first);
    queue.add(put);
    queue.add(remove);
    await queue.flush();
    expect(queue.getSnapshot().dropped).toEqual({ count: 2, reason: undefined });
    queue.dismissDropped();
    expect(queue.getSnapshot().dropped).toBeNull();
    const bare = queueOf([answer(400)]).queue;
    bare.add(put);
    await bare.flush();
    expect(bare.getSnapshot().dropped).toEqual({ count: 1, reason: undefined });
  });

  it("tells its listeners", async () => {
    const { queue } = queueOf([ok]);
    const listener = vi.fn();
    const leave = queue.subscribe(listener);
    queue.add(tick);
    expect(listener).toHaveBeenCalled();
    await queue.flush();
    leave();
    listener.mockClear();
    queue.add(put);
    expect(listener).not.toHaveBeenCalled();
  });

  it("is cleared, as at sign-out, with nothing left to send and no longer asking", async () => {
    let settle: (answer: Answer<WeekPlan>) => void = () => {};
    const send = vi.fn(() => new Promise<Answer<WeekPlan>>((resolve) => (settle = resolve)));
    const storage = memoryStorage();
    const queue = createGroceryQueue({ send, storage });
    queue.add(tick);
    queue.add(put);
    const flushing = queue.flush();
    queue.clear();
    settle(ok);
    await flushing;
    expect(send).toHaveBeenCalledTimes(1);
    expect(queue.getSnapshot()).toEqual({
      changes: [],
      signIn: false,
      stalled: false,
      dropped: null,
    });
    expect(storage.items.has("plateful.queue")).toBe(false);
  });
});

describe("the queue kept on the device", () => {
  it("survives a reload as the Queued Changes themselves", async () => {
    const { queue, storage } = queueOf();
    queue.add(tick);
    queue.add(put);
    await queue.flush();
    const kept = JSON.parse(storage.items.get("plateful.queue") ?? "null");
    expect(kept).toEqual({ format: 1, changes: [tick, put] });
    const reloaded = queueOf([], storage).queue;
    expect(reloaded.getSnapshot().changes).toEqual([tick, put]);
  });

  it("ignores another format and an unreadable store", () => {
    const storage = memoryStorage();
    storage.items.set("plateful.queue", JSON.stringify({ format: 2, changes: [tick] }));
    expect(queueOf([], storage).queue.getSnapshot().changes).toEqual([]);
    storage.items.set("plateful.queue", "{not json");
    expect(queueOf([], storage).queue.getSnapshot().changes).toEqual([]);
  });

  it("ignores kept changes it can't read, keeping the ones it can", () => {
    const storage = memoryStorage();
    const request = { method: "DELETE", path: `/api/weeks/${MONDAY}/extras/e1`, body: null };
    const kept = [request, null, { monday: MONDAY }, { tick: tick.tick }, tick, remove];
    storage.items.set("plateful.queue", JSON.stringify({ format: 1, changes: kept }));
    expect(queueOf([], storage).queue.getSnapshot().changes).toEqual([tick, remove]);
  });

  it("takes a store with no changes as an empty queue", () => {
    const storage = memoryStorage();
    storage.items.set("plateful.queue", JSON.stringify({ format: 1 }));
    const { queue } = queueOf([], storage);
    expect(queue.getSnapshot().changes).toEqual([]);
    queue.add(tick);
    expect(queue.getSnapshot().changes).toEqual([tick]);
  });

  it("still works in memory when storage throws", async () => {
    const blocked = () => {
      throw new Error("blocked");
    };
    const queue = createGroceryQueue({
      send: async () => ok,
      storage: { getItem: blocked, setItem: blocked, removeItem: blocked },
    });
    queue.add(tick);
    expect(queue.getSnapshot().changes).toEqual([tick]);
    await queue.flush();
    queue.clear();
  });
});
