import { isCookingModeOpen } from "./cookingMode";
import { CARDS, DATA, PHOTOS } from "./syncEngine";

type Deps = {
  serviceWorker: ServiceWorkerContainer | undefined;
  deleteCache: (name: string) => Promise<unknown>;
  reload: () => void;
  cooking: () => boolean;
  /** Sends the Queued Changes it can before the reload; they're kept either way. */
  replay: () => Promise<unknown>;
  storage: Pick<Storage, "getItem" | "setItem">;
};

const browserDeps = (): Deps => ({
  serviceWorker: globalThis.navigator?.serviceWorker,
  deleteCache: (name) => (typeof caches === "undefined" ? Promise.resolve() : caches.delete(name)),
  reload: () => location.reload(),
  cooking: isCookingModeOpen,
  // Imported when it's needed, as the queue's module reaches this one through the sync engine.
  replay: () => import("./weeks").then(({ groceryQueue }) => groceryQueue.flush()),
  storage: {
    getItem: (key) => sessionStorage.getItem(key),
    setItem: (key, value) => sessionStorage.setItem(key, value),
  },
});

// Resolves once the new worker found by an update has installed, or with none if there isn't one.
function installed(registration: ServiceWorkerRegistration): Promise<ServiceWorker | null> {
  const worker = registration.installing;
  if (!worker) return Promise.resolve(registration.waiting);
  return new Promise((resolve) => {
    const changed = () => {
      if (worker.state === "installing") return;
      worker.removeEventListener("statechange", changed);
      resolve(worker.state === "installed" ? worker : null);
    };
    worker.addEventListener("statechange", changed);
  });
}

// The API moved to a schema this build can't read. Once the new build's service worker has taken
// over, or where there is none, the Queued Changes are sent if they can be, the cached data goes and
// the page reloads into the new build.
// Says whether it reloaded: until the new build is uploaded it doesn't, nor while cooking mode is
// open (checked again once the new worker has installed), and a later poll tries again. Once per
// schema version, so a page still served the old build can't reload forever.
export async function reloadForSchema(version: number, deps: Deps = browserDeps()) {
  const key = "plateful.reloadedForSchema";
  if (deps.cooking()) return false;
  try {
    if (deps.storage.getItem(key) === String(version)) return false;
  } catch {
    return false;
  }
  const registration = await deps.serviceWorker?.getRegistration().catch(() => undefined);
  if (deps.serviceWorker && registration) {
    await registration.update().catch(() => {});
    const waiting = await installed(registration);
    if (!waiting || deps.cooking()) return false;
    const container = deps.serviceWorker;
    await new Promise((resolve) => {
      container.addEventListener("controllerchange", resolve, { once: true });
      waiting.postMessage({ type: "SKIP_WAITING" });
    });
  }
  try {
    deps.storage.setItem(key, String(version));
  } catch {
    return false;
  }
  await deps.replay().catch(() => {});
  await Promise.all([DATA, CARDS, PHOTOS].map((name) => deps.deleteCache(name)));
  deps.reload();
  return true;
}
