import { expect, it, vi } from "vitest";
import { openCookingMode } from "./cookingMode";
import { reloadForSchema } from "./schemaReload";
import { timers } from "./timers";
import { markUnsavedInput } from "./unsavedInput";

vi.mock("./timerSound", () => ({ unlockSound: () => {}, ring: () => {} }));

const noReplay = async () => {};

// A service worker registration whose update finds a new worker, installing until `installed()`,
// unless `found` is false: the server still has the old build.
function fakeWorker({ found = true, replaced = false } = {}) {
  const steps: string[] = [];
  const container = new EventTarget();
  const worker = Object.assign(new EventTarget(), {
    state: "installing",
    postMessage(message: unknown) {
      steps.push(`message ${JSON.stringify(message)}`);
      // A newer build replaced it while it waited, so it never takes over.
      if (replaced)
        return queueMicrotask(() => {
          worker.state = "redundant";
          registration.waiting = null;
          worker.dispatchEvent(new Event("statechange"));
        });
      queueMicrotask(() => {
        registration.waiting = null;
        steps.push("controllerchange");
        container.dispatchEvent(new Event("controllerchange"));
      });
    },
  });
  const registration = {
    installing: null as typeof worker | null,
    waiting: null as typeof worker | null,
    async update() {
      steps.push("update");
      if (found) registration.installing = worker;
    },
  };
  const installed = () => {
    worker.state = "installed";
    registration.installing = null;
    registration.waiting = worker;
    worker.dispatchEvent(new Event("statechange"));
  };
  const serviceWorker = Object.assign(container, { getRegistration: async () => registration });
  return { steps, serviceWorker, installed };
}

function deps(serviceWorker?: unknown) {
  const steps: string[] = [];
  const stored = new Map<string, string>();
  return {
    steps,
    stored,
    deps: {
      serviceWorker: serviceWorker as ServiceWorkerContainer | undefined,
      deleteCache: async (name: string) => void steps.push(`delete ${name}`),
      reload: () => steps.push("reload"),
      safe: () => true,
      storage: {
        getItem: (key: string) => stored.get(key) ?? null,
        setItem: (key: string, value: string) => void stored.set(key, value),
      },
    },
  };
}

it("updates the service worker, lets the new one take over, then drops the caches and reloads", async () => {
  const sw = fakeWorker();
  const { steps, deps: d } = deps(sw.serviceWorker);
  const done = reloadForSchema(2, noReplay, d);
  await vi.waitFor(() => expect(sw.steps).toEqual(["update"]));
  expect(steps).toEqual([]);

  sw.installed();
  expect(await done).toBe(true);
  expect(sw.steps).toEqual(["update", 'message {"type":"SKIP_WAITING"}', "controllerchange"]);
  expect(steps).toEqual([
    "delete plateful-data",
    "delete plateful-cards",
    "delete plateful-photos",
    "reload",
  ]);
});

it("drops the caches and reloads where there is no service worker", async () => {
  const { steps, deps: d } = deps(undefined);
  expect(await reloadForSchema(2, noReplay, d)).toBe(true);
  expect(steps).toEqual([
    "delete plateful-data",
    "delete plateful-cards",
    "delete plateful-photos",
    "reload",
  ]);
});

it("reloads once per schema version, so a page still served the old build can't loop", async () => {
  const { steps, stored, deps: d } = deps(undefined);
  await reloadForSchema(2, noReplay, d);
  await reloadForSchema(2, noReplay, d);
  expect(steps.filter((step) => step === "reload")).toHaveLength(1);
  expect(stored.get("plateful.reloadedForSchema")).toBe("2");

  await reloadForSchema(3, noReplay, d);
  expect(steps.filter((step) => step === "reload")).toHaveLength(2);
});

it("leaves the caches and the page alone while the server still has the old build", async () => {
  const sw = fakeWorker({ found: false });
  const { steps, stored, deps: d } = deps(sw.serviceWorker);
  expect(await reloadForSchema(2, noReplay, d)).toBe(false);
  expect(steps).toEqual([]);
  expect(stored.has("plateful.reloadedForSchema")).toBe(false);

  // A later try, once the new build is up, still reloads.
  const later = fakeWorker();
  const { steps: laterSteps, deps: laterDeps } = deps(later.serviceWorker);
  laterDeps.storage = d.storage;
  const done = reloadForSchema(2, noReplay, laterDeps);
  await vi.waitFor(() => expect(later.steps).toEqual(["update"]));
  later.installed();
  expect(await done).toBe(true);
  expect(laterSteps).toContain("reload");
});

it("reloads into an older waiting build once, then again when the new build arrives", async () => {
  const older = fakeWorker({ found: false });
  older.installed();
  const { steps, deps: d } = deps(older.serviceWorker);
  expect(await reloadForSchema(2, noReplay, d)).toBe(true);
  // Nothing newer to take over yet, so the older build's polls don't loop.
  expect(await reloadForSchema(2, noReplay, d)).toBe(false);
  expect(steps.filter((step) => step === "reload")).toHaveLength(1);

  const newer = fakeWorker();
  d.serviceWorker = newer.serviceWorker as unknown as ServiceWorkerContainer;
  const done = reloadForSchema(2, noReplay, d);
  await vi.waitFor(() => expect(newer.steps).toEqual(["update"]));
  newer.installed();
  expect(await done).toBe(true);
  expect(steps.filter((step) => step === "reload")).toHaveLength(2);
});

