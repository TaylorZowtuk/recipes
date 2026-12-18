import type { Page } from "@playwright/test";
import { shot } from "./annotate";
import { expect, signInAsEditor, test } from "./fixtures";

// The Week Plan, Grocery List and Fridge pages (getting-started/plan-and-shop, guide/week-plan,
// guide/grocery-list, guide/fridge and their concept pages). No Week Plan is seeded and every spec
// shares one API, so `fakeWeeks` answers the week routes from memory in this test process: reads,
// placements, ticks and Extras all work in the page, and nothing reaches the API. `/api/sync` is
// answered with the fake weeks' versions, so another page on the same fake sees a tick by the poll.

// A route callback can still be in flight as a test ends, such as a sync poll.
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));

const MONDAY = "2026-11-02";

const CHICKEN = "01K7SEED000000000000000001";
const NOODLES = "01K7SEED000000000000000002";
const OATS = "01K7SEED000000000000000003";
const SOUP = "01K7SEED000000000000000004";
const STEW = "01K7SEED000000000000000005";
const TACO = "01K7SEED000000000000000006";
const SEASONING_SALT = "01K7SEED000000000000000008";
const BEANS = "01K7SEED000000000000000007";
const GONE = "01K7GONE000000000000000000";

const TITLES: Record<string, string> = {
  [CHICKEN]: "Lemon Herb Roast Chicken",
  [NOODLES]: "Sesame Noodles with Crispy Tofu",
  [OATS]: "Overnight Oats",
  [SOUP]: "Tomato Lentil Soup",
  [STEW]: "Grandma-Style Slow-Simmered Beef and Barley Stew",
  [TACO]: "Smoky Taco Seasoning",
  [BEANS]: "Garlic Butter Green Beans",
  [SEASONING_SALT]: "Everyday Seasoning Salt",
  [GONE]: "A Recipe No Longer in the Collection",
};

const canonical = (suffix: string) => `01K7SEED0000000000000000${suffix}`;
const LEMON = canonical("C9");
const ONION = canonical("C8");
const SALT = canonical("CB");

type Amount = { kind: "scale"; factor: number } | { kind: "batch"; quantity: number; unit: string };
type Entry = { entry_id: string; recipe_id: string; recipe_title: string; amount: Amount };
type Extra = { text: string; canonical_id: string | null; store_category_id: string };
type Plan = {
  schema_version: number;
  week_start: string;
  version: number;
  grocery_version: number;
  grocery_ticks: string[];
  grocery_extras: Record<string, Extra>;
  days: Entry[][];
};
type Operation =
  | { op: "place"; day: number; recipe_id: string; amount?: Amount }
  | { op: "remove"; entry_id: string }
  | { op: "set_amount"; entry_id: string; amount: Amount };

let entries = 0;
const entry = (recipe_id: string, amount: Amount = { kind: "scale", factor: 1 }): Entry => ({
  entry_id: `01K7DOCS${String(++entries).padStart(18, "0")}`,
  recipe_id,
  recipe_title: TITLES[recipe_id] ?? recipe_id,
  amount,
});
const scaled = (recipe_id: string, factor: number) => entry(recipe_id, { kind: "scale", factor });

/** Seven days, Monday first, from a map of day index to entries. */
const week = (monday: string, days: Record<number, Entry[]> = {}, more: Partial<Plan> = {}) => ({
  schema_version: 2,
  week_start: monday,
  version: 3,
  grocery_version: 0,
  grocery_ticks: [],
  grocery_extras: {},
  days: Array.from({ length: 7 }, (_, day) => days[day] ?? []),
  ...more,
});

