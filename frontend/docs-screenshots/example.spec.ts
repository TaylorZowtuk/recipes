import { shot } from "./annotate";
import { expect, signInAsEditor, test } from "./fixtures";

// The examples in docs/develop/docs-screenshots.md. A test's title is its image's name, so
// `make docs-screenshots SHOTS=example/` reruns only these.

test("example/collection", async ({ page }) => {
  await page.goto("/recipes");
  await expect(page.getByText("Sesame Noodles with Crispy Tofu").first()).toBeVisible();

  await shot(page, "example/collection", [
    { target: page.getByRole("search"), label: 1 },
    // A Tag chip in view: the row scrolls sideways, so later Tags are off the screen.
    { target: page.getByRole("button", { name: "breakfast" }), label: 2 },
    {
      target: page
        .getByRole("list", { name: "Recipes" })
        .getByRole("listitem")
        .filter({ hasText: "Garlic Butter Green Beans" })
        .first(),
      label: 3,
    },
  ]);
});

test("example/recipe-adjust-desktop", { tag: "@desktop" }, async ({ page }) => {
  await signInAsEditor(page);
  await page.goto("/recipes/01K7SEED000000000000000001/lemon-herb-roast-chicken");
  await expect(page.getByText("whole chicken").first()).toBeVisible();

  await shot(page, "example/recipe-adjust-desktop", [
    { target: page.getByRole("button", { name: /^Adjust/ }), label: 1 },
  ]);
});
