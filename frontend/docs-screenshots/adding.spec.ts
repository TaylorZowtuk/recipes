import type { Page } from "@playwright/test";
import { SCHEMA_VERSION } from "../src/schemaVersion";
import { shot } from "./annotate";
import { expect, signInAsEditor, test } from "./fixtures";

// The images of the pages about adding recipes: Getting started's tutorial, Add a recipe, Favorite
// Sites and the recipe lifecycle. Every spec file shares one API, so these tests write nothing to
// it: a save, a Queued Ingest and a duplicate are answered with page.route. Ingest itself stores
// nothing, and the Candidate Photos it stores are in no Collection. Each test that ingests uses
// its own path on the fake web, under MINE.

const MINE = "docs-adding";
const fake = (path: string) => `https://plateful.test/${path}`;
const titleOf = (url: string) =>
  (url.split("/").pop() ?? "")
    .split("-")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");

const PENDING = "/recipes/01K7SEED000000000000000005";
const REVIEW_ID = "01K7SEED000000000000000007";
const REVIEW = `/recipes/${REVIEW_ID}/garlic-butter-green-beans`;
const BUTTER = "01K7SEED0000000000000000C1";

// The fake web's refusals (local.py), answered as the API would queue them, without the write.
const REFUSALS: Record<string, { state: string; reason: string }> = {
  blocked: { state: "waiting", reason: "blocked" },
  "robots-denied": { state: "needs_page", reason: "robots" },
};

// The Waiting to be added list holds only this page's own Queued Ingests, all queued at the same
// moment, so it's the same on every run. An ingest the fake web refuses joins it, writing nothing.
async function onlyMyQueue(page: Page) {
  const queue: object[] = [];
  await page.route("**/api/queued-ingests", (route) =>
    route.request().method() === "GET" ? route.fulfill({ json: queue }) : route.continue(),
  );
  await page.route("**/api/ingest", async (route) => {
    const { url } = route.request().postDataJSON() as { url: string };
    const refusal = REFUSALS[new URL(url).pathname.split("/")[1] ?? ""];
    if (!refusal) return route.fallback();
    const queuedAt = "2026-11-04T11:30:00Z";
    const queued = {
      schema_version: SCHEMA_VERSION,
      id: `01K7ADD000000000000000Q00${queue.length}`,
      source: { kind: "website", url, site_name: "plateful.test", captured_at: queuedAt },
      dedupe_key: url,
      ...refusal,
      queued_at: queuedAt,
    };
    queue.push(queued);
    await route.fulfill({ status: 202, json: queued });
  });
}

const SAVED_ID = "01K7ADD0000000000000000SV1";

// A save answered as stored, writing nothing. As after a real save, /api/sync then names a newer
// Collection version, whose bundle is the seeded one with the new recipe's card, Pending enrichment.
async function fakeSave(page: Page) {
  type NewRecipe = {
    source: { url: string; site_name: string };
    original: { title: string; stated_times: Record<string, { seconds?: number | null } | null> };
    tags: string[];
    difficulty: unknown;
    preview: unknown;
  };
  let saved: NewRecipe | undefined;
  let seeded = 0; // the API's own Collection version
  await page.route("**/api/recipes", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    saved = route.request().postDataJSON() as NewRecipe;
    await route.fulfill({
      status: 201,
      json: { ...saved, id: SAVED_ID, version: 1, status: "pending" },
    });
  });
  await page.route(/\/api\/sync/, async (route) => {
    const response = await route.fetch();
    const sync = await response.json();
    seeded = sync.collection_version;
    if (saved) sync.collection_version = seeded + 1;
    await route.fulfill({ response, json: sync });
  });
  await page.route("**/api/v/collection/*", async (route) => {
    const url = route.request().url();
    if (!saved || !url.endsWith(`/${seeded + 1}`)) return route.fallback();
    const response = await route.fetch({ url: url.replace(/\d+$/, String(seeded)) });
    const collection = await response.json();
    // The seeded Pending recipe's card, for the fields a new recipe's card shares with it.
    const pending = collection.cards.find((c: { status: string }) => c.status === "pending");
    const card = {
      ...pending,
      id: SAVED_ID,
      title: saved.original.title,
      site_name: saved.source.site_name,
      host: new URL(saved.source.url).host,
      stated_seconds: statedSeconds(saved.original.stated_times),
      tags: saved.tags,
      difficulty: saved.difficulty,
      preview: saved.preview,
      recipe_version: 1,
    };
    await route.fulfill({
      response,
      json: { ...collection, collection_version: seeded + 1, cards: [...collection.cards, card] },
    });
  });
}

