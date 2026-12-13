import { expect, type Page, type TestInfo, test } from "@playwright/test";

// The local API's fake sign-in isn't on a deployed stack.
test.skip(!!process.env.E2E_BASE_URL, "needs the local API's fake sign-in");

// In WebKit, page.route stops seeing requests once a service worker registers.
test.use({ serviceWorkers: "block" });

// A test can end with a stubbed response in flight, whose response goes as the page closes.
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));

const OATS = "01K7SEED000000000000000003";

// An editor's phone polls only this week and next, as its clock tells, so each test's page clock
// starts in a week only that test uses. Each test has a slot here, and each project, retry and
// repeat a block of them, well after the Live sync spec's weeks.
const SLOTS = 2;
const FIRST_MONDAY = Date.UTC(2080, 0, 1);
const DAY = 86_400_000;

function ownMonday({ config, project, retry, repeatEachIndex }: TestInfo, slot: number): string {
  const projectIndex = config.projects.findIndex(({ name }) => name === project.name);
  const block = projectIndex + config.projects.length * (retry + 4 * repeatEachIndex);
  return new Date(FIRST_MONDAY + (slot + SLOTS * block) * 2 * 7 * DAY).toISOString().slice(0, 10);
}

async function signIn(page: Page) {
  const signedIn = await page.request.post("/api/session", {
    data: { credential: "fake:editor@example.com" },
  });
  expect(signedIn.ok(), "fake sign-in").toBe(true);
}

// Signs in, plans the oats on `monday` and starts the page's clock, running, at noon on that
// week's Wednesday, so it's the week the Grocery List's 3 s poll watches.
async function editorWithOats(page: Page, monday: string) {
  const [year, month, day] = monday.split("-").map(Number) as [number, number, number];
  await page.clock.install({ time: new Date(year, month - 1, day + 2, 12) });
  await signIn(page);
  const url = `/api/weeks/${monday}`;
  const { version } = await (await page.request.get(url)).json();
  const placed = await page.request.patch(url, {
    data: { version, operations: [{ op: "place", day: 0, recipe_id: OATS }] },
  });
  expect(placed.ok(), "place the oats").toBe(true);
}

// `/api/sync` answers as the API does during an Updating window while `updating()` holds.
async function routeUpdating(page: Page, updating: () => boolean) {
  await page.route("**/api/sync*", async (route) => {
    const sync = await (await route.fetch()).json();
    await route.fulfill({ json: { ...sync, read_only: updating() ? "updating" : sync.read_only } });
  });
}

const UPDATING = { status: 503, headers: { "Retry-After": "120" }, json: { detail: "updating" } };
const banner = (page: Page) => page.locator(".sync-banner");
const tick = (page: Page, name: string) =>
  page.getByRole("button", { name: `Bought ${name}`, exact: true });
const actions = (page: Page, name: string) =>
  page.getByRole("button", { name: `Actions for ${name}`, exact: true });

test("while Plateful updates, an editor's edits are off but a tick waits to sync", async ({
  page,
}, testInfo) => {
  const monday = ownMonday(testInfo, 0);
  await editorWithOats(page, monday);
  let updating = true;
  await routeUpdating(page, () => updating);
  await page.route("**/api/weeks/*/ticks", (route) =>
    updating ? route.fulfill(UPDATING) : route.continue(),
  );
  await page.goto(`/week/${monday}/grocery`);

  await expect(banner(page)).toHaveText("Updating — editing is back in a few minutes.");
  await expect(actions(page, "berries")).toBeDisabled();
  await tick(page, "berries").click();
  await expect(tick(page, "berries")).toHaveAttribute("aria-pressed", "true");
  await expect(banner(page)).toHaveText(
    "Updating — editing is back in a few minutes. 1 change waiting to sync.",
  );

  updating = false;
  await expect(banner(page)).toBeEmpty();
  await expect(actions(page, "berries")).toBeEnabled();
});

test("once the sync poll fails online, as when the kill switch trips, edits are off", async ({
  page,
}, testInfo) => {
  const monday = ownMonday(testInfo, 1);
  await editorWithOats(page, monday);
  let throttled = false;
  await page.route("**/api/sync*", (route) =>
    throttled ? route.fulfill({ status: 429, body: "" }) : route.continue(),
  );
  await page.goto(`/week/${monday}/grocery`);
  await expect(actions(page, "berries")).toBeEnabled();

  throttled = true;
  await expect(banner(page)).toHaveText("Editing is paused.");
  await expect(actions(page, "berries")).toBeDisabled();
  await expect(
    page.getByRole("main").locator(".screen-note", { hasText: "Editing is paused." }),
  ).toBeVisible();
});

test("a write refused as Plateful starts updating shows the banner at once", async ({ page }) => {
  await signIn(page);
  let updating = false;
  await routeUpdating(page, () => updating);
  await page.route("**/api/canonical-ingredients/*", (route) => route.fulfill(UPDATING));
  await page.goto("/kitchen-settings");
  const salt = page.getByRole("button", { name: "Pantry Staple sea salt" });
  await expect(salt).toBeEnabled();
  await expect(banner(page)).toBeEmpty();

  // The window opened after the last poll, which isn't due for a minute.
  updating = true;
  await salt.click();
  await expect(banner(page)).toHaveText("Updating — editing is back in a few minutes.");
  await expect(salt).toBeDisabled();
});

test("a visitor sees no banner while Plateful updates", async ({ page }) => {
  await routeUpdating(page, () => true);
  const polled = page.waitForResponse("**/api/sync*");
  await page.goto("/recipes");
  await polled;
  await expect(page.getByRole("list", { name: "Recipes" })).toBeVisible();
  await expect(banner(page)).toHaveCount(0);
});
