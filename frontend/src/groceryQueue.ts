import type { GroceryExtra, GroceryTick, WeekPlan } from "./api/client";
import { withChange } from "./weekPlan";
import { type Answer, refusalMessage, replayOutcome } from "./writeOutcome";

// A Grocery Item's tick or untick, or an Extra put (`extra`) or removed (`extra` null), on one
// week, waiting for the API to take it. Every other edit is versioned, so it's never queued. It's
// kept on the device as it is: plain data, which a queue built before a schema change still reads.
export type QueuedChange = { monday: string } & (
  | { tick: GroceryTick }
  | { extraId: string; extra: GroceryExtra | null }
);

// The server's plan with its week's Queued Changes drawn on top, in order.
export const withQueued = (plan: WeekPlan, changes: QueuedChange[]) =>
  changes.reduce(
    (on, change) => (change.monday === plan.week_start ? withChange(on, change) : on),
    plan,
  );

export const changeCount = (count: number) => (count === 1 ? "1 change" : `${count} changes`);
// What's said of changes the API refused for good, with the API's reason for one that has it.
export const droppedNotice = (count: number, reason?: string) => {
  const notice = `${count} offline ${count === 1 ? "change" : "changes"} couldn’t be saved`;
  if (count !== 1 || !reason) return `${notice}.`;
  return `${notice}: ${reason}${/[.!?]$/.test(reason) ? "" : "."}`;
};

// `signIn`: the API refused the first change for want of an editor, so replay waits for sign-in.
// `stalled`: the last replay stopped at a change that may go through later, until none is left.
// `dropped`: the changes the API refused for good in the last replay that refused any, until the
// editor is told: how many, and `reason` the API's reason when that's one change and it gave one.
// A new object each time, so a later replay's drops are told afresh, not added to the last.
export type QueueSnapshot = {
  changes: QueuedChange[];
  signIn: boolean;
  stalled: boolean;
  dropped: { count: number; reason?: string } | null;
};

export type QueueStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

// Kept apart from the Cache API, which a schema change wipes.
const KEY = "plateful.queue";
const FORMAT = 1;

// A kept entry in the Queued Change's shape. Anything else, such as an entry an earlier build of
// this format kept as a request, is left out rather than sent.
const isQueuedChange = (entry: unknown): entry is QueuedChange => {
  const change = entry as Record<string, unknown> | null;
  if (typeof change?.monday !== "string") return false;
  if ("tick" in change) return typeof (change.tick as GroceryTick | null)?.tick === "string";
  return typeof change.extraId === "string" && "extra" in change;
};

function readQueue(storage: QueueStorage | undefined): QueuedChange[] {
  try {
    const value = JSON.parse(storage?.getItem(KEY) ?? "null");
    if (value?.format !== FORMAT || !Array.isArray(value.changes)) return [];
    return value.changes.filter(isQueuedChange);
  } catch {
    return [];
  }
}

function writeQueue(storage: QueueStorage | undefined, changes: QueuedChange[]) {
  try {
    if (changes.length === 0) storage?.removeItem(KEY);
    else storage?.setItem(KEY, JSON.stringify({ format: FORMAT, changes }));
  } catch {
    // Storage is a convenience: without it the queue lasts as long as the page.
  }
}

// The editor's ticks and Extras, kept in `storage` until the API takes them, and shown as applied
// meanwhile. `flush` replays them in order, one at a time, through `send`, and stops at the first
// that may go through later, keeping it and the rest. A refusal for want of an editor holds the
// queue until `signedIn`; any other permanent refusal drops that change and counts it. Only
// `clear`, at sign-out, empties it otherwise. Each change is idempotent, so sending one again
// after an unknown outcome is safe.
export function createGroceryQueue({
  send,
  storage,
}: {
  send: (change: QueuedChange) => Promise<Answer<WeekPlan> | undefined>;
  storage?: QueueStorage;
}) {
  let snapshot: QueueSnapshot = {
    changes: readQueue(storage),
    signIn: false,
    stalled: false,
    dropped: null,
  };
  let flushing: Promise<void> | undefined;
  const listeners = new Set<() => void>();

  const update = (change: Partial<QueueSnapshot>) => {
    const before = snapshot.changes;
    snapshot = { ...snapshot, ...change };
    if (snapshot.changes.length === 0) snapshot.stalled = false;
    if (snapshot.changes !== before) writeQueue(storage, snapshot.changes);
    for (const listener of listeners) listener();
  };

  async function replay() {
    let dropped = 0;
    for (let next = snapshot.changes[0]; next && !snapshot.signIn; next = snapshot.changes[0]) {
      const answer = await send(next);
      // Cleared meanwhile, at sign-out: nothing of it is left to replay.
      if (snapshot.changes[0] !== next) return;
      const outcome = replayOutcome(answer);
      if (outcome === "retry") return update({ stalled: true });
      if (outcome === "sign-in") return update({ signIn: true });
      const rest = snapshot.changes.slice(1);
      if (outcome === "saved") update({ changes: rest });
      else {
        dropped++;
        const reason = dropped === 1 ? refusalMessage(answer?.error) : undefined;
        update({ changes: rest, dropped: { count: dropped, reason } });
      }
    }
  }

  const flush = () => {
    flushing ??= replay().finally(() => {
      flushing = undefined;
    });
    return flushing;
  };

  return {
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    add(change: QueuedChange) {
      update({ changes: [...snapshot.changes, change] });
      void flush();
    },
    flush,
    signedIn() {
      if (snapshot.signIn) update({ signIn: false });
      return flush();
    },
    dismissDropped: () => update({ dropped: null }),
    clear: () => update({ changes: [], signIn: false, dropped: null }),
  };
}