// As models.stated_seconds: the stated total, or else prep + cook when both are stated.
function statedSeconds(times: Record<string, { seconds?: number | null } | null>) {
  const { total, prep, cook } = times;
  if (total?.seconds != null) return total.seconds;
  return prep?.seconds != null && cook?.seconds != null ? prep.seconds + cook.seconds : null;
}

async function openAdd(page: Page) {
  await signInAsEditor(page);
  await page.goto("/add");
  await expect(page.getByRole("heading", { level: 1, name: "Add a recipe" })).toBeVisible();
  await expect(
    page.getByText(/Nothing is waiting\.|Waiting for the fallback|Needs the page/).first(),
  ).toBeVisible();
}

const urlField = (page: Page) => page.getByRole("textbox", { name: "Recipe web address" });

async function fetchRecipe(page: Page, url: string) {
  await urlField(page).fill(url);
  await page.getByRole("button", { name: "Fetch" }).click();
}

async function reviewOf(page: Page, url: string) {
  await fetchRecipe(page, url);
  await expect(page.getByRole("heading", { level: 2, name: titleOf(url) })).toBeVisible();
  await expect(page.getByRole("group", { name: "Photo" }).getByRole("status")).toHaveText(
    "3 photos",
  );
}

const queuedItem = (page: Page, url: string) =>
  page
    .getByRole("list", { name: "Waiting to be added" })
    .getByRole("listitem")
    .filter({ hasText: url });

// Shows a recipe as Ready, as if its last Review Item were confirmed, writing nothing.
async function asReady(page: Page, id: string) {
  await page.route("**/api/v/collection/*", async (route) => {
    const response = await route.fetch();
    const collection = await response.json();
    const cards = collection.cards.map((c: { id: string }) =>
      c.id === id ? { ...c, status: "ready" } : c,
    );
    await route.fulfill({ response, json: { ...collection, cards } });
  });
  await page.route(new RegExp(`/api/(v/)?recipes/${id}`), async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...(await response.json()), status: "ready" } });
  });
}

const planned = (entry: string, recipe_id: string, recipe_title: string) => ({
  entry_id: `01K7DOCSADD00000000000000${entry}`,
  recipe_id,
  recipe_title,
  amount: { kind: "scale", factor: 1 },
});

const WEEK = {
  schema_version: 1,
  week_start: "2026-11-02",
  grocery_ticks: [] as string[],
  grocery_extras: {},
  version: 3,
  days: [
    [planned("E1", REVIEW_ID, "Garlic Butter Green Beans")],
    [
      planned(
        "E2",
        "01K7SEED000000000000000005",
        "Grandma-Style Slow-Simmered Beef and Barley Stew with Root Vegetables",
      ),
    ],
    [],
    [],
    [],
    [],
    [],
  ],
};

// ---- Getting started: add a recipe and check it ----

test("getting-started/add-and-validate-fetch", async ({ page }) => {
  await onlyMyQueue(page);
  await openAdd(page);
  await urlField(page).fill(fake(`${MINE}-lemon-skillet-rice`));
  await shot(page, "getting-started/add-and-validate-fetch", [
    { target: urlField(page), label: 1 },
    { target: page.getByRole("button", { name: "Fetch" }), label: 2 },
    { target: page.getByRole("heading", { name: "Waiting to be added" }), label: 3 },
  ]);
});

