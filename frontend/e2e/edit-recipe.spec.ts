import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  type APIRequestContext,
  expect,
  type Locator,
  type Page,
  type TestInfo,
  test,
} from "@playwright/test";
import { SCHEMA_VERSION } from "../src/schemaVersion";

// The local API's fake sign-in and fake web (backend/src/recipes/local.py) aren't on a deployed stack.
test.skip(!!process.env.E2E_BASE_URL, "needs the local API's fake sign-in and fake web");

// In WebKit, page.route stops seeing requests once a service worker registers.
test.use({ serviceWorkers: "block" });

// Every project shares one local API, so each test edits a recipe of its own, never a seed one.
const pageUrl = (path: string, { project, retry, repeatEachIndex }: TestInfo) =>
  `https://plateful.test/${path}-${project.name}-r${retry}-e${repeatEachIndex}`;

type Saved = { id: string; version: number; original: { title: string } };

async function signIn(api: APIRequestContext) {
  const signedIn = await api.post("/api/session", {
    data: { credential: "fake:editor@example.com" },
  });
  expect(signedIn.ok(), "fake sign-in").toBe(true);
}

// Adds a recipe through the API, rated 1, 1, 1 and tagged "weeknight".
async function addRecipe(api: APIRequestContext, url: string): Promise<Saved> {
  const ingested = await api.post("/api/ingest", { data: { url } });
  expect(ingested.status(), "ingest").toBe(200);
  const { source, original } = await ingested.json();
  const saved = await api.post("/api/recipes", {
    data: {
      source,
      original,
      difficulty: { prep: 1, cook: 1, cleanup: 1 },
      tags: ["weeknight"],
    },
  });
  expect(saved.status(), "save").toBe(201);
  return saved.json();
}

// Adds a recipe with the page's first two photos stored, the first its Preview Photo.
async function addRecipeWithPhotos(api: APIRequestContext, url: string): Promise<Saved> {
  const ingested = await api.post("/api/ingest", { data: { url } });
  expect(ingested.status(), "ingest").toBe(200);
  const { source, original, candidate_photos } = await ingested.json();
  const images = [];
  for (const photo of (candidate_photos as string[]).slice(0, 2)) {
    const stored = await api.post("/api/images", { data: { url: photo } });
    expect(stored.status(), "store photo").toBe(200);
    images.push(await stored.json());
  }
  expect(images, "two stored photos").toHaveLength(2);
  const saved = await api.post("/api/recipes", {
    data: {
      source,
      original,
      tags: [],
      images,
      preview: { image_id: images[0].id, focal_x: 0.5, focal_y: 0.5 },
    },
  });
  expect(saved.status(), "save").toBe(201);
  return saved.json();
}

async function openRecipe(page: Page, recipe: Saved) {
  await page.goto(`/recipes/${recipe.id}`);
  await expect(page.getByRole("heading", { level: 1, name: recipe.original.title })).toBeVisible();
}

async function editorOpens(page: Page, testInfo: TestInfo, path: string) {
  await signIn(page.request);
  const recipe = await addRecipe(page.request, pageUrl(path, testInfo));
  await openRecipe(page, recipe);
  return recipe;
}

// The FDC Snapshot release the API has: the committed snapshot's file name, minus its extension.
const FDC_DIR = fileURLToPath(new URL("../../backend/src/recipes/data", import.meta.url));
const FDC_RELEASE = (readdirSync(FDC_DIR).find((f) => f.endsWith(".json.gz")) ?? "").replace(
  ".json.gz",
  "",
);
// A fresh ULID: a first character of 0 to 7, then 25 of Crockford's base 32.
const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const ulid = () =>
  `0${Array.from({ length: 25 }, () => CROCKFORD[Math.floor(Math.random() * 32)]).join("")}`;

