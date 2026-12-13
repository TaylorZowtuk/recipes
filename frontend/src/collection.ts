import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { api, type Card, type Collection, fetchRaw, type Recipe, type Sync } from "./api/client";
import { reloadForSchema, replayQueued } from "./schemaReload";
import { session } from "./session";
import { createSyncEngine, NotAvailableOffline, NotFound, type Store } from "./syncEngine";
import { addDays, isoDate, mondayOf } from "./weekDates";

export { NotFound };

// The browser's Cache API, or a store that keeps nothing where there is none (an insecure origin,
// or tests), so reads always go to the network there.
function browserStore(): Store {
  if (typeof caches === "undefined")
    return {
      match: async () => undefined,
      put: async () => {},
      delete: async () => {},
      keys: async () => [],
    };
  return {
    match: async (cache, path) => (await caches.open(cache)).match(path),
    put: async (cache, path, response) => (await caches.open(cache)).put(path, response),
    delete: async (cache, path) => void (await caches.open(cache)).delete(path),
    keys: async (cache) =>
      (await (await caches.open(cache)).keys()).map((request) => new URL(request.url).pathname),
  };
}

function browserStorage(): Storage | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}

// Installed as an app, or an editor signed in: everything is cached, not only what's opened.
function prefetchesEverything(): boolean {
  const standalone =
    globalThis.matchMedia?.("(display-mode: standalone)").matches ||
    (globalThis.navigator as { standalone?: boolean } | undefined)?.standalone === true;
  return standalone || session.getSnapshot().isEditor;
}

// An editor's phone watches this week's and next week's Week Plans. A visitor's Demo isn't synced.
function watchedWeeks(): string[] {
  if (!session.getSnapshot().isEditor) return [];
  const monday = mondayOf(isoDate(new Date()));
  return [monday, addDays(monday, 7)];
}

// The app's one sync engine: every screen reads the Collection and recipes through it, and its
// polls tell the Week Plans when a watched week moved.
export const engine = createSyncEngine({
  fetch: fetchRaw,
  store: browserStore(),
  full: prefetchesEverything,
  persist: () => void globalThis.navigator?.storage?.persist?.(),
  onSchemaChange: (sync) => reloadForSchema(sync.schema_version, replayQueued),
  storage: browserStorage(),
  watched: watchedWeeks,
});

// An edit refused as throttled or by a server error polls at once: Plateful may have started
// updating, or the kill switch tripped, since the last poll, so the banner and greyed-out edits
// show it now. Not ticks and Extras: they're queued, and a poll replays them, which would loop.
const QUEUED = /^\/api\/weeks\/[^/]+\/(ticks|extras)/;
api.use({
  onResponse({ request, response }) {
    if (request.method === "GET" || QUEUED.test(new URL(request.url).pathname)) return;
    if (response.status === 429 || response.status >= 500) forgetCollection();
  },
});

// An editor signing in starts the full prefetch.
let wasEditor = session.getSnapshot().isEditor;
session.subscribe(() => {
  const { isEditor } = session.getSnapshot();
  if (isEditor && !wasEditor) void engine.prefetch();
  wasEditor = isEditor;
});

/** Starts polling /api/sync on the app's cadence. */
export const startPolling = () => engine.start(window, document);

const recipes = new Map<string, Recipe>();
const recipeKey = (id: string, version: number) => `${id}@${version}`;

// Polls again after this device changes the Collection, so screens switch to the new version
// once it has loaded, keeping the old one on screen meanwhile.
export function forgetCollection() {
  engine.refresh().catch(() => {});
}

// Loads the Collection this device just changed, so the page shows the newer recipe at once.
// Says whether it loaded; if not, the page still shows the old one. Another device's write can
// move the bundle past the poll, whose redirect then lands on a newer version: that loaded too.
export async function reloadCollection(): Promise<boolean> {
  return engine
    .refresh()
    .then(engine.collection)
    .then(
      (collection) => {
        const polled = engine.getSnapshot().sync?.collection_version;
        return polled !== undefined && collection.collection_version >= polled;
      },
      () => false,
    );
}

const syncOf = () => engine.getSnapshot().sync;

// The last sync poll: undefined until one answers, null when the last one failed.
export function useSync(): Sync | null | undefined {
  return useSyncExternalStore(engine.subscribe, syncOf);
}