test("getting-started/add-and-validate-review", async ({ page }) => {
  const url = fake(`${MINE}-tutorial-herb-rice`);
  await onlyMyQueue(page);
  await fakeSave(page);
  await openAdd(page);
  await reviewOf(page, url);
  const picker = page.getByRole("group", { name: "Photo" });
  await picker.locator("label", { has: page.getByRole("radio", { name: "Photo 2" }) }).click();
  await shot(page, "getting-started/add-and-validate-review", [
    { target: page.locator(".review .hero .plate"), label: 1 },
    { target: page.getByRole("heading", { level: 2, name: titleOf(url) }), label: 2 },
    { target: picker.locator(".photo-options"), label: 3 },
  ]);

  // The Focal Point, moved to the right, with its small round preview.
  const focal = page.getByRole("slider", { name: "Focal Point" });
  await focal.focus();
  for (let i = 0; i < 4; i++) await focal.press("ArrowRight");
  await shot(
    page,
    "getting-started/add-and-validate-focal",
    [
      { target: page.locator(".focal-marker"), label: 1 },
      { target: page.locator(".focal-plate"), label: 2 },
    ],
    { element: page.locator(".focal") },
  );

  // Difficulty, Tags and Save.
  const rate = (part: string, n: string) =>
    page.getByRole("group", { name: part }).getByText(n, { exact: true }).click();
  await rate("Prep", "1");
  await rate("Cook", "2");
  await rate("Cleanup", "1");
  await page.getByRole("textbox", { name: "Tags" }).fill("weeknight, rice");
  await shot(
    page,
    "getting-started/add-and-validate-save",
    [
      // Clear of the heading "Difficulty", at the group's top left.
      { target: page.getByRole("group", { name: "Difficulty" }), label: 1, corner: "top-right" },
      { target: page.getByRole("textbox", { name: "Tags" }), label: 2 },
      { target: page.getByRole("button", { name: "Save recipe" }), label: 3 },
    ],
    { element: page.locator(".review-form") },
  );

  // Saved: the card in the grid, Pending enrichment.
  await page.getByRole("button", { name: "Save recipe" }).click();
  await expect(page).toHaveURL(/\/recipes$/);
  const card = page
    .getByRole("list", { name: "Recipes" })
    .getByRole("listitem")
    .filter({ hasText: titleOf(url) });
  await expect(card).toContainText("Enrichment pending");
  await shot(
    page,
    "getting-started/add-and-validate-pending-card",
    [{ target: card.getByText("Enrichment pending"), label: 1 }],
    { element: card },
  );
});

test("getting-started/add-and-validate-pending-recipe", async ({ page }) => {
  await signInAsEditor(page);
  await page.goto(PENDING);
  await expect(page.getByRole("heading", { level: 1, name: /Grandma-Style/ })).toBeVisible();
  // The card's data shows the heading first; the page is its full height once the recipe is in.
  await expect(page.getByText("3/4 cup pearl barley")).toBeVisible();
  await shot(
    page,
    "getting-started/add-and-validate-pending-recipe",
    [
      {
        target: page.getByText("Scaling and units are ready once this recipe is enriched"),
        label: 1,
      },
      { target: page.getByRole("tabpanel", { name: "Ingredients" }), label: 2 },
    ],
    { fullPage: true },
  );
});

test("getting-started/add-and-validate-needs-review", async ({ page }) => {
  await signInAsEditor(page);
  await page.goto("/recipes");
  const chip = page.getByRole("button", { name: /^Needs Review/ });
  await expect(chip).toBeVisible();
  await shot(page, "getting-started/add-and-validate-needs-review-chip", [
    { target: chip, label: 1 },
  ]);
  await chip.click();
  const card = page
    .getByRole("list", { name: "Recipes" })
    .getByRole("listitem")
    .filter({ hasText: "Garlic Butter Green Beans" });
  await expect(card).toContainText("Awaiting Review");
  await shot(
    page,
    "getting-started/add-and-validate-needs-review",
    [
      { target: card.getByText("Awaiting Review"), label: 1 },
      { target: card.getByText(/to check/), label: 2 },
    ],
    { element: card },
  );
});

test("getting-started/add-and-validate-review-bar", async ({ page }) => {
  await signInAsEditor(page);
  await page.goto(REVIEW);
  await expect(page.getByText("3 to check, incl. 1 flagged").first()).toBeVisible();
  const bar = page.locator(".review-bar").first();
  await shot(
    page,
    "getting-started/add-and-validate-review-bar",
    [
      { target: page.getByRole("button", { name: /^Flagged: butter/ }).first(), label: 1 },
      { target: bar.locator(".review-bar-left"), label: 2 },
      { target: bar.getByRole("button", { name: /^Confirm/ }), label: 3 },
    ],
    { fullPage: true },
  );
});

