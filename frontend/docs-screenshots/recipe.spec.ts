import type { Page } from "@playwright/test";
import { shot } from "./annotate";
import { expect, NOW, signInAsEditor, test } from "./fixtures";

// The recipe pages' screenshots: Read a recipe, Adjust a recipe, Cooking Mode and timers, the Cook
// a recipe tutorial and the concept pages on amounts and Difficulty. A test's title is its image's
// name, so `make docs-screenshots SHOTS=recipe-view` reruns only that page's. Nothing here writes:
// swaps, Adjust choices, Step ticks and Timers live in the page or in this browser's storage.

const CHICKEN = "/recipes/01K7SEED000000000000000001/lemon-herb-roast-chicken";
const NOODLES_ID = "01K7SEED000000000000000002";
const NOODLES = `/recipes/${NOODLES_ID}/sesame-noodles-with-crispy-tofu`;
const NOODLES_TITLE = "Sesame Noodles with Crispy Tofu";
const OATS = "/recipes/01K7SEED000000000000000003/overnight-oats";
const SOUP = "/recipes/01K7SEED000000000000000004/tomato-lentil-soup";
const STEW = "/recipes/01K7SEED000000000000000005";
const TACO = "/recipes/01K7SEED000000000000000006/smoky-taco-seasoning";
const BEANS = "/recipes/01K7SEED000000000000000007/garlic-butter-green-beans";
const SALT = "/recipes/01K7SEED000000000000000008/everyday-seasoning-salt";

const PHONE_TALL = { width: 393, height: 1500 };

const adjustButton = (page: Page) => page.getByRole("button", { name: /^Adjust/ });
const adjustSheet = (page: Page) => page.getByRole("dialog", { name: "Adjust" });
const chip = (page: Page, name: string) =>
  adjustSheet(page).getByRole("button", { name, exact: true });
const cookButton = (page: Page) => page.getByRole("button", { name: /^(Cook|Resume)$/ });
const tab = (page: Page, name: string) => page.getByRole("tab", { name: new RegExp(`^${name}`) });
const panel = (page: Page, name: string) => page.getByRole("tabpanel", { name });
const line = (page: Page, name: string) =>
  panel(page, "Ingredients").getByRole("listitem").filter({ hasText: name }).first();
const stepItem = (page: Page, n: number) =>
  panel(page, "Steps")
    .getByRole("listitem")
    .nth(n - 1);
const hero = (page: Page) => page.locator("header.hero");
const dock = (page: Page) => page.getByRole("region", { name: "Timers" });
const cooking = (page: Page, title = NOODLES_TITLE) => page.getByRole("dialog", { name: title });

async function open(page: Page, path: string, loaded: string) {
  await page.goto(path);
  await expect(page.getByText(loaded).first()).toBeVisible();
}

async function choose(page: Page, ...names: string[]) {
  await adjustButton(page).click();
  await expect(adjustSheet(page)).toBeVisible();
  for (const name of names) {
    await chip(page, name).click();
    await expect(chip(page, name)).toHaveAttribute("aria-pressed", "true");
  }
  await adjustSheet(page).getByRole("button", { name: "Done" }).click();
  await expect(adjustSheet(page)).toBeHidden();
}

// Step ticks live in this browser's storage, so a test can start with some steps done.
async function tickSteps(page: Page, recipeId: string, stepIds: string[]) {
  await page.addInitScript(
    ([key, value]) => localStorage.setItem(key as string, value as string),
    [`plateful.ticks.${recipeId}`, JSON.stringify(stepIds)],
  );
}

// ---------------------------------------------------------------- Read a recipe

test("guide/recipe-view-header", async ({ page }) => {
  await open(page, NOODLES, "firm tofu");
  await shot(page, "guide/recipe-view-header", [
    { target: page.locator(".plate-hero"), label: 1 },
    { target: page.locator(".hero-site"), label: 2 },
    { target: page.getByRole("heading", { level: 1 }), label: 3 },
    { target: page.locator(".hero-time"), label: 4 },
    { target: hero(page).locator(".difficulty"), label: 5 },
    { target: hero(page).getByRole("list", { name: "Tags" }), label: 6 },
    { target: adjustButton(page), label: 7 },
    { target: cookButton(page), label: 8 },
    { target: page.getByRole("tablist", { name: "Recipe" }), label: 9 },
  ]);
});

