import { type Browser, expect, type Page, type TestInfo, test } from "@playwright/test";

// The local API's fake sign-in isn't on a deployed stack.
test.skip(!!process.env.E2E_BASE_URL, "needs the local API's fake sign-in");

// In WebKit, page.route stops seeing requests once a service worker registers.
test.use({ serviceWorkers: "block" });

const OATS = "01K7SEED000000000000000003";
const BERRIES = "01K7SEED0000000000000000CS";
const MAPLE_SYRUP = "01K7SEED0000000000000000CR";

// An editor's phone polls only this week and next, as its clock tells, so each test's page clock
// starts in a week only that test uses. Each test has a slot here, and each project, retry and
// repeat a block of them, well after the Grocery List spec's weeks.
const SLOTS = 4;
const FIRST_MONDAY = Date.UTC(2070, 0, 6);
const DAY = 86_400_000;

function ownMonday({ config, project, retry, repeatEachIndex }: TestInfo, slot: number): number {
  const projectIndex = config.projects.findIndex(({ name }) => name === project.name);
  const block = projectIndex + config.projects.length * (retry + 4 * repeatEachIndex);
  return FIRST_MONDAY + (slot + SLOTS * block) * 2 * 7 * DAY;
}

const isoDay = (time: number) => new Date(time).toISOString().slice(0, 10);

// Signs the page's context in as an editor and starts its clock, running, at noon on the
// Wednesday of `monday`'s week, so that week is the one the 3 s poll watches. A fixed time would
// stop the poll's own clock.
async function editorAt(page: Page, monday: number) {
  const wednesday = new Date(monday + 2 * DAY);
  await page.clock.install({
    time: new Date(wednesday.getUTCFullYear(), wednesday.getUTCMonth(), wednesday.getUTCDate(), 12),
  });
  const signedIn = await page.request.post("/api/session", {
    data: { credential: "fake:editor@example.com" },
  });
  expect(signedIn.ok(), "fake sign-in").toBe(true);
}

// Another editor's phone: a context of its own, as the project's device.
async function otherPhone(browser: Browser, testInfo: TestInfo) {
  const { baseURL, viewport, userAgent, deviceScaleFactor, isMobile, hasTouch, colorScheme } =
    testInfo.project.use;
  const context = await browser.newContext({
    baseURL,
    viewport,
    userAgent,
    deviceScaleFactor,
    isMobile,
    hasTouch,
    colorScheme,
    serviceWorkers: "block",
  });
  return context.newPage();
}

async function planOats(page: Page, monday: string) {
  const url = `/api/weeks/${monday}`;
  const { version } = await (await page.request.get(url)).json();
  const placed = await page.request.patch(url, {
    data: { version, operations: [{ op: "place", day: 0, recipe_id: OATS }] },
  });
  expect(placed.ok(), "place the oats").toBe(true);
}

const tick = (page: Page, name: string) =>
  page.getByRole("button", { name: `Bought ${name}`, exact: true });

const ticksOnServer = async (page: Page, monday: string): Promise<string[]> =>
  (await (await page.request.get(`/api/weeks/${monday}`)).json()).grocery_ticks;

test("a tick made offline shows at once, waits to sync, and syncs once back online", async ({
  page,
  context,
}, testInfo) => {
  const time = ownMonday(testInfo, 0);
  const monday = isoDay(time);
  await editorAt(page, time);
  await planOats(page, monday);
  await page.goto(`/week/${monday}/grocery`);
  await expect(tick(page, "berries")).toHaveAttribute("aria-pressed", "false");

  const banner = page.locator(".sync-banner");
  await context.setOffline(true);
  await tick(page, "berries").click();
  await expect(tick(page, "berries")).toHaveAttribute("aria-pressed", "true");
  await expect(banner).toContainText("1 change waiting to sync.");
  expect(await ticksOnServer(page, monday)).toEqual([]);

  await context.setOffline(false);
  await expect(banner).not.toContainText("waiting to sync");
  expect(await ticksOnServer(page, monday)).toEqual([`c:${BERRIES}|`]);
});

test("two editors tick at once, and each sees the other's tick by the poll", async ({
  page,
  browser,
}, testInfo) => {
  const time = ownMonday(testInfo, 1);
  const monday = isoDay(time);
  const other = await otherPhone(browser, testInfo);
  try {
    await editorAt(page, time);
    await editorAt(other, time);
    await planOats(page, monday);
    await page.goto(`/week/${monday}/grocery`);
    await other.goto(`/week/${monday}/grocery`);
    for (const phone of [page, other]) {
      await expect(tick(phone, "berries")).toHaveAttribute("aria-pressed", "false");
      await expect(tick(phone, "maple syrup")).toHaveAttribute("aria-pressed", "false");
    }

    // A mark on each page, gone if it reloads: the other's tick has to come by the poll, or by
    // the API's answer to this page's own tick when that came second.
    const mark = (phone: Page) => phone.evaluate(() => Object.assign(window, { unreloaded: true }));
    const unreloaded = (phone: Page) => phone.evaluate(() => "unreloaded" in window);
    await Promise.all([mark(page), mark(other)]);
    await Promise.all([tick(page, "berries").click(), tick(other, "maple syrup").click()]);

    // A poll every 3 s, with slack for a slow run.
    const poll = { timeout: 10_000 };
    await expect(tick(page, "maple syrup")).toHaveAttribute("aria-pressed", "true", poll);
    await expect(tick(other, "berries")).toHaveAttribute("aria-pressed", "true", poll);
    await expect(tick(page, "berries")).toHaveAttribute("aria-pressed", "true");
    await expect(tick(other, "maple syrup")).toHaveAttribute("aria-pressed", "true");
    expect(await unreloaded(page)).toBe(true);
    expect(await unreloaded(other)).toBe(true);
    // A tick is the item's key and the amount it was ticked at.
    const ticked = (await ticksOnServer(page, monday)).map((t) => t.split("|")[0]);
    expect(ticked.sort()).toEqual([`c:${BERRIES}`, `c:${MAPLE_SYRUP}`].sort());
  } finally {
    await other.context().close();
  }
});