test("getting-started/add-and-validate-ready-toast", async ({ page }) => {
  // A confirm answered as if it made the recipe Ready, writing nothing.
  await page.route("**/api/recipes/*/confirm", async (route) => {
    const id = new URL(route.request().url()).pathname.split("/")[3];
    const recipe = await (await page.request.get(`/api/recipes/${id}`)).json();
    await route.fulfill({
      json: { recipe, confirm_batch: "01K7DOCSADD000000000000000B", ready: true },
    });
  });
  await signInAsEditor(page);
  await page.goto(REVIEW);
  await expect(page.getByText("3 to check, incl. 1 flagged").first()).toBeVisible();
  await page.getByRole("tab", { name: "Steps" }).click();
  await page.getByRole("button", { name: "Confirm 1 on this tab" }).click();
  const toast = page.getByText("This recipe is now Ready", { exact: false });
  await expect(toast).toBeVisible();
  await shot(page, "getting-started/add-and-validate-ready-toast", [
    { target: toast, label: 1 },
    { target: page.getByRole("button", { name: "Undo" }), label: 2 },
  ]);
});

test("getting-started/add-and-validate-grocery", async ({ page }) => {
  await asReady(page, REVIEW_ID);
  await page.route("**/api/weeks/*", (route) => route.fulfill({ json: WEEK }));
  await signInAsEditor(page);
  await page.goto("/week/2026-11-02/grocery");
  const notReady = page.locator(".grocery-not-ready");
  await expect(notReady).toBeVisible();
  await expect(page.getByText("Dairy").first()).toBeVisible();
  await shot(
    page,
    "getting-started/add-and-validate-grocery",
    [
      { target: page.getByText("butter", { exact: false }).first(), label: 1 },
      { target: notReady, label: 2 },
    ],
    { fullPage: true },
  );
});

test("getting-started/add-and-validate-fridge", async ({ page }) => {
  await asReady(page, REVIEW_ID);
  await page.addInitScript(
    (ids) => localStorage.setItem("plateful.fridge", ids),
    JSON.stringify([BUTTER]),
  );
  await page.goto("/fridge");
  const card = page.getByRole("listitem").filter({ hasText: "Garlic Butter Green Beans" }).first();
  await expect(card).toBeVisible();
  await shot(page, "getting-started/add-and-validate-fridge", [
    { target: page.getByRole("button", { name: /butter/i }).first(), label: 1 },
    { target: card, label: 2 },
  ]);
});

// ---- User guide: Add a recipe ----

test("guide/add-a-recipe-menu", async ({ page }) => {
  await signInAsEditor(page);
  await page.goto("/recipes");
  await expect(page.getByText("Sesame Noodles with Crispy Tofu").first()).toBeVisible();
  await page.getByRole("button", { name: "Account" }).first().click();
  const item = page.getByRole("menuitem", { name: "Add a recipe" });
  await expect(item).toBeVisible();
  await shot(page, "guide/add-a-recipe-menu", [
    { target: page.getByRole("button", { name: "Account" }).first(), label: 1 },
    { target: item, label: 2 },
  ]);
});

test("guide/add-a-recipe-review", async ({ page }) => {
  const url = fake(`${MINE}-guide-barley-salad`);
  await onlyMyQueue(page);
  await openAdd(page);
  await reviewOf(page, url);
  const picker = page.getByRole("group", { name: "Photo" });
  await shot(page, "guide/add-a-recipe-review", [
    { target: page.locator(".review .hero .hero-site").first(), label: 1 },
    { target: page.getByRole("heading", { level: 2, name: titleOf(url) }), label: 2 },
    { target: picker.getByRole("status"), label: 3, corner: "top-right" },
    { target: page.locator(".photo-option").first(), label: 4 },
    { target: page.locator(".photo-option").nth(1), label: 5 },
  ]);
  await shot(
    page,
    "guide/add-a-recipe-review-form",
    [
      { target: page.getByRole("group", { name: "Difficulty" }), label: 1, corner: "top-right" },
      { target: page.getByRole("textbox", { name: "Tags" }), label: 2 },
      { target: page.getByRole("button", { name: "Save recipe" }), label: 3 },
      { target: page.getByRole("button", { name: "Start over" }), label: 4 },
    ],
    { element: page.locator(".review-form") },
  );
});