/** Week Plans in memory, answered to every page given to `attach`. */
function fakeWeeks(plans: Plan[] = []) {
  const held = new Map(plans.map((plan) => [plan.week_start, plan]));
  const get = (monday: string): Plan =>
    held.get(monday) ?? { ...week(monday), version: 0, grocery_version: 0 };
  const put = (plan: Plan) => {
    held.set(plan.week_start, plan);
    return plan;
  };

  async function attach(page: Page) {
    await page.route(/\/api\/weeks\//, async (route) => {
      const request = route.request();
      const [, , , monday = "", what, id] = new URL(request.url()).pathname.split("/");
      const plan = get(monday);
      const method = request.method();
      if (!what && method === "GET") return route.fulfill({ json: plan });
      if (!what && method === "PATCH") {
        const { operations } = request.postDataJSON() as { operations: Operation[] };
        let days = plan.days.map((d) => [...d]);
        for (const operation of operations) {
          if (operation.op === "place")
            days[operation.day]?.push(entry(operation.recipe_id, operation.amount));
          else if (operation.op === "remove")
            days = days.map((d) => d.filter((e) => e.entry_id !== operation.entry_id));
          else
            days = days.map((d) =>
              d.map((e) =>
                e.entry_id === operation.entry_id ? { ...e, amount: operation.amount } : e,
              ),
            );
        }
        return route.fulfill({ json: put({ ...plan, days, version: plan.version + 1 }) });
      }
      const grocery_version = plan.grocery_version + 1;
      if (what === "ticks") {
        const { op, tick } = request.postDataJSON() as { op: string; tick: string };
        const ticks = plan.grocery_ticks.filter((t) => t !== tick);
        const grocery_ticks = op === "tick" ? [...ticks, tick] : ticks;
        return route.fulfill({ json: put({ ...plan, grocery_ticks, grocery_version }) });
      }
      if (what === "extras" && id) {
        const { [id]: _, ...others } = plan.grocery_extras;
        const grocery_extras =
          method === "PUT" ? { ...others, [id]: request.postDataJSON() as Extra } : others;
        return route.fulfill({ json: put({ ...plan, grocery_extras, grocery_version }) });
      }
      return route.fallback();
    });
    await page.route(/\/api\/sync/, async (route) => {
      const response = await route.fetch();
      const sync = await response.json();
      const watched = new URL(route.request().url()).searchParams.getAll("weeks");
      if (sync.weeks)
        sync.weeks = Object.fromEntries(
          watched.map((monday) => {
            const { version, grocery_version } = get(monday);
            return [monday, { version, grocery_version }];
          }),
        );
      await route.fulfill({ response, json: sync });
    });
  }
  return { attach, get };
}

/** Marks those Canonical Ingredients Pantry Staples in the Collection the page loads. */
async function staples(page: Page, ids: string[]) {
  await page.route(/\/api\/v\/collection\//, async (route) => {
    const response = await route.fetch();
    const collection = await response.json();
    const canonical_ingredients = collection.canonical_ingredients.map((c: { id: string }) =>
      ids.includes(c.id) ? { ...c, pantry_staple: true } : c,
    );
    await route.fulfill({ response, json: { ...collection, canonical_ingredients } });
  });
}

const day = (page: Page, name: string) =>
  page.getByRole("region", { name: new RegExp(`^${name}`) });
const tick = (page: Page, name: string) =>
  page.getByRole("button", { name: `Bought ${name}`, exact: true });
const item = (page: Page, name: string) =>
  page.locator(".grocery-item").filter({ has: tick(page, name) });
const category = (page: Page, name: string) => page.getByRole("region", { name, exact: true });

// The tutorial's week: soup on Monday, the noodles at 1½× on Wednesday, oats on Thursday.
const tutorialWeek = () =>
  week(MONDAY, { 0: [entry(SOUP)], 2: [scaled(NOODLES, 1.5)], 3: [entry(OATS)] });

// The guide's week: a gone recipe, a Ratio Recipe by Batch Size, a recipe not Ready, three scales.
const guideWeek = () =>
  week(MONDAY, {
    0: [entry(NOODLES)],
    2: [scaled(NOODLES, 1.5), scaled(BEANS, 0.5)],
    4: [scaled(NOODLES, 2)],
    5: [entry(GONE)],
    6: [entry(TACO, { kind: "batch", quantity: 6, unit: "tbsp" })],
  });

// The Grocery List guide's week: Ready recipes, one not Ready, an Other line at 2×, ticks (one made
// before the onions grew) and two Extras.
const groceryWeek = () =>
  week(
    MONDAY,
    {
      0: [scaled(CHICKEN, 2)],
      1: [entry(SOUP)],
      2: [entry(OATS)],
      3: [entry(BEANS)],
    },
    {
      grocery_ticks: [`c:${LEMON}|count:4`, `c:${ONION}|count:3`],
      grocery_extras: {
        x1: { text: "2 bags of lemons", canonical_id: LEMON, store_category_id: "produce" },
        x2: { text: "paper towels", canonical_id: null, store_category_id: "household" },
      },
    },
  );

// The concept page's worked example.
const exampleWeek = () =>
  week(MONDAY, {
    0: [entry(CHICKEN)],
    1: [entry(SOUP)],
    2: [scaled(OATS, 1.5)],
    3: [entry(BEANS)],
    4: [entry(SEASONING_SALT, { kind: "batch", quantity: 3, unit: "tbsp" })],
    5: [entry(TACO, { kind: "batch", quantity: 6, unit: "tbsp" })],
  });

