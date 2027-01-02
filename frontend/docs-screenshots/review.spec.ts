import type { Page } from "@playwright/test";
import { shot } from "./annotate";
import { expect, signInAsEditor, test } from "./fixtures";

// The images of the Review enrichment, Edit a recipe and Our Version guides, and of the Facts and
// Our Version concept pages. A test's title is its image's name, so
// `make docs-screenshots SHOTS=review-enrichment` reruns one page's.
//
// Every spec file shares one API, so nothing here writes: a confirm is answered by a stub, and the
// edit forms are shot before Save, Done or Save N changes.

const BEANS = "/recipes/01K7SEED000000000000000007/garlic-butter-green-beans";
const CHICKEN = "/recipes/01K7SEED000000000000000001/lemon-herb-roast-chicken";
const SOUP = "/recipes/01K7SEED000000000000000004/tomato-lentil-soup";

// A tall phone, so a whole sheet or form fits in one image.
const TALL = { width: 393, height: 1500 };

const tab = (page: Page, name: string) => page.getByRole("tab", { name: new RegExp(`^${name}`) });
const panel = (page: Page, name: string) =>
  page.getByRole("tabpanel", { name: new RegExp(`^${name}`) });
const sheet = (page: Page) => page.getByRole("dialog");
const detail = (page: Page, title: string) =>
  sheet(page)
    .locator(".review-detail")
    .filter({ has: page.locator(`h3:text-is("${title}")`) });

async function openBeans(page: Page, size = TALL) {
  await page.setViewportSize(size);
  await signInAsEditor(page);
  await page.goto(BEANS);
  await expect(panel(page, "Ingredients").getByText("3 to check, incl. 1 flagged")).toBeVisible();
}

// Answers a confirm with the recipe as it is, so the toast shows and nothing is written.
async function stubConfirm(page: Page) {
  await page.route("**/api/recipes/*/confirm", async (route) => {
    const id = new URL(route.request().url()).pathname.split("/")[3];
    const recipe = await (await page.request.get(`/api/recipes/${id}`)).json();
    await route.fulfill({
      json: { recipe, confirm_batch: "01K7SHOT00000000000000000B", ready: false },
    });
  });
}

// --- Review enrichment ---------------------------------------------------------------------------

test("guide/review-enrichment-needs-review", async ({ page }) => {
  await page.setViewportSize({ width: 393, height: 1000 });
  await signInAsEditor(page);
  await page.goto("/recipes");
  const chip = page.getByRole("button", { name: /^Needs Review · \d+$/ });
  await chip.click();
  const card = page
    .getByRole("list", { name: "Recipes" })
    .getByRole("listitem")
    .filter({ hasText: "Garlic Butter Green Beans" });
  await expect(card.getByText("Awaiting Review")).toBeVisible();
  await shot(page, "guide/review-enrichment-needs-review", [
    { target: chip, label: 1 },
    { target: card.getByText("Awaiting Review"), label: 2 },
    { target: card.getByText(/to check/), label: 3 },
  ]);
});

test("guide/review-enrichment-ingredients", async ({ page }) => {
  await openBeans(page);
  const ingredients = panel(page, "Ingredients");
  await shot(
    page,
    "guide/review-enrichment-ingredients",
    [
      { target: tab(page, "Ingredients"), label: 1 },
      {
        target: ingredients.getByRole("button", { name: /^Unchecked: green beans/ }),
        label: 2,
        corner: "top-right",
      },
      { target: ingredients.getByRole("button", { name: /^Flagged: butter/ }), label: 3 },
      { target: ingredients.locator(".review-substitutions"), label: 4, corner: "top-right" },
      { target: ingredients.locator(".review-bar"), label: 5, corner: "top-right" },
    ],
    { element: page.locator("main") },
  );
});