it("takes the new build's service worker even where this version is already marked", async () => {
  const sw = fakeWorker();
  const { steps, stored, deps: d } = deps(sw.serviceWorker);
  stored.set("plateful.reloadedForSchema", "2");
  const done = reloadForSchema(2, noReplay, d);
  await vi.waitFor(() => expect(sw.steps).toEqual(["update"]));
  sw.installed();
  expect(await done).toBe(true);
  expect(steps).toContain("reload");
});

it("doesn't reload when it can't keep the once-per-version mark", async () => {
  const { steps, deps: d } = deps(undefined);
  const broken = () => {
    throw new DOMException("denied", "SecurityError");
  };
  d.storage = { getItem: broken, setItem: broken };
  expect(await reloadForSchema(2, noReplay, d)).toBe(false);
  expect(steps).toEqual([]);

  d.storage = { getItem: () => null, setItem: broken };
  expect(await reloadForSchema(2, noReplay, d)).toBe(false);
  expect(steps).toEqual([]);
});

it("waits while cooking mode is open, then reloads on a try after it closes", async () => {
  const sw = fakeWorker();
  const { steps, stored, deps: d } = deps(sw.serviceWorker);
  d.safe = () => false;
  expect(await reloadForSchema(2, noReplay, d)).toBe(false);
  expect(sw.steps).toEqual([]);
  expect(steps).toEqual([]);
  expect(stored.has("plateful.reloadedForSchema")).toBe(false);

  d.safe = () => true;
  const done = reloadForSchema(2, noReplay, d);
  await vi.waitFor(() => expect(sw.steps).toEqual(["update"]));
  sw.installed();
  expect(await done).toBe(true);
  expect(steps).toContain("reload");
});

it("doesn't take over if cooking mode opened while the new worker installed", async () => {
  const sw = fakeWorker();
  const { steps, deps: d } = deps(sw.serviceWorker);
  let cooking = false;
  d.safe = () => !cooking;
  const done = reloadForSchema(2, noReplay, d);
  await vi.waitFor(() => expect(sw.steps).toEqual(["update"]));
  cooking = true;
  sw.installed();
  expect(await done).toBe(false);
  expect(sw.steps).toEqual(["update"]);
  expect(steps).toEqual([]);
});

it("holds off by default while cooking mode is open, and reloads once it closes", async () => {
  const stored = new Map<string, string>();
  const reload = vi.fn();
  vi.stubGlobal("sessionStorage", {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => void stored.set(key, value),
  });
  vi.stubGlobal("location", { reload });
  const release = openCookingMode();
  try {
    expect(await reloadForSchema(2, noReplay)).toBe(false);
    expect(reload).not.toHaveBeenCalled();
    release();
    expect(await reloadForSchema(2, noReplay)).toBe(true);
    expect(reload).toHaveBeenCalled();
  } finally {
    release();
    vi.unstubAllGlobals();
  }
});

it("replays the queue before it drops the caches and reloads, and reloads when that fails", async () => {
  const { steps, deps: d } = deps(undefined);
  expect(await reloadForSchema(2, async () => void steps.push("replay"), d)).toBe(true);
  expect(steps[0]).toBe("replay");
  const failing = deps(undefined);
  const replay = async () => {
    throw new Error("offline");
  };
  expect(await reloadForSchema(2, replay, failing.deps)).toBe(true);
  expect(failing.steps.at(-1)).toBe("reload");
});

it("holds off by default while a Timer is in the dock or a screen has unsaved input", async () => {
  const stored = new Map<string, string>();
  const reload = vi.fn();
  vi.stubGlobal("sessionStorage", {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => void stored.set(key, value),
  });
  vi.stubGlobal("location", { reload });
  const release = markUnsavedInput();
  try {
    expect(await reloadForSchema(2, noReplay)).toBe(false);
    release();
    timers.start({
      recipeId: "r1",
      recipeTitle: "Synthetic Test Beans",
      stepId: "s1",
      stepNumber: 1,
      position: 0,
      written: "10 minutes",
      lowS: 600,
      highS: 600,
    });
    expect(await reloadForSchema(2, noReplay)).toBe(false);
    expect(reload).not.toHaveBeenCalled();
    timers.cancel("r1/s1/0");
    expect(await reloadForSchema(2, noReplay)).toBe(true);
    expect(reload).toHaveBeenCalled();
  } finally {
    release();
    vi.unstubAllGlobals();
  }
});

it("doesn't reload when the waiting worker goes redundant before it takes over", async () => {
  const sw = fakeWorker({ replaced: true });
  const { steps, deps: d } = deps(sw.serviceWorker);
  const done = reloadForSchema(2, noReplay, d);
  await vi.waitFor(() => expect(sw.steps).toEqual(["update"]));
  sw.installed();
  expect(await done).toBe(false);
  expect(steps).toEqual([]);
});