async function openWeek(page: Page, weeks: ReturnType<typeof fakeWeeks>, loaded: string) {
  await signInAsEditor(page);
  await weeks.attach(page);
  await page.goto("/week");
  await expect(page.getByText(loaded).first()).toBeVisible();
}

async function openList(page: Page, weeks: ReturnType<typeof fakeWeeks>, monday = MONDAY) {
  await signInAsEditor(page);
  await weeks.attach(page);
  await page.goto(`/week/${monday}/grocery`);
  await expect(page.locator(".grocery-category").first()).toBeVisible();
}

// ---------------------------------------------------------------------------------------------
// Getting started: plan a week and shop for it.

test.describe("getting-started/plan-and-shop", () => {
  test("getting-started/plan-and-shop-empty-week", async ({ page }) => {
    await openWeek(page, fakeWeeks(), "This week");
    await expect(day(page, "Mon")).toContainText("Free");
    await shot(page, "getting-started/plan-and-shop-empty-week", [
      { target: page.locator(".week-nav"), label: 1 },
      { target: page.getByRole("button", { name: /^\+ Add to Mon/ }), label: 2 },
      { target: page.getByRole("link", { name: "Grocery List" }), label: 3 },
    ]);
  });

  test("getting-started/plan-and-shop-picker", async ({ page }) => {
    await openWeek(page, fakeWeeks(), "This week");
    await page.getByRole("button", { name: /^\+ Add to Mon/ }).click();
    const picker = page.getByRole("dialog");
    await picker.getByRole("searchbox", { name: "Search recipe titles" }).fill("soup");
    await expect(picker.getByRole("button", { name: TITLES[SOUP] })).toBeVisible();
    await shot(
      page,
      "getting-started/plan-and-shop-picker",
      [
        { target: picker.getByRole("searchbox"), label: 1 },
        { target: picker.getByRole("button", { name: TITLES[SOUP] }), label: 2 },
      ],
      { element: picker },
    );
  });

  test("getting-started/plan-and-shop-scale", async ({ page }) => {
    const weeks = fakeWeeks([week(MONDAY, { 0: [entry(SOUP)], 2: [entry(NOODLES)] })]);
    await openWeek(page, weeks, TITLES[NOODLES] as string);
    await day(page, "Wed")
      .getByRole("button", { name: /^Scale / })
      .click();
    const sheet = page.getByRole("dialog");
    await expect(sheet.getByRole("button", { name: "1½×" })).toBeVisible();
    await shot(
      page,
      "getting-started/plan-and-shop-scale",
      [{ target: sheet.getByRole("button", { name: "1½×" }), label: 1 }],
      { element: sheet },
    );
  });

  test("getting-started/plan-and-shop-planned-week", async ({ page }) => {
    await openWeek(page, fakeWeeks([tutorialWeek()]), TITLES[OATS] as string);
    await shot(page, "getting-started/plan-and-shop-planned-week", [
      { target: day(page, "Wed").getByRole("button", { name: /^Scale / }), label: 1 },
      { target: page.getByRole("link", { name: "Grocery List" }), label: 2 },
    ]);
  });

  test("getting-started/plan-and-shop-list", async ({ page }) => {
    await openList(page, fakeWeeks([tutorialWeek()]));
    await expect(item(page, "onion")).toBeVisible();
    await shot(page, "getting-started/plan-and-shop-list", [
      { target: page.getByRole("textbox", { name: "Add to the list" }), label: 1 },
      { target: page.getByRole("heading", { name: "Produce" }), label: 2, corner: "top-right" },
      { target: tick(page, "onion"), label: 3 },
      { target: page.getByRole("button", { name: "Actions for onion" }), label: 4 },
    ]);
  });

  test("getting-started/plan-and-shop-extra", async ({ page }) => {
    await openList(page, fakeWeeks([tutorialWeek()]));
    await page.getByRole("textbox", { name: "Add to the list" }).fill("paper towels");
    await page.getByRole("button", { name: "Add", exact: true }).click();
    const select = page.getByRole("combobox", { name: /Store Category for/ });
    await expect(select).toBeFocused();
    await select.selectOption({ label: "Household" });
    await shot(
      page,
      "getting-started/plan-and-shop-extra",
      [
        { target: select, label: 1 },
        { target: page.getByRole("button", { name: "Add", exact: true }), label: 2 },
      ],
      { element: page.locator(".grocery-add") },
    );
  });

  test("getting-started/plan-and-shop-staple", async ({ page }) => {
    await openList(page, fakeWeeks([tutorialWeek()]));
    await page.getByRole("button", { name: "Actions for ground cumin" }).click();
    const sheet = page.getByRole("dialog");
    const staple = sheet.getByRole("button", { name: "Always have this (pantry staple)" });
    await expect(staple).toBeVisible();
    await shot(page, "getting-started/plan-and-shop-staple", [{ target: staple, label: 1 }], {
      element: sheet,
    });
  });

  test("getting-started/plan-and-shop-staples-footer", async ({ page }) => {
    await staples(page, [canonical("CX")]);
    await openList(page, fakeWeeks([tutorialWeek()]));
    await page.locator("summary", { hasText: "Pantry staples (1)" }).click();
    const footer = page.locator(".grocery-staples");
    await shot(
      page,
      "getting-started/plan-and-shop-staples-footer",
      [
        { target: footer.locator("summary"), label: 1 },
        { target: footer.getByRole("button", { name: "Add ground cumin" }), label: 2 },
      ],
      { element: footer },
    );
  });

  test("getting-started/plan-and-shop-offline", async ({ page, context }) => {
    await openList(page, fakeWeeks([tutorialWeek()]));
    await context.setOffline(true);
    await tick(page, "onion").click();
    await expect(page.locator(".sync-banner")).toContainText("waiting to sync");
    await shot(page, "getting-started/plan-and-shop-offline", [
      { target: page.locator(".sync-banner"), label: 1 },
      {
        target: page.locator(".grocery-list > .screen-note").last(),
        label: 2,
        corner: "top-right",
      },
      { target: tick(page, "onion"), label: 3 },
    ]);
    await context.setOffline(false);
  });

  // Two phones on one fake week: a tick on the first shows on the second by its 3 s poll.
  test("getting-started/plan-and-shop-other-phone", async ({ page, browser }) => {
    const weeks = fakeWeeks([tutorialWeek()]);
    const other = await browser.newPage({ ...phoneOf(test.info().project.use) });
    try {
      await other.clock.setFixedTime(new Date(2026, 10, 4, 12));
      await openList(page, weeks);
      await openList(other, weeks);
      await expect(tick(other, "onion")).toHaveAttribute("aria-pressed", "false");
      await tick(page, "onion").click();
      await expect(tick(other, "onion")).toHaveAttribute("aria-pressed", "true", {
        timeout: 15_000,
      });
      await shot(other, "getting-started/plan-and-shop-other-phone", [
        { target: tick(other, "onion"), label: 1 },
      ]);
    } finally {
      await other.unrouteAll({ behavior: "ignoreErrors" });
      await page.unrouteAll({ behavior: "ignoreErrors" });
      await other.close();
    }
  });
});