// Enriches the recipe's olive oil line alone (1 tbsp, an FDC food of 119 kcal) and confirms it, so
// the recipe has a nutrition estimate once it has servings.
async function enrichOil(api: APIRequestContext, { id, original }: Saved) {
  const stamp = { provenance: "llm", confidence: 0.9, estimated: false };
  const oil = ulid();
  const enriched = await api.put(`/api/recipes/${id}/enrichment`, {
    headers: { "x-plateful-service-token": "local-dev-service-token" },
    data: {
      enrichment_version: 1,
      fdc_release: FDC_RELEASE,
      facts: {
        ingredients: {
          i2: {
            parse: {
              ...stamp,
              quantity: { low: 1, high: 1 },
              unit: "tbsp",
              unit_kind: "volume",
              name: "olive oil",
              preparation: null,
            },
            match: { ...stamp, canonical_id: oil, fdc_id: 171413, portion_id: 88667 },
          },
        },
        steps: {},
      },
      issues: [],
      canonical_ingredients: [
        {
          id: oil,
          name: `oil for ${original.title}`,
          family: "oil",
          store_category_id: "aisles",
          version: 1,
          schema_version: SCHEMA_VERSION,
        },
      ],
      wordings: [],
    },
  });
  expect(enriched.status(), await enriched.text()).toBe(200);
  const confirmed = await api.post(`/api/recipes/${id}/confirm`, {
    data: {
      version: (await enriched.json()).version,
      fact_ids: ["i2.parse", "i2.match", "i2.conversion"],
    },
  });
  expect(confirmed.status(), await confirmed.text()).toBe(200);
}

const hero = (page: Page) => page.locator(".hero");
const difficulty = (scope: ReturnType<Page["locator"]>) => scope.getByLabel(/^Difficulty:/);
const tags = (scope: ReturnType<Page["locator"]>) => scope.getByRole("list", { name: "Tags" });
const rate = (page: Page, part: string, n: string) =>
  page.getByRole("group", { name: part }).getByText(n, { exact: true }).click();
const tagsField = (page: Page) => page.getByRole("textbox", { name: "Tags" });
const ONE_ONE_ONE = "Difficulty: Prep 1 of 3, Cook 1 of 3, Cleanup 1 of 3, total 3 of 9";

async function expectUnchanged(page: Page) {
  await expect(page.getByRole("button", { name: "Edit", exact: true })).toBeVisible();
  await expect(tagsField(page)).toHaveCount(0);
  await expect(difficulty(hero(page))).toHaveAttribute("aria-label", ONE_ONE_ONE);
  await expect(tags(hero(page)).getByRole("listitem")).toHaveText(["weeknight"]);
}

test("an editor edits Difficulty and Tags in one save, and the card shows them", async ({
  page,
}, testInfo) => {
  const recipe = await editorOpens(page, testInfo, "edit-saves");
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  // The Edit button that had focus is gone, so focus moves to the form's heading.
  await expect(page.getByRole("heading", { name: "Edit recipe" })).toBeFocused();
  const save = page.getByRole("button", { name: /^Save \d+ changes?$/ });
  await expect(save).toHaveText("Save 0 changes");
  await expect(save).toBeDisabled();

  // Each rating's whole slice of the pill is its target, at least 50px tall.
  for (const n of ["1", "2", "3"]) {
    const box = await page
      .getByRole("group", { name: "Cook" })
      .locator("label", { hasText: n })
      .boundingBox();
    expect(box?.height).toBeGreaterThanOrEqual(50);
    expect(box?.width).toBeGreaterThanOrEqual(50);
  }
  await rate(page, "Cook", "3");
  await expect(save).toHaveText("Save 1 change");
  await tagsField(page).fill("weeknight, rice");
  await expect(save).toHaveText("Save 2 changes");
  await save.click();

  await expect(page.getByRole("button", { name: "Edit", exact: true })).toBeVisible();
  await expect(tagsField(page)).toHaveCount(0);
  await expect(difficulty(hero(page))).toHaveAttribute(
    "aria-label",
    "Difficulty: Prep 1 of 3, Cook 3 of 3, Cleanup 1 of 3, total 5 of 9",
  );
  await expect(tags(hero(page)).getByRole("listitem")).toHaveText(["weeknight", "rice"]);

  await page.getByRole("button", { name: "Back", exact: true }).click();
  const card = page
    .getByRole("list", { name: "Recipes" })
    .getByRole("link")
    .filter({ hasText: recipe.original.title });
  await expect(difficulty(card)).toHaveAttribute(
    "aria-label",
    "Difficulty: Prep 1 of 3, Cook 3 of 3, Cleanup 1 of 3, total 5 of 9",
  );
  await expect(tags(card).getByRole("listitem")).toHaveText(["weeknight", "rice"]);
});

