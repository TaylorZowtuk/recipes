import { expect, type Page, type Route, type TestInfo, test } from "@playwright/test";
import { stubCollection } from "./stubCollection";

// The local API's fake sign-in isn't on a deployed stack.
test.skip(!!process.env.E2E_BASE_URL, "needs the local API's fake sign-in");

// In WebKit, page.route stops seeing requests once a service worker registers.
test.use({ serviceWorkers: "block" });

// A test can end with a stubbed bundle in flight, whose response goes as the page closes.
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));

const CHICKEN = { id: "01K7SEED000000000000000001", title: "Lemon Herb Roast Chicken" };
const OATS = { id: "01K7SEED000000000000000003", title: "Overnight Oats" };
const SOUP = { id: "01K7SEED000000000000000004", title: "Tomato Lentil Soup" };
const BEANS = { id: "01K7SEED000000000000000007", title: "Garlic Butter Green Beans" };

// Each test has a slot here, and each project, retry and repeat a block of them, so nothing shares
// a week on the run's one API. A slot is two weeks wide, for › to reach the next. They start well
// after the Week Plan spec's weeks.
const SLOTS = 15;
const FIRST_MONDAY = Date.UTC(2040, 0, 2);
const DAY = 86_400_000;

function ownMonday({ config, project, retry, repeatEachIndex }: TestInfo, slot: number): number {
  const projectIndex = config.projects.findIndex(({ name }) => name === project.name);
  const block = projectIndex + config.projects.length * (retry + 4 * repeatEachIndex);
  return FIRST_MONDAY + (slot + SLOTS * block) * 2 * 7 * DAY;
}

const isoDay = (time: number) => new Date(time).toISOString().slice(0, 10);

// Signs in and stops the page's clock at noon on the Wednesday of a week only this test uses.
async function plan(page: Page, testInfo: TestInfo, slot: number) {
  const monday = ownMonday(testInfo, slot);
  const wednesday = new Date(monday + 2 * DAY);
  await page.clock.setFixedTime(
    new Date(wednesday.getUTCFullYear(), wednesday.getUTCMonth(), wednesday.getUTCDate(), 12),
  );
  const signedIn = await page.request.post("/api/session", {
    data: { credential: "fake:editor@example.com" },
  });
  expect(signedIn.ok(), "fake sign-in").toBe(true);
  return isoDay(monday);
}

// Places recipes on the week as another device would, one per day from Monday.
async function placeElsewhere(page: Page, monday: string, recipeIds: string[]) {
  const url = `/api/weeks/${monday}`;
  const { version } = await (await page.request.get(url)).json();
  const placed = await page.request.patch(url, {
    data: {
      version,
      operations: recipeIds.map((recipe_id, day) => ({ op: "place", day, recipe_id })),
    },
  });
  expect(placed.ok(), "place elsewhere").toBe(true);
}

const category = (page: Page, name: string) => page.getByRole("region", { name, exact: true });
const tick = (page: Page, name: string) =>
  page.getByRole("button", { name: `Bought ${name}`, exact: true });
const row = (page: Page, name: string) =>
  page.locator(".grocery-item").filter({ has: tick(page, name) });
const actions = (page: Page, name: string) =>
  page.getByRole("button", { name: `Actions for ${name}`, exact: true });
const staples = (page: Page) => page.locator(".grocery-staples");
const undo = (page: Page) => page.getByRole("button", { name: "Undo" });

// The seeded Canonical Ingredients the planned recipes use, by name.
const SALT = "01K7SEED0000000000000000CB";
const BERRIES = "01K7SEED0000000000000000CS";
const MAPLE_SYRUP = "01K7SEED0000000000000000CR";

type Ingredient = {
  id: string;
  version: number;
  pantry_staple: boolean;
  store_category_id: string;
};
type Operation =
  | { op: "set_pantry_staple"; pantry_staple: boolean }
  | { op: "set_store_category"; store_category_id: string };
type Edit = { version: number; operations: Operation[] };