test("guide/review-enrichment-flagged-sheet", async ({ page }) => {
  await openBeans(page);
  await panel(page, "Ingredients")
    .getByRole("button", { name: /^Flagged: butter/ })
    .click();
  const dialog = sheet(page);
  await expect(dialog.getByText("Enrichment Issue")).toBeVisible();
  await shot(
    page,
    "guide/review-enrichment-flagged-sheet",
    [
      { target: detail(page, "Parse"), label: 1 },
      {
        target: detail(page, "Canonical Ingredient"),
        label: 2,
      },
      { target: detail(page, "Weight"), label: 3 },
      {
        target: detail(page, "Enrichment Issue"),
        label: 4,
      },
      {
        target: dialog.locator(".sheet-actions .review-note"),
        label: 5,
        corner: "bottom-right",
      },
      { target: dialog.locator(".wording-note"), label: 6, corner: "bottom-right" },
      { target: dialog.getByRole("button", { name: "Edit" }), label: 7 },
      { target: dialog.getByRole("button", { name: "Accept correction" }), label: 8 },
    ],
    { element: dialog, padding: 0 },
  );
});

async function editButter(page: Page, size: { width: number; height: number }) {
  await openBeans(page, size);
  await panel(page, "Ingredients")
    .getByRole("button", { name: /^Flagged: butter/ })
    .click();
  const dialog = sheet(page);
  await dialog.getByRole("button", { name: "Edit" }).click();
  await expect(dialog.getByRole("radio", { name: "Butter, salted · SR Legacy" })).toBeChecked();
  return dialog;
}

test("guide/review-enrichment-line-form", async ({ page }) => {
  const dialog = await editButter(page, { width: 393, height: 1200 });
  const group = (name: string) => dialog.getByRole("group", { name, exact: true });
  await shot(page, "guide/review-enrichment-line-form", [
    { target: group("Line"), label: 1 },
    { target: group("Canonical Ingredient"), label: 2 },
    { target: dialog.getByRole("textbox", { name: "Find an FDC food" }), label: 3 },
  ]);
});

test("guide/review-enrichment-food-form", async ({ page }) => {
  const dialog = await editButter(page, { width: 393, height: 1100 });
  const group = (name: string) => dialog.getByRole("group", { name, exact: true });
  await dialog.getByRole("radio", { name: "Keep the written unit" }).focus();
  await shot(page, "guide/review-enrichment-food-form", [
    { target: group("Portion"), label: 4 },
    { target: group("Weight"), label: 5 },
    { target: dialog.getByRole("button", { name: "Save" }), label: 6 },
  ]);
});

test("guide/review-enrichment-new-canonical", async ({ page }) => {
  await openBeans(page, { width: 393, height: 1400 });
  await panel(page, "Ingredients")
    .getByRole("button", { name: /^Flagged: butter/ })
    .click();
  const dialog = sheet(page);
  await dialog.getByRole("button", { name: "Edit" }).click();
  await dialog.getByRole("textbox", { name: "Find or create one" }).fill("cultured butter");
  await dialog.getByText("New: cultured butter").click();
  await expect(dialog.getByRole("textbox", { name: "New name" })).toBeVisible();
  const canonical = dialog.getByRole("group", { name: "Canonical Ingredient", exact: true });
  await shot(
    page,
    "guide/review-enrichment-new-canonical",
    [
      { target: dialog.getByText("Keep butter"), label: 1 },
      { target: dialog.getByText("New: cultured butter"), label: 2 },
      { target: dialog.locator(".item-edit-new"), label: 3 },
      { target: dialog.locator(".item-edit-reach"), label: 4 },
    ],
    { element: canonical },
  );
});

test("guide/review-enrichment-step-sheet", async ({ page }) => {
  await openBeans(page, { width: 393, height: 1000 });
  await tab(page, "Steps").click();
  await panel(page, "Steps")
    .getByRole("button", { name: /^Unchecked: Melt/ })
    .click();
  const dialog = sheet(page);
  await expect(dialog.getByText("Segments")).toBeVisible();
  await shot(
    page,
    "guide/review-enrichment-step-sheet",
    [
      { target: detail(page, "Segments"), label: 1 },
      { target: detail(page, "Uses"), label: 2 },
      { target: dialog.getByRole("button", { name: "Confirm" }), label: 3 },
    ],
    { element: dialog, padding: 0 },
  );
});

