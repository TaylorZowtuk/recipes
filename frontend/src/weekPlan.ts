import type {
  createApi,
  Factor,
  GroceryExtra,
  GroceryTick,
  WeekOperation,
  WeekPlan,
  WeekVersions,
} from "./api/client";
import { SCHEMA_VERSION } from "./schemaVersion";
import type { ToastMessage } from "./Toast";
import { DAY_NAMES } from "./weekDates";
import {
  type Answer,
  apiError,
  refusalMessage,
  type WriteRefusal,
  writeRefusal,
} from "./writeOutcome";

export const SCALES: Factor[] = [0.5, 1, 1.5, 2, 3];
const SCALE_LABELS: Record<Factor, string> = { 0.5: "½×", 1: "1×", 1.5: "1½×", 2: "2×", 3: "3×" };

export const scaleLabel = (factor: Factor) => SCALE_LABELS[factor];

export const CHANGED_ELSEWHERE =
  "This Week Plan changed on another device. Showing the newer version.";
export const CHANGED_NOT_REFRESHED =
  "This Week Plan changed on another device, but couldn’t refresh. Reload to see the newer version.";
export const RECIPE_GONE = "That recipe is no longer here, so nothing changed.";
export const RECIPE_GONE_NOT_REFRESHED = `${RECIPE_GONE} Reload to see the latest Week Plan.`;
const NOT_AN_EDITOR = "Only the household’s editors can change the Week Plan. Sign in again.";
const UNREACHABLE = "Couldn’t reach Plateful. Try again.";
export const STILL_SAVING = "Still saving. Tap again in a moment.";

// How long a week stays busy after a save. The save moves what's on screen, so the second tap of a
// double-tap would otherwise land on the next entry, or take back what the first placed.
const SETTLE_MS = 300;

// The days a recipe is planned for, as a card shows them: "✓ Wed, Fri".
export function plannedLabel(plan: WeekPlan | undefined, recipeId: string): string | undefined {
  const days = DAY_NAMES.filter((_, day) => onDay(plan, day, recipeId));
  return days.length > 0 ? `✓ ${days.join(", ")}` : undefined;
}

export const onDay = (plan: WeekPlan | undefined, day: number, recipeId: string) =>
  !!plan?.days[day]?.some((entry) => entry.recipe_id === recipeId);

// What choosing a day in the day sheet does: places the recipe, or takes it off that day.
export function dayOperations(plan: WeekPlan, day: number, recipeId: string): WeekOperation[] {
  if (!onDay(plan, day, recipeId)) return [{ op: "place", day, recipe_id: recipeId }];
  return (plan.days[day] ?? [])
    .filter((entry) => entry.recipe_id === recipeId)
    .map((entry) => ({ op: "remove", entry_id: entry.entry_id }));
}

// A day row's accessible name: what a tap does to the recipe on that day.
export function dayRowName(
  title: string,
  day: string,
  { on, past }: { on: boolean; past: boolean },
): string {
  if (on) return `Remove ${title} from ${day}`;
  return past ? `Log ${title} on ${day}` : `Add ${title} to ${day}`;
}

// `skipped`: the week has no plan, or the session ended before the answer came. `busy`: nothing was
// sent, as another write holds the week. `gone`: a recipe or entry the write named no longer
// exists. `invalid`: the API refused it with a 422 whose `message` says why, such as a full list of
// Extras. `refreshed` says whether the week reloaded after a conflict or `gone`, so the notice
// never claims what isn't on screen.
export type WeekWrite =
  | { kind: "saved" | "skipped" | "busy" }
  | { kind: "conflict" | "gone"; refreshed: boolean }
  | { kind: "not-an-editor" | "failed" }
  | { kind: "invalid"; message: string };

export function writeNotice(outcome: WeekWrite): string | undefined {
  switch (outcome.kind) {
    case "conflict":
      return outcome.refreshed ? CHANGED_ELSEWHERE : CHANGED_NOT_REFRESHED;
    case "gone":
      return outcome.refreshed ? RECIPE_GONE : RECIPE_GONE_NOT_REFRESHED;
    case "not-an-editor":
      return NOT_AN_EDITOR;
    case "failed":
      return UNREACHABLE;
    case "busy":
      return STILL_SAVING;
    case "invalid":
      return outcome.message;
    default:
      return undefined;
  }
}

export function writeToast(outcome: WeekWrite): ToastMessage | null {
  const text = writeNotice(outcome);
  return text ? { text, brief: outcome.kind === "busy" } : null;
}

// Runs a write, showing what became of it, and returns that. The last notice goes as the tap lands,
// not when the write answers, so a write that succeeds leaves alone the notice of a tap refused
// meanwhile.
export async function noticedWrite(
  write: () => Promise<WeekWrite>,
  show: (toast: ToastMessage | null) => void,
): Promise<WeekWrite> {
  show(null);
  const outcome = await write();
  const toast = writeToast(outcome);
  if (toast) show(toast);
  return outcome;
}