test("guide/recipe-view-ingredients", async ({ page }) => {
  await page.setViewportSize(PHONE_TALL);
  await open(page, NOODLES, "firm tofu");
  const ingredients = panel(page, "Ingredients");
  await shot(
    page,
    "guide/recipe-view-ingredients",
    [
      { target: ingredients.getByRole("heading", { name: "For the sauce" }), label: 1 },
      { target: line(page, "tahini").locator(".ingredient-name"), label: 2 },
      { target: line(page, "tahini").locator(".ingredient-amount"), label: 3 },
      { target: line(page, "chili oil").locator(".ingredient-prep"), label: 4 },
      { target: line(page, "firm tofu").locator(".ingredient-prep"), label: 5 },
      { target: line(page, "green onions").locator(".ingredient-amount"), label: 6 },
    ],
    { element: ingredients },
  );
});

test("guide/recipe-view-steps", async ({ page }) => {
  await page.setViewportSize(PHONE_TALL);
  await tickSteps(page, NOODLES_ID, ["s1"]);
  await open(page, NOODLES, "firm tofu");
  await tab(page, "Steps").click();
  const steps = panel(page, "Steps");
  await expect(steps.getByText("Fry in")).toBeVisible();
  await shot(
    page,
    "guide/recipe-view-steps",
    [
      { target: stepItem(page, 1).getByRole("button", { name: "Step 1 done" }), label: 1 },
      { target: stepItem(page, 1).locator(".step-body"), label: 2 },
      { target: stepItem(page, 2).locator(".step-amount").first(), label: 3 },
      { target: steps.getByRole("button", { name: "Start a timer for 8-10 minutes" }), label: 4 },
      { target: stepItem(page, 4).locator(".step-amount").nth(1), label: 5 },
    ],
    { element: steps },
  );
});

test("guide/recipe-view-about", async ({ page }) => {
  await page.setViewportSize(PHONE_TALL);
  await open(page, NOODLES, "firm tofu");
  await tab(page, "About").click();
  const about = panel(page, "About");
  await expect(about.getByText("Nutrition per serving")).toBeVisible();
  await shot(
    page,
    "guide/recipe-view-about",
    [
      { target: about.locator(".facts").first(), label: 1 },
      { target: about.locator(".nutrition"), label: 2 },
      { target: about.locator(".nutrition-not-counted"), label: 3, corner: "top-right" },
      { target: about.locator(".source"), label: 4, corner: "bottom-left" },
    ],
    { element: about },
  );
});

test("guide/recipe-view-our-version", async ({ page }) => {
  await page.setViewportSize(PHONE_TALL);
  await open(page, CHICKEN, "whole chicken");
  const ingredients = panel(page, "Ingredients");
  await shot(
    page,
    "guide/recipe-view-our-version",
    [
      {
        target: line(page, "garlic cloves").locator(".our-version-note"),
        label: 1,
        corner: "top-right",
      },
      {
        target: line(page, "kosher salt").locator(".our-version-note"),
        label: 2,
        corner: "top-right",
      },
    ],
    { element: ingredients },
  );
});

test("guide/recipe-view-our-version-steps", async ({ page }) => {
  await page.setViewportSize(PHONE_TALL);
  await open(page, CHICKEN, "whole chicken");
  await tab(page, "Steps").click();
  const steps = panel(page, "Steps");
  await expect(steps.getByText("changed in Our Version")).toBeVisible();
  await shot(
    page,
    "guide/recipe-view-our-version-steps",
    [
      { target: stepItem(page, 2).locator(".step-amount").first(), label: 1 },
      { target: stepItem(page, 3).locator(".step-body"), label: 2, corner: "top-right" },
    ],
    { element: steps },
  );
});

test("guide/recipe-view-our-version-about", async ({ page }) => {
  await page.setViewportSize(PHONE_TALL);
  await open(page, CHICKEN, "whole chicken");
  await tab(page, "About").click();
  const about = panel(page, "About");
  await expect(about.getByText("Less salt")).toBeVisible();
  await shot(
    page,
    "guide/recipe-view-our-version-about",
    [
      {
        target: about.getByRole("heading", { name: "Our Version" }),
        label: 1,
        corner: "top-right",
      },
    ],
    { element: about },
  );
});

test("guide/recipe-view-substitute", async ({ page }) => {
  await open(page, OATS, "rolled oats");
  const milk = line(page, "milk");
  await shot(
    page,
    "guide/recipe-view-substitute",
    [
      { target: milk.locator(".ingredient-substitute"), label: 1, corner: "bottom-left" },
      { target: milk.getByRole("button", { name: "Swap milk for yogurt" }), label: 2 },
    ],
    { element: panel(page, "Ingredients") },
  );
});