test("guide/review-enrichment-step-form", async ({ page }) => {
  await openBeans(page, { width: 393, height: 1000 });
  await tab(page, "Steps").click();
  await panel(page, "Steps")
    .getByRole("button", { name: /^Unchecked: Melt/ })
    .click();
  const dialog = sheet(page);
  await dialog.getByRole("button", { name: "Edit" }).click();
  await expect(dialog.getByText("Step Portions")).toBeVisible();
  await shot(
    page,
    "guide/review-enrichment-step-form",
    [
      {
        target: dialog.getByRole("group", { name: "Step Portions", exact: true }),
        label: 1,
      },
      {
        target: dialog
          .locator("fieldset")
          .filter({ has: page.locator('legend:has-text("Timer")') }),
        label: 2,
      },
    ],
    { element: dialog, padding: 0 },
  );
});

async function editSubstitute(page: Page) {
  await openBeans(page, { width: 393, height: 852 });
  await panel(page, "Ingredients")
    .getByRole("button", { name: /unsalted butter ≈ ×1 for butter/ })
    .click();
  const dialog = sheet(page);
  await dialog.getByRole("button", { name: "Edit" }).click();
  await expect(
    dialog.getByRole("radio", { name: "Butter, without salt · SR Legacy" }),
  ).toBeChecked();
  return dialog;
}

test("guide/review-enrichment-substitution-form", async ({ page }) => {
  const dialog = await editSubstitute(page);
  await shot(page, "guide/review-enrichment-substitution-form", [
    { target: dialog.getByRole("textbox", { name: "Ratio" }), label: 1 },
    { target: dialog.getByRole("textbox", { name: "Note" }), label: 2 },
    { target: dialog.getByRole("textbox", { name: "Find an FDC food" }), label: 3 },
  ]);
});

test("guide/review-enrichment-substitution-foot", async ({ page }) => {
  const dialog = await editSubstitute(page);
  await dialog.getByRole("button", { name: /^Remove/ }).focus();
  await shot(page, "guide/review-enrichment-substitution-foot", [
    { target: dialog.getByRole("group", { name: "Portion", exact: true }), label: 4 },
    { target: dialog.getByRole("button", { name: /^Save/ }), label: 5 },
    { target: dialog.getByRole("button", { name: /^Remove/ }), label: 6 },
  ]);
});

test("guide/review-enrichment-suggested-difficulty", async ({ page }) => {
  await page.setViewportSize({ width: 393, height: 1300 });
  await signInAsEditor(page);
  await page.goto(SOUP);
  await tab(page, "About").click();
  const about = panel(page, "About");
  const item = about.getByRole("button", { name: /^Unchecked: / }).first();
  await expect(item).toBeVisible();
  await shot(
    page,
    "guide/review-enrichment-suggested-difficulty",
    [
      { target: tab(page, "About"), label: 1 },
      { target: item, label: 2 },
      { target: about.locator(".review-bar"), label: 3 },
    ],
    { element: page.locator("main") },
  );
});

test("guide/review-enrichment-toast", async ({ page }) => {
  await openBeans(page, { width: 393, height: 852 });
  await stubConfirm(page);
  await tab(page, "Steps").click();
  await panel(page, "Steps")
    .getByRole("button", { name: /^Confirm \d+ on this tab$/ })
    .click();
  const toast = page.getByRole("status").filter({ hasText: "Confirmed." });
  await expect(toast).toBeVisible();
  await shot(page, "guide/review-enrichment-toast", [
    { target: toast.getByRole("button", { name: "Undo" }), label: 1 },
  ]);
});

// --- Edit a recipe -------------------------------------------------------------------------------

test("guide/edit-a-recipe-edit-button", async ({ page }) => {
  await signInAsEditor(page);
  await page.goto(SOUP);
  await expect(page.getByRole("button", { name: "Edit", exact: true })).toBeVisible();
  await shot(page, "guide/edit-a-recipe-edit-button", [
    { target: page.locator(".difficulty").first(), label: 1 },
    { target: page.getByRole("button", { name: "Edit", exact: true }), label: 2 },
  ]);
});