test("guide/add-a-recipe-storing", async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/images", async (route) => {
    await held;
    await route.continue();
  });
  await onlyMyQueue(page);
  await openAdd(page);
  await fetchRecipe(page, fake(`${MINE}-guide-slow-photos`));
  const picker = page.getByRole("group", { name: "Photo" });
  await expect(picker.getByRole("status")).toHaveText("Getting the photos…");
  await shot(
    page,
    "guide/add-a-recipe-storing",
    [
      { target: picker.getByRole("status"), label: 1, corner: "top-right" },
      { target: page.getByRole("button", { name: "Save recipe" }), label: 2 },
      {
        target: page.getByText("Save waits until the photos are in."),
        label: 3,
        corner: "top-right",
      },
    ],
    { fullPage: true },
  );
  release();
});

test("guide/add-a-recipe-duplicate", async ({ page }) => {
  const url = fake(`${MINE}-guide-saved-soup`);
  // Answered as a Source already in the Collection, as Sesame Noodles, writing nothing.
  await page.route("**/api/ingest", (route) =>
    route.fulfill({
      status: 409,
      json: {
        detail: "Already in the Collection",
        recipe_id: "01K7SEED000000000000000002",
        queued_ingest_id: null,
      },
    }),
  );
  await onlyMyQueue(page);
  await openAdd(page);
  await fetchRecipe(page, url);
  const note = page.getByText("This recipe is already in the Collection.");
  await expect(note).toBeVisible();
  await shot(
    page,
    "guide/add-a-recipe-duplicate",
    [{ target: page.getByRole("link", { name: "Open it" }), label: 1 }],
    { element: page.locator(".ingest-form") },
  );
});

test("guide/add-a-recipe-error", async ({ page }) => {
  await onlyMyQueue(page);
  await openAdd(page);
  await fetchRecipe(page, fake(`missing/${MINE}-gone`));
  const alert = page.getByRole("alert");
  await expect(alert).toHaveText("That page isn’t on the site. Check the address and try again.");
  await shot(page, "guide/add-a-recipe-error", [{ target: alert, label: 1 }], {
    element: page.locator(".ingest-form"),
  });
});