test("guide/recipe-view-swapped", async ({ page }) => {
  await open(page, OATS, "rolled oats");
  await page.getByRole("button", { name: "Swap milk for yogurt" }).click();
  const swapped = line(page, "yogurt");
  await expect(page.getByRole("button", { name: "Swap back to milk" })).toBeVisible();
  await shot(page, "guide/recipe-view-swapped", [
    { target: panel(page, "Ingredients").locator(".ingredient-name").nth(1), label: 1 },
    { target: page.locator(".ingredient-substitute").first(), label: 2 },
    { target: page.getByRole("button", { name: "Swap back to milk" }), label: 3 },
    { target: page.locator(".hero-time"), label: 4 },
  ]);
  await expect(swapped).toBeVisible();
});

test("guide/recipe-view-pending", async ({ page }) => {
  await page.setViewportSize({ width: 393, height: 1000 });
  await open(page, STEW, "900 g stewing beef, cubed");
  await shot(page, "guide/recipe-view-pending", [
    { target: page.locator(".plate-hero"), label: 1 },
    { target: adjustButton(page), label: 2 },
    { target: page.locator(".adjust-note"), label: 3 },
    { target: line(page, "stewing beef"), label: 4, corner: "top-right" },
  ]);
});

test("guide/recipe-view-ratio", async ({ page }) => {
  await page.setViewportSize({ width: 393, height: 1100 });
  await open(page, TACO, "chili powder");
  await shot(page, "guide/recipe-view-ratio", [
    { target: line(page, "chili powder").locator(".ingredient-amount"), label: 1 },
    { target: line(page, "cayenne").locator(".ingredient-amount"), label: 2 },
    { target: adjustButton(page), label: 3 },
  ]);
});

test("guide/recipe-view-editor", async ({ page }) => {
  await signInAsEditor(page);
  await page.setViewportSize({ width: 393, height: 1100 });
  await open(page, BEANS, "green beans");
  await expect(page.getByRole("button", { name: "Edit" })).toBeVisible();
  await shot(page, "guide/recipe-view-editor", [
    { target: page.getByRole("button", { name: "Edit" }), label: 1 },
    { target: page.getByRole("button", { name: "Add to a day" }), label: 2 },
    { target: tab(page, "Ingredients").locator(".tab-count"), label: 3 },
    { target: line(page, "butter").locator(".review-item"), label: 4 },
    { target: page.locator(".review-new").first(), label: 5 },
    { target: page.locator(".review-bar").first(), label: 6 },
  ]);
});

// ---------------------------------------------------------------- Adjust a recipe

test("guide/adjust-sheet", async ({ page }) => {
  await open(page, CHICKEN, "whole chicken");
  await adjustButton(page).click();
  const sheet = adjustSheet(page);
  await expect(sheet).toBeVisible();
  await shot(
    page,
    "guide/adjust-sheet",
    [
      { target: sheet.getByRole("group", { name: "Scale" }), label: 1, corner: "top-right" },
      { target: sheet.getByRole("group", { name: "Units" }), label: 2, corner: "top-right" },
      { target: sheet.getByRole("group", { name: "Version" }), label: 3, corner: "top-right" },
      { target: sheet.getByRole("button", { name: "Done" }), label: 4 },
    ],
    { element: sheet },
  );
});

test("guide/adjust-applied", async ({ page }) => {
  await page.setViewportSize({ width: 393, height: 1200 });
  await open(page, NOODLES, "firm tofu");
  await choose(page, "2×", "Metric");
  await expect(adjustButton(page)).toHaveText("Adjust · 2× · Metric");
  await shot(page, "guide/adjust-applied", [
    { target: adjustButton(page), label: 1 },
    { target: line(page, "tahini").locator(".ingredient-amount"), label: 2 },
    { target: line(page, "firm tofu").locator(".ingredient-amount"), label: 3 },
    { target: line(page, "soy sauce").locator(".ingredient-amount"), label: 4 },
  ]);
});

test("guide/adjust-tap-weight", async ({ page }) => {
  await open(page, NOODLES, "firm tofu");
  await page.getByRole("button", { name: "3 tbsp tahini, show in another unit" }).click();
  await expect(line(page, "tahini").locator(".ingredient-amount")).toHaveText("≈ 45 g");
  await page.getByRole("button", { name: "2 tbsp soy sauce, why it stays in this unit" }).click();
  await expect(line(page, "soy sauce").locator(".ingredient-why")).toBeVisible();
  await shot(
    page,
    "guide/adjust-tap-weight",
    [
      { target: line(page, "tahini").locator(".ingredient-amount"), label: 1 },
      { target: line(page, "soy sauce").locator(".ingredient-why"), label: 2 },
    ],
    { element: panel(page, "Ingredients").locator("section").first() },
  );
});