test("guide/edit-a-recipe-form", async ({ page }) => {
  await page.setViewportSize({ width: 393, height: 1000 });
  await signInAsEditor(page);
  await page.goto(BEANS);
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  const form = page.getByRole("form", { name: "Edit recipe" });
  await expect(form.getByText("1 photo")).toBeVisible();
  await page.getByLabel("Tags").fill("side, weeknight");
  // The image is of the fields above Our Version, which has its own images: hide it, so the
  // fieldset ends at Tags and fits in the viewport, clear of the tab bar.
  await page.addStyleTag({ content: ".our-version-field { display: none }" });
  await shot(
    page,
    "guide/edit-a-recipe-form",
    [
      { target: form.locator(".photo-options"), label: 1 },
      { target: form.getByRole("slider", { name: "Focal Point" }), label: 2 },
      { target: form.locator(".difficulty-field"), label: 3, corner: "top-right" },
      { target: page.getByLabel("Servings"), label: 4 },
      { target: page.getByLabel("Tags"), label: 5 },
    ],
    { element: form.locator(".review-fields") },
  );
});

test("guide/edit-a-recipe-save", async ({ page }) => {
  await page.setViewportSize({ width: 393, height: 2600 });
  await signInAsEditor(page);
  await page.goto(BEANS);
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  const form = page.getByRole("form", { name: "Edit recipe" });
  await page.getByLabel("Tags").fill("side, weeknight");
  await expect(form.getByRole("button", { name: "Save 1 change" })).toBeVisible();
  await shot(
    page,
    "guide/edit-a-recipe-save",
    [
      { target: form.getByRole("button", { name: "Save 1 change" }), label: 1 },
      { target: form.getByRole("button", { name: "Cancel", exact: true }), label: 2 },
      { target: form.getByRole("button", { name: "Delete recipe" }), label: 3 },
    ],
    { element: form.locator(".review-actions, .edit-delete").last(), padding: 140 },
  );
});

// --- Our Version ---------------------------------------------------------------------------------

async function openChicken(page: Page, size = TALL) {
  await page.setViewportSize(size);
  await signInAsEditor(page);
  await page.goto(CHICKEN);
  await expect(page.getByText("was 1 tsp")).toBeVisible();
}

test("guide/our-version-ingredients", async ({ page }) => {
  await openChicken(page);
  const ingredients = panel(page, "Ingredients");
  await shot(
    page,
    "guide/our-version-ingredients",
    [
      { target: ingredients.getByText("was 1 tsp"), label: 1, corner: "top-right" },
      { target: ingredients.getByText("added in Our Version"), label: 2, corner: "top-right" },
    ],
    { element: ingredients },
  );
});

test("guide/our-version-steps", async ({ page }) => {
  await openChicken(page);
  await tab(page, "Steps").click();
  const steps = panel(page, "Steps");
  await shot(
    page,
    "guide/our-version-steps",
    [
      { target: tab(page, "Steps"), label: 1 },
      { target: steps.getByText("changed in Our Version"), label: 2, corner: "top-right" },
    ],
    { element: page.locator("main") },
  );
});

test("guide/our-version-adjust", async ({ page }) => {
  await openChicken(page, { width: 393, height: 852 });
  await page.getByRole("button", { name: /^Adjust/ }).click();
  const adjust = page.getByRole("dialog", { name: "Adjust" });
  await shot(
    page,
    "guide/our-version-adjust",
    [
      { target: adjust.getByRole("button", { name: "Our Version", exact: true }), label: 1 },
      { target: adjust.getByRole("button", { name: "Original", exact: true }), label: 2 },
    ],
    { element: adjust, padding: 0 },
  );
});

async function openOurEditor(page: Page, height = 2600) {
  await openChicken(page, { width: 393, height });
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  const ours = page.getByRole("group", { name: "Our Version" });
  await expect(ours.getByText("Changed").first()).toBeVisible();
  return ours;
}

test("guide/our-version-editor", async ({ page }) => {
  const ours = await openOurEditor(page);
  const row = (text: string) => ours.locator(".our-version-row").filter({ hasText: text });
  const mark = (text: string) => row(text).locator(".our-version-mark");
  await shot(
    page,
    "guide/our-version-editor",
    [
      { target: mark("garlic cloves"), label: 1, corner: "top-right" },
      { target: mark("fresh thyme"), label: 2, corner: "top-right" },
      { target: row("2 tbsp olive oil").locator(".our-version-actions"), label: 3 },
      { target: mark("kosher salt"), label: 4, corner: "top-right" },
      { target: ours.getByRole("button", { name: "Add a line", exact: true }), label: 5 },
    ],
    { element: ours.locator(".our-version-part").first() },
  );
});