// A recipe at its card's version, from memory, the cache or the API.
async function loadRecipe(card: Card): Promise<Recipe> {
  const key = recipeKey(card.id, card.recipe_version);
  const known = recipes.get(key);
  if (known) return known;
  const recipe = await engine.recipe(card);
  recipes.set(key, recipe);
  return recipe;
}

export type Loaded<T> =
  | { state: "loading" }
  // `offline`: offline, and not in the cache.
  | { state: "failed"; notFound: boolean; offline?: boolean; retry: () => void }
  // `newerLoading`: what shows is an older version, kept on screen while the newer one loads.
  | { state: "ready"; value: T; newerLoading?: boolean };

// Runs `load` whenever `key` changes, or on a retry, and reports how it went. `cached` is shown at
// once, with no loading state, when the value is already in memory. With no `load` yet, it waits.
function useLoaded<T>(
  key: string,
  load: (() => Promise<T>) | undefined,
  cached: T | undefined,
): Loaded<T> {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ key: string; attempt: number; loaded: Loaded<T> }>();
  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` names what `load` fetches.
  useEffect(() => {
    if (!load) return;
    let current = true;
    const settle = (loaded: Loaded<T>) => current && setResult({ key, attempt, loaded });
    load().then(
      (value) => settle({ state: "ready", value }),
      (error) =>
        settle({
          state: "failed",
          notFound: error instanceof NotFound,
          offline: error instanceof NotAvailableOffline,
          retry,
        }),
    );
    return () => {
      current = false;
    };
  }, [key, attempt, retry]);

  if (result?.key === key && result.attempt === attempt) return result.loaded;
  return cached === undefined ? { state: "loading" } : { state: "ready", value: cached };
}

// The Collection. When a poll finds a newer version, a screen showing it switches once that has
// loaded, keeping the old one on screen meanwhile, and still if the load fails.
const collectionOf = () => engine.getSnapshot().collection;
export function useCollection(): Loaded<Collection> {
  const held = useSyncExternalStore(engine.subscribe, collectionOf);
  const loaded = useLoaded("collection", held ? undefined : engine.collection, undefined);
  return held ? { state: "ready", value: held } : loaded;
}

// Every recipe of `cards` at its card's version, loaded together, as a Grocery List needs them.
export function useRecipes(cards: Card[]): Loaded<Recipe[]> {
  const key = cards.map((card) => recipeKey(card.id, card.recipe_version)).join(",");
  const known = cards.map((card) => recipes.get(recipeKey(card.id, card.recipe_version)));
  const cached = known.every((recipe) => recipe) ? (known as Recipe[]) : undefined;
  return useLoaded(`recipes:${key}`, () => Promise.all(cards.map(loadRecipe)), cached);
}

// Keeps a recipe the API just returned, so its page shows it without loading it again.
export function rememberRecipe(recipe: Recipe) {
  recipes.set(recipeKey(recipe.id, recipe.version), recipe);
}

// The newest version of the recipe in memory, if any.
function newestOf(id: string): Recipe | undefined {
  let newest: Recipe | undefined;
  for (const recipe of recipes.values())
    if (recipe.id === id && (!newest || recipe.version > newest.version)) newest = recipe;
  return newest;
}

// Waits while there is no card, so a screen can call it before the Collection has loaded. When
// the card moves on to a version not yet loaded, as after a conflict, the newest version in memory
// stays on screen meanwhile, so the page keeps its state (selected tab, toast) instead of remounting,
// and says so, so the page can hold off writing at that old version.
export function useRecipe(card: Card | undefined): Loaded<Recipe> {
  const key = card ? recipeKey(card.id, card.recipe_version) : "";
  const cached = card && (recipes.get(key) ?? newestOf(card.id));
  const loaded = useLoaded(key, card && (() => loadRecipe(card)), cached);
  const image = card?.preview?.image_id;
  // biome-ignore lint/correctness/useExhaustiveDependencies: the card's id and image name what's opened.
  useEffect(() => {
    if (card) engine.open(card).catch(() => {});
  }, [card?.id, image]);
  return loaded.state === "ready" && card && loaded.value.version !== card.recipe_version
    ? { ...loaded, newerLoading: true }
    : loaded;
}