test("guide/adjust-batch-size", async ({ page }) => {
  await open(page, TACO, "chili powder");
  await adjustButton(page).click();
  const sheet = adjustSheet(page);
  await sheet.getByRole("textbox", { name: "Amount" }).fill("9 1/2");
  await sheet.getByRole("combobox", { name: "Unit" }).selectOption("tbsp");
  await expect(line(page, "chili powder").locator(".ingredient-amount")).toHaveText("3 tbsp");
  await shot(
    page,
    "guide/adjust-batch-size",
    [
      { target: sheet.getByRole("textbox", { name: "Amount" }), label: 1 },
      { target: sheet.getByRole("combobox", { name: "Unit" }), label: 2 },
      { target: sheet.getByRole("group", { name: "Units" }), label: 3, corner: "top-right" },
    ],
    { element: sheet },
  );
});

test("guide/adjust-batch-applied", async ({ page }) => {
  await open(page, SALT, "ground cumin");
  await expect(adjustButton(page)).toHaveText("Adjust · 3 tbsp");
  await shot(page, "guide/adjust-batch-applied", [
    { target: adjustButton(page), label: 1 },
    { target: line(page, "salt").locator(".ingredient-amount"), label: 2 },
  ]);
});

// ---------------------------------------------------------------- Cooking Mode and timers

test("guide/cooking-mode", async ({ page }) => {
  await tickSteps(page, NOODLES_ID, ["s1", "s2"]);
  await open(page, NOODLES, "firm tofu");
  await choose(page, "2×");
  await expect(cookButton(page)).toHaveText("Resume");
  await cookButton(page).click();
  const mode = cooking(page);
  await expect(mode.locator(".cooking-progress-text").getByText("Step 3 of 5")).toBeVisible();
  await shot(page, "guide/cooking-mode", [
    { target: mode.getByRole("button", { name: "Close" }), label: 1 },
    { target: mode.getByRole("button", { name: /larger text/ }), label: 2 },
    { target: mode.locator(".cooking-progress"), label: 3, corner: "bottom-right" },
    { target: mode.locator(".cooking-component"), label: 4, corner: "top-right" },
    { target: mode.getByRole("button", { name: "Start a timer for 8-10 minutes" }), label: 5 },
    { target: mode.getByRole("region", { name: "In this step" }), label: 6 },
    { target: mode.getByRole("button", { name: "Back" }), label: 7 },
    { target: mode.getByRole("button", { name: "Next" }), label: 8 },
  ]);
});

test("guide/cooking-mode-resume", async ({ page }) => {
  await page.setViewportSize({ width: 393, height: 1100 });
  await tickSteps(page, NOODLES_ID, ["s1", "s2"]);
  await open(page, NOODLES, "firm tofu");
  await tab(page, "Steps").click();
  await shot(page, "guide/cooking-mode-resume", [
    { target: cookButton(page), label: 1 },
    { target: stepItem(page, 1).getByRole("button", { name: "Step 1 done" }), label: 2 },
    { target: stepItem(page, 3).getByRole("button", { name: "Step 3 done" }), label: 3 },
  ]);
});

async function startNoodleTimer(page: Page) {
  await page.clock.install({ time: NOW });
  await tickSteps(page, NOODLES_ID, ["s1", "s2"]);
  await open(page, NOODLES, "firm tofu");
  await cookButton(page).click();
  const mode = cooking(page);
  await mode.getByRole("button", { name: "Start a timer for 8-10 minutes" }).click();
  await expect(dock(page)).toBeVisible();
  return mode;
}

test("guide/cooking-mode-timer", async ({ page }) => {
  const mode = await startNoodleTimer(page);
  await page.clock.fastForward("03:20");
  await expect(dock(page)).toContainText("Check in 4:40");
  await shot(
    page,
    "guide/cooking-mode-timer",
    [
      { target: dock(page).locator(".timer-jump"), label: 1 },
      { target: dock(page).getByRole("button", { name: /^Pause/ }), label: 2 },
      { target: dock(page).getByRole("button", { name: /^−1 minute/ }), label: 3 },
      { target: dock(page).getByRole("button", { name: /^\+1 minute/ }), label: 4 },
      { target: dock(page).getByRole("button", { name: /^Cancel/ }), label: 5 },
    ],
    { element: mode.locator(".timer-dock") },
  );
});