// Canonical Ingredients are shared by every week and every project on the run's one API, so these
// tests change them only in their own page: the Collection bundle serves `changed` over the seeded
// ones, and the PATCH is answered from it, with a 409 at a stale version.
async function stubIngredients(page: Page, changed: Record<string, Partial<Ingredient>> = {}) {
  const stub = { changed, edits: [] as { id: string; edit: Edit }[] };
  let seeded: Ingredient[] = [];
  const current = (id: string) => ({
    ...(seeded.find((c) => c.id === id) as Ingredient),
    ...stub.changed[id],
  });
  const { move } = await stubCollection(
    page,
    () => stub.changed,
    (collection) => {
      seeded = collection.canonical_ingredients as Ingredient[];
      return { ...collection, canonical_ingredients: seeded.map(({ id }) => current(id)) };
    },
    () => false,
  );
  await page.route("**/api/canonical-ingredients/*", async (route) => {
    const edit: Edit = route.request().postDataJSON();
    const id = new URL(route.request().url()).pathname.split("/").at(-1) as string;
    stub.edits.push({ id, edit });
    const before = current(id);
    if (edit.version !== before.version) {
      move();
      return route.fulfill({ status: 409, json: { detail: "Version conflict" } });
    }
    const after = edit.operations.reduce(
      (c, operation) =>
        operation.op === "set_pantry_staple"
          ? { ...c, pantry_staple: operation.pantry_staple }
          : { ...c, store_category_id: operation.store_category_id },
      { ...before, version: before.version + 1 },
    );
    stub.changed = { ...stub.changed, [id]: after };
    await route.fulfill({ json: after });
  });
  return stub;
}

test("a week's Grocery List: combined, ticked off, kept through a reload, expanded", async ({
  page,
  context,
}, testInfo) => {
  const monday = await plan(page, testInfo, 0);
  await placeElsewhere(page, monday, [CHICKEN.id, SOUP.id, OATS.id, BEANS.id]);
  await page.goto("/week");
  await page.getByRole("link", { name: "Grocery List" }).click();
  await expect(page).toHaveURL(new RegExp(`/week/${monday}/grocery$`));
  await expect(page.getByRole("heading", { level: 1, name: "Grocery List" })).toBeVisible();
  await expect(page.getByText("This week", { exact: true })).toBeVisible();

  // Store Categories in the household's order, Other last.
  await expect(page.locator(".grocery-category h2")).toHaveText([
    "Produce",
    "Meat",
    "Aisles",
    "Spices",
    "Dairy",
    "Other",
  ]);
  // The chicken's 2 onions and the soup's 1, summed; berries only to taste.
  await expect(row(page, "onion")).toContainText("onion 3");
  await expect(row(page, "berries")).toContainText("to taste");
  // An unmatched line as written, with its recipe.
  await expect(row(page, "2 tbsp olive oil")).toContainText(CHICKEN.title);
  await expect(category(page, "Other")).toContainText("2 tbsp olive oil");

  const banner = page.locator(".grocery-not-ready");
  await expect(banner).toContainText("Not on the list until they’re Ready");
  await expect(banner.getByRole("link", { name: BEANS.title })).toHaveAttribute(
    "href",
    new RegExp(BEANS.id),
  );

  // Ticked from the keyboard, the berries sink from the start of Produce to its end, keeping
  // focus and saying so, and stay ticked after a reload.
  const produce = category(page, "Produce").locator(".grocery-item");
  await expect(produce.first()).toContainText("berries");
  await tick(page, "berries").focus();
  await page.keyboard.press("Enter");
  await expect(tick(page, "berries")).toHaveAttribute("aria-pressed", "true");
  await expect(produce.last()).toContainText("berries");
  await expect(tick(page, "berries")).toBeFocused();
  await expect(
    page.getByRole("status").filter({ hasText: "Bought berries, moved to the end of Produce" }),
  ).toBeAttached();
  await page.reload();
  await expect(tick(page, "berries")).toHaveAttribute("aria-pressed", "true");
  await expect(produce.last()).toContainText("berries");

  // Tapping the item, not its tick, shows each recipe's own amount and day.
  const onion = row(page, "onion").getByRole("button", { name: /^onion/ });
  await expect(onion).toHaveAttribute("aria-expanded", "false");
  await onion.click();
  await expect(onion).toHaveAttribute("aria-expanded", "true");
  const breakdown = row(page, "onion").locator(".grocery-breakdown li");
  await expect(breakdown).toHaveCount(2);
  await expect(breakdown.nth(0)).toContainText(CHICKEN.title);
  await expect(breakdown.nth(0)).toContainText(/Mon \d+ 2$/);
  await expect(breakdown.nth(1)).toContainText(SOUP.title);
  await expect(breakdown.nth(1)).toContainText(/Tue \d+ 1$/);

  // Unticked, the berries rise back.
  await tick(page, "berries").click();
  await expect(tick(page, "berries")).toHaveAttribute("aria-pressed", "false");
  await expect(produce.first()).toContainText("berries");
  await expect(
    page.getByRole("status").filter({ hasText: "berries back on the list" }),
  ).toBeAttached();

  // Ticks are queued, so offline a tick shows at once and waits to sync, then syncs once back online.
  const syncBanner = page.locator(".sync-banner");
  await context.setOffline(true);
  await tick(page, "berries").click();
  await expect(tick(page, "berries")).toHaveAttribute("aria-pressed", "true");
  await expect(syncBanner).toContainText("1 change waiting to sync.");
  await context.setOffline(false);
  await expect(syncBanner).not.toContainText("waiting to sync");
  await page.reload();
  await expect(tick(page, "berries")).toHaveAttribute("aria-pressed", "true");
});

