// Resolves once the new worker found by an update has installed, or with none if there isn't one.
export function installed(registration: ServiceWorkerRegistration): Promise<ServiceWorker | null> {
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

// One takeover at a time, the release switch's or a schema reload's. A switch doesn't start while a
// schema reload runs. A schema reload that starts during a switch waits for it, and once the switch
// has a new build in control, it reloads in the switch's place, so the cached data goes first.
let owner: "switch" | "schema" | undefined;
let schemaWaiting = false;
let switchEnded: Promise<boolean> = Promise.resolve(false);

// Whether this page asked the waiting worker to take over, or the owner found it already had, so a
// controllerchange meanwhile is its own or moot, and not a sign the page runs old code.
let takingOver = false;
let tookOver = false;
export const isTakingOver = () => takingOver || tookOver;

const release = () => {
  owner = undefined;
  tookOver = false;
};

/**
 * Runs a release switch's try, unless a schema reload runs. `attempt` resolves to whether a new
 * build is in control and the page should reload: it reloads then, unless a schema reload waits.
 */
export async function asSwitch(attempt: () => Promise<boolean>, reload: () => void) {
  if (owner) return;
  owner = "switch";
  let ended = (_handedOver: boolean) => {};
  switchEnded = new Promise((resolve) => {
    ended = resolve;
  });
  const ready = await attempt().catch(() => false);
  const handOver = ready && schemaWaiting;
  if (handOver) owner = "schema";
  else {
    if (ready) reload();
    release();
  }
  ended(handOver);
}

/**
 * Runs a schema reload's `attempt`, once any switch in progress is done. It gets whether that switch
 * left it a new build in control, so it only drops the cached data and reloads.
 */
export async function asSchemaReload(attempt: (inControl: boolean) => Promise<boolean>) {
  let inControl = false;
  if (owner === "switch") {
    schemaWaiting = true;
    inControl = await switchEnded;
    schemaWaiting = false;
  }
  owner = "schema";
  try {
    return await attempt(inControl);
  } finally {
    release();
  }
}

/**
 * Tells the waiting worker to take over. Says whether it did: false when the worker went redundant
 * first, as when a newer build replaced it while it waited. True at once when another tab already
 * made it take over, since no controllerchange is left to come.
 */
export async function takeOver(container: ServiceWorkerContainer, waiting: ServiceWorker) {
  if (["activating", "activated"].includes(waiting.state)) {
    if (owner) tookOver = true;
    return true;
  }
  takingOver = true;
  try {
    return await new Promise<boolean>((resolve) => {
      const settle = (didTakeOver: boolean) => {
        container.removeEventListener("controllerchange", controlled);
        waiting.removeEventListener("statechange", changed);
        resolve(didTakeOver);
      };
      const controlled = () => settle(true);
      const changed = () => {
        if (waiting.state === "redundant") settle(false);
      };
      container.addEventListener("controllerchange", controlled);
      waiting.addEventListener("statechange", changed);
      waiting.postMessage({ type: "SKIP_WAITING" });
    });
  } finally {
    takingOver = false;
  }
}
