import { expect, type Locator, type Page, type Route, type TestInfo, test } from "@playwright/test";

// The local API's fake sign-in and fake web (backend/src/recipes/local.py) aren't on a deployed stack.
test.skip(!!process.env.E2E_BASE_URL, "needs the local API's fake sign-in and fake web");

// In WebKit, page.route stops seeing requests once a service worker registers.
test.use({ serviceWorkers: "block" });

const NOODLES = "Sesame Noodles with Crispy Tofu";
const NOODLES_PATH = "/recipes/01K7SEED000000000000000002/sesame-noodles-with-crispy-tofu";
const NOODLES_ID = "01K7SEED000000000000000002";

// Each test has a slot here, and each project, retry and repeat a block of them, so nothing shares
// a week on the run's one API. A slot is four weeks wide, for ‹ and › to reach the weeks around it.
const SLOTS = 20;
const FIRST_MONDAY = Date.UTC(2030, 0, 7);
const DAY = 86_400_000;

function ownMonday({ config, project, retry, repeatEachIndex }: TestInfo, slot: number): number {
  const projectIndex = config.projects.findIndex(({ name }) => name === project.name);
  const block = projectIndex + config.projects.length * (retry + 4 * repeatEachIndex);
  return FIRST_MONDAY + (slot + SLOTS * block) * 4 * 7 * DAY;
}

const isoDay = (time: number) => new Date(time).toISOString().slice(0, 10);

// Signs in and stops the page's clock at noon on the Wednesday of a week only this test uses, so
// Monday and Tuesday are past, and today is the same weekday however the suite is run.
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

// Writes to the week as another device would.
async function placeElsewhere(page: Page, monday: string, day: number, recipe_id = NOODLES_ID) {
  const url = `/api/weeks/${monday}`;
  const { version } = await (await page.request.get(url)).json();
  const placed = await page.request.patch(url, {
    data: { version, operations: [{ op: "place", day, recipe_id }] },
  });
  expect(placed.ok(), "place elsewhere").toBe(true);
}

const day = (page: Page, name: string) =>
  page.getByRole("region", { name: new RegExp(`^${name} \\d+`) });
const add = (scope: Locator) => scope.getByRole("button", { name: /^\+ Add/ });
const scale = (scope: Locator, title = NOODLES) =>
  scope.getByRole("button", { name: new RegExp(`^Scale ${title}`) });
const remove = (scope: Locator, title = NOODLES) =>
  scope.getByRole("button", { name: new RegExp(`^Remove ${title}`) });
const daySheet = (page: Page) => page.getByRole("dialog", { name: /^Add to a day/ });
const dayRow = (sheet: Locator, name: string) =>
  sheet.getByRole("button", { name: new RegExp(` ${name} \\d+$`) });
const cardButton = (page: Page, title = NOODLES) =>
  page.getByRole("list", { name: "Recipes" }).getByRole("button", { name: new RegExp(title) });

async function expectTapTarget(target: Locator) {
  const box = await target.boundingBox();
  expect(box?.width).toBeGreaterThanOrEqual(44);
  expect(box?.height).toBeGreaterThanOrEqual(44);
}

async function expectNoSidewaysScroll(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}

