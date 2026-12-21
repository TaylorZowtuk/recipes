import { expect, it } from "vitest";
import { takeOver } from "./newBuild";

// A worker in `state` that never answers SKIP_WAITING, as one already active doesn't.
function fakeWorker(state: string) {
  return Object.assign(new EventTarget(), { state, postMessage() {} });
}

// What `promise` settled to soon after, or "pending".
const soon = (promise: Promise<unknown>) =>
  Promise.race([promise, new Promise((resolve) => setTimeout(() => resolve("pending"), 20))]);

it("says it took over at once when the worker already controls the page", async () => {
  const worker = fakeWorker("activated");
  const container = Object.assign(new EventTarget(), { controller: worker });
  expect(
    await soon(
      takeOver(container as unknown as ServiceWorkerContainer, worker as unknown as ServiceWorker),
    ),
  ).toBe(true);
});

it.each(["activating", "activated"])(
  "says it took over at once when another tab already made the worker %s",
  async (state) => {
    const worker = fakeWorker(state);
    const container = Object.assign(new EventTarget(), { controller: {} });
    expect(
      await soon(
        takeOver(
          container as unknown as ServiceWorkerContainer,
          worker as unknown as ServiceWorker,
        ),
      ),
    ).toBe(true);
  },
);

it("waits while the worker is still waiting", async () => {
  const worker = fakeWorker("installed");
  const container = Object.assign(new EventTarget(), { controller: {} });
  expect(
    await soon(
      takeOver(container as unknown as ServiceWorkerContainer, worker as unknown as ServiceWorker),
    ),
  ).toBe("pending");
});