test("guide/add-a-recipe-queued", async ({ page }) => {
  const waiting = fake(`blocked/${MINE}-turned-away`);
  const needsPage = fake(`robots-denied/${MINE}-no-robots`);
  await onlyMyQueue(page);
  await openAdd(page);
  await fetchRecipe(page, waiting);
  await expect(queuedItem(page, waiting)).toBeVisible();
  await fetchRecipe(page, needsPage);
  await expect(queuedItem(page, needsPage)).toBeVisible();
  const second = queuedItem(page, needsPage);
  await shot(
    page,
    "guide/add-a-recipe-queued",
    [
      { target: page.locator(".ingest-form p[role=status]"), label: 1, corner: "top-right" },
      { target: second.locator(".queued-url"), label: 2, corner: "top-right" },
      { target: second.locator(".queued-meta"), label: 3 },
      { target: second.locator(".badge"), label: 4 },
      { target: second.getByRole("button", { name: /^Paste its page/ }), label: 5 },
      { target: second.getByRole("button", { name: /^Discard/ }), label: 6 },
    ],
    { fullPage: true },
  );

  // Paste the page.
  await second.getByRole("button", { name: /^Paste its page/ }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Paste the page" })).toBeVisible();
  await shot(page, "guide/add-a-recipe-paste", [
    { target: page.locator(".paste-page .queued-url"), label: 1 },
    { target: page.getByRole("textbox", { name: "The page’s source (HTML)" }), label: 2 },
    { target: page.getByRole("button", { name: "Read the page" }), label: 3 },
    { target: page.getByRole("button", { name: "Back to the list" }), label: 4 },
  ]);
});

test("guide/add-a-recipe-offline", async ({ page, context }) => {
  await onlyMyQueue(page);
  await openAdd(page);
  await context.setOffline(true);
  const note = page.getByText("You’re offline. Add a recipe once you’re back online.");
  await expect(note).toBeVisible();
  await shot(page, "guide/add-a-recipe-offline", [
    { target: note, label: 1, corner: "top-right" },
    { target: urlField(page), label: 2 },
  ]);
  await context.setOffline(false);
});

// ---- User guide: Favorite Sites ----

test("guide/favorite-sites-visitor", async ({ page }) => {
  await page.goto("/sites");
  const list = page.getByRole("list", { name: "Favorite Sites" });
  await expect(list).toBeVisible();
  const first = list.getByRole("listitem").first();
  await shot(page, "guide/favorite-sites-visitor", [
    { target: first.locator(".queued-site"), label: 1 },
    { target: first.locator(".site-address"), label: 2 },
    { target: first.locator(".site-note"), label: 3 },
    { target: first.locator(".queued-meta"), label: 4 },
  ]);
});

test("guide/favorite-sites-editor", async ({ page }) => {
  await signInAsEditor(page);
  await page.goto("/sites");
  const list = page.getByRole("list", { name: "Favorite Sites" });
  await expect(list).toBeVisible();
  await shot(page, "guide/favorite-sites-editor", [
    { target: page.getByRole("button", { name: "Edit", exact: true }), label: 1 },
    {
      target: list.getByRole("button", { name: /^Add a recipe from this site/ }).first(),
      label: 2,
    },
  ]);
});

test("guide/favorite-sites-from-site", async ({ page, context }) => {
  await onlyMyQueue(page);
  await signInAsEditor(page);
  await page.goto("/sites");
  // The site's own page opens in a new tab: close it, as it's off the fake web.
  context.on("page", (opened) => void opened.close());
  await page
    .getByRole("list", { name: "Favorite Sites" })
    .getByRole("button", { name: /^Add a recipe from this site/ })
    .first()
    .click();
  const note = page.getByText("Adding a recipe from Example Kitchen", { exact: false });
  await expect(note).toBeVisible();
  await shot(page, "guide/favorite-sites-from-site", [
    { target: note, label: 1 },
    { target: urlField(page), label: 2 },
  ]);
});

test("guide/favorite-sites-edit", async ({ page }) => {
  await signInAsEditor(page);
  await page.goto("/sites");
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(page.getByRole("button", { name: "Add a site" })).toBeVisible();
  await page.getByRole("textbox", { name: "Note" }).nth(1).fill("Sourdough and rye.");
  const row = page.locator(".site-fields").first();
  await shot(
    page,
    "guide/favorite-sites-edit",
    [
      { target: row.locator(".queued-meta"), label: 1, corner: "top-right" },
      { target: row.getByRole("textbox", { name: "Name" }), label: 2, corner: "top-right" },
      { target: row.getByRole("textbox", { name: "Address" }), label: 3, corner: "top-right" },
      { target: row.getByRole("textbox", { name: "Note" }), label: 4, corner: "top-right" },
      { target: row.getByRole("button", { name: /^Move down/ }), label: 5 },
      { target: row.getByRole("button", { name: /^Delete/ }), label: 6 },
      { target: page.getByRole("button", { name: "Add a site" }), label: 7 },
      { target: page.getByRole("button", { name: "Save 1 change" }), label: 8 },
      { target: page.getByRole("button", { name: "Cancel" }), label: 9 },
    ],
    { fullPage: true },
  );
});

// ---- Concepts: the recipe lifecycle ----

test("concepts/recipe-lifecycle-cards", { tag: "@desktop" }, async ({ page }) => {
  await signInAsEditor(page);
  await page.goto("/recipes");
  const grid = page.getByRole("list", { name: "Recipes" });
  const pending = grid.getByRole("listitem").filter({ hasText: "Grandma-Style" }).first();
  await expect(pending).toContainText("Enrichment pending");
  await shot(
    page,
    "concepts/recipe-lifecycle-pending-card",
    [{ target: pending.getByText("Enrichment pending"), label: 1 }],
    { element: pending },
  );
});
