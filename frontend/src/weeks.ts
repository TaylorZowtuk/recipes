import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import {
  api,
  type Collection,
  type GroceryExtra,
  type GroceryTick,
  queueApi,
  type WeekOperation,
  type WeekPlan,
} from "./api/client";
import { engine, forgetCollection, type Loaded, useCollection, useRecipes } from "./collection";
import {
  createDemoStore,
  demoBatches,
  demoWeek,
  withDemoBatches,
  withDemoChanges,
} from "./demoWeek";
import { createGroceryQueue, type QueuedChange, withQueued } from "./groceryQueue";
import { changeIngredient as changeHouseholdIngredient } from "./kitchenSettings";
import { useEditBlock } from "./RecipeFields";
import { replayBeforeReload } from "./schemaReload";
import { session } from "./session";
import type { ToastMessage } from "./Toast";
import { isoDate } from "./weekDates";
import {
  createWeekStore,
  noticedWrite,
  type WeekStorage,
  type WeekWrite,
  writeToast,
} from "./weekPlan";

function browserStorage(): WeekStorage | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}

// The app's one week store, kept on the device so an offline cold start shows the weeks last seen.
// A write that names a missing recipe means this device's Collection is out of date, so it's
// forgotten and the picker drops the recipe.
const weeks = createWeekStore(api, queueApi, forgetCollection, browserStorage());

// The editor's ticks and Extras waiting to sync, kept on the device. `weeks.send` applies each one
// saved to its week.
export const groceryQueue = createGroceryQueue({
  send: weeks.send,
  storage: browserStorage(),
});

replayBeforeReload(groceryQueue.flush);

export const useGroceryQueue = () =>
  useSyncExternalStore(groceryQueue.subscribe, groceryQueue.getSnapshot);

/** At sign-out: forgets the Queued Changes. The Week Plans go as the session ends, below. */
export function forgetSignedOut() {
  groceryQueue.clear();
}

// Week Plans are private to the household's editors, so they go once this device isn't one: on
// sign-out, or a session that loads as a visitor's. Until the session loads, the role is the one
// remembered from last time, so an editor's kept weeks survive a cold start, offline included. The
// Queued Changes stay for a lapsed session, and replay once an editor signs in.
let wasEditor = session.getSnapshot().isEditor;
session.subscribe(() => {
  const { isEditor } = session.getSnapshot();
  if (!isEditor) weeks.clear();
  else if (!wasEditor) void groceryQueue.signedIn();
  wasEditor = isEditor;
});

// A replay the API refused for want of an editor means the session ended on the server, while this
// device still holds the editor's role. So the session loads again, as a visitor's, which offers
// sign-in.
let askedToSignIn = groceryQueue.getSnapshot().signIn;
groceryQueue.subscribe(() => {
  const { signIn } = groceryQueue.getSnapshot();
  if (signIn && !askedToSignIn) void session.load();
  askedToSignIn = signIn;
});

// Each poll reports the watched weeks' versions; a week that moved on another phone is read again.
// A poll that answered with editing open replays the queue.
let polled = engine.getSnapshot().sync;
engine.subscribe(() => {
  const { sync } = engine.getSnapshot();
  if (sync === polled) return;
  polled = sync;
  if (sync?.weeks) weeks.refetchMoved(sync.weeks);
  if (sync && !sync.read_only) void groceryQueue.flush();
});

// The queue replays at start and once the device is back online too.
if (typeof window !== "undefined") {
  window.addEventListener("online", () => void groceryQueue.flush());
  void groceryQueue.flush();
}

// While an editor has the Week or Grocery List tab shown, polls every 3 s so the other phone's
// changes and ticks show within seconds.
function useLivePoll(on: boolean) {
  useEffect(() => {
    if (!on) return;
    engine.live(true);
    return () => engine.live(false);
  }, [on]);
}

// The device's local day, which moves on when the window comes back after midnight.
export function useToday(): string {
  const [today, setToday] = useState(() => isoDate(new Date()));
  useEffect(() => {
    const check = () => setToday(isoDate(new Date()));
    window.addEventListener("focus", check);
    return () => window.removeEventListener("focus", check);
  }, []);
  return today;
}

// A week, loaded on mount, when `monday` changes and when the window comes back. Null loads nothing,
// as for a visitor. What's known stays on screen while a reload is under way.
export function useWeek(monday: string | null) {
  const week = useSyncExternalStore(weeks.subscribe, () => weeks.week(monday ?? ""));
  useEffect(() => {
    if (!monday) return;
    const load = () => void weeks.load(monday);
    load();
    window.addEventListener("focus", load);
    return () => window.removeEventListener("focus", load);
  }, [monday]);
  const retry = useCallback(() => {
    if (monday) void weeks.load(monday);
  }, [monday]);
  return { ...week, retry };
}

