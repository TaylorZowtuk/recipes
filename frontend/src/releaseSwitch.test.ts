import { expect, it, vi } from "vitest";
import { takeOver as askToTakeOver } from "./newBuild";
import { startReleaseSwitch } from "./releaseSwitch";
import { reloadForSchema } from "./schemaReload";
import { SCHEMA_VERSION } from "./schemaVersion";

// A page controlled by a service worker (none yet when `controlled` is false), whose update finds a
// new build waiting when `found` is true, as long as that build's worker is still only installed.
// Everything it does lands in `steps`.
function fakePage({ found = true, controlled = true } = {}) {
  const steps: string[] = [];
  const container = Object.assign(new EventTarget(), {
    controller: (controlled ? {} : null) as object | null,
    getRegistration: async () => registration,
  });
  // Another build's worker taking over, as when this page or another tab asked it to.
  const takeOver = () => {
    worker.state = "activated";
    registration.waiting = null;
    container.controller = {};
    steps.push("controllerchange");
    container.dispatchEvent(new Event("controllerchange"));
  };
  // A worker that `page.replaced` makes redundant before it can take over, as when a newer build
  // replaces it while it waits.
  const worker = Object.assign(new EventTarget(), {
    state: "installed",
    postMessage(message: unknown) {
      steps.push(`message ${JSON.stringify(message)}`);
      page.onSkipWaiting();
      if (!page.replaced) return queueMicrotask(takeOver);
      queueMicrotask(() => {
        worker.state = "redundant";
        registration.waiting = null;
        worker.dispatchEvent(new Event("statechange"));
      });
    },
  });
  const registration = {
    installing: null,
    waiting: null as typeof worker | null,
    async update() {
      steps.push("update");
      if (page.found && worker.state === "installed") registration.waiting = worker;
      page.onUpdate();
    },
  };
  const document = Object.assign(new EventTarget(), { visibilityState: "hidden" });
  const page = {
    found,
    replaced: false,
    steps,
    safe: true,
    worker,
    takeOver,
    onSkipWaiting: () => {},
    onUpdate: () => {},
    // This page asking the waiting worker to take over itself, as a schema reload does.
    askToTakeOver: () =>
      askToTakeOver(
        container as unknown as ServiceWorkerContainer,
        worker as unknown as ServiceWorker,
      ),
    show() {
      document.visibilityState = "visible";
      document.dispatchEvent(new Event("visibilitychange"));
    },
    hide() {
      document.visibilityState = "hidden";
      document.dispatchEvent(new Event("visibilitychange"));
    },
    // A schema reload on this page, as when a poll finds the API on a newer schema.
    reloadForSchema: (replay: () => Promise<unknown>) =>
      reloadForSchema(SCHEMA_VERSION + 1, replay, {
        serviceWorker: container as unknown as ServiceWorkerContainer,
        deleteCache: async (name) => void steps.push(`delete ${name}`),
        reload: () => steps.push("reload"),
        safe: () => page.safe,
        storage: { getItem: () => null, setItem: () => {} },
      }),
    start: (replay = async () => void steps.push("replay")) =>
      startReleaseSwitch({
        serviceWorker: container as unknown as ServiceWorkerContainer,
        document: document as unknown as Document,
        reload: () => steps.push("reload"),
        replay,
        safe: () => page.safe,
      }),
  };
  return page;
}

it("does nothing on a return to the foreground when no new build is waiting", async () => {
  const page = fakePage({ found: false });
  const idle = page.start();
  page.show();
  await idle();
  expect(page.steps).toEqual(["update"]);
});

it("sends the Queued Changes, lets the waiting build take over, then reloads", async () => {
  const page = fakePage();
  const idle = page.start();
  page.show();
  await idle();
  expect(page.steps).toEqual([
    "update",
    "replay",
    'message {"type":"SKIP_WAITING"}',
    "controllerchange",
    "reload",
  ]);
});

it("waits for a safe moment, then moves on a later return to the foreground", async () => {
  const page = fakePage();
  page.safe = false;
  const idle = page.start();
  page.show();
  await idle();
  expect(page.steps).not.toContain("reload");
  expect(page.steps).not.toContain('message {"type":"SKIP_WAITING"}');

  page.hide();
  page.safe = true;
  page.show();
  await idle();
  expect(page.steps.at(-1)).toBe("reload");
});

it("doesn't take over if the moment stopped being safe while it checked for a new build", async () => {
  const page = fakePage();
  const idle = page.start();
  page.show();
  page.safe = false;
  await idle();
  expect(page.steps).toEqual(["update"]);
});

it("still reloads when sending the Queued Changes fails", async () => {
  const page = fakePage();
  const idle = page.start(async () => {
    throw new Error("offline");
  });
  page.show();
  await idle();
  expect(page.steps.at(-1)).toBe("reload");
});

it("does nothing when the page is hidden", async () => {
  const page = fakePage();
  const idle = page.start();
  page.hide();
  await idle();
  expect(page.steps).toEqual([]);
});

it("runs once for two quick returns to the foreground", async () => {
  const page = fakePage();
  const idle = page.start();
  page.show();
  page.show();
  await idle();
  expect(page.steps.filter((step) => step === "reload")).toHaveLength(1);
  expect(page.steps.filter((step) => step === "update")).toHaveLength(1);
});