// Stands in for Google Identity Services, as in the sign-in spec: its button signs in as an editor.
const fakeGoogle = `window.google = { accounts: { id: {
  initialize(config) { window.__gsi = config; },
  renderButton(parent) {
    const button = document.createElement("button");
    button.textContent = "Sign in with Google";
    button.onclick = () => window.__gsi.callback({ credential: "fake:editor@example.com" });
    parent.replaceChildren(button);
  },
} } };`;

test("a tick the API refuses once the session ended asks to sign in, and syncs after it", async ({
  page,
  context,
}, testInfo) => {
  await page.route("https://accounts.google.com/gsi/client", (route) =>
    route.fulfill({ contentType: "text/javascript", body: fakeGoogle }),
  );
  const time = ownMonday(testInfo, 2);
  const monday = isoDay(time);
  await editorAt(page, time);
  await planOats(page, monday);
  await page.goto(`/week/${monday}/grocery`);
  await expect(tick(page, "berries")).toHaveAttribute("aria-pressed", "false");

  await context.setOffline(true);
  await tick(page, "berries").click();
  // The session ends on the server, as when it expires, while the phone is offline.
  expect((await page.request.delete("/api/session")).ok(), "end the session").toBe(true);
  await context.setOffline(false);

  const banner = page.locator(".sync-banner");
  await banner.getByRole("link", { name: "Sign in to sync them." }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Editor sign-in" })).toBeVisible();
  await page.getByRole("button", { name: "Sign in with Google" }).click();
  await expect.poll(() => ticksOnServer(page, monday)).toEqual([`c:${BERRIES}|`]);
  await expect(banner).not.toContainText("waiting to sync");
});

test("a change the API refuses for good says so in a toast below the screen's own", async ({
  page,
}, testInfo) => {
  const time = ownMonday(testInfo, 3);
  const monday = isoDay(time);
  await editorAt(page, time);
  await planOats(page, monday);
  const towels = { text: "paper towels", canonical_id: null, store_category_id: "household" };
  const put = await page.request.put(`/api/weeks/${monday}/extras/towels`, { data: towels });
  expect(put.ok(), "add the towels").toBe(true);
  const reason = "That Extra can't be removed";
  await page.route("**/api/weeks/*/extras/*", (route) =>
    route.request().method() === "DELETE"
      ? route.fulfill({ status: 422, json: { detail: reason } })
      : route.fallback(),
  );
  await page.goto(`/week/${monday}/grocery`);

  await page.getByRole("button", { name: "Actions for paper towels" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Remove added" }).click();
  const removed = page.getByRole("status").filter({ hasText: "Removed the added paper towels." });
  const dropped = page
    .getByRole("status")
    .filter({ hasText: `1 offline change couldn’t be saved: ${reason}.` });
  await expect(removed).toBeVisible();
  await expect(dropped).toBeVisible();
  // The screen's toast moves up once Shell's ResizeObserver reports the dropped toast's height.
  await expect(async () => {
    const [above, below] = await Promise.all([removed.boundingBox(), dropped.boundingBox()]);
    expect(above && below, "both toasts have a box").toBeTruthy();
    if (!above || !below) return;
    expect(above.y + above.height).toBeLessThanOrEqual(below.y);
  }).toPass();
});

test("the account menu stops above the tab bar under a banner that wraps", async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 360, height: 560 });
  const signedIn = await page.request.post("/api/session", {
    data: { credential: "fake:editor@example.com" },
  });
  expect(signedIn.ok(), "fake sign-in").toBe(true);
  // Twelve ticks waiting to sync, whose replay never gets through.
  await page.route("**/api/weeks/*/ticks", (route) => route.abort("internetdisconnected"));
  await page.addInitScript(() => {
    const changes = Array.from({ length: 12 }, (_, i) => ({
      monday: "2070-01-06",
      tick: { op: "tick", tick: `x:${i}|` },
    }));
    localStorage.setItem("plateful.queue", JSON.stringify({ format: 1, changes }));
  });
  await page.goto("/recipes");
  await context.setOffline(true);
  const banner = page.locator(".sync-banner");
  await expect(banner).toHaveText("Offline — ticks will sync later. 12 changes waiting to sync.");
  const wraps = await banner.evaluate(
    (p) =>
      p.getBoundingClientRect().height > 1.5 * Number.parseFloat(getComputedStyle(p).lineHeight),
  );
  expect(wraps, "the banner wraps").toBe(true);

  await page.getByRole("button", { name: "Account" }).click();
  await expect(page.getByRole("menu", { name: "Account" })).toBeVisible();
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));
  const { menuLimit, tabBarTop } = await page.locator(".account-menu").evaluate((menu) => ({
    menuLimit:
      menu.getBoundingClientRect().top + Number.parseFloat(getComputedStyle(menu).maxHeight),
    tabBarTop: document.querySelector(".places")?.getBoundingClientRect().top ?? 0,
  }));
  expect(menuLimit).toBeLessThanOrEqual(tabBarTop);
});