// Writes to a week, with the toast saying what went wrong, if anything. Its Grocery Item ticks and
// its Extras go through the queue, which shows them at once, offline too, so they're always
// `saved`. `busy` says so for a tap that never got as far as a write; `notify` shows a toast of the
// caller's own.
export function useWeekEdit(monday: string) {
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const edit = (operations: WeekOperation[]) =>
    noticedWrite(() => weeks.write(monday, operations), setToast);
  const queued = async (change: QueuedChange): Promise<WeekWrite> => {
    groceryQueue.add(change);
    return { kind: "saved" };
  };
  const tick = (change: GroceryTick) => queued({ monday, tick: change });
  const putExtra = (extraId: string, extra: GroceryExtra) => queued({ monday, extraId, extra });
  const removeExtra = (extraId: string) => queued({ monday, extraId, extra: null });
  const busy = useCallback(() => setToast(writeToast({ kind: "busy" })), []);
  const dismiss = useCallback(() => setToast(null), []);
  return { edit, tick, putExtra, removeExtra, busy, toast, notify: setToast, dismiss };
}

// A visitor's changes to the Demo, in memory only, so a reload brings back each week as generated.
const demos = createDemoStore();
const noop = () => {};

// The week a screen shows and edits: the household's, or a visitor's Demo. Both run every time, so
// hooks keep their order, and the Demo must match the household's shape. A Demo lives on this
// device, so it's never blocked while offline or paused, and only its Collection can fail to load.
// Only the Week and Grocery List tabs show one, so the household's polls every 3 s while shown. The
// household's shows its Queued Changes on top of the server's plan.
export function useWeekSource(monday: string, demo: boolean) {
  useLivePoll(!demo);
  const collection = useCollection();
  const week = useWeek(demo ? null : monday);
  const { changes } = useGroceryQueue();
  const plan = useMemo(() => week.plan && withQueued(week.plan, changes), [week.plan, changes]);
  const household = {
    ...week,
    plan,
    ...useWeekEdit(monday),
    ingredients: collection.state === "ready" ? collection.value.canonical_ingredients : undefined,
    changeIngredient: changeHouseholdIngredient,
    blocked: useEditBlock(),
  };
  const demoWeek: typeof household = { ...useDemoWeek(monday, collection, demo), blocked: null };
  return demo ? demoWeek : household;
}

// The Demo Week Plan, with its Canonical Ingredients as changed from its Grocery Lists. It's built
// on this device from the Collection, and every change applies at once, as if saved, so nothing is
// ever sent to the API.
function useDemoWeek(monday: string, collection: Loaded<Collection>, shown: boolean) {
  const edited = useSyncExternalStore(demos.subscribe, () => demos.week(monday));
  const changes = useSyncExternalStore(demos.subscribe, demos.ingredients);
  const loaded = collection.state === "ready" ? collection.value : undefined;
  const cards = loaded?.cards;
  const canonical = loaded?.canonical_ingredients;
  const planned = useMemo(() => cards && demoWeek(monday, cards), [monday, cards]);
  // A blend with a Batch Size is planned by one, which only its recipe says, so the week waits for
  // the planned recipes, loaded only while the Demo is shown; without them, it keeps the scales
  // planned. The Batch Sizes are compared as text, as recipes held in memory come back in a new
  // array on every render.
  const plannedCards = useMemo(
    () =>
      cards?.filter((card) => planned?.days.some((d) => d.some((e) => e.recipe_id === card.id))),
    [cards, planned],
  );
  const recipes = useRecipes((shown && plannedCards) || []);
  const batches =
    recipes.state === "ready"
      ? JSON.stringify(demoBatches(recipes.value))
      : recipes.state === "failed"
        ? "{}"
        : undefined;
  const generated = useMemo(
    () =>
      planned && batches !== undefined ? withDemoBatches(planned, JSON.parse(batches)) : undefined,
    [planned, batches],
  );
  const ingredients = useMemo(
    () => canonical && withDemoChanges(canonical, changes),
    [canonical, changes],
  );
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const dismiss = useCallback(() => setToast(null), []);
  const write = async (change: (from: WeekPlan) => void): Promise<WeekWrite> => {
    if (!generated) return { kind: "skipped" };
    change(generated);
    return { kind: "saved" };
  };
  const changeIngredient: typeof changeHouseholdIngredient = async (id, _version, operation) => {
    const ingredient = canonical?.find((c) => c.id === id);
    if (!ingredient) return { outcome: { kind: "failed" }, refreshed: true, after: undefined };
    const after = demos.changeIngredient(ingredient, operation);
    return { outcome: { kind: "saved" }, refreshed: true, after };
  };
  return {
    plan: edited ?? generated,
    failed: false,
    writing: false,
    retry: noop,
    edit: (operations: WeekOperation[]) =>
      write((from) => demos.edit(from, operations, cards ?? [])),
    tick: (change: GroceryTick) => write((from) => demos.tick(from, change)),
    putExtra: (id: string, extra: GroceryExtra) => write((from) => demos.putExtra(from, id, extra)),
    removeExtra: (id: string) => write((from) => demos.removeExtra(from, id)),
    ingredients,
    changeIngredient,
    busy: noop,
    toast,
    notify: setToast,
    dismiss,
  };
}