test("guide/cooking-mode-timer-chimed", async ({ page }) => {
  const mode = await startNoodleTimer(page);
  await page.clock.fastForward("08:05");
  await expect(dock(page)).toContainText("Done in 1:55");
  await expect(dock(page).getByRole("status")).toContainText("Check the 8-10 minutes");
  await shot(
    page,
    "guide/cooking-mode-timer-chimed",
    [
      { target: dock(page).getByRole("status"), label: 1, corner: "top-right" },
      { target: dock(page).locator(".timer-countdown"), label: 2, corner: "bottom-right" },
    ],
    { element: mode.locator(".timer-dock") },
  );
});

test("guide/cooking-mode-timer-alarm", async ({ page }) => {
  const mode = await startNoodleTimer(page);
  await page.clock.fastForward("10:01");
  await expect(dock(page)).toContainText("Time’s up");
  await shot(
    page,
    "guide/cooking-mode-timer-alarm",
    [
      { target: dock(page).locator(".timer-countdown"), label: 1, corner: "bottom-right" },
      { target: dock(page).getByRole("button", { name: /^\+1 minute/ }), label: 2 },
      { target: dock(page).getByRole("button", { name: /^Cancel/ }), label: 3 },
    ],
    { element: mode.locator(".timer-dock") },
  );
});

test("guide/cooking-mode-timers-on-page", async ({ page }) => {
  await page.clock.install({ time: NOW });
  await open(page, CHICKEN, "whole chicken");
  await tab(page, "Steps").click();
  await page.getByRole("button", { name: "Start a timer for 70-80 minutes" }).click();
  await page.getByRole("button", { name: "Start a timer for 10 minutes" }).click();
  await dock(page)
    .getByRole("button", { name: /^Pause 10 minutes/ })
    .click();
  await page.clock.fastForward("02:00");
  await page.getByRole("link", { name: "Recipes" }).click();
  await expect(page.getByText(NOODLES_TITLE).first()).toBeVisible();
  await expect(dock(page).getByRole("listitem")).toHaveCount(2);
  await shot(page, "guide/cooking-mode-timers-on-page", [
    { target: dock(page).getByRole("listitem").first(), label: 1 },
    { target: dock(page).getByRole("listitem").nth(1).locator(".timer-countdown"), label: 2 },
  ]);
});

// ---------------------------------------------------------------- Cook a recipe (tutorial)

test("getting-started/cook-a-recipe-find", async ({ page }) => {
  await page.goto("/recipes");
  await page.getByRole("searchbox").fill("sesame");
  const card = page
    .getByRole("list", { name: "Recipes" })
    .getByRole("listitem")
    .filter({ hasText: NOODLES_TITLE })
    .first();
  await expect(card).toBeVisible();
  await shot(page, "getting-started/cook-a-recipe-find", [
    { target: page.getByRole("searchbox"), label: 1 },
    { target: card, label: 2 },
  ]);
});

test("getting-started/cook-a-recipe-adjust", async ({ page }) => {
  await open(page, NOODLES, "firm tofu");
  await adjustButton(page).click();
  await chip(page, "2×").click();
  await chip(page, "Metric").click();
  const sheet = adjustSheet(page);
  await shot(
    page,
    "getting-started/cook-a-recipe-adjust",
    [
      { target: chip(page, "2×"), label: 1 },
      { target: chip(page, "Metric"), label: 2 },
      { target: sheet.getByRole("button", { name: "Done" }), label: 3 },
    ],
    { element: sheet },
  );
});

test("getting-started/cook-a-recipe-step-one", async ({ page }) => {
  await open(page, NOODLES, "firm tofu");
  await choose(page, "2×", "Metric");
  await cookButton(page).click();
  const mode = cooking(page);
  await expect(mode.locator(".cooking-progress-text").getByText("Step 1 of 5")).toBeVisible();
  await shot(page, "getting-started/cook-a-recipe-step-one", [
    { target: mode.locator(".cooking-adjusted"), label: 1 },
    { target: mode.locator(".cooking-screen"), label: 2 },
    { target: mode.getByRole("region", { name: "In this step" }), label: 3 },
    { target: mode.getByRole("button", { name: "Next" }), label: 4 },
  ]);
});

