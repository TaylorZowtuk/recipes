import { installed, isTakingOver, takeOver } from "./newBuild";
import { isSafeMoment } from "./safeMoment";
import { replayQueued } from "./schemaReload";

type Deps = {
  serviceWorker: ServiceWorkerContainer | undefined;
  document: Pick<Document, "visibilityState" | "addEventListener">;
  reload: () => void;
  replay: () => Promise<unknown>;
  safe: () => boolean;
};

const browserDeps = (): Deps => ({
  serviceWorker: globalThis.navigator?.serviceWorker,
  document,
  reload: () => location.reload(),
  replay: replayQueued,
  safe: () => isSafeMoment(),
});

// Each time the page comes back to the foreground at a safe moment, it moves to a new build: it
// checks for one, sends the Queued Changes it can, lets the waiting worker take over and reloads.
// The cached data stays. A page whose worker another tab replaced reloads the same way. At any
// other moment, one that starts while the Queued Changes send included, it doesn't switch, and the
// next return to the foreground tries again.
// Returns what resolves once the current try is done.
export function startReleaseSwitch(deps: Deps = browserDeps()) {
  const container = deps.serviceWorker;
  let current: Promise<void> | undefined;
  if (!container) return () => Promise.resolve();

  // A worker taking over that this page didn't ask for means it runs an older build than the one in
  // control, unless the page had no worker yet: then the first one just took it. A schema reload's
  // own takeover isn't stale either: that page still has caches to drop before it reloads.
  let stale = false;
  let controlled = !!container.controller;
  container.addEventListener("controllerchange", () => {
    if (controlled && !isTakingOver()) stale = true;
    controlled = !!container.controller;
  });

  const tryToSwitch = async () => {
    if (!deps.safe()) return;
    if (!stale) {
      const registration = await container.getRegistration().catch(() => undefined);
      if (!registration) return;
      await registration.update().catch(() => {});
      const waiting = await installed(registration);
      if (!waiting || !deps.safe()) return;
      // Unlike a schema reload, it sends the Queued Changes before the takeover, so a moment that
      // stops being safe meanwhile leaves the old build in control.
      await deps.replay().catch(() => {});
      if (!deps.safe() || !(await takeOver(container, waiting))) return;
    } else {
      await deps.replay().catch(() => {});
      if (!deps.safe()) return;
    }
    deps.reload();
  };

  deps.document.addEventListener("visibilitychange", () => {
    if (deps.document.visibilityState !== "visible" || current) return;
    current = tryToSwitch().finally(() => {
      current = undefined;
    });
  });
  return () => current ?? Promise.resolve();
}