test("an editor sets the servings of a recipe with none, and its nutrition estimate appears", async ({
  page,
}, testInfo) => {
  await signIn(page.request);
  const recipe = await addRecipe(page.request, pageUrl("no-servings/edit-servings", testInfo));
  await enrichOil(page.request, recipe);
  await openRecipe(page, recipe);
  const kcal = page.getByText(/kcal per serving$/);
  const edit = page.getByRole("button", { name: "Edit", exact: true });
  const servings = page.getByRole("textbox", { name: "Servings" });
  const save = page.getByRole("button", { name: "Save 1 change" });
  await expect(edit).toBeVisible();
  await expect(kcal).toHaveCount(0);

  await edit.click();
  await expect(servings).toHaveValue("");
  await expect(servings).toHaveAccessibleDescription("Optional.");
  await servings.fill("4.5");
  const problem = page.getByText("Servings must be a whole number from 1 to 1000, or empty.");
  await expect(problem).toHaveCount(1);
  await expect(servings).toHaveAccessibleDescription(/^Optional\. Servings must be/);
  // Save is far below the field on a phone, so a blocked save goes back up to it.
  await save.click();
  await expect(servings).toBeFocused();
  await expect(servings).toBeInViewport({ ratio: 1 });
  await expect(problem).toBeInViewport({ ratio: 1 });
  await expect(problem).toHaveCount(1);
  await servings.fill("2");
  await expect(problem).toHaveCount(0);
  await save.click();
  await expect(kcal).toHaveText(/≈ 60 kcal per serving$/);
  // The Yield stays as the Source words it.
  await page.getByRole("tab", { name: "About" }).click();
  await expect(page.getByRole("tabpanel", { name: "About" })).toContainText("1 large pot");

  await edit.click();
  await expect(servings).toHaveValue("2");
  await servings.fill("");
  await save.click();
  await expect(edit).toBeVisible();
  await expect(kcal).toHaveCount(0);
});