// The phone project's device settings, for a second page in the same test.
function phoneOf(use: Record<string, unknown>) {
  const { viewport, deviceScaleFactor, isMobile, hasTouch, userAgent } = use as {
    viewport: { width: number; height: number };
    deviceScaleFactor: number;
    isMobile: boolean;
    hasTouch: boolean;
    userAgent: string;
  };
  return {
    viewport,
    deviceScaleFactor,
    isMobile,
    hasTouch,
    userAgent,
    serviceWorkers: "block" as const,
    reducedMotion: "reduce" as const,
    colorScheme: "light" as const,
    locale: "en-US",
    timezoneId: "UTC",
    baseURL: "http://127.0.0.1:4173",
  };
}

// ---------------------------------------------------------------------------------------------
// User guide: Week Plan.

test.describe("guide/week-plan", () => {
  test("guide/week-plan-overview", async ({ page }) => {
    await openWeek(page, fakeWeeks([guideWeek()]), TITLES[GONE] as string);
    const wed = day(page, "Wed");
    await shot(
      page,
      "guide/week-plan-overview",
      [
        { target: page.getByRole("button", { name: "Previous week" }), label: 1 },
        { target: page.locator(".week-label"), label: 2 },
        { target: page.getByRole("button", { name: "Next week" }), label: 3 },
        { target: page.getByRole("link", { name: "Grocery List" }), label: 4 },
        { target: day(page, "Tue").locator(".week-free"), label: 5, corner: "top-right" },
        { target: wed.locator("h2"), label: 6 },
        { target: wed.getByRole("button", { name: /^\+ Add/ }), label: 7 },
        { target: wed.getByRole("link", { name: TITLES[NOODLES] }), label: 8 },
        { target: day(page, "Fri").getByRole("button", { name: /^Scale / }), label: 9 },
        { target: day(page, "Fri").getByRole("button", { name: /^Remove / }), label: 10 },
        { target: day(page, "Sat").locator(".week-entry-title"), label: 11 },
        {
          target: day(page, "Sun").getByRole("button", { name: /^Batch Size of/ }),
          label: 12,
        },
      ],
      { fullPage: true },
    );
  });

  test("guide/week-plan-picker", async ({ page }) => {
    await openWeek(page, fakeWeeks([guideWeek()]), TITLES[GONE] as string);
    await day(page, "Thu")
      .getByRole("button", { name: /^\+ Add/ })
      .click();
    const picker = page.getByRole("dialog");
    await expect(picker.getByRole("button", { name: TITLES[OATS] })).toBeVisible();
    await shot(
      page,
      "guide/week-plan-picker",
      [
        { target: picker.locator(".sheet-eyebrow"), label: 1, corner: "top-right" },
        { target: picker.getByRole("searchbox"), label: 2 },
        { target: picker.getByRole("button", { name: TITLES[CHICKEN] }), label: 3 },
      ],
      { element: picker },
    );
  });

  test("guide/week-plan-scale", async ({ page }) => {
    await openWeek(page, fakeWeeks([guideWeek()]), TITLES[GONE] as string);
    await day(page, "Fri")
      .getByRole("button", { name: /^Scale / })
      .click();
    const sheet = page.getByRole("dialog");
    await expect(sheet.getByRole("button", { name: "2×" })).toHaveAttribute("aria-pressed", "true");
    await shot(
      page,
      "guide/week-plan-scale",
      [
        { target: sheet.getByRole("button", { name: "2×" }), label: 1 },
        { target: sheet.getByRole("button", { name: "Cancel" }), label: 2 },
      ],
      { element: sheet },
    );
  });

  test("guide/week-plan-batch", async ({ page }) => {
    await openWeek(page, fakeWeeks([guideWeek()]), TITLES[GONE] as string);
    await day(page, "Sun")
      .getByRole("button", { name: /^Batch Size of/ })
      .click();
    const sheet = page.getByRole("dialog");
    await expect(sheet.getByLabel("Amount")).toHaveValue("6");
    await shot(
      page,
      "guide/week-plan-batch",
      [
        { target: sheet.getByLabel("Amount"), label: 1 },
        { target: sheet.getByLabel("Unit"), label: 2 },
        { target: sheet.getByRole("button", { name: "Save" }), label: 3 },
      ],
      { element: sheet },
    );
  });

  test("guide/week-plan-day-sheet", async ({ page }) => {
    const weeks = fakeWeeks([guideWeek()]);
    await signInAsEditor(page);
    await weeks.attach(page);
    await page.goto("/recipes");
    const button = page.getByRole("button", { name: `✓ Mon, Wed, Fri: ${TITLES[NOODLES]}` });
    await expect(button).toBeVisible();
    await button.click();
    const sheet = page.getByRole("dialog");
    const row = (name: string) => sheet.getByRole("button", { name: new RegExp(` ${name} \\d+$`) });
    await expect(row("Wed")).toContainText("✓ Remove");
    await shot(
      page,
      "guide/week-plan-day-sheet",
      [
        { target: sheet.locator(".week-nav"), label: 1 },
        { target: row("Tue"), label: 2, corner: "top-right" },
        { target: row("Wed"), label: 3, corner: "top-right" },
        { target: row("Thu"), label: 4, corner: "top-right" },
        { target: sheet.getByRole("button", { name: "Done" }), label: 5 },
      ],
      { element: sheet },
    );
  });

  test("guide/week-plan-card", async ({ page }) => {
    await signInAsEditor(page);
    await fakeWeeks([guideWeek()]).attach(page);
    await page.goto("/recipes");
    const planned = page.getByRole("button", { name: `✓ Mon, Wed, Fri: ${TITLES[NOODLES]}` });
    const plus = page.getByRole("button", { name: `+ Week: ${TITLES[OATS]}` });
    await expect(planned).toBeVisible();
    await planned.scrollIntoViewIfNeeded();
    await shot(page, "guide/week-plan-card", [
      { target: plus, label: 1 },
      { target: planned, label: 2 },
    ]);
  });

  test("guide/week-plan-recipe-button", async ({ page }) => {
    await signInAsEditor(page);
    await fakeWeeks([guideWeek()]).attach(page);
    await page.goto(`/recipes/${SOUP}/tomato-lentil-soup`);
    const button = page.getByRole("button", { name: "Add to a day" });
    await expect(button).toBeVisible();
    await shot(page, "guide/week-plan-recipe-button", [{ target: button, label: 1 }]);
  });

  test("guide/week-plan-offline", async ({ page, context }) => {
    await openWeek(page, fakeWeeks([guideWeek()]), TITLES[GONE] as string);
    await context.setOffline(true);
    const note = page.getByText("You’re offline. Plan the week once you’re back online.");
    await expect(note).toBeVisible();
    await shot(page, "guide/week-plan-offline", [
      { target: page.locator(".sync-banner"), label: 1 },
      { target: note, label: 2, corner: "top-right" },
      { target: day(page, "Mon").getByRole("button", { name: /^\+ Add/ }), label: 3 },
    ]);
    await context.setOffline(false);
  });

  test("guide/week-plan-demo", async ({ page }) => {
    await page.goto("/week");
    await expect(page.getByText("Demo — changes aren’t saved")).toBeVisible();
    await expect(page.getByRole("button", { name: /^Remove / }).first()).toBeVisible();
    await shot(page, "guide/week-plan-demo", [
      { target: page.locator(".demo-banner p").first(), label: 1, corner: "top-right" },
      { target: page.locator(".demo-banner").getByRole("link", { name: "Sign in" }), label: 2 },
    ]);
  });
});