// Answers every PATCH only once `release` is called, so a second tap really lands mid-write.
async function holdWrites(page: Page) {
  const writes: string[] = [];
  let release = () => {};
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/weeks/*", async (route) => {
    if (route.request().method() === "PATCH") {
      writes.push(route.request().postData() ?? "");
      await released;
    }
    await route.continue();
  });
  return { writes, release };
}

// Two presses of the mouse where the first one was, as a person's double-click lands, wherever the
// rows have moved to by the second.
async function doubleClick(page: Page, target: Locator) {
  await target.click({ trial: true });
  const box = await target.boundingBox();
  if (!box) throw new Error("nothing to double-click");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.up();
  await page.waitForTimeout(150);
  await page.mouse.down({ clickCount: 2 });
  await page.mouse.up({ clickCount: 2 });
}

async function pick(page: Page, target: Locator, title = NOODLES) {
  await add(target).click();
  const picker = page.getByRole("dialog", { name: /Pick a recipe/ });
  await picker.getByRole("searchbox").fill(title.slice(0, 12).toLowerCase());
  await picker.getByRole("button", { name: title }).click();
  await expect(picker).toBeHidden();
}

test("plan a day: add a recipe, change its scale, keep it through a reload, remove it", async ({
  page,
}, testInfo) => {
  await plan(page, testInfo, 0);
  await page.goto("/week");
  await expect(page.getByRole("heading", { level: 1, name: "Week Plan" })).toBeVisible();
  await expect(page.getByText("This week", { exact: true })).toBeVisible();

  const thursday = day(page, "Thu");
  await expect(thursday).toContainText("Free");
  await expectTapTarget(add(thursday));

  await add(thursday).click();
  const picker = page.getByRole("dialog", { name: /Pick a recipe/ });
  await expect(picker).toContainText("Pick a recipe for Thu");
  const search = picker.getByRole("searchbox", { name: "Search recipe titles" });
  await search.fill("no recipe is called this");
  await expect(picker.getByRole("button", { name: NOODLES })).toBeHidden();
  await search.fill("sesame");
  await picker.getByRole("button", { name: NOODLES }).click();
  await expect(picker).toBeHidden();
  await expect(add(thursday)).toBeFocused();

  // The title links to the recipe, and the scale starts at 1×.
  await expect(thursday.getByRole("link", { name: NOODLES })).toHaveAttribute("href", NOODLES_PATH);
  await expect(thursday).not.toContainText("Free");
  await expect(scale(thursday)).toHaveText("1×");
  await expectTapTarget(scale(thursday));
  await expectTapTarget(remove(thursday));
  await expectNoSidewaysScroll(page);

  await scale(thursday).click();
  const scales = page.getByRole("dialog", { name: new RegExp(NOODLES) });
  await expect(scales.getByRole("button")).toHaveText(["½×", "1×", "1½×", "2×", "3×", "Cancel"]);
  await expect(scales.getByRole("button", { name: "1×", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await scales.getByRole("button", { name: "1½×" }).click();
  await expect(scale(thursday)).toHaveText("1½×");

  await page.reload();
  await expect(scale(thursday)).toHaveText("1½×");
  await expect(thursday.getByRole("link", { name: NOODLES })).toBeVisible();

  await remove(thursday).click();
  await expect(thursday.getByRole("link", { name: NOODLES })).toBeHidden();
  await expect(thursday).toContainText("Free");
  await expect(add(thursday)).toBeFocused();

  await page.reload();
  await expect(thursday).toContainText("Free");
});

const TACO = "Smoky Taco Seasoning";
const TACO_PATH = "/recipes/01K7SEED000000000000000006/smoky-taco-seasoning";
const SEASONING_SALT = "Everyday Seasoning Salt";
const batchChip = (scope: Locator, title: string) =>
  scope.getByRole("button", { name: new RegExp(`^Batch Size of ${title}, now `) });

test("a Ratio Recipe goes on a day at a Batch Size asked for, which its chip changes and its link opens at", async ({
  page,
}, testInfo) => {
  await plan(page, testInfo, 18);
  await page.goto("/week");

  // Cancelling the ask places nothing.
  const wednesday = day(page, "Wed");
  await pick(page, wednesday, TACO);
  const ask = page.getByRole("dialog", { name: new RegExp(TACO) });
  await expect(ask).toContainText(/How much to make on Wed \d+\?/);
  await ask.getByRole("button", { name: "Cancel" }).click();
  await expect(ask).toBeHidden();
  await expect(wednesday).toContainText("Free");

  const thursday = day(page, "Thu");
  await pick(page, thursday, TACO);
  await expect(ask.getByRole("combobox", { name: "Unit" }).locator("option")).toHaveText([
    "tsp",
    "tbsp",
    "cup",
    "ml",
    "l",
  ]);
  await expectNoSidewaysScroll(page);
  await ask.getByRole("button", { name: /^Add to Thu/ }).click();
  await expect(ask.getByRole("alert")).toHaveText(
    "Type how much to make, from 0.001 to 10,000, such as 6, 1.5 or 1 1/2.",
  );
  await ask.getByRole("textbox", { name: "Amount" }).fill("9 1/2");
  await ask.getByRole("combobox", { name: "Unit" }).selectOption("tbsp");
  await ask.getByRole("button", { name: /^Add to Thu/ }).click();
  await expect(ask).toBeHidden();
  await expect(batchChip(thursday, TACO)).toHaveText("9½ tbsp");
  await expectTapTarget(batchChip(thursday, TACO));

  // The chip changes the Batch Size, which a reload keeps.
  await batchChip(thursday, TACO).click();
  const change = page.getByRole("dialog", { name: new RegExp(TACO) });
  await expect(change.getByRole("textbox", { name: "Amount" })).toHaveValue("9½");
  await expect(change.getByRole("combobox", { name: "Unit" })).toHaveValue("tbsp");
  await change.getByRole("textbox", { name: "Amount" }).fill("19");
  await change.getByRole("button", { name: "Save" }).click();
  await expect(batchChip(thursday, TACO)).toHaveText("19 tbsp");
  await page.reload();
  await expect(batchChip(thursday, TACO)).toHaveText("19 tbsp");

  // Opened from the day, the recipe starts at the entry's Batch Size: 2 tbsp a part.
  const link = thursday.getByRole("link", { name: TACO });
  await expect(link).toHaveAttribute("href", `${TACO_PATH}?batch=19+tbsp`);
  await link.click();
  await expect(page.getByRole("button", { name: /^Adjust/ })).toHaveText("Adjust · 19 tbsp");
  await expect(
    page
      .getByRole("tabpanel", { name: "Ingredients" })
      .getByRole("listitem")
      .filter({ hasText: "chili powder" })
      .locator(".ingredient-amount"),
  ).toHaveText("6 tbsp");
});

test("a blend with a default Batch Size goes on a day at it, and the day sheet asks for one otherwise", async ({
  page,
}, testInfo) => {
  const monday = await plan(page, testInfo, 19);
  await page.goto("/recipes");
  await cardButton(page, SEASONING_SALT).click();
  const sheet = daySheet(page);
  await dayRow(sheet, "Fri").click();
  await expect(dayRow(sheet, "Fri")).toContainText("✓ Remove");
  await sheet.getByRole("button", { name: "Done" }).click();

  // The day sheet asks in place of the days, and goes back to them.
  await page.goto(TACO_PATH);
  await page.getByRole("button", { name: "Add to a day" }).click();
  await dayRow(sheet, "Sat").click();
  await expect(sheet).toContainText(/How much to make on Sat \d+\?/);
  await expect(sheet.getByRole("textbox", { name: "Amount" })).toBeFocused();
  await sheet.getByRole("textbox", { name: "Amount" }).fill("6");
  await sheet.getByRole("combobox", { name: "Unit" }).selectOption("tbsp");
  await expectNoSidewaysScroll(page);
  await sheet.getByRole("button", { name: /^Add to Sat/ }).click();
  await expect(dayRow(sheet, "Sat")).toContainText("✓ Remove");
  await sheet.getByRole("button", { name: "Done" }).click();

  await page.getByRole("link", { name: "Week", exact: true }).click();
  await expect(batchChip(day(page, "Fri"), SEASONING_SALT)).toHaveText("3 tbsp");
  await expect(batchChip(day(page, "Sat"), TACO)).toHaveText("6 tbsp");

  // The Grocery List has the blend's lines at its Batch Size: twice as written at 6 tbsp.
  await batchChip(day(page, "Fri"), SEASONING_SALT).click();
  const change = page.getByRole("dialog", { name: new RegExp(SEASONING_SALT) });
  await change.getByRole("textbox", { name: "Amount" }).fill("6");
  await change.getByRole("button", { name: "Save" }).click();
  await expect(batchChip(day(page, "Fri"), SEASONING_SALT)).toHaveText("6 tbsp");
  await page.getByRole("link", { name: "Grocery List" }).click();
  await expect(page).toHaveURL(new RegExp(`/week/${monday}/grocery$`));
  const cumin = page.getByRole("button", { name: "Bought ground cumin", exact: true });
  await expect(page.locator(".grocery-item").filter({ has: cumin })).toContainText("2 tbsp");
  // The other blend's lines have no Canonical Ingredients, so they're under Other at its batch.
  const other = page.getByRole("region", { name: "Other" });
  await expect(other.getByText(`${TACO} · 6 tbsp batch`)).toHaveCount(6);
});

test("a day holds several recipes in order", async ({ page }, testInfo) => {
  await plan(page, testInfo, 1);
  await page.goto("/week");
  const friday = day(page, "Fri");
  await pick(page, friday);
  await pick(page, friday, "Tomato Lentil Soup");
  await expect(friday.getByRole("link")).toHaveText([NOODLES, "Tomato Lentil Soup"]);
});

test("‹ and › move between weeks, marking today and the days past", async ({ page }, testInfo) => {
  const monday = await plan(page, testInfo, 2);
  await page.goto("/week");

  const previous = page.getByRole("button", { name: "Previous week" });
  const next = page.getByRole("button", { name: "Next week" });
  const today = page.locator('[aria-current="date"]');
  const past = page.locator(".week-day-past");
  // The household's week, not a visitor's Demo that the swap remounts while it's measured.
  await expect(page.getByRole("link", { name: "Grocery List" })).toBeVisible();
  await expectTapTarget(previous);
  await expectTapTarget(next);

  await expect(page.getByText("This week", { exact: true })).toBeVisible();
  await expect(today).toHaveCount(1);
  await expect(today).toContainText("Wed");
  await expect(today).toContainText("Today");
  await expect(past).toHaveCount(2);
  await expect(past.nth(0)).toContainText("Mon");
  await expect(past.nth(1)).toContainText("Tue");

  await next.click();
  await expect(page.getByText("Next week", { exact: true })).toBeVisible();
  await expect(today).toHaveCount(0);
  await expect(past).toHaveCount(0);

  await next.click();
  await expect(page.getByText("Next week", { exact: true })).toBeHidden();
  await expect(page.getByText(/^[A-Z][a-z]{2} \d+ – [A-Z][a-z]{2} \d+$/)).toBeVisible();

  await previous.click();
  await previous.click();
  await previous.click();
  await expect(past).toHaveCount(7);
  await expect(page.getByText("This week", { exact: true })).toBeHidden();

  // A past day stays editable: the household corrects what it cooked.
  await pick(page, day(page, "Tue"));
  await expect(day(page, "Tue").getByRole("link", { name: NOODLES })).toBeVisible();
  await remove(day(page, "Tue")).click();
  await expect(day(page, "Tue")).toContainText("Free");

  // Each week keeps its own plan.
  await placeElsewhere(page, monday, 3);
  await next.click();
  await expect(day(page, "Thu").getByRole("link", { name: NOODLES })).toBeVisible();
  await previous.click();
  await expect(day(page, "Thu")).toContainText("Free");
});

test("a week moved to while the session loads stays when the household's week replaces the Demo", async ({
  page,
}, testInfo) => {
  const monday = await plan(page, testInfo, 17);
  await placeElsewhere(page, isoDay(Date.parse(monday) + 7 * DAY), 3);
  // Nothing remembers the editor yet, so the Demo shows until the session answers.
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/session", async (route) => {
    await held;
    await route.continue();
  });
  await page.goto("/week");
  await expect(page.getByText("Demo — changes aren’t saved")).toBeVisible();
  await page.getByRole("button", { name: "Next week" }).click();
  await expect(page.getByText("Next week", { exact: true })).toBeVisible();

  release();
  await expect(page.getByRole("link", { name: "Grocery List" })).toBeVisible();
  await expect(page.getByText("Next week", { exact: true })).toBeVisible();
  await expect(day(page, "Thu").getByRole("link", { name: NOODLES })).toBeVisible();
});

test("+ Week on a card plans days from one sheet and the card shows them", async ({
  page,
}, testInfo) => {
  await plan(page, testInfo, 3);
  await page.goto("/recipes");

  // The card is still a link by its name, with the button beside it.
  const list = page.getByRole("list", { name: "Recipes" });
  await expect(list.getByRole("link", { name: new RegExp(NOODLES) })).toHaveAttribute(
    "href",
    NOODLES_PATH,
  );
  await expect(cardButton(page)).toHaveText("+ Week");
  await expectTapTarget(cardButton(page));
  await expectNoSidewaysScroll(page);

  await cardButton(page).click();
  const sheet = daySheet(page);
  await expect(sheet).toContainText("Add to a day");
  await expect(sheet.getByRole("heading", { name: NOODLES })).toBeVisible();
  await expect(sheet).toContainText("This week");
  await expect(dayRow(sheet, "Mon")).toContainText("Free");
  await expect(dayRow(sheet, "Mon")).toContainText("Log");
  await expect(dayRow(sheet, "Tue")).toContainText("Log");
  await expect(dayRow(sheet, "Wed")).toContainText("Add");
  await expect(dayRow(sheet, "Sun")).toContainText("Add");
  await expectTapTarget(dayRow(sheet, "Wed"));

  // It stays open, so several days can be chosen.
  await dayRow(sheet, "Wed").click();
  await expect(dayRow(sheet, "Wed")).toContainText("✓ Remove");
  await dayRow(sheet, "Fri").click();
  await expect(dayRow(sheet, "Fri")).toContainText("✓ Remove");
  await expect(dayRow(sheet, "Fri")).toContainText(NOODLES);
  await expect(dayRow(sheet, "Fri")).toHaveAccessibleName(
    new RegExp(`^Remove ${NOODLES} from Fri \\d+$`),
  );
  await expect(dayRow(sheet, "Fri")).toHaveAccessibleDescription(NOODLES);
  await expect(dayRow(sheet, "Sun")).toHaveAccessibleName(
    new RegExp(`^Add ${NOODLES} to Sun \\d+$`),
  );
  await expect(dayRow(sheet, "Sun")).toHaveAccessibleDescription("Free");

  // Next week's rows are another week's, and placing there doesn't count as this week.
  await sheet.getByRole("button", { name: "Next week" }).click();
  await expect(sheet).toContainText("Next week");
  await expect(dayRow(sheet, "Mon")).toContainText("Add");
  await dayRow(sheet, "Mon").click();
  await expect(dayRow(sheet, "Mon")).toContainText("✓ Remove");

  await sheet.getByRole("button", { name: "Done" }).click();
  await expect(sheet).toBeHidden();
  await expect(cardButton(page)).toHaveText("✓ Wed, Fri");
  await expect(cardButton(page)).toBeFocused();

  // ✓ reopens the same sheet at this week; removing there takes the day off the card.
  await cardButton(page).click();
  await expect(sheet).toContainText("This week");
  await dayRow(sheet, "Wed").click();
  await expect(dayRow(sheet, "Wed")).toContainText("Add");
  await page.keyboard.press("Escape");
  await expect(cardButton(page)).toHaveText("✓ Fri");

  await page.reload();
  await expect(cardButton(page)).toHaveText("✓ Fri");
});

test("✓ Remove takes every entry of the recipe off that day, and no other", async ({
  page,
}, testInfo) => {
  const monday = await plan(page, testInfo, 4);
  await placeElsewhere(page, monday, 4);
  await placeElsewhere(page, monday, 4);
  await placeElsewhere(page, monday, 5);
  await page.goto("/recipes");
  await expect(cardButton(page)).toHaveText("✓ Fri, Sat");
  await cardButton(page).click();
  await dayRow(daySheet(page), "Fri").click();
  await expect(dayRow(daySheet(page), "Fri")).toContainText("Free");
  await page.keyboard.press("Escape");
  await expect(cardButton(page)).toHaveText("✓ Sat");
});

test("Add to a day on a recipe opens the same sheet, and the Week Plan links back", async ({
  page,
}, testInfo) => {
  await plan(page, testInfo, 5);
  await page.goto(NOODLES_PATH);
  const button = page.getByRole("button", { name: "Add to a day" });
  await expect(button).toBeVisible();
  await expectTapTarget(button);

  // A Draft hides it, as it hides Edit.
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(button).toBeHidden();
  await page.getByRole("button", { name: "Cancel" }).click();

  await button.click();
  const sheet = daySheet(page);
  await expect(sheet.getByRole("heading", { name: NOODLES })).toBeVisible();
  await dayRow(sheet, "Sat").click();
  await expect(dayRow(sheet, "Sat")).toContainText("✓ Remove");
  await sheet.getByRole("button", { name: "Done" }).click();
  await expect(button).toBeFocused();

  await page.getByRole("link", { name: "Week", exact: true }).click();
  await day(page, "Sat").getByRole("link", { name: NOODLES }).click();
  await expect(page).toHaveURL(new RegExp(`${NOODLES_PATH}$`));
});

test("a recipe deleted from the Collection keeps its title on the day, without a link", async ({
  page,
}, testInfo) => {
  const monday = await plan(page, testInfo, 6);
  const { project, retry, repeatEachIndex } = testInfo;
  const ingested = await page.request.post("/api/ingest", {
    data: {
      url: `https://plateful.test/week-deleted-${project.name}-r${retry}-e${repeatEachIndex}`,
    },
  });
  const { source, original } = await ingested.json();
  const saved = await page.request.post("/api/recipes", { data: { source, original, tags: [] } });
  const recipe = await saved.json();
  await placeElsewhere(page, monday, 3, recipe.id);
  const deleted = await page.request.delete(`/api/recipes/${recipe.id}`, {
    params: { version: recipe.version },
  });
  expect(deleted.status()).toBe(204);

  await page.goto("/week");
  const thursday = day(page, "Thu");
  await expect(thursday).toContainText(recipe.original.title);
  await expect(thursday.getByRole("link")).toHaveCount(0);
  await expect(remove(thursday, recipe.original.title)).toBeVisible();
});

test("a stale write reloads the week and says it changed, on the Week Plan", async ({
  page,
}, testInfo) => {
  const monday = await plan(page, testInfo, 7);
  await placeElsewhere(page, monday, 3);
  await page.goto("/week");
  await expect(remove(day(page, "Thu"))).toBeVisible();

  // Another device moves the version on, then this one writes from what it read.
  await placeElsewhere(page, monday, 4);
  await remove(day(page, "Thu")).click();
  await expect(page.getByRole("status").filter({ hasText: "changed" })).toHaveText(
    "This Week Plan changed on another device. Showing the newer version.",
  );
  await expect(day(page, "Fri").getByRole("link", { name: NOODLES })).toBeVisible();
  await expect(day(page, "Thu").getByRole("link", { name: NOODLES })).toBeVisible();
});

test("a stale write in the day sheet says so inside the sheet, which stays open", async ({
  page,
}, testInfo) => {
  const monday = await plan(page, testInfo, 8);
  await page.goto("/recipes");
  await cardButton(page).click();
  const sheet = daySheet(page);
  await expect(dayRow(sheet, "Thu")).toContainText("Add");

  await placeElsewhere(page, monday, 4);
  await dayRow(sheet, "Thu").click();
  await expect(sheet.getByRole("status").filter({ hasText: "changed" })).toBeInViewport();
  await expect(dayRow(sheet, "Fri")).toContainText("✓ Remove");
  await expect(dayRow(sheet, "Thu")).toContainText("Add");
});

test("a second tap while a write is in flight sends nothing", async ({ page }, testInfo) => {
  await plan(page, testInfo, 9);
  const writes: string[] = [];
  await page.route("**/api/weeks/*", async (route) => {
    if (route.request().method() === "PATCH") {
      writes.push(route.request().postData() ?? "");
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
    await route.continue();
  });
  await page.goto("/recipes");
  await cardButton(page).click();
  const sheet = daySheet(page);
  await expect(dayRow(sheet, "Thu")).toContainText("Add");
  await dayRow(sheet, "Thu").click();
  // Forced, as Playwright would otherwise wait out the row's aria-disabled, unlike a person.
  await dayRow(sheet, "Fri").click({ force: true });
  await expect(dayRow(sheet, "Thu")).toContainText("✓ Remove");
  await expect(dayRow(sheet, "Fri")).toContainText("Add");
  expect(writes).toHaveLength(1);

  // Once it has answered, the next write goes out at the new version.
  await dayRow(sheet, "Fri").click();
  await expect(dayRow(sheet, "Fri")).toContainText("✓ Remove");
  expect(writes.map((body) => JSON.parse(body).version)).toEqual([0, 1]);
});

test("a tap refused mid-write in the day sheet says so, and the notice outlasts the write", async ({
  page,
}, testInfo) => {
  await plan(page, testInfo, 14);
  const { writes, release } = await holdWrites(page);
  await page.goto("/recipes");
  await cardButton(page).click();
  const sheet = daySheet(page);
  await expect(dayRow(sheet, "Thu")).toContainText("Add");
  await dayRow(sheet, "Thu").click();
  await expect.poll(() => writes.length).toBe(1);
  await dayRow(sheet, "Fri").click({ force: true });
  const notice = sheet.getByText("Still saving. Tap again in a moment.");
  await expect(notice).toBeVisible();
  await expect(dayRow(sheet, "Fri")).toHaveCSS("opacity", "0.7");

  release();
  await expect(dayRow(sheet, "Thu")).toContainText("✓ Remove");
  await expect(notice).toBeVisible();
  await expect(dayRow(sheet, "Fri")).toContainText("Add");
  expect(writes).toHaveLength(1);
  await expect(notice).toBeHidden();
});

test("× twice, + Add and a scale chip mid-write change one entry and say so", async ({
  page,
}, testInfo) => {
  const monday = await plan(page, testInfo, 15);
  await placeElsewhere(page, monday, 3);
  await placeElsewhere(page, monday, 3);
  const { writes, release } = await holdWrites(page);
  await page.goto("/week");
  const thursday = day(page, "Thu");
  await expect(remove(thursday)).toHaveCount(2);

  await remove(thursday).first().click();
  await expect.poll(() => writes.length).toBe(1);
  const notice = page.getByText("Still saving. Tap again in a moment.");
  await remove(thursday).first().click({ force: true });
  await expect(notice).toBeVisible();
  await add(thursday).click({ force: true });
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await scale(thursday).first().click({ force: true });
  await expect(page.getByRole("dialog")).toHaveCount(0);

  release();
  await expect(remove(thursday)).toHaveCount(1);
  await expect(notice).toBeVisible();
  expect(writes).toHaveLength(1);
});

test("a double-click changes one thing, even when the write answers between the clicks", async ({
  page,
}, testInfo) => {
  const monday = await plan(page, testInfo, 16);
  for (let i = 0; i < 3; i++) await placeElsewhere(page, monday, 3);
  const url = `/api/weeks/${monday}`;
  const onThursday = async () => (await (await page.request.get(url)).json()).days[3].length;
  await page.goto("/week");
  const thursday = day(page, "Thu");
  await expect(remove(thursday)).toHaveCount(3);

  await doubleClick(page, remove(thursday).first());
  await expect(remove(thursday)).toHaveCount(2);
  await page.waitForTimeout(500);
  await expect(remove(thursday)).toHaveCount(2);
  expect(await onThursday()).toBe(2);

  // In the day sheet the row stays put, so the second click would take back what the first placed.
  await page.goto("/recipes");
  await cardButton(page).click();
  const sheet = daySheet(page);
  await expect(dayRow(sheet, "Fri")).toContainText("Add");
  await doubleClick(page, dayRow(sheet, "Fri"));
  await expect(dayRow(sheet, "Fri")).toContainText("✓ Remove");
  await page.waitForTimeout(500);
  await expect(dayRow(sheet, "Fri")).toContainText("✓ Remove");
});

test("coming back to the window shows what changed elsewhere", async ({ page }, testInfo) => {
  const monday = await plan(page, testInfo, 10);
  await page.goto("/week");
  await expect(day(page, "Thu")).toContainText("Free");
  await placeElsewhere(page, monday, 3);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(day(page, "Thu").getByRole("link", { name: NOODLES })).toBeVisible();
});

test("edits are off while offline and while paused", async ({ page, context }, testInfo) => {
  const monday = await plan(page, testInfo, 11);
  await placeElsewhere(page, monday, 3);
  await page.goto("/week");
  const thursday = day(page, "Thu");
  await expect(remove(thursday)).toBeEnabled();

  await context.setOffline(true);
  await expect(
    page.getByText("You’re offline. Plan the week once you’re back online."),
  ).toBeVisible();
  await expect(add(thursday)).toBeDisabled();
  await expect(remove(thursday)).toBeDisabled();
  await expect(scale(thursday)).toBeDisabled();
  await context.setOffline(false);
  await expect(add(thursday)).toBeEnabled();

  await page.route("**/api/sync*", async (route) => {
    const sync = await (await route.fetch()).json();
    await route.fulfill({ json: { ...sync, read_only: "updating" } });
  });
  await page.goto("/recipes");
  await cardButton(page).click();
  const sheet = daySheet(page);
  await expect(sheet.locator(".screen-note", { hasText: "Editing is paused." })).toBeVisible();
  await expect(dayRow(sheet, "Thu")).toBeDisabled();
});