test("a Pantry Staple waits in the footer, and Add puts it on the list as added", async ({
  page,
}, testInfo) => {
  await stubIngredients(page, { [SALT]: { pantry_staple: true } });
  const monday = await plan(page, testInfo, 3);
  await placeElsewhere(page, monday, [SOUP.id]);
  await page.goto(`/week/${monday}/grocery`);
  await expect(row(page, "onion")).toBeVisible();
  await expect(tick(page, "salt")).toHaveCount(0);

  // Folded away until opened.
  const summary = staples(page).getByText("Pantry staples (1)");
  await expect(summary).toBeVisible();
  const add = page.getByRole("button", { name: "Add salt" });
  await expect(add).toBeHidden();
  await summary.click();
  const box = await add.boundingBox();
  expect(box?.height).toBeGreaterThanOrEqual(50);
  // The staple's own Extra id, so another phone adding it too sets the same Extra.
  const put = page.waitForRequest((r) => r.method() === "PUT" && r.url().includes("/extras/"));
  await add.click();
  expect(new URL((await put).url()).pathname).toBe(`/api/weeks/${monday}/extras/staple-${SALT}`);
  await expect(category(page, "Spices")).toContainText("salt");
  await expect(row(page, "salt")).toContainText("+ added");
  await expect(staples(page)).toHaveCount(0);

  // Removing what was added puts it back in the footer, and Undo adds it again.
  await actions(page, "salt").click();
  await page.getByRole("dialog").getByRole("button", { name: "Remove added" }).click();
  await expect(tick(page, "salt")).toHaveCount(0);
  await expect(staples(page)).toContainText("Pantry staples (1)");
  await expect(
    page.getByRole("status").filter({ hasText: "Removed the added salt." }),
  ).toBeVisible();
  await undo(page).click();
  await expect(row(page, "salt")).toContainText("+ added");
  await expect(staples(page)).toHaveCount(0);
  await page.reload();
  await expect(row(page, "salt")).toContainText("+ added");
});