// ---------------------------------------------------------------------------------------------
// User guide: Grocery List.

test.describe("guide/grocery-list", () => {
  test("guide/grocery-list-overview", async ({ page }) => {
    await openList(page, fakeWeeks([groceryWeek()]));
    await expect(item(page, "lemon")).toContainText("+ added");
    await shot(page, "guide/grocery-list-overview", [
      { target: page.locator(".grocery-week"), label: 1 },
      { target: page.getByRole("textbox", { name: "Add to the list" }), label: 2 },
      { target: page.locator(".grocery-not-ready"), label: 3 },
      { target: page.getByRole("heading", { name: "Household" }), label: 4, corner: "top-right" },
      { target: tick(page, "paper towels"), label: 5 },
      { target: item(page, "berries").locator(".grocery-item-amount"), label: 6 },
      { target: page.getByRole("button", { name: "Actions for berries" }), label: 7 },
    ]);
  });

  test("guide/grocery-list-ticks", async ({ page }) => {
    await openList(page, fakeWeeks([groceryWeek()]));
    const produce = category(page, "Produce");
    await expect(item(page, "onion")).toContainText("ticked earlier");
    await shot(
      page,
      "guide/grocery-list-ticks",
      [
        {
          target: item(page, "onion").locator(".grocery-item-note").last(),
          label: 1,
          corner: "top-right",
        },
        { target: item(page, "lemon").locator(".grocery-item-note"), label: 2 },
        { target: tick(page, "lemon"), label: 3 },
      ],
      { element: produce },
    );
  });

  test("guide/grocery-list-breakdown", async ({ page }) => {
    await openList(page, fakeWeeks([groceryWeek()]));
    await item(page, "onion")
      .getByRole("button", { name: /^onion/ })
      .click();
    const breakdown = item(page, "onion").locator(".grocery-breakdown");
    await expect(breakdown.locator("li")).toHaveCount(2);
    await shot(
      page,
      "guide/grocery-list-breakdown",
      [
        { target: item(page, "onion").locator(".grocery-item-amount"), label: 1 },
        { target: breakdown.locator("li").first(), label: 2 },
      ],
      { element: item(page, "onion") },
    );
  });

  test("guide/grocery-list-other", async ({ page }) => {
    await openList(page, fakeWeeks([groceryWeek()]));
    const other = category(page, "Other");
    await expect(other).toBeVisible();
    await shot(
      page,
      "guide/grocery-list-other",
      [{ target: other.locator(".grocery-item-note").first(), label: 1, corner: "top-right" }],
      { element: other },
    );
  });

  test("guide/grocery-list-extra-category", async ({ page }) => {
    await openList(page, fakeWeeks([groceryWeek()]));
    await page.getByRole("textbox", { name: "Add to the list" }).fill("birthday candles");
    await page.getByRole("button", { name: "Add", exact: true }).click();
    const select = page.getByRole("combobox", { name: /Store Category for/ });
    await expect(select).toBeFocused();
    await shot(
      page,
      "guide/grocery-list-extra-category",
      [
        { target: page.getByRole("textbox", { name: "Add to the list" }), label: 1 },
        { target: select, label: 2 },
        { target: page.getByRole("button", { name: "Add", exact: true }), label: 3 },
      ],
      { element: page.locator(".grocery-add") },
    );
  });

  test("guide/grocery-list-actions", async ({ page }) => {
    await openList(page, fakeWeeks([groceryWeek()]));
    await page.getByRole("button", { name: "Actions for lemon" }).click();
    const sheet = page.getByRole("dialog");
    await expect(sheet.getByRole("button", { name: "Remove added" })).toBeVisible();
    await shot(
      page,
      "guide/grocery-list-actions",
      [
        {
          target: sheet.getByRole("button", { name: "Always have this (pantry staple)" }),
          label: 1,
        },
        { target: sheet.getByRole("button", { name: "Move to category…" }), label: 2 },
        { target: sheet.getByRole("button", { name: "Remove added" }), label: 3 },
      ],
      { element: sheet },
    );
  });

  test("guide/grocery-list-move", async ({ page }) => {
    await openList(page, fakeWeeks([groceryWeek()]));
    await page.getByRole("button", { name: "Actions for berries" }).click();
    const sheet = page.getByRole("dialog");
    await sheet.getByRole("button", { name: "Move to category…" }).click();
    await sheet.getByText("Frozen", { exact: true }).click();
    await shot(
      page,
      "guide/grocery-list-move",
      [
        { target: sheet.getByText("Produce", { exact: true }), label: 1 },
        { target: sheet.getByText("Frozen", { exact: true }), label: 2 },
        { target: sheet.getByRole("button", { name: "Move" }), label: 3 },
      ],
      { element: sheet },
    );
  });

  test("guide/grocery-list-staples", async ({ page }) => {
    await staples(page, [SALT]);
    await openList(page, fakeWeeks([groceryWeek()]));
    await page.locator("summary", { hasText: "Pantry staples (1)" }).click();
    const footer = page.locator(".grocery-staples");
    await shot(
      page,
      "guide/grocery-list-staples",
      [
        { target: footer.locator("summary"), label: 1 },
        { target: footer.getByRole("button", { name: "Add salt" }), label: 2 },
      ],
      { element: footer, padding: 24 },
    );
  });

  test("guide/grocery-list-offline", async ({ page, context }) => {
    await openList(page, fakeWeeks([groceryWeek()]));
    await context.setOffline(true);
    await tick(page, "berries").click();
    await expect(page.locator(".sync-banner")).toContainText("1 change waiting to sync.");
    await shot(
      page,
      "guide/grocery-list-offline",
      [
        { target: page.locator(".sync-banner"), label: 1 },
        {
          target: page.getByText("You’re offline. Ticks and added items sync later", {
            exact: false,
          }),
          label: 2,
          corner: "top-right",
        },
        { target: tick(page, "berries"), label: 3 },
        { target: page.getByRole("button", { name: "Actions for berries" }), label: 4 },
      ],
      { fullPage: true },
    );
    await page.getByRole("button", { name: "Actions for lemon" }).click();
    const sheet = page.getByRole("dialog");
    await expect(sheet.getByRole("button", { name: "Move to category…" })).toBeDisabled();
    await shot(
      page,
      "guide/grocery-list-offline-actions",
      [
        {
          target: sheet.getByRole("button", { name: "Always have this (pantry staple)" }),
          label: 1,
        },
        { target: sheet.getByRole("button", { name: "Move to category…" }), label: 2 },
        { target: sheet.getByRole("button", { name: "Remove added" }), label: 3 },
      ],
      { element: sheet },
    );
    await context.setOffline(false);
  });

  test("guide/grocery-list-sign-in", async ({ page }) => {
    await signInAsEditor(page);
    await fakeWeeks([groceryWeek()]).attach(page);
    // The API's own refusal of a signed-out write, for the queued tick only.
    await page.route(/\/api\/weeks\/.*\/ticks/, (route) =>
      route.fulfill({ status: 403, json: { detail: "Only an editor can do that" } }),
    );
    await page.goto(`/week/${MONDAY}/grocery`);
    await expect(tick(page, "berries")).toBeVisible();
    await tick(page, "berries").click();
    const link = page.getByRole("link", { name: "Sign in to sync them." });
    await expect(link).toBeVisible();
    await shot(page, "guide/grocery-list-sign-in", [
      { target: page.locator(".sync-banner"), label: 1 },
      { target: link, label: 2 },
    ]);
  });

  test("guide/grocery-list-demo", async ({ page }) => {
    await page.goto(`/week/${MONDAY}/grocery`);
    await expect(page.getByText("Demo — changes aren’t saved")).toBeVisible();
    await expect(page.locator(".grocery-category").first()).toBeVisible();
    await shot(page, "guide/grocery-list-demo", [
      { target: page.locator(".demo-banner p").first(), label: 1 },
    ]);
  });
});