test("a save whose Collection reload fails keeps the recipe on screen and says to reload", async ({
  page,
}, testInfo) => {
  const recipe = await editorOpens(page, testInfo, "edit-reload-fails");
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await tagsField(page).fill("weeknight, rice");
  await page.route("**/api/v/collection/**", (route) => route.abort());
  await page.getByRole("button", { name: "Save 1 change" }).click();

  await expect(page.getByRole("alert")).toHaveText(
    "Saved, but couldn’t refresh. Reload to see the latest.",
  );
  await expect(page.getByRole("alert")).toBeFocused();
  await expect(page.getByRole("button", { name: "Edit", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { level: 1, name: recipe.original.title })).toBeVisible();
});

test("Cancel discards the draft", async ({ page }, testInfo) => {
  await editorOpens(page, testInfo, "edit-cancels");
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await rate(page, "Prep", "2");
  await tagsField(page).fill("soup");
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expectUnchanged(page);

  // Edit opens afresh from the recipe, not the discarded draft.
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(tagsField(page)).toHaveValue("weeknight");
});

test("leaving the page discards the draft", async ({ page }, testInfo) => {
  const recipe = await editorOpens(page, testInfo, "edit-leaves");
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await tagsField(page).fill("soup");
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await expect(page.getByRole("list", { name: "Recipes" })).toBeVisible();
  await page
    .getByRole("list", { name: "Recipes" })
    .getByRole("link")
    .filter({ hasText: recipe.original.title })
    .click();
  await expectUnchanged(page);
});

test("a save that lost a race shows the newer recipe and says so", async ({ page }, testInfo) => {
  const recipe = await editorOpens(page, testInfo, "edit-conflicts");
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await tagsField(page).fill("soup");

  // Another device saves first.
  const elsewhere = await page.request.patch(`/api/recipes/${recipe.id}`, {
    data: { version: recipe.version, operations: [{ op: "set_tags", tags: ["from elsewhere"] }] },
  });
  expect(elsewhere.status(), "patch elsewhere").toBe(200);

  await page.getByRole("button", { name: "Save 1 change" }).click();
  await expect(page.getByRole("alert")).toHaveText(
    "This recipe changed on another device. Showing the newer version.",
  );
  await expect(page.getByRole("alert")).toBeFocused();
  await expect(tagsField(page)).toHaveCount(0);
  await expect(tags(hero(page)).getByRole("listitem")).toHaveText(["from elsewhere"]);
});

test("a save that lost a race, then couldn't reload, says to reload", async ({
  page,
}, testInfo) => {
  const recipe = await editorOpens(page, testInfo, "edit-conflict-reload-fails");
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await tagsField(page).fill("soup");

  const elsewhere = await page.request.patch(`/api/recipes/${recipe.id}`, {
    data: { version: recipe.version, operations: [{ op: "set_tags", tags: ["from elsewhere"] }] },
  });
  expect(elsewhere.status(), "patch elsewhere").toBe(200);
  await page.route("**/api/v/collection/**", (route) => route.abort());

  await page.getByRole("button", { name: "Save 1 change" }).click();
  await expect(page.getByRole("alert")).toHaveText(
    "This recipe changed on another device, but couldn’t refresh. Reload to see the newer version.",
  );
  await expect(page.getByRole("alert")).toBeFocused();
  await expect(tagsField(page)).toHaveCount(0);
});

test("a delete that lost a race shows the newer recipe and says so", async ({ page }, testInfo) => {
  const recipe = await editorOpens(page, testInfo, "edit-delete-conflicts");
  await page.getByRole("button", { name: "Edit", exact: true }).click();

  // Another device saves first.
  const elsewhere = await page.request.patch(`/api/recipes/${recipe.id}`, {
    data: { version: recipe.version, operations: [{ op: "set_tags", tags: ["from elsewhere"] }] },
  });
  expect(elsewhere.status(), "patch elsewhere").toBe(200);

  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Delete recipe" }).click();
  await expect(page.getByRole("alert")).toHaveText(
    "This recipe changed on another device. Showing the newer version.",
  );
  await expect(page.getByRole("alert")).toBeFocused();
  await expect(tagsField(page)).toHaveCount(0);
  await expect(tags(hero(page)).getByRole("listitem")).toHaveText(["from elsewhere"]);
  await expect(page).toHaveURL(new RegExp(`/recipes/${recipe.id}/`));
});

test("a save after another device deleted the recipe says it's gone", async ({
  page,
}, testInfo) => {
  const recipe = await editorOpens(page, testInfo, "edit-deleted-elsewhere");
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await tagsField(page).fill("soup");

  const elsewhere = await page.request.delete(`/api/recipes/${recipe.id}`, {
    params: { version: recipe.version },
  });
  expect(elsewhere.status(), "delete elsewhere").toBe(204);

  await page.getByRole("button", { name: "Save 1 change" }).click();
  await expect(page.getByRole("alert")).toHaveText("This recipe was deleted on another device.");
  await expect(page.getByRole("alert")).toBeFocused();
  await expect(page.getByRole("heading", { level: 1, name: "Recipe not found" })).toBeVisible();
  // The notice says why, so the not-found page's own note doesn't repeat it.
  await expect(page.getByText("There’s no recipe at this address.")).toHaveCount(0);
  await expect(tagsField(page)).toHaveCount(0);
});

test("an editor deletes a recipe and it leaves the Collection", async ({ page }, testInfo) => {
  const recipe = await editorOpens(page, testInfo, "edit-deletes");
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Delete recipe" }).click();
  // A delete rewrites the Collection, which on the run's one busy local API can take seconds.
  await expect(page).toHaveURL(/\/recipes$/, { timeout: 15_000 });
  const grid = page.getByRole("list", { name: "Recipes" });
  await expect(grid.getByRole("link").first()).toBeVisible();
  await expect(grid.getByRole("link").filter({ hasText: recipe.original.title })).toHaveCount(0);
});

test("Delete asks first, and keeps the recipe when declined", async ({ page }, testInfo) => {
  await editorOpens(page, testInfo, "edit-keeps");
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  page.once("dialog", (dialog) => dialog.dismiss());
  await page.getByRole("button", { name: "Delete recipe" }).click();
  await expect(page.getByRole("button", { name: "Save 0 changes" })).toBeVisible();
});

test("Edit is off while offline", async ({ page, context }, testInfo) => {
  await editorOpens(page, testInfo, "edit-offline");
  await context.setOffline(true);
  await expect(page.getByRole("button", { name: "Edit", exact: true })).toBeDisabled();
  await expect(page.getByRole("main")).toContainText(
    "You’re offline. Edit the recipe once you’re back online.",
  );
  await context.setOffline(false);
  await expect(page.getByRole("button", { name: "Edit", exact: true })).toBeEnabled();
});

test("a visitor sees Difficulty and Tags with no Edit", async ({ page, request }, testInfo) => {
  // The editor adds it through the separate request context, so this page stays a visitor's.
  await signIn(request);
  const recipe = await addRecipe(request, pageUrl("edit-visitor", testInfo));

  await openRecipe(page, recipe);
  await expect(difficulty(hero(page))).toHaveAttribute("aria-label", ONE_ONE_ONE);
  await expect(tags(hero(page)).getByRole("listitem")).toHaveText(["weeknight"]);
  await expect(page.getByRole("button", { name: "Edit", exact: true })).toHaveCount(0);
});

test("an editor changes the Preview Photo and Focal Point, and the header and card show them", async ({
  page,
}, testInfo) => {
  await signIn(page.request);
  const recipe = await addRecipeWithPhotos(page.request, pageUrl("edit-photo", testInfo));
  await openRecipe(page, recipe);
  const plateImage = (scope: Locator) => scope.locator(".plate img");
  const objectPositionOf = (image: Locator) =>
    image.evaluate((img) => (img as HTMLImageElement).style.objectPosition);
  const header = plateImage(hero(page));
  await expect(header).toHaveAttribute("src", /^\/images\/[0-9a-f]+\.webp$/);
  const before = await header.getAttribute("src");

  await page.getByRole("button", { name: "Edit", exact: true }).click();
  const picker = page.getByRole("group", { name: "Photo" });
  await expect(picker.getByRole("radio", { name: "Photo 1" })).toBeChecked();
  const save = page.getByRole("button", { name: /^Save \d+ changes?$/ });
  await expect(save).toHaveText("Save 0 changes");
  // Clicks the label: the radio itself is visually hidden behind its swatch.
  await picker
    .locator("label", { has: page.getByRole("radio", { name: "Photo 2", exact: true }) })
    .click();
  await expect(save).toHaveText("Save 1 change");
  const focal = page.getByRole("slider", { name: "Focal Point" });
  await focal.focus();
  await focal.press("ArrowLeft");
  await focal.press("ArrowUp");
  await expect(save).toHaveText("Save 1 change");
  await save.click();

  await expect(page.getByRole("button", { name: "Edit", exact: true })).toBeVisible();
  await expect(header).not.toHaveAttribute("src", before ?? "");
  await expect(header).toHaveAttribute("src", /^\/images\/[0-9a-f]+\.webp$/);
  const position = await objectPositionOf(header);
  expect(position).not.toBe("50% 50%");

  await page.getByRole("button", { name: "Back", exact: true }).click();
  const card = page
    .getByRole("list", { name: "Recipes" })
    .getByRole("link")
    .filter({ hasText: recipe.original.title });
  const cardImage = plateImage(card);
  await expect(cardImage).toHaveAttribute("src", /^\/images\/[0-9a-f]+-card\.webp$/);
  expect(await cardImage.getAttribute("src")).not.toBe(before?.replace(".webp", "-card.webp"));
  expect(await objectPositionOf(cardImage)).toBe(position);
});