test("an Extra the Wording Cache knows joins its ingredient; another asks for its category", async ({
  page,
  context,
}, testInfo) => {
  const monday = await plan(page, testInfo, 4);
  await placeElsewhere(page, monday, [OATS.id]);
  await page.goto(`/week/${monday}/grocery`);
  const field = page.getByRole("textbox", { name: "Add to the list" });
  const add = page.getByRole("button", { name: "Add", exact: true });

  // "garlic cloves" is a confirmed wording of garlic, so it goes under garlic's Produce.
  await field.fill("6 garlic cloves");
  await add.click();
  await expect(category(page, "Produce")).toContainText("garlic");
  await expect(row(page, "garlic")).toContainText("+ added · 6 garlic cloves");
  await expect(field).toHaveValue("");

  // Nothing knows paper towels, so it asks first.
  await field.fill("paper towels");
  await add.click();
  const choose = page.getByRole("combobox", { name: "Store Category for “paper towels”" });
  await expect(choose).toBeFocused();
  await expect(category(page, "Household")).toHaveCount(0);
  await choose.selectOption({ label: "Household" });
  await add.click();
  await expect(category(page, "Household")).toContainText("paper towels");
  await expect(field).toHaveValue("");
  await expect(choose).toHaveCount(0);

  // A text-only Extra moves category for this week, and Undo moves it back.
  await actions(page, "paper towels").click();
  const sheet = page.getByRole("dialog");
  await expect(sheet.getByRole("button", { name: "Always have this (pantry staple)" })).toHaveCount(
    0,
  );
  await sheet.getByRole("button", { name: "Move to category…" }).click();
  await sheet.getByText("Aisles", { exact: true }).click();
  await sheet.getByRole("button", { name: "Move" }).click();
  await expect(category(page, "Aisles")).toContainText("paper towels");
  await expect(category(page, "Household")).toHaveCount(0);
  await undo(page).click();
  await expect(category(page, "Household")).toContainText("paper towels");
  await page.reload();
  await expect(category(page, "Household")).toContainText("paper towels");
  await expect(tick(page, "paper towels")).toBeEnabled();

  // Extras are queued, so they stay on offline.
  await context.setOffline(true);
  await expect(
    page.getByText(
      "You’re offline. Ticks and added items sync later; the rest waits until you’re back.",
    ),
  ).toBeVisible();
  await expect(add).toBeEnabled();
  await expect(actions(page, "paper towels")).toBeEnabled();
  await context.setOffline(false);

  // While Plateful updates, the note says what still works, as offline.
  await page.route("**/api/sync*", async (route) => {
    const sync = await (await route.fetch()).json();
    await route.fulfill({ json: { ...sync, read_only: "updating" } });
  });
  await page.reload();
  await expect(
    page.getByText(
      "Editing is paused while Plateful updates. Ticks and added items sync later; the rest waits until it’s done.",
    ),
  ).toBeVisible();
  await expect(add).toBeEnabled();
});

// The API's Store Category suggestion is stubbed: with no Groq key the local API never has one.
// What it was asked is every request the page made, including those offline, which never reach
// the route.
async function stubSuggestion(page: Page, answer: () => Parameters<Route["fulfill"]>[0]) {
  const asked: string[] = [];
  page.on("request", (request) => {
    if (request.url().endsWith("/api/extras/store-category"))
      asked.push(request.postDataJSON().text);
  });
  await page.route("**/api/extras/store-category", (route) => route.fulfill(answer()));
  return asked;
}

// Stops the page's timers, so a test decides when typing has paused.
async function pauseTimers(page: Page) {
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));
}

// Runs the paused timers well past the pause typing takes before it asks (SUGGEST_PAUSE_MS),
// then gives any request that started a moment to reach `asked`.
async function pastThePause(page: Page) {
  await page.clock.runFor(1000);
  await page.waitForTimeout(500);
}

test("an unmatched Extra has the suggested Store Category chosen, so one Add saves it", async ({
  page,
}, testInfo) => {
  const monday = await plan(page, testInfo, 12);
  await placeElsewhere(page, monday, [OATS.id]);
  let answer: Parameters<Route["fulfill"]>[0] = { json: { store_category_id: "household" } };
  const asked = await stubSuggestion(page, () => answer);
  await page.goto(`/week/${monday}/grocery`);
  const field = page.getByRole("textbox", { name: "Add to the list" });
  const add = page.getByRole("button", { name: "Add", exact: true });

  // Text the Wording Cache knows doesn't ask.
  await expect(field).toBeEnabled();
  await pauseTimers(page);
  await field.fill("6 garlic cloves");
  await pastThePause(page);
  expect(asked).toEqual([]);
  await page.clock.resume();
  await add.click();
  await expect(row(page, "garlic")).toContainText("+ added · 6 garlic cloves");

  await field.fill("dish soap");
  const choose = page.getByRole("combobox", { name: "Store Category for “dish soap”" });
  await expect(choose).toHaveValue("household");
  await expect(field).toBeFocused();
  await add.click();
  await expect(category(page, "Household")).toContainText("dish soap");
  await expect(choose).toHaveCount(0);
  expect(asked).toEqual(["dish soap"]);

  // With no suggestion, or a failed call, it asks on Add as before.
  for (const without of [
    { json: { store_category_id: null } },
    { status: 500, json: { detail: "x" } },
  ]) {
    answer = without;
    const before = asked.length;
    await field.fill("sponges");
    await expect.poll(() => asked.length).toBe(before + 1);
    const empty = page.getByRole("combobox", { name: "Store Category for “sponges”" });
    await expect(empty).toHaveCount(0);
    await add.click();
    await expect(empty).toBeFocused();
    await expect(empty).toHaveValue("");
    await field.fill("");
  }
});