// ---------------------------------------------------------------------------------------------
// User guide: Fridge.

const FRIDGE = ["C7", "CN", "CQ", "CR", "CA", "C8", "C9"].map(canonical);

async function fillFridge(page: Page, ids: string[]) {
  await page.addInitScript(
    (held) => localStorage.setItem("plateful.fridge", held),
    JSON.stringify(ids),
  );
}

test.describe("guide/fridge", () => {
  test("guide/fridge-empty", async ({ page }) => {
    await page.goto("/fridge");
    const note = page.getByText(
      "Add what you have, and the recipes you can cook with it show here.",
    );
    await expect(note).toBeVisible();
    await shot(page, "guide/fridge-empty", [
      { target: page.getByRole("searchbox", { name: "Add an ingredient you have" }), label: 1 },
      { target: note, label: 2 },
    ]);
  });

  test("guide/fridge-suggestions", async ({ page }) => {
    await page.goto("/fridge");
    await expect(page.getByText("Add what you have, and the recipes")).toBeVisible();
    await page.getByRole("searchbox", { name: "Add an ingredient you have" }).fill("onion");
    const chips = page.getByRole("list", { name: "Suggestions" });
    await expect(chips.getByRole("button", { name: "Add green onion" })).toBeVisible();
    await shot(page, "guide/fridge-suggestions", [
      { target: page.getByRole("searchbox"), label: 1 },
      { target: chips.getByRole("button", { name: "Add onion" }), label: 2 },
    ]);
  });

  test("guide/fridge-filled", async ({ page }) => {
    await fillFridge(page, FRIDGE);
    await page.goto("/fridge");
    const oats = page
      .getByRole("list", { name: "Nothing missing" })
      .getByRole("listitem")
      .filter({ hasText: TITLES[OATS] });
    await expect(oats).toContainText("Have plain yogurt for milk");
    await shot(
      page,
      "guide/fridge-filled",
      [
        {
          target: page.getByRole("list", { name: "In the Fridge" }).getByRole("button").first(),
          label: 1,
        },
        { target: page.getByRole("button", { name: "Clear", exact: true }), label: 2 },
        { target: page.locator(".result-count"), label: 3, corner: "top-right" },
        {
          target: page.getByRole("heading", { name: "Nothing missing" }),
          label: 4,
          corner: "top-right",
        },
        { target: oats.locator(".fridge-swap"), label: 5 },
        { target: page.locator(".fridge-group summary"), label: 6, corner: "top-right" },
      ],
      { fullPage: true },
    );
  });

  test("guide/fridge-missing", async ({ page }) => {
    await fillFridge(page, FRIDGE);
    await page.goto("/fridge");
    const missing2 = page.locator(".fridge-group").filter({ hasText: "Missing 2" });
    await expect(missing2).toContainText("Missing: salt, 2 tbsp olive oil");
    await shot(
      page,
      "guide/fridge-missing",
      [{ target: missing2.locator(".fridge-notes p").first(), label: 1 }],
      { element: missing2 },
    );
  });
});