test("guide/our-version-editor-steps", async ({ page }) => {
  const ours = await openOurEditor(page);
  await page.setViewportSize({ width: 393, height: 852 });
  const remove = ours.getByRole("button", { name: "Remove Our Version" });
  await remove.scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollBy(0, 200));
  const row = ours.locator(".our-version-row").filter({ hasText: "Rub the chicken" });
  await shot(page, "guide/our-version-editor-steps", [
    { target: row.locator(".our-version-mark"), label: 6, corner: "top-right" },
    { target: ours.getByRole("button", { name: "Add a step", exact: true }), label: 7 },
    { target: ours.getByLabel("Note"), label: 8 },
    { target: remove, label: 9 },
  ]);
});

test("guide/our-version-line-sheet", async ({ page }) => {
  const ours = await openOurEditor(page);
  await page.setViewportSize({ width: 393, height: 852 });
  await ours.getByRole("button", { name: "Edit ½ tsp kosher salt" }).click();
  const dialog = sheet(page);
  await expect(dialog.getByRole("textbox", { name: "Amount" })).toBeVisible();
  await expect(dialog.getByText("Searching the FDC foods…")).toBeHidden();
  await expect(dialog.getByText(/current FDC food/)).toHaveCount(0);
  await shot(
    page,
    "guide/our-version-line-sheet",
    [
      { target: dialog.getByRole("textbox", { name: "Amount" }), label: 1 },
      { target: dialog.getByRole("button", { name: "Done" }), label: 2 },
    ],
    { element: dialog, padding: 0 },
  );
});

test("guide/our-version-substitutes-sheet", async ({ page }) => {
  const ours = await openOurEditor(page);
  await ours.getByRole("button", { name: "Substitutes for 2 lemons, halved" }).click();
  const dialog = sheet(page);
  await dialog.getByRole("button", { name: "Add a substitute" }).click();
  await expect(dialog.getByRole("textbox", { name: "Find or create one" })).toBeVisible();
  await shot(
    page,
    "guide/our-version-substitutes-sheet",
    [
      { target: dialog.getByRole("textbox", { name: "Find or create one" }), label: 1 },
      { target: dialog.getByRole("textbox", { name: "Ratio" }), label: 2 },
      { target: dialog.getByRole("button", { name: "Add a substitute" }), label: 3 },
      { target: dialog.getByRole("button", { name: "Done" }), label: 4 },
    ],
    { element: dialog, padding: 0 },
  );
});

test("guide/our-version-step-sheet", async ({ page }) => {
  const ours = await openOurEditor(page);
  await ours.getByRole("button", { name: /^Edit Rub the chicken/ }).click();
  const dialog = sheet(page);
  await expect(dialog.getByRole("textbox", { name: "Step" })).toBeVisible();
  await shot(
    page,
    "guide/our-version-step-sheet",
    [
      { target: dialog.getByRole("textbox", { name: "Step" }), label: 1 },
      { target: dialog.getByRole("button", { name: "Done" }), label: 2 },
    ],
    { element: dialog, padding: 0 },
  );
});

// --- Concepts ------------------------------------------------------------------------------------

test("concepts/facts-and-propagation-reach", async ({ page }) => {
  const dialog = await editButter(page, { width: 393, height: 1200 });
  const again = dialog.locator("label", {
    has: page.getByRole("radio", { name: "butter", exact: true }),
  });
  await again.click();
  await expect(dialog.locator(".item-edit-reach")).toBeVisible();
  await shot(
    page,
    "concepts/facts-and-propagation-reach",
    [
      { target: dialog.getByText("Keep butter"), label: 1 },
      { target: again, label: 2 },
      { target: dialog.locator(".item-edit-reach"), label: 3 },
    ],
    { element: dialog.getByRole("group", { name: "Canonical Ingredient", exact: true }) },
  );
});