test("a failed load offers to try again", async ({ page }, testInfo) => {
  await plan(page, testInfo, 12);
  let refuse = true;
  await page.route("**/api/weeks/*", (route) =>
    refuse ? route.fulfill({ status: 500, json: {} }) : route.continue(),
  );
  await page.goto("/week");
  await expect(page.getByRole("alert")).toHaveText("The Week Plan couldn’t be loaded.");
  refuse = false;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(day(page, "Thu")).toContainText("Free");
});

test("signing out forgets the week", async ({ page }, testInfo) => {
  const monday = await plan(page, testInfo, 13);
  await placeElsewhere(page, monday, 3);
  await page.goto("/recipes");
  await expect(cardButton(page)).toHaveText("✓ Thu");

  const account = page.getByRole("button", { name: "Account" });
  await account.click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(cardButton(page)).toHaveCount(0);

  // Nothing is left to show after signing in again, until the week has loaded afresh: this device
  // shows the Demo, and asks for no week.
  const weeks = weekRequests(page);
  const signedIn = await page.request.post("/api/session", {
    data: { credential: "fake:editor@example.com" },
  });
  expect(signedIn.ok()).toBe(true);
  await page.getByRole("link", { name: "Week", exact: true }).click();
  await expect(page.getByText(DEMO)).toBeVisible();
  await expect(page.getByRole("link", { name: "Sign in" })).toBeVisible();
  await expect(page.getByRole("region")).toHaveCount(7);
  expect(weeks).toEqual([]);
});

