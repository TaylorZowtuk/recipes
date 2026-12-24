import http from "node:http";
import type { AddressInfo } from "node:net";
import { expect, type Page, test } from "@playwright/test";

// The release switch: an open page moves to a new build when it comes back to the foreground at a
// safe moment. It runs against the local build's own sw.js, so it isn't @deployed.
test.skip(!!process.env.E2E_BASE_URL, "serves a changed sw.js to a local build");

const NOODLES = "Sesame Noodles with Crispy Tofu";
const NOODLES_PATH = "/recipes/01K7SEED000000000000000002/sesame-noodles-with-crispy-tofu";

const cookButton = (page: Page) => page.getByRole("button", { name: /^(Cook|Resume)$/ });
const cooking = (page: Page) => page.getByRole("dialog", { name: NOODLES });

test.beforeEach(({ browserName }) => {
  test.skip(browserName !== "chromium", "Playwright's WebKit has no service workers");
});

// Playwright's routing never sees the browser fetch sw.js for an update, so each test opens the app
// through its own proxy to the local build: a new origin, with its own service worker, whose sw.js
// changes when the test deploys a new build. The new one is the real one plus a line that answers
// which build it is, so its bytes differ and the page can tell the new worker from the old.
const NEW_BUILD = `
self.addEventListener("message", (event) => {
  if (event.data?.type === "BUILD?") event.ports[0].postMessage("new");
});`;

const it = test.extend<{ deploy: { origin: string; newBuild: () => void } }>({
  deploy: async ({ baseURL }, use) => {
    const upstream = new URL(baseURL ?? "");
    let deployed = false;
    const proxy = http.createServer((request, response) => {
      const sw = deployed && request.url === "/sw.js";
      const headers = { ...request.headers, host: upstream.host };
      // The new build's sw.js comes whole and uncompressed, to append to, never as a 304.
      if (sw) {
        delete headers["accept-encoding"];
        delete headers["if-none-match"];
        delete headers["if-modified-since"];
      }
      const forward = http.request(
        {
          host: upstream.hostname,
          port: upstream.port,
          path: request.url,
          method: request.method,
          headers,
        },
        (answer) => {
          if (!sw) {
            response.writeHead(answer.statusCode ?? 502, answer.headers);
            answer.pipe(response);
            return;
          }
          const chunks: Buffer[] = [];
          answer.on("data", (chunk) => chunks.push(chunk));
          answer.on("end", () => {
            const body = Buffer.concat([...chunks, Buffer.from(NEW_BUILD)]);
            const {
              etag: _,
              "last-modified": __,
              "transfer-encoding": ___,
              ...rest
            } = answer.headers;
            response.writeHead(answer.statusCode ?? 502, {
              ...rest,
              "content-length": body.length,
            });
            response.end(body);
          });
        },
      );
      // A request cut off by a reload or at teardown ends both sides instead of crashing the worker.
      forward.on("error", () => response.destroy());
      request.on("error", () => forward.destroy());
      request.pipe(forward);
    });
    await new Promise<void>((resolve) => proxy.listen(0, "127.0.0.1", resolve));
    const { port } = proxy.address() as AddressInfo;
    await use({ origin: `http://127.0.0.1:${port}`, newBuild: () => (deployed = true) });
    proxy.closeAllConnections();
    await new Promise((resolve) => proxy.close(resolve));
  },
});

// Opens the page under the build's own worker and marks it, so a reload shows as the mark gone.
async function openOldBuild(page: Page, url: string) {
  await page.goto(url);
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await page.evaluate(() => {
    (window as { oldBuild?: boolean }).oldBuild = true;
  });
}

// The build of the worker controlling the page: "new" if it answers, else "none" after 2 s. The old
// build has no BUILD? handler, so "none" with a controller present means the old build.
const controllerBuild = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<string>((resolve) => {
        const channel = new MessageChannel();
        channel.port1.onmessage = (event) => resolve(event.data);
        navigator.serviceWorker.controller?.postMessage({ type: "BUILD?" }, [channel.port2]);
        setTimeout(() => resolve("none"), 2_000);
      }),
  );

const hasController = (page: Page) =>
  page.evaluate(() => navigator.serviceWorker.controller !== null);
const isOldBuild = (page: Page) =>
  page.evaluate(() => (window as { oldBuild?: boolean }).oldBuild === true);
const hasWaitingWorker = (page: Page) =>
  page.evaluate(async () => !!(await navigator.serviceWorker.getRegistration())?.waiting);

// The app goes to the background and comes back, as when the household switches back to it.
const returnToForeground = (page: Page) =>
  page.evaluate(() => {
    for (const state of ["hidden", "visible"]) {
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state });
      document.dispatchEvent(new Event("visibilitychange"));
    }
  });

it("an open page moves to a new build when it comes back to the foreground", async ({
  page,
  deploy,
}) => {
  await openOldBuild(page, `${deploy.origin}/recipes`);
  deploy.newBuild();

  const reloaded = page.waitForEvent("load");
  await returnToForeground(page);
  await reloaded;

  expect(await isOldBuild(page)).toBe(false);
  await expect(page.getByRole("heading", { level: 1, name: "Collection" })).toBeVisible();
  expect(await hasWaitingWorker(page)).toBe(false);
  await expect.poll(() => controllerBuild(page)).toBe("new");
});

it("a page in cooking mode stays on its build, and moves once cooking mode is closed", async ({
  page,
  deploy,
}) => {
  await openOldBuild(page, `${deploy.origin}${NOODLES_PATH}`);
  deploy.newBuild();
  await page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.update());
  await expect.poll(() => hasWaitingWorker(page)).toBe(true);

  await cookButton(page).click();
  await expect(cooking(page)).toBeVisible();
  // The switch decides as the page becomes visible: not a safe moment, so it does nothing.
  await returnToForeground(page);
  await expect(cooking(page)).toBeVisible();
  expect(await isOldBuild(page)).toBe(true);
  expect(await hasWaitingWorker(page)).toBe(true);
  expect(await hasController(page)).toBe(true);
  expect(await controllerBuild(page)).toBe("none");

  await page.keyboard.press("Escape");
  await expect(cooking(page)).toBeHidden();
  const reloaded = page.waitForEvent("load");
  await returnToForeground(page);
  await reloaded;

  expect(await isOldBuild(page)).toBe(false);
  await expect(cookButton(page)).toBeVisible();
  expect(await hasWaitingWorker(page)).toBe(false);
  await expect.poll(() => controllerBuild(page)).toBe("new");
});