test("getting-started/cook-a-recipe-timer", async ({ page }) => {
  await page.clock.install({ time: NOW });
  await tickSteps(page, NOODLES_ID, ["s1", "s2"]);
  await open(page, NOODLES, "firm tofu");
  await choose(page, "2×", "Metric");
  await cookButton(page).click();
  const mode = cooking(page);
  await mode.getByRole("button", { name: "Start a timer for 8-10 minutes" }).click();
  await page.clock.fastForward("00:30");
  await expect(dock(page)).toContainText("Check in 7:30");
  await shot(page, "getting-started/cook-a-recipe-timer", [
    { target: mode.getByRole("button", { name: "Start a timer for 8-10 minutes" }), label: 1 },
    { target: dock(page).getByRole("listitem"), label: 2, corner: "top-right" },
  ]);
});

test("getting-started/cook-a-recipe-finish", async ({ page }) => {
  await tickSteps(page, NOODLES_ID, ["s1", "s2", "s3", "s4"]);
  await open(page, NOODLES, "firm tofu");
  await choose(page, "2×", "Metric");
  await cookButton(page).click();
  const mode = cooking(page);
  await expect(mode.locator(".cooking-progress-text").getByText("Step 5 of 5")).toBeVisible();
  await shot(page, "getting-started/cook-a-recipe-finish", [
    { target: mode.locator(".cooking-step"), label: 1, corner: "top-right" },
    { target: mode.getByRole("button", { name: "Finish" }), label: 2 },
  ]);
});

// ---------------------------------------------------------------- Concepts

test("concepts/amounts-step-portion", async ({ page }) => {
  await page.setViewportSize(PHONE_TALL);
  await open(page, NOODLES, "firm tofu");
  await choose(page, "2×");
  await tab(page, "Steps").click();
  const steps = panel(page, "Steps");
  await shot(
    page,
    "concepts/amounts-step-portion",
    [
      { target: stepItem(page, 4).locator(".step-amount").nth(1), label: 1 },
      { target: stepItem(page, 5).locator(".step-amount"), label: 2 },
    ],
    { element: steps.locator("section").last() },
  );
});

test("concepts/difficulty-meters", async ({ page }) => {
  await open(page, NOODLES, "firm tofu");
  const meters = hero(page).locator(".difficulty");
  // Larger, so each meter has room for its own callout.
  await page.addStyleTag({ content: "header.hero .difficulty { zoom: 2; column-gap: 1.5em; }" });
  await shot(
    page,
    "concepts/difficulty-meters",
    [
      { target: meters.locator(".meter").nth(0), label: 1, corner: "top-left" },
      { target: meters.locator(".meter").nth(1), label: 2, corner: "top-right" },
      { target: meters.locator(".meter").nth(2), label: 3, corner: "top-right" },
      { target: meters.locator(".difficulty-total"), label: 4, corner: "bottom-right" },
    ],
    { element: meters, padding: 40 },
  );
});

test("concepts/difficulty-suggested", async ({ page }) => {
  await open(page, SOUP, "red lentils");
  const meters = hero(page).locator(".difficulty");
  await shot(
    page,
    "concepts/difficulty-suggested",
    [{ target: meters.locator(".difficulty-suggested"), label: 1, corner: "top-right" }],
    { element: hero(page) },
  );
});

test("concepts/difficulty-review", async ({ page }) => {
  await signInAsEditor(page);
  await page.setViewportSize({ width: 393, height: 2000 });
  await open(page, SOUP, "red lentils");
  await tab(page, "About").click();
  const about = panel(page, "About");
  const section = about.locator("section").filter({ hasText: "Suggested Difficulty" });
  await expect(section).toBeVisible();
  await shot(
    page,
    "concepts/difficulty-review",
    [
      { target: section.locator(".review-item"), label: 1, corner: "top-right" },
      { target: about.locator(".review-bar"), label: 2, corner: "top-right" },
    ],
    { element: about },
  );
});

test("concepts/difficulty-filters", async ({ page }) => {
  await page.goto("/recipes");
  await expect(page.getByText(NOODLES_TITLE).first()).toBeVisible();
  await page.getByRole("button", { name: /^Filters/ }).click();
  const sheet = page.getByRole("dialog", { name: "Filters" });
  await expect(sheet).toBeVisible();
  await shot(
    page,
    "concepts/difficulty-filters",
    [
      {
        target: sheet.getByRole("group", { name: "Total Difficulty at most" }),
        label: 1,
        corner: "top-right",
      },
      { target: sheet.getByRole("group", { name: "Easy" }), label: 2 },
    ],
    { element: sheet },
  );
});
