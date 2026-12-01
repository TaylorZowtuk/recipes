import type { GroceryExtra, GroceryTick, WeekPlan } from "./api/client";
import { withChange } from "./weekPlan";
import { type Answer, refusalMessage, replayOutcome } from "./writeOutcome";

// A Grocery Item's tick or untick, or an Extra put (`extra`) or removed (`extra` null), on one
// week, waiting for the API to take it. Every other edit is versioned, so it's never queued.
export type QueuedChange = { monday: string } & (
  | { tick: GroceryTick }
  | { extraId: string; extra: GroceryExtra | null }
);

// A Queued Change as kept on the device: the plain request the API is sent, so a queue built
// before a schema change still reads and replays against the new API.
export type StoredChange = { method: string; path: string; body?: unknown };

const weekPath = (monday: string) => `/api/weeks/${monday}`;
const PATH = /^\/api\/weeks\/(\d{4}-\d{2}-\d{2})\/(?:ticks|extras\/([^/]+))$/;

export function toStored(change: QueuedChange): StoredChange {
  if ("tick" in change)
    return { method: "POST", path: `${weekPath(change.monday)}/ticks`, body: change.tick };
  const path = `${weekPath(change.monday)}/extras/${encodeURIComponent(change.extraId)}`;
  return change.extra ? { method: "PUT", path, body: change.extra } : { method: "DELETE", path };
}

// The Queued Change a stored request is, or undefined for one this build doesn't know.
export function fromStored({ method, path, body }: StoredChange): QueuedChange | undefined {
  const [, monday, id] = PATH.exec(path) ?? [];
  if (!monday) return undefined;
  if (id === undefined)
    return method === "POST" ? { monday, tick: body as GroceryTick } : undefined;
  const extraId = decodeURIComponent(id);
  if (method === "PUT") return { monday, extraId, extra: body as GroceryExtra };
  return method === "DELETE" ? { monday, extraId, extra: null } : undefined;
}

// The server's plan with its week's Queued Changes drawn on top, in order.
export const withQueued = (plan: WeekPlan, changes: QueuedChange[]) =>
  changes.reduce(
    (on, change) => (change.monday === plan.week_start ? withChange(on, change) : on),
    plan,
  );

export const changeCount = (count: number) => (count === 1 ? "1 change" : `${count} changes`);
// What's said of changes the API refused for good: the API's reason for one that has it.
export const droppedNotice = (count: number, reason?: string) =>
  count === 1 && reason
    ? reason
    : `${count} offline ${count === 1 ? "change" : "changes"} couldn’t be saved.`;

// `signIn`: the API refused the first change for want of an editor, so replay waits for sign-in.
// `dropped`: the changes the API refused for good in the last replay that refused any, until the
// editor is told: how many, and `reason` the API's reason when that's one change and it gave one.
// A new object each time, so a later replay's drops are told afresh, not added to the last.
export type QueueSnapshot = {
  changes: QueuedChange[];
  signIn: boolean;
  dropped: { count: number; reason?: string } | null;
};

export type QueueStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

// Kept apart from the Cache API, which a schema change wipes.
const KEY = "plateful.queue";
const FORMAT = 1;

function readQueue(storage: QueueStorage | undefined): QueuedChange[] {
  try {
    const value = JSON.parse(storage?.getItem(KEY) ?? "null");
    if (value?.format !== FORMAT) return [];
    return (value.changes as StoredChange[]).flatMap((stored) => fromStored(stored) ?? []);
  } catch {
    return [];
  }
}

function writeQueue(storage: QueueStorage | undefined, changes: QueuedChange[]) {
  try {
    if (changes.length === 0) storage?.removeItem(KEY);
    else storage?.setItem(KEY, JSON.stringify({ format: FORMAT, changes: changes.map(toStored) }));
  } catch {
    // Storage is a convenience: without it the queue lasts as long as the page.
  }
}

// The editor's ticks and Extras, kept in `storage` until the API takes them, and shown as applied
// meanwhile. `flush` replays them in order, one at a time, through `send`, and stops at the first
// that may go through later, keeping it and the rest. A refusal for want of an editor holds the
// queue until `signedIn`; any other permanent refusal drops that change and counts it. Only
// `clear`, at sign-out, empties it otherwise. Each change is idempotent, so sending one again
// after an unknown outcome is safe. `onSaved` hears the plan each saved change was answered with.
export function createGroceryQueue({
  send,
  storage,
  onSaved = () => {},
}: {
  send: (change: QueuedChange) => Promise<Answer<WeekPlan> | undefined>;
  storage?: QueueStorage;
  onSaved?: (change: QueuedChange, plan: WeekPlan) => void;
}) {
  let snapshot: QueueSnapshot = { changes: readQueue(storage), signIn: false, dropped: null };
  let flushing: Promise<void> | undefined;
  const listeners = new Set<() => void>();

  const update = (change: Partial<QueueSnapshot>) => {
    const before = snapshot.changes;
    snapshot = { ...snapshot, ...change };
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
      if (outcome === "retry") return;
      if (outcome === "sign-in") return update({ signIn: true });
      if (outcome === "saved" && answer?.data) onSaved(next, answer.data);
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

export type GroceryQueue = ReturnType<typeof createGroceryQueue>;