// Every request a visitor's Demo must never make: a week read, or any write at all.
function weekRequests(page: Page): string[] {
  const sent: string[] = [];
  page.on("request", (request) => {
    const { pathname } = new URL(request.url());
    if (!pathname.startsWith("/api/")) return;
    if (pathname.startsWith("/api/weeks") || request.method() !== "GET") {
      sent.push(`${request.method()} ${pathname}`);
    }
  });
  return sent;
}

// Other tests add recipes to the run's one Collection meanwhile, and a Demo week follows the
// Collection, so every sync and Collection read gets the page's first answer to it.
async function pinCollection(page: Page) {
  const first = new Map<string, ReturnType<Route["fetch"]>>();
  await page.route(/\/api\/(sync|v\/collection\/)/, async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    const key = new URL(route.request().url()).pathname.startsWith("/api/sync") ? "sync" : "bundle";
    if (!first.has(key)) first.set(key, route.fetch());
    await route.fulfill({ response: await first.get(key) });
  });
}

const DEMO = "Demo — changes aren’t saved";
// Each day's planned recipes and their scales, without the dates, which differ every week anyway.
const plannedDays = (page: Page) =>
  page
    .getByRole("region")
    .evaluateAll((days) =>
      days.map((day) =>
        [...day.querySelectorAll(".week-entries li")].map((entry) =>
          [".week-entry-title", ".week-scale"].map(
            (part) => entry.querySelector(part)?.textContent,
          ),
        ),
      ),
    );

