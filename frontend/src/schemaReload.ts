import { asSchemaReload, installed, takeOver } from "./newBuild";
import { isSafeMoment } from "./safeMoment";
import { CARDS, DATA, PHOTOS } from "./syncEngine";

type Deps = {
  serviceWorker: ServiceWorkerContainer | undefined;
  deleteCache: (name: string) => Promise<unknown>;
  reload: () => void;
  safe: () => boolean;
  storage: Pick<Storage, "getItem" | "setItem">;
};

const browserDeps = (): Deps => ({
  serviceWorker: globalThis.navigator?.serviceWorker,
  deleteCache: (name) => (typeof caches === "undefined" ? Promise.resolve() : caches.delete(name)),
  reload: () => location.reload(),
  safe: () => isSafeMoment(),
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

// The API moved to a schema this build can't read. Once the new build's service worker has taken
// over, or where there is none, the Queued Changes are sent if they can be, the cached data goes and
// the page reloads into the new build.
// Says whether it reloaded: until the new build is uploaded it doesn't, nor while it isn't a safe
// moment (checked again once the new worker has installed), and a later poll tries again. One that
// starts during a release switch waits for it, and drops the cached data before the switch's reload.
// With a service worker, each reload uses up a waiting worker, so it can't reload forever, and one
// into an older waiting build leaves the next poll free to take a newer one. Without one, a
// session mark allows one reload per schema version.
// `replay` sends the Queued Changes it can first; they're kept either way.
export async function reloadForSchema(
  version: number,
  replay: () => Promise<unknown>,
  deps: Deps = browserDeps(),
) {
  if (!deps.safe()) return false;
  return asSchemaReload(async (inControl) => {
    if (!inControl && !(await takeOverOrMark(version, deps))) return false;
    await replay().catch(() => {});
    await Promise.all([DATA, CARDS, PHOTOS].map((name) => deps.deleteCache(name)));
    deps.reload();
    return true;
  });
}

// Lets the new build's waiting worker take over, or where there is none, marks this version's
// reload. Says whether the page may reload.
async function takeOverOrMark(version: number, deps: Deps) {
  const registration = await deps.serviceWorker?.getRegistration().catch(() => undefined);
  if (deps.serviceWorker && registration) {
    await registration.update().catch(() => {});
    const waiting = await installed(registration);
    if (!waiting || !deps.safe()) return false;
    return takeOver(deps.serviceWorker, waiting);
  }
  const key = "plateful.reloadedForSchema";
  try {
    if (deps.storage.getItem(key) === String(version)) return false;
    deps.storage.setItem(key, String(version));
  } catch {
    return false;
  }
  return true;
}
