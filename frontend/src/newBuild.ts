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

// Whether this page asked the waiting worker to take over, so the controllerchange that follows is
// its own and not another tab's.
let takingOver = false;
export const isTakingOver = () => takingOver;

/**
 * Tells the waiting worker to take over. Says whether it did: false when the worker went redundant
 * first, as when a newer build replaced it while it waited. True at once when another tab already
 * made it take over, since no controllerchange is left to come.
 */
export async function takeOver(container: ServiceWorkerContainer, waiting: ServiceWorker) {
  if (container.controller === waiting || ["activating", "activated"].includes(waiting.state)) {
    return true;
  }
  takingOver = true;
  try {
    return await new Promise<boolean>((resolve) => {
      const settle = (tookOver: boolean) => {
        container.removeEventListener("controllerchange", controlled);
        waiting.removeEventListener("statechange", changed);
        resolve(tookOver);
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