// ---------------------------------------------------------------------------------------------
// Concepts.

test("concepts/grocery-aggregation-example", async ({ page }) => {
  await openList(page, fakeWeeks([exampleWeek()]));
  await expect(item(page, "salt")).toBeVisible();
  for (const name of ["salt", "ground cumin"])
    await item(page, name)
      .getByRole("button", { name: new RegExp(`^${name}`) })
      .click();
  await shot(page, "concepts/grocery-aggregation-example", [], {
    element: category(page, "Spices"),
  });
});

test("concepts/fridge-matching-example", async ({ page }) => {
  await fillFridge(page, FRIDGE);
  await page.goto("/fridge");
  const chicken = page
    .getByRole("list", { name: "Missing 2" })
    .getByRole("listitem")
    .filter({ hasText: TITLES[CHICKEN] });
  await expect(chicken).toBeVisible();
  await shot(page, "concepts/fridge-matching-example", [], {
    element: page.locator(".fridge-group").filter({ hasText: "Nothing missing" }),
  });
});

test.describe("concepts/offline-and-sync", () => {
  test("concepts/offline-and-sync-updating", async ({ page }) => {
    await signInAsEditor(page);
    await fakeWeeks([guideWeek()]).attach(page);
    // Registered last, so it runs first: the API as it answers while a Schema Migration runs.
    await page.route(/\/api\/sync/, async (route) => {
      const response = await route.fetch();
      await route.fulfill({
        response,
        json: { ...(await response.json()), read_only: "updating" },
      });
    });
    await page.goto("/week");
    const banner = page.locator(".sync-banner");
    await expect(banner).toContainText("Updating — editing is back in a few minutes.");
    await shot(page, "concepts/offline-and-sync-updating", [
      { target: banner, label: 1 },
      {
        target: page.getByText("Editing is paused.", { exact: true }).last(),
        label: 2,
        corner: "top-right",
      },
    ]);
  });
});