test("a visitor plans a Demo week that a reload resets, and sends nothing", async ({ page }) => {
  const sent = weekRequests(page);
  await pinCollection(page);
  await page.clock.setFixedTime(new Date(2030, 0, 9, 12));

  await page.goto("/week");
  await expect(page.getByRole("heading", { level: 1, name: "Week Plan" })).toBeVisible();
  await expect(page.getByText(DEMO)).toBeVisible();
  const signIn = page.getByRole("link", { name: "Sign in" });
  await expect(signIn).toHaveAttribute("href", "/sign-in");
  expect((await signIn.boundingBox())?.height).toBeGreaterThanOrEqual(50);
  await expect(page.getByRole("region")).toHaveCount(7);
  await expect(page.getByRole("button", { name: /^Remove / }).first()).toBeVisible();
  const generated = await plannedDays(page);

  // Placing goes at the end of the day, so the new entry is Thursday's last.
  const thursday = day(page, "Thu");
  const before = await remove(thursday).count();
  await pick(page, thursday);
  await expect(remove(thursday)).toHaveCount(before + 1);
  await expect(scale(thursday).last()).toHaveText("1×");
  await scale(thursday).last().click();
  await page
    .getByRole("dialog", { name: new RegExp(NOODLES) })
    .getByRole("button", { name: "2×" })
    .click();
  await expect(scale(thursday).last()).toHaveText("2×");

  const removes = page.getByRole("button", { name: /^Remove / });
  const entries = await removes.count();
  await removes.first().click();
  await expect(removes).toHaveCount(entries - 1);

  // Each week has its own Demo.
  await page.getByRole("button", { name: "Next week" }).click();
  await expect(page.getByText("Next week", { exact: true })).toBeVisible();
  await expect.poll(() => plannedDays(page)).not.toEqual(generated);

  await page.reload();
  await expect(page.getByText(DEMO)).toBeVisible();
  await expect(page.getByRole("button", { name: /^Remove / }).first()).toBeVisible();
  expect(await plannedDays(page)).toEqual(generated);

  // The rest of the app stays read-only for a visitor.
  await page.goto("/recipes");
  await expect(page.getByRole("link", { name: new RegExp(NOODLES) })).toBeVisible();
  await expect(cardButton(page)).toHaveCount(0);
  await page.goto(NOODLES_PATH);
  await expect(page.getByRole("heading", { level: 1, name: NOODLES })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Ingredients" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Add to a day" })).toHaveCount(0);

  expect(sent).toEqual([]);
});

