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
const SLOTS = 2;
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