test("offline, an Extra's text asks for no Store Category, and Add still saves it", async ({
  page,
  context,
}, testInfo) => {
  const monday = await plan(page, testInfo, 13);
  await placeElsewhere(page, monday, [OATS.id]);
  const asked = await stubSuggestion(page, () => ({ json: { store_category_id: "household" } }));
  await page.goto(`/week/${monday}/grocery`);
  const field = page.getByRole("textbox", { name: "Add to the list" });
  const add = page.getByRole("button", { name: "Add", exact: true });

  await expect(field).toBeEnabled();
  await context.setOffline(true);
  await pauseTimers(page);
  await field.fill("dish soap");
  await pastThePause(page);
  expect(asked).toEqual([]);
  await expect(page.getByRole("combobox")).toHaveCount(0);

  // Extras are queued, so Add asks for the Store Category as before and the Extra shows at once.
  await page.clock.resume();
  await add.click();
  const choose = page.getByRole("combobox", { name: "Store Category for “dish soap”" });
  await expect(choose).toBeFocused();
  await expect(choose).toHaveValue("");
  await choose.selectOption({ label: "Household" });
  await add.click();
  await expect(category(page, "Household")).toContainText("dish soap");

  // Back online it syncs, and new text asks again.
  await context.setOffline(false);
  await expect(page.locator(".sync-banner")).not.toContainText("waiting to sync");
  await field.fill("sponges");
  await expect(page.getByRole("combobox", { name: "Store Category for “sponges”" })).toHaveValue(
    "household",
  );
  expect(asked).toEqual(["sponges"]);
  await page.reload();
  await expect(category(page, "Household")).toContainText("dish soap");
});

test("while Plateful updates, an Extra's text asks for no Store Category", async ({
  page,
}, testInfo) => {
  const monday = await plan(page, testInfo, 14);
  await placeElsewhere(page, monday, [OATS.id]);
  const asked = await stubSuggestion(page, () => ({ json: { store_category_id: "household" } }));
  await page.route("**/api/sync*", async (route) => {
    const sync = await (await route.fetch()).json();
    await route.fulfill({ json: { ...sync, read_only: "updating" } });
  });
  await page.goto(`/week/${monday}/grocery`);
  const field = page.getByRole("textbox", { name: "Add to the list" });

  await expect(page.getByText("Editing is paused while Plateful updates.")).toBeVisible();
  await pauseTimers(page);
  await field.fill("dish soap");
  await pastThePause(page);
  expect(asked).toEqual([]);
  await expect(page.getByRole("combobox")).toHaveCount(0);

  await page.clock.resume();
  await page.getByRole("button", { name: "Add", exact: true }).click();
  const choose = page.getByRole("combobox", { name: "Store Category for “dish soap”" });
  await expect(choose).toBeFocused();
  await expect(choose).toHaveValue("");
});

// Asking is for editors only, and the Demo sends nothing to the API.
test("a visitor's Demo Extra asks for no Store Category", async ({ page }) => {
  const asked = await stubSuggestion(page, () => ({ json: { store_category_id: "household" } }));
  await page.goto("/week/2040-01-02/grocery");
  const field = page.getByRole("textbox", { name: "Add to the list" });

  await expect(page.getByText("Demo — changes aren’t saved")).toBeVisible();
  await expect(field).toBeEnabled();
  await pauseTimers(page);
  await field.fill("dish soap");
  await pastThePause(page);
  expect(asked).toEqual([]);
  await expect(page.getByRole("combobox")).toHaveCount(0);
});