const groceryTicks = (page: Page) => page.getByRole("button", { name: /^Bought / });
const groceryItems = (page: Page) =>
  groceryTicks(page).evaluateAll((ticks) =>
    ticks.map((tick) => [tick.getAttribute("aria-label"), tick.getAttribute("aria-pressed")]),
  );
// Each item's name, amount and notes, which follow the week's recipes and their scales.
const groceryRows = (page: Page) => page.locator(".grocery-item").allTextContents();

test("a visitor's Demo week leads to its Grocery List, which a reload resets, and sends nothing", async ({
  page,
  context,
}) => {
  const sent = weekRequests(page);
  await pinCollection(page);
  await page.clock.setFixedTime(new Date(2030, 0, 9, 12));

  await page.goto("/week");
  await expect(page.getByText(DEMO)).toBeVisible();
  await page.getByRole("link", { name: "Grocery List" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Grocery List" })).toBeVisible();
  await expect(page.getByText(DEMO)).toBeVisible();
  await expect(page.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/sign-in");
  await expect(page.getByText("This week", { exact: true })).toBeVisible();
  // The Demo plans only Ready recipes, so all of them are on the list.
  await expect(groceryTicks(page).first()).toBeVisible();
  await expect(page.getByText("Not on the list until they’re Ready:")).toHaveCount(0);
  const generated = await groceryItems(page);

  // A tick shows at once and moves the item to the end of its category.
  const first = groceryTicks(page).first();
  const name = ((await first.getAttribute("aria-label")) ?? "").replace(/^Bought /, "");
  await first.click();
  const ticked = page.getByRole("button", { name: `Bought ${name}`, exact: true });
  await expect(ticked).toHaveAttribute("aria-pressed", "true");

  // An Extra nothing knows asks for its category, and a text Extra moves with an Undo.
  const field = page.getByRole("textbox", { name: "Add to the list" });
  await field.fill("paper towels");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page
    .getByRole("combobox", { name: "Store Category for “paper towels”" })
    .selectOption({ label: "Household" });
  await page.getByRole("button", { name: "Add", exact: true }).click();
  const household = page.getByRole("region", { name: "Household", exact: true });
  await expect(household).toContainText("paper towels");
  await page.getByRole("button", { name: "Actions for paper towels", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Move to category…" }).click();
  await page.getByRole("dialog").getByText("Aisles", { exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Move" }).click();
  await expect(household).toHaveCount(0);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(household).toContainText("paper towels");

  // Making an ingredient a Pantry Staple takes it off the list, into the footer, until Undo.
  const staple = page
    .getByRole("region", { name: "Produce", exact: true })
    .getByRole("button", { name: /^Actions for / })
    .first();
  const stapled = ((await staple.getAttribute("aria-label")) ?? "").replace(/^Actions for /, "");
  await staple.click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Always have this (pantry staple)" })
    .click();
  const stapledTick = page.getByRole("button", { name: `Bought ${stapled}`, exact: true });
  await expect(stapledTick).toHaveCount(0);
  await expect(page.locator(".grocery-staples")).toContainText(stapled);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(stapledTick).toBeVisible();

  // A move left in place is the ingredient's own, so its actions start from the new category.
  const produce = page.getByRole("region", { name: "Produce", exact: true });
  const aisles = page.getByRole("region", { name: "Aisles", exact: true });
  const moving = produce.getByRole("button", { name: /^Actions for / }).first();
  const moved = ((await moving.getAttribute("aria-label")) ?? "").replace(/^Actions for /, "");
  const movedTick = (region: Locator) =>
    region.getByRole("button", { name: `Bought ${moved}`, exact: true });
  await moving.click();
  await page.getByRole("dialog").getByRole("button", { name: "Move to category…" }).click();
  await page.getByRole("dialog").getByText("Aisles", { exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Move" }).click();
  await expect(movedTick(aisles)).toBeVisible();
  await page.getByRole("button", { name: `Actions for ${moved}`, exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Move to category…" }).click();
  await expect(page.getByRole("dialog").getByRole("radio", { name: "Aisles" })).toBeChecked();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // The Demo lives on this device, so its list still changes while offline.
  await context.setOffline(true);
  await expect(movedTick(aisles)).toBeEnabled();
  await movedTick(aisles).click();
  await expect(movedTick(aisles)).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText(/You’re offline/)).toHaveCount(0);
  await context.setOffline(false);

  // The Demo's changes outlive going back to the week, but not a reload.
  await page.getByRole("button", { name: "Back" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Week Plan" })).toBeVisible();
  await page.getByRole("link", { name: "Grocery List" }).click();
  await expect(ticked).toHaveAttribute("aria-pressed", "true");
  await expect(household).toContainText("paper towels");
  await expect(movedTick(aisles)).toHaveAttribute("aria-pressed", "true");
  await page.reload();
  await expect(page.getByText(DEMO)).toBeVisible();
  await expect(groceryTicks(page).first()).toBeVisible();
  expect(await groceryItems(page)).toEqual(generated);
  await expect(household).toHaveCount(0);
  await expect(movedTick(produce)).toBeVisible();
  await expect(movedTick(aisles)).toHaveCount(0);

  // The list follows the Demo Week Plan as changed: one recipe fewer changes what's on it.
  const unedited = await groceryRows(page);
  await page.getByRole("button", { name: "Back" }).click();
  const removes = page.getByRole("button", { name: /^Remove / });
  const entries = await removes.count();
  await removes.first().click();
  await expect(removes).toHaveCount(entries - 1);
  await page.getByRole("link", { name: "Grocery List" }).click();
  await expect(groceryTicks(page).first()).toBeVisible();
  expect(await groceryRows(page)).not.toEqual(unedited);

  expect(sent).toEqual([]);
});

test("a visitor's Demo week says when the Collection couldn't be loaded", async ({ page }) => {
  let failed = false;
  await page.route("**/api/v/collection/*", (route) => {
    if (failed) return route.continue();
    failed = true;
    return route.fulfill({ status: 503 });
  });
  await page.goto("/week");
  await expect(page.getByText(DEMO)).toBeVisible();
  await expect(page.getByRole("alert")).toHaveText("The Collection couldn’t be loaded.");
  await expect(page.getByText("Loading the week…")).toHaveCount(0);
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("button", { name: /^Remove / }).first()).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
});