it("reloads on the next safe return once another tab's switch replaced the worker", async () => {
  const page = fakePage({ found: false });
  page.safe = false;
  const idle = page.start();
  page.takeOver();
  page.show();
  await idle();
  expect(page.steps).not.toContain("reload");

  page.hide();
  page.safe = true;
  page.show();
  await idle();
  expect(page.steps.slice(-2)).toEqual(["replay", "reload"]);
  expect(page.steps).not.toContain('message {"type":"SKIP_WAITING"}');
});

it("isn't running old code when the first worker takes control of the page", async () => {
  const page = fakePage({ found: false, controlled: false });
  const idle = page.start();
  page.takeOver();
  page.show();
  await idle();
  expect(page.steps).not.toContain("reload");
});

it("doesn't reload when the waiting worker goes redundant, and a later return still runs", async () => {
  const page = fakePage();
  page.replaced = true;
  const idle = page.start();
  page.show();
  await idle();
  expect(page.steps).not.toContain("reload");

  page.hide();
  // The newer build that replaced it now waits.
  page.replaced = false;
  page.worker.state = "installed";
  page.show();
  await idle();
  expect(page.steps.at(-1)).toBe("reload");
});

it("isn't running old code after a worker it asked for itself takes over", async () => {
  const page = fakePage({ found: false });
  const idle = page.start();
  await page.askToTakeOver();
  page.show();
  await idle();
  expect(page.steps).not.toContain("reload");
});

it("doesn't take over if the moment stopped being safe while it sent the Queued Changes", async () => {
  const page = fakePage();
  const idle = page.start(async () => {
    page.steps.push("replay");
    page.safe = false;
  });
  page.show();
  await idle();
  expect(page.steps).toEqual(["update", "replay"]);
});

it("doesn't reload a page running old code if the moment stopped being safe while it sent the Queued Changes", async () => {
  const page = fakePage({ found: false });
  const idle = page.start(async () => {
    page.steps.push("replay");
    page.safe = false;
  });
  page.takeOver();
  page.show();
  await idle();
  expect(page.steps).toEqual(["controllerchange", "replay"]);
});

// A replay that waits for the returned function, so a test can act while it runs.
function heldReplay(steps: string[], name: string) {
  let send = () => {};
  const sent = new Promise<void>((resolve) => {
    send = resolve;
  });
  const replay = async () => {
    steps.push(name);
    await sent;
  };
  return { replay, send };
}

const reloadsAndDrops = (steps: string[]) =>
  steps.filter((step) => step === "reload" || step.startsWith("delete"));
const dropsThenReload = [
  "delete plateful-data",
  "delete plateful-cards",
  "delete plateful-photos",
  "reload",
];

it("doesn't switch a page running old code while a schema reload sends the Queued Changes", async () => {
  const page = fakePage();
  const idle = page.start();
  const schema = heldReplay(page.steps, "schema replay");
  const reloaded = page.reloadForSchema(schema.replay);
  await vi.waitFor(() => expect(page.steps).toContain("schema replay"));
  // Another tab moves to a newer build meanwhile, so this page now runs old code.
  page.takeOver();
  page.show();
  await idle();
  schema.send();
  expect(await reloaded).toBe(true);
  expect(reloadsAndDrops(page.steps)).toEqual(dropsThenReload);
});

it("leaves the reload to a schema reload that starts while it takes over", async () => {
  const page = fakePage();
  let reloaded: Promise<boolean> | undefined;
  page.onSkipWaiting = () => {
    page.onSkipWaiting = () => {};
    reloaded = page.reloadForSchema(async () => void page.steps.push("schema replay"));
  };
  const idle = page.start();
  page.show();
  await idle();
  expect(await reloaded).toBe(true);
  expect(reloadsAndDrops(page.steps)).toEqual(dropsThenReload);
  expect(page.steps.filter((step) => step.startsWith("message"))).toHaveLength(1);
});

it("leaves a schema reload nothing to reload into when the switch's worker goes redundant", async () => {
  const page = fakePage();
  page.replaced = true;
  let reloaded: Promise<boolean> | undefined;
  page.onSkipWaiting = () => {
    page.onSkipWaiting = () => {};
    reloaded = page.reloadForSchema(async () => void page.steps.push("schema replay"));
  };
  const idle = page.start();
  page.show();
  await idle();
  expect(await reloaded).toBe(false);
  expect(reloadsAndDrops(page.steps)).toEqual([]);

  page.hide();
  // The newer build that replaced it now waits.
  page.replaced = false;
  page.worker.state = "installed";
  page.show();
  await idle();
  expect(page.steps.at(-1)).toBe("reload");
});

it("doesn't count another tab's takeover during a schema reload as running old code", async () => {
  const page = fakePage();
  // Another tab makes the waiting worker take over once this page has found it, and this page
  // hasn't heard yet.
  page.onUpdate = () => {
    page.worker.state = "activated";
  };
  const idle = page.start();
  const schema = heldReplay(page.steps, "schema replay");
  const reloaded = page.reloadForSchema(schema.replay);
  await vi.waitFor(() => expect(page.steps).toContain("schema replay"));
  page.takeOver();
  schema.send();
  expect(await reloaded).toBe(true);

  page.onUpdate = () => {};
  page.steps.length = 0;
  page.show();
  await idle();
  expect(page.steps).toEqual(["update"]);
});