test("the add field keeps focus through each Extra added with Enter", async ({
  page,
}, testInfo) => {
  const monday = await plan(page, testInfo, 10);
  await placeElsewhere(page, monday, [OATS.id]);
  await page.goto(`/week/${monday}/grocery`);
  const field = page.getByRole("textbox", { name: "Add to the list" });

  // So a phone's keyboard stays up between items.
  await field.fill("6 garlic cloves");
  await field.press("Enter");
  await expect(row(page, "garlic")).toContainText("+ added · 6 garlic cloves");
  await expect(field).toHaveValue("");
  await expect(field).toBeFocused();

  // Even after an item's actions opened and closed, focus stays put rather than going back to them.
  await actions(page, "berries").click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(actions(page, "berries")).toBeFocused();
  await field.click();
  await field.fill("2 cups berries");
  await field.press("Enter");
  await expect(row(page, "berries")).toContainText("+ added · 2 cups berries");
  await expect(field).toHaveValue("");
  await expect(field).toBeFocused();
});

test("an Extra the API refuses says why", async ({ page }, testInfo) => {
  const monday = await plan(page, testInfo, 11);
  await placeElsewhere(page, monday, [OATS.id]);
  const full = "A week's Grocery List holds at most 200 Extras: remove one first";
  await page.route("**/api/weeks/*/extras/*", (route) =>
    route.fulfill({ status: 422, json: { detail: full } }),
  );
  await page.goto(`/week/${monday}/grocery`);
  const field = page.getByRole("textbox", { name: "Add to the list" });
  await field.fill("6 garlic cloves");
  await field.press("Enter");
  await expect(page.getByRole("status").filter({ hasText: full })).toBeVisible();
  await expect(page.getByText("+ added · 6 garlic cloves")).toHaveCount(0);
});

test("an Extra's text stops at the API's 200 characters, and long text wraps", async ({
  page,
}, testInfo) => {
  const monday = await plan(page, testInfo, 7);
  await placeElsewhere(page, monday, [OATS.id]);
  await page.goto(`/week/${monday}/grocery`);
  const field = page.getByRole("textbox", { name: "Add to the list" });
  await expect(field).toHaveAttribute("maxlength", "200");

  // One unbroken word, as long as the API takes, wraps instead of scrolling the page sideways.
  const long = "x".repeat(200);
  await field.fill(long);
  await page.getByRole("button", { name: "Add", exact: true }).click();
  const choose = page.getByRole("combobox", { name: `Store Category for “${long}”` });
  await expect(choose).toBeFocused();
  const sideways = () =>
    page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
  expect(await sideways()).toBe(false);
  await choose.selectOption({ label: "Household" });
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(category(page, "Household")).toContainText(long);
  expect(await sideways()).toBe(false);
  // Its action sheet's title wraps too.
  await actions(page, long).click();
  const title = page.getByRole("dialog").getByRole("heading", { name: long });
  await expect(title).toBeVisible();
  expect(await title.evaluate((h) => h.scrollWidth <= h.clientWidth)).toBe(true);
  expect(await sideways()).toBe(false);
});

test("an item made a Pantry Staple from its actions leaves the list until Undo", async ({
  page,
}, testInfo) => {
  const stub = await stubIngredients(page);
  const monday = await plan(page, testInfo, 5);
  await placeElsewhere(page, monday, [OATS.id]);
  await page.goto(`/week/${monday}/grocery`);
  await expect(staples(page)).toHaveCount(0);
  await actions(page, "berries").click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Always have this (pantry staple)" })
    .click();
  await expect(tick(page, "berries")).toHaveCount(0);
  await expect(staples(page)).toContainText("Pantry staples (1)");
  await expect(
    page.getByRole("status").filter({ hasText: "berries is a Pantry Staple now, so it’s off" }),
  ).toBeVisible();
  // Its actions button went with it, so focus goes to the add field.
  await expect(page.getByRole("textbox", { name: "Add to the list" })).toBeFocused();
  await undo(page).click();
  await expect(row(page, "berries")).toBeVisible();
  await expect(staples(page)).toHaveCount(0);
  expect(stub.edits).toEqual([
    {
      id: BERRIES,
      edit: { version: 1, operations: [{ op: "set_pantry_staple", pantry_staple: true }] },
    },
    {
      id: BERRIES,
      edit: { version: 2, operations: [{ op: "set_pantry_staple", pantry_staple: false }] },
    },
  ]);
});