// A stale version is a 409, so a 404 from the API means the write named something that doesn't
// exist at the current version: for a placement the recipe, otherwise an entry another device took.
function weekRefusal(
  answer: Answer<WeekPlan>,
  operations: WeekOperation[],
): { kind: "gone" } | WriteRefusal {
  if (answer.response.status !== 404 || !apiError(answer.error)) return writeRefusal(answer);
  return operations.some(({ op }) => op === "place") ? { kind: "gone" } : { kind: "conflict" };
}

const newer = (held: WeekPlan | undefined, plan: WeekPlan) =>
  held && held.version > plan.version ? held : plan;

// Ticks and Extras don't move the version, so a write's answer can carry ticks and Extras older
// than those held: only a full read replaces them. A plan write keeps the held ones; a tick or an
// Extra write applies just its own change.
const keepGrocery = (held: WeekPlan | undefined, plan: WeekPlan) =>
  held ? { ...plan, grocery_ticks: held.grocery_ticks, grocery_extras: held.grocery_extras } : plan;
function applyTick(held: WeekPlan | undefined, answer: WeekPlan, change: GroceryTick) {
  return held ? withTick(keepGrocery(held, newer(held, answer)), change) : answer;
}
// `extra` null removes it.
function applyExtra(
  held: WeekPlan | undefined,
  answer: WeekPlan,
  id: string,
  extra: GroceryExtra | null,
) {
  return held ? withExtra(keepGrocery(held, newer(held, answer)), id, extra) : answer;
}
// One tick or Extra change on a plan, as the API makes it.
export function withTick(plan: WeekPlan, change: GroceryTick): WeekPlan {
  const ticks = plan.grocery_ticks.filter((t) => t !== change.tick);
  return { ...plan, grocery_ticks: change.op === "tick" ? [...ticks, change.tick] : ticks };
}
export function withExtra(plan: WeekPlan, id: string, extra: GroceryExtra | null): WeekPlan {
  const { [id]: _, ...others } = plan.grocery_extras;
  return { ...plan, grocery_extras: extra ? { ...others, [id]: extra } : others };
}

// A week as this device knows it. `writing` also covers the reload after a conflict and the pause
// after a save.
export type WeekState = { plan?: WeekPlan; failed: boolean; writing: boolean };

const UNKNOWN: WeekState = { failed: false, writing: false };

export type WeekStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

// The plans as last read or written, by Monday, so an offline cold start still shows them. Kept
// apart from the Cache API, which a schema change wipes; a plan of another schema is dropped instead.
const KEY = "plateful.weeks";
const FORMAT = 1;

function readPlans(storage: WeekStorage | undefined): Map<string, WeekState> {
  const weeks = new Map<string, WeekState>();
  try {
    const value = JSON.parse(storage?.getItem(KEY) ?? "null");
    if (value?.format !== FORMAT) return weeks;
    for (const [monday, plan] of Object.entries<WeekPlan>(value.plans))
      if (plan.schema_version === SCHEMA_VERSION) weeks.set(monday, { ...UNKNOWN, plan });
  } catch {
    // Unreadable or blocked storage: nothing kept.
  }
  return weeks;
}

function writePlans(storage: WeekStorage | undefined, weeks: Map<string, WeekState>) {
  const plans = Object.fromEntries(
    [...weeks].flatMap(([monday, { plan }]) => (plan ? [[monday, plan]] : [])),
  );
  try {
    storage?.setItem(KEY, JSON.stringify({ format: FORMAT, plans }));
  } catch {
    // Storage is a convenience: without it the weeks last as long as the page.
  }
}

