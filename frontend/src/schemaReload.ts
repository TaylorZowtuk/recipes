import { isCookingModeOpen } from "./cookingMode";
import { CARDS, DATA, PHOTOS } from "./syncEngine";

type Deps = {
  serviceWorker: ServiceWorkerContainer | undefined;
  deleteCache: (name: string) => Promise<unknown>;
  reload: () => void;
  cooking: () => boolean;
  storage: Pick<Storage, "getItem" | "setItem">;
};

const browserDeps = (): Deps => ({
  serviceWorker: globalThis.navigator?.serviceWorker,
  deleteCache: (name) => (typeof caches === "undefined" ? Promise.resolve() : caches.delete(name)),
  reload: () => location.reload(),
  cooking: isCookingModeOpen,
  storage: {
    getItem: (key) => sessionStorage.getItem(key),
    setItem: (key, value) => sessionStorage.setItem(key, value),
  },
});

// What sends the Queued Changes before a schema reload. The module holding them sets it, so this
// one, which the sync engine reaches, needn't import it.
let replayQueue: () => Promise<unknown> = async () => {};
export const replayBeforeReload = (replay: () => Promise<unknown>) => {
  replayQueue = replay;
};
export const replayQueued = () => replayQueue();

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
// open (checked again once the new worker has installed), and a later poll tries again.
// With a service worker, each reload uses up a waiting worker, so it can't reload forever, and one
// into an older waiting build leaves the next poll free to take a newer one. Without one, a
// session mark allows one reload per schema version.
// `replay` sends the Queued Changes it can first; they're kept either way.
export async function reloadForSchema(
  version: number,
  replay: () => Promise<unknown>,
  deps: Deps = browserDeps(),
) {
  if (deps.cooking()) return false;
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
  } else {
    const key = "plateful.reloadedForSchema";
    try {
      if (deps.storage.getItem(key) === String(version)) return false;
      deps.storage.setItem(key, String(version));
    } catch {
      return false;
    }
  }
  await replay().catch(() => {});
  await Promise.all([DATA, CARDS, PHOTOS].map((name) => deps.deleteCache(name)));
  deps.reload();
  return true;
}