test("an item with an Extra made a Pantry Staple stays on this week's list", async ({
  page,
}, testInfo) => {
  await stubIngredients(page);
  const monday = await plan(page, testInfo, 8);
  await placeElsewhere(page, monday, [OATS.id]);
  await page.goto(`/week/${monday}/grocery`);
  await page.getByRole("textbox", { name: "Add to the list" }).fill("2 cups berries");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(row(page, "berries")).toContainText("+ added · 2 cups berries");
  await actions(page, "berries").click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Always have this (pantry staple)" })
    .click();
  await expect(
    page.getByRole("status").filter({
      hasText: "berries is a Pantry Staple now. What you added stays on this week’s list.",
    }),
  ).toBeVisible();
  await expect(row(page, "berries")).toContainText("+ added · 2 cups berries");
  await expect(staples(page)).toHaveCount(0);
  await expect(actions(page, "berries")).toBeFocused();
});

test("an item made a Pantry Staple on another device first says so, with no Undo", async ({
  page,
}, testInfo) => {
  const stub = await stubIngredients(page);
  const monday = await plan(page, testInfo, 9);
  await placeElsewhere(page, monday, [OATS.id]);
  await page.goto(`/week/${monday}/grocery`);
  await expect(row(page, "berries")).toBeVisible();
  await actions(page, "berries").click();
  // Another device makes berries a Pantry Staple, past the version this page read.
  stub.changed = { [BERRIES]: { version: 5, pantry_staple: true } };
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Always have this (pantry staple)" })
    .click();
  await expect(page.getByRole("status").filter({ hasText: "another device" })).toBeVisible();
  await expect(undo(page)).toHaveCount(0);
  // The Collection reloaded, so the other device's change shows.
  await expect(tick(page, "berries")).toHaveCount(0);
  await expect(staples(page)).toContainText("Pantry staples (1)");
  expect(stub.edits).toHaveLength(1);
});

test("an item moved to another category from its actions moves back on Undo", async ({
  page,
}, testInfo) => {
  const stub = await stubIngredients(page);
  const monday = await plan(page, testInfo, 6);
  await placeElsewhere(page, monday, [OATS.id]);
  await page.goto(`/week/${monday}/grocery`);
  await expect(category(page, "Aisles")).toContainText("maple syrup");
  await actions(page, "maple syrup").click();
  const sheet = page.getByRole("dialog");
  await sheet.getByRole("button", { name: "Move to category…" }).click();
  // The button that opened the choices is gone, so focus is on the current one.
  await expect(sheet.getByRole("radio", { name: "Aisles" })).toBeFocused();
  await sheet.getByText("Dairy", { exact: true }).click();
  await sheet.getByRole("button", { name: "Move" }).click();
  await expect(category(page, "Dairy")).toContainText("maple syrup");
  await expect(category(page, "Aisles")).not.toContainText("maple syrup");
  // Focus follows the item to its new category.
  await expect(actions(page, "maple syrup")).toBeFocused();
  await expect(
    page.getByRole("status").filter({ hasText: "Moved maple syrup to Dairy." }),
  ).toBeVisible();
  await undo(page).click();
  await expect(category(page, "Aisles")).toContainText("maple syrup");
  await expect(category(page, "Dairy")).not.toContainText("maple syrup");
  expect(stub.edits.map(({ id, edit }) => [id, edit.version, edit.operations])).toEqual([
    [MAPLE_SYRUP, 1, [{ op: "set_store_category", store_category_id: "dairy" }]],
    [MAPLE_SYRUP, 2, [{ op: "set_store_category", store_category_id: "aisles" }]],
  ]);
});

test("Back from next week's Grocery List returns to next week", async ({ page }, testInfo) => {
  await plan(page, testInfo, 2);
  await page.goto("/week");
  // The household's week, not a visitor's Demo while the session loads.
  await expect(page.getByRole("link", { name: "Grocery List" })).toBeVisible();
  await page.getByRole("button", { name: "Next week" }).click();
  await expect(page.getByText("Next week", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Grocery List" }).click();
  await expect(page.getByText("Nothing planned this week.")).toBeVisible();
  await expect(page.getByText("Next week", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Back" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Week Plan" })).toBeVisible();
  await expect(page.getByText("Next week", { exact: true })).toBeVisible();
});

test("an empty week says nothing is planned", async ({ page }, testInfo) => {
  const monday = await plan(page, testInfo, 1);
  await page.goto(`/week/${monday}/grocery`);
  await expect(page.getByText("Nothing planned this week.")).toBeVisible();
});