// The weeks this device knows, shared so a card, the day sheet and the Week tab agree, and kept in
// `storage` so they outlast a reload. `plan` is always the server's copy as last read or written.
// One write at a time per week, at the version last read, so a rapid second tap can't go out stale.
// `clear` ends the session's weeks, the kept ones included: nothing in flight can bring them back.
// `onGone` hears of a write refused for naming what no longer exists.
export function createWeekStore(
  api: ReturnType<typeof createApi>,
  onGone: () => void,
  storage?: WeekStorage,
) {
  const weeks = readPlans(storage);
  const reads = new Map<string, Promise<boolean>>();
  const listeners = new Set<() => void>();
  let session = 0;

  const week = (monday: string) => weeks.get(monday) ?? UNKNOWN;
  const update = (monday: string, change: Partial<WeekState>) => {
    const held = week(monday);
    weeks.set(monday, { ...held, ...change });
    if (week(monday).plan !== held.plan) writePlans(storage, weeks);
    for (const listener of listeners) listener();
  };

  // Says whether the plan arrived. A read and a write can answer in either order, so an older
  // version never replaces a newer one.
  async function read(monday: string): Promise<boolean> {
    const began = session;
    let plan: WeekPlan | undefined;
    try {
      ({ data: plan } = await api.GET("/api/weeks/{monday}", { params: { path: { monday } } }));
    } catch {
      // Offline: reported below, like a refusal.
    }
    if (began !== session) return false;
    if (!plan) update(monday, { failed: true });
    else update(monday, { failed: false, plan: newer(week(monday).plan, plan) });
    return !!plan;
  }

  async function load(monday: string): Promise<void> {
    const joined = reads.get(monday);
    if (joined) return void (await joined);
    if (week(monday).failed) update(monday, { failed: false });
    const current = read(monday);
    reads.set(monday, current);
    await current;
    if (reads.get(monday) === current) reads.delete(monday);
  }

  async function write(monday: string, operations: WeekOperation[]): Promise<WeekWrite> {
    const { plan, writing } = week(monday);
    if (!plan) return { kind: "skipped" };
    if (writing) return { kind: "busy" };
    const began = session;
    update(monday, { writing: true });
    let answer: Answer<WeekPlan> | undefined;
    try {
      answer = await api.PATCH("/api/weeks/{monday}", {
        params: { path: { monday } },
        body: { version: plan.version, operations },
      });
    } catch {
      // Offline: reported below as a failed write.
    }
    if (began !== session) return { kind: "skipped" };
    if (answer?.response.status === 200 && answer.data) {
      const held = week(monday).plan;
      update(monday, { plan: keepGrocery(held, newer(held, answer.data)) });
      setTimeout(() => {
        if (began === session) update(monday, { writing: false });
      }, SETTLE_MS);
      return { kind: "saved" };
    }
    const refusal = answer ? weekRefusal(answer, operations) : ({ kind: "failed" } as const);
    if (refusal.kind === "gone") onGone();
    const outcome: WeekWrite =
      refusal.kind === "conflict" || refusal.kind === "gone"
        ? { kind: refusal.kind, refreshed: await read(monday) }
        : { kind: refusal.kind };
    if (began !== session) return { kind: "skipped" };
    update(monday, { writing: false });
    return outcome;
  }

  // Sends a tick or an Extra write, `send`, and applies it to the held plan with `apply`. These are
  // atomic and at no version, so they neither wait for nor hold up a plan write. A 404 means the
  // week has no plan there, so like a conflict it's read again.
  async function groceryWrite(
    monday: string,
    send: () => Promise<Answer<WeekPlan>>,
    apply: (held: WeekPlan | undefined, answer: WeekPlan) => WeekPlan,
  ): Promise<WeekWrite> {
    const began = session;
    let answer: Answer<WeekPlan> | undefined;
    try {
      answer = await send();
    } catch {
      // Offline: reported below as a failed write.
    }
    if (began !== session) return { kind: "skipped" };
    if (answer?.response.status === 200 && answer.data) {
      update(monday, { plan: apply(week(monday).plan, answer.data) });
      return { kind: "saved" };
    }
    const message = answer?.response.status === 422 && refusalMessage(answer.error);
    if (message) return { kind: "invalid", message };
    const refusal: WriteRefusal = !answer
      ? { kind: "failed" }
      : answer.response.status === 404 && apiError(answer.error)
        ? { kind: "conflict" }
        : writeRefusal(answer);
    if (refusal.kind !== "conflict") return { kind: refusal.kind };
    const refreshed = await read(monday);
    return began === session ? { kind: "conflict", refreshed } : { kind: "skipped" };
  }

  // Adds or removes one Grocery Item's tick.
  const tick = (monday: string, change: GroceryTick) =>
    groceryWrite(
      monday,
      () => api.POST("/api/weeks/{monday}/ticks", { params: { path: { monday } }, body: change }),
      (held, answer) => applyTick(held, answer, change),
    );

  // Adds an Extra, or replaces the one with its id.
  const putExtra = (monday: string, id: string, extra: GroceryExtra) =>
    groceryWrite(
      monday,
      () =>
        api.PUT("/api/weeks/{monday}/extras/{extra_id}", {
          params: { path: { monday, extra_id: id } },
          body: extra,
        }),
      (held, answer) => applyExtra(held, answer, id, extra),
    );

  const removeExtra = (monday: string, id: string) =>
    groceryWrite(
      monday,
      () =>
        api.DELETE("/api/weeks/{monday}/extras/{extra_id}", {
          params: { path: { monday, extra_id: id } },
        }),
      (held, answer) => applyExtra(held, answer, id, null),
    );

  // Refetches each watched week whose plan or grocery version, as polled, isn't the held copy's,
  // and loads one not held yet.
  function refetchMoved(watched: Record<string, WeekVersions>) {
    for (const [monday, polled] of Object.entries(watched)) {
      const plan = week(monday).plan;
      if (plan?.version !== polled.version || plan.grocery_version !== polled.grocery_version)
        void load(monday);
    }
  }

  return {
    week,
    load,
    refetchMoved,
    write,
    tick,
    putExtra,
    removeExtra,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    clear() {
      session++;
      weeks.clear();
      reads.clear();
      try {
        storage?.removeItem(KEY);
      } catch {
        // Blocked storage kept nothing.
      }
      for (const listener of listeners) listener();
    },
  };
}
