import { expect, type Page, test } from "@playwright/test";

// Swaps and nutrition per serving are page logic on the seeded recipes; a local build covers them.
test.skip(!!process.env.E2E_BASE_URL, "needs the local seed");

// Overnight Oats serves 1, and its milk has a Confirmed substitute: ¾ as much yogurt.
const OATS_PATH = "/recipes/01K7SEED000000000000000003/overnight-oats";
const kcal = (page: Page) => page.locator(".hero-time");
const milkLine = (page: Page) =>
  page.getByRole("tabpanel", { name: "Ingredients" }).getByRole("listitem").nth(1);

test("swap the milk for yogurt, see the kcal follow, and find it reset on return", async ({
  page,
}) => {
  // Opened from the Collection, so leaving it and coming back stays within the app.
  await page.goto("/recipes");
  await page.locator(`a[href="${OATS_PATH}"]`).click();
  await expect(kcal(page)).toHaveText(/^≈ \d+ kcal per serving, 1 ingredient not counted$/);
  const before = await kcal(page).textContent();

  await page.getByRole("tab", { name: "About" }).click();
  const about = page.getByRole("tabpanel", { name: "About" });
  await expect(about.getByRole("heading", { name: "Nutrition per serving" })).toBeVisible();
  await expect(about.locator(".nutrition dd").first()).toHaveText(/^≈ \d+ kcal$/);
  await expect(about.getByText("Not counted: rolled oats, berries")).toBeVisible();

  await page.getByRole("tab", { name: "Ingredients" }).click();
  await expect(milkLine(page).locator(".ingredient-name")).toHaveText("milk");
  await expect(milkLine(page).locator(".ingredient-amount")).toHaveText("½ cup");
  await page.getByRole("button", { name: "Swap milk for yogurt" }).click();
  await expect(milkLine(page).locator(".ingredient-name")).toHaveText("yogurt");
  await expect(milkLine(page).locator(".ingredient-amount")).not.toHaveText("½ cup");
  await expect(kcal(page)).not.toHaveText(before ?? "");
  await expect(page.getByRole("button", { name: "Swap back to milk" })).toBeVisible();

  await page.goBack();
  await expect(page).not.toHaveURL(/overnight-oats/);
  await page.goForward();
  await expect(milkLine(page).locator(".ingredient-name")).toHaveText("milk");
  await expect(kcal(page)).toHaveText(before ?? "");
});

test("the time line with a Stated Time and uncounted ingredients fits the page", async ({
  page,
}) => {
  // Narrow enough that the line has to wrap to fit.
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("/recipes/01K7SEED000000000000000002/sesame-noodles-with-crispy-tofu");
  await expect(kcal(page)).toHaveText(
    /^30 min · ≈ \d+ kcal per serving, \d+ ingredients not counted$/,
  );
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});
