import { expect, type Page, test } from "@playwright/test";

// A deployed stack (E2E_BASE_URL) holds its own Collection, not the seed these tests read.
test.skip(!!process.env.E2E_BASE_URL, "needs the local seed");

// Tests in other files add Ready recipes to the same local API as these run, so each assertion
// looks for a seeded recipe in its group rather than at a group's whole contents.
const search = (page: Page) => page.getByRole("searchbox", { name: "Add an ingredient you have" });
const held = (page: Page) =>
  page.getByRole("list", { name: "In the Fridge" }).getByRole("listitem");
const result = (page: Page, group: string, title: string) =>
  page.getByRole("list", { name: group }).getByRole("listitem").filter({ hasText: title });

async function add(page: Page, query: string, name: string) {
  await search(page).fill(query);
  await page.getByRole("button", { name: `Add ${name}`, exact: true }).click();
  await expect(search(page)).toHaveValue("");
}

test("fridge matching", async ({ page }) => {
  await page.goto("/fridge");
  await expect(page.getByRole("heading", { level: 1, name: "Fridge" })).toBeVisible();
  await expect(page.getByRole("status").and(page.locator(".result-count"))).toHaveText(
    "Add what you have, and the recipes you can cook with it show here.",
  );

  // Garlic is found by the seed's wording "garlic cloves", which its name doesn't contain.
  await add(page, "garlic cloves", "garlic");
  for (const [query, name] of [
    ["oats", "rolled oats"],
    ["yogurt", "plain yogurt"],
    ["maple", "maple syrup"],
    ["whole chick", "whole chicken"],
    ["lemon", "lemon"],
    ["onion", "onion"],
  ] as const)
    await add(page, query, name);
  await expect(held(page)).toHaveText([
    "garlic",
    "lemon",
    "maple syrup",
    "onion",
    "plain yogurt",
    "rolled oats",
    "whole chicken",
  ]);

  // Overnight Oats has everything, its milk by the Confirmed substitution of yogurt.
  const oats = result(page, "Nothing missing", "Overnight Oats");
  await expect(oats).toContainText("Have plain yogurt for milk");
  await expect(oats).not.toContainText("Missing:");
  // The roast chicken's Our Version swaps thyme for garlic; its olive oil line is unresolved.
  await expect(result(page, "Missing 2", "Lemon Herb Roast Chicken")).toContainText(
    "Missing: salt, 2 tbsp olive oil",
  );
  // The soup is far off, under the folded Missing 3+.
  const soup = result(page, "Missing 3+", "Tomato Lentil Soup");
  await expect(soup).toBeHidden();
  await page.getByText(/^Show \d+ recipes?$/).click();
  await expect(soup).toBeVisible();
  await expect(soup).toContainText("Missing: red lentils");

  await page.getByRole("button", { name: "Remove lemon" }).click();
  await expect(held(page)).toHaveCount(6);
  await expect(result(page, "Missing 3+", "Lemon Herb Roast Chicken")).toBeAttached();

  // The Fridge is kept on this device until Clear.
  await page.reload();
  await expect(held(page)).toHaveCount(6);
  await expect(result(page, "Nothing missing", "Overnight Oats")).toBeVisible();
  await page.getByRole("button", { name: "Clear", exact: true }).click();
  await expect(held(page)).toHaveCount(0);
  await expect(page.getByRole("list", { name: "Nothing missing" })).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "Fridge" })).toBeVisible();
  await expect(page.getByRole("status").and(page.locator(".result-count"))).toHaveText(
    "Add what you have, and the recipes you can cook with it show here.",
  );
});
