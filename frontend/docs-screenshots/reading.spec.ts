import type { Page } from "@playwright/test";
import { shot } from "./annotate";
import { expect, signInAsEditor, test } from "./fixtures";

// The images of the Getting started overview and tour, and of the guide's pages on roles and
// sign-in, installing and offline use, the Collection and Kitchen settings. A test's title is its
// image's name, so `make docs-screenshots SHOTS=guide/collection` reruns only those. Nothing here
// writes: changes are stubbed or kept on this device.

const NOODLES = "Sesame Noodles with Crispy Tofu";
const NOODLES_PATH = "/recipes/01K7SEED000000000000000002/sesame-noodles-with-crispy-tofu";
const SOUP_PATH = "/recipes/01K7SEED000000000000000004/tomato-lentil-soup";

const places = (page: Page) => page.getByRole("navigation", { name: "Places" });
const place = (page: Page, name: string) =>
  places(page).getByRole("link", { name: new RegExp(`^${name}`) });
const grid = (page: Page) => page.getByRole("list", { name: "Recipes" });
const card = (page: Page, title: string) =>
  grid(page).getByRole("listitem").filter({ hasText: title }).first();
const banner = (page: Page) => page.locator(".sync-banner");

async function openCollection(page: Page) {
  await page.goto("/recipes");
  await expect(page.getByText(NOODLES).first()).toBeVisible();
}

// Waits for the animations a sheet or menu starts.
const settled = (page: Page) =>
  page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));

// Ticks waiting to sync, on synthetic Grocery Items no list shows. Their replay fails as offline
// does, or gets the API's 403 that asks an editor to sign in.
async function queueTicks(page: Page, count: number, refusal?: "sign-in" | "drop") {
  await page.route("**/api/weeks/*/**", (route) => {
    if (refusal === "sign-in")
      return route.fulfill({ status: 403, json: { detail: "Only an editor can do that" } });
    if (refusal === "drop")
      return route.fulfill({ status: 404, json: { detail: "That week has no such item" } });
    return route.abort("internetdisconnected");
  });
  const changes = Array.from({ length: count }, (_, i) => ({
    monday: "2026-11-02",
    tick: { op: "tick", tick: `c:01K7DOCS0000000000000000T${i.toString(36)}|` },
  }));
  await page.addInitScript(
    (queue) => localStorage.setItem("plateful.queue", queue),
    JSON.stringify({ format: 1, changes }),
  );
}

// A stand-in for Google's script whose button hands the app `credential`, as the e2e tests do.
async function serveGoogle(page: Page, credential: string) {
  await page.route("https://accounts.google.com/gsi/client", (route) =>
    route.fulfill({
      contentType: "text/javascript",
      body: `window.google = { accounts: { id: {
        initialize(config) { window.__gsi = config; },
        renderButton(parent) {
          const button = document.createElement("button");
          button.textContent = "Sign in with Google";
          button.style.cssText = "min-height:40px;padding:0 20px;border:1px solid #dadce0;background:#fff;color:#3c4043;border-radius:20px;font:500 14px system-ui";
          button.onclick = () => window.__gsi.callback({ credential: ${JSON.stringify(credential)} });
          parent.replaceChildren(button);
        },
      } } };`,
    }),
  );
}

// ---- Getting started ------------------------------------------------------------------------

test("getting-started/index-phone", async ({ page }) => {
  await openCollection(page);
  await shot(page, "getting-started/index-phone", [
    { target: place(page, "Recipes"), label: 1 },
    { target: place(page, "Week"), label: 2 },
    { target: place(page, "Fridge"), label: 3 },
    { target: place(page, "Sites"), label: 4 },
    { target: page.getByRole("button", { name: "Account" }), label: 5 },
  ]);
});

test("getting-started/index-desktop", { tag: "@desktop" }, async ({ page }) => {
  await openCollection(page);
  await shot(page, "getting-started/index-desktop", [
    { target: place(page, "Recipes"), label: 1 },
    { target: place(page, "Week"), label: 2 },
    { target: place(page, "Fridge"), label: 3 },
    { target: place(page, "Sites"), label: 4 },
    { target: places(page).getByRole("button", { name: "Account" }), label: 5 },
  ]);
});

test("getting-started/index-desktop-menu", { tag: "@desktop" }, async ({ page }) => {
  await signInAsEditor(page);
  await openCollection(page);
  await places(page).getByRole("button", { name: "Account" }).click();
  const menu = page.getByRole("menu", { name: "Account" });
  await expect(menu).toBeVisible();
  await settled(page);
  await shot(page, "getting-started/index-desktop-menu", [
    { target: menu.getByRole("menuitem", { name: "Add a recipe" }), label: 1, corner: "top-right" },
    {
      target: menu.getByRole("menuitem", { name: "Kitchen settings" }),
      label: 2,
      corner: "top-right",
    },
    { target: menu.getByRole("menuitem", { name: "Sign out" }), label: 3, corner: "top-right" },
  ]);
});

test("getting-started/index-pushed", async ({ page }) => {
  await page.goto(NOODLES_PATH);
  await expect(page.getByRole("tab", { name: /^Ingredients/ })).toBeVisible();
  await shot(page, "getting-started/index-pushed", [
    { target: page.getByRole("button", { name: "Back" }), label: 1 },
    { target: page.getByRole("heading", { level: 1 }), label: 2 },
    { target: place(page, "Recipes"), label: 3 },
  ]);
});

test("getting-started/tour-collection", async ({ page }) => {
  await openCollection(page);
  await shot(page, "getting-started/tour-collection", [
    { target: page.getByRole("search"), label: 1 },
    { target: page.getByRole("button", { name: /^Filters/ }), label: 2 },
    { target: page.getByRole("button", { name: "breakfast" }), label: 3 },
    { target: card(page, "Garlic Butter Green Beans"), label: 4 },
  ]);
});

test("getting-started/tour-filtered", async ({ page }) => {
  await openCollection(page);
  await page.getByRole("button", { name: "vegetarian" }).click();
  await expect(page.getByText(/^\d+ recipes?$/)).toBeVisible();
  await shot(page, "getting-started/tour-filtered", [
    { target: page.getByRole("button", { name: "vegetarian" }), label: 1 },
    {
      target: page.getByRole("status").filter({ hasText: /recipe/ }),
      label: 2,
      corner: "top-right",
    },
  ]);
});

test("getting-started/tour-recipe", async ({ page }) => {
  await page.goto(NOODLES_PATH);
  await expect(page.getByRole("tab", { name: /^Ingredients/ })).toBeVisible();
  await page.evaluate(() => window.scrollBy(0, 300));
  await shot(page, "getting-started/tour-recipe", [
    { target: page.locator(".difficulty").first(), label: 1 },
    { target: page.getByRole("button", { name: /^Adjust/ }), label: 2 },
    { target: page.getByRole("button", { name: /^Cook/ }).first(), label: 3 },
    { target: page.getByRole("tablist"), label: 4 },
  ]);
});

test("getting-started/tour-steps", async ({ page }) => {
  await page.goto(NOODLES_PATH);
  await page.getByRole("tab", { name: /^Steps/ }).click();
  await expect(page.getByRole("tab", { name: /^Steps/ })).toHaveAttribute("aria-selected", "true");
  await settled(page);
  const panel = page.getByRole("tabpanel");
  await panel.scrollIntoViewIfNeeded();
  await shot(page, "getting-started/tour-steps", [], { element: panel });
});

test("getting-started/tour-about", async ({ page }) => {
  await page.goto(NOODLES_PATH);
  await page.getByRole("tab", { name: /^About/ }).click();
  await expect(page.getByRole("tab", { name: /^About/ })).toHaveAttribute("aria-selected", "true");
  await settled(page);
  await shot(page, "getting-started/tour-about", [], { element: page.getByRole("tabpanel") });
});

test("getting-started/tour-adjust", async ({ page }) => {
  await page.goto(NOODLES_PATH);
  await page.getByRole("button", { name: /^Adjust/ }).click();
  const sheet = page.getByRole("dialog");
  await expect(sheet).toBeVisible();
  await sheet.getByRole("button", { name: "2×", exact: true }).click();
  await settled(page);
  await shot(
    page,
    "getting-started/tour-adjust",
    [
      { target: sheet.getByRole("button", { name: "2×", exact: true }), label: 1 },
      { target: sheet.getByRole("button", { name: "Metric", exact: true }), label: 2 },
    ],
    { element: sheet },
  );
});

test("getting-started/tour-week-demo", async ({ page }) => {
  await page.goto("/week");
  await expect(page.getByText("Demo — changes aren’t saved")).toBeVisible();
  await expect(page.getByRole("link", { name: "Grocery List" })).toBeVisible();
  await shot(page, "getting-started/tour-week-demo", [
    { target: page.locator(".demo-banner"), label: 1, corner: "top-right" },
    { target: page.locator(".week-nav").first(), label: 2, corner: "top-right" },
    { target: page.getByRole("link", { name: "Grocery List" }), label: 3, corner: "top-right" },
  ]);
});

// ---- Roles and sign-in ----------------------------------------------------------------------

test("guide/roles-sign-in", async ({ page }) => {
  await page.goto("/sign-in");
  await expect(page.getByTitle("Sign in with Google")).toBeVisible();
  await shot(page, "guide/roles-sign-in", [
    { target: page.getByRole("button", { name: "Back" }), label: 1 },
    { target: page.locator(".google-button"), label: 2 },
  ]);
});

test("guide/roles-not-an-editor", async ({ page }) => {
  await serveGoogle(page, "fake:stranger@example.com");
  await page.goto("/sign-in");
  await page.getByRole("button", { name: "Sign in with Google" }).click();
  const alert = page.getByRole("alert");
  await expect(alert).toHaveText("This Google account isn’t one of this kitchen’s editors.");
  await shot(page, "guide/roles-not-an-editor", [{ target: alert, label: 1, corner: "top-right" }]);
});

test("guide/roles-menu-visitor", async ({ page }) => {
  await openCollection(page);
  await page.getByRole("button", { name: "Account" }).click();
  const menu = page.getByRole("menu", { name: "Account" });
  await expect(menu).toBeVisible();
  await settled(page);
  await shot(page, "guide/roles-menu-visitor", [
    { target: menu.getByRole("menuitem", { name: "Kitchen settings" }), label: 1 },
    { target: menu.getByRole("menuitem", { name: "Sign in" }), label: 2 },
  ]);
});

test("guide/roles-menu-editor", async ({ page }) => {
  await signInAsEditor(page);
  await openCollection(page);
  await page.getByRole("button", { name: "Account" }).click();
  const menu = page.getByRole("menu", { name: "Account" });
  await expect(menu).toBeVisible();
  await settled(page);
  await shot(page, "guide/roles-menu-editor", [
    { target: page.locator(".account-who"), label: 1 },
    { target: menu.getByRole("menuitem", { name: "Add a recipe" }), label: 2 },
    { target: menu.getByRole("menuitem", { name: "Kitchen settings" }), label: 3 },
    { target: menu.getByRole("menuitem", { name: "Sign out" }), label: 4 },
  ]);
});

test("guide/roles-add-visitor", async ({ page }) => {
  await page.goto("/add");
  await expect(page.getByText("Only the household’s editors can add recipes.")).toBeVisible();
  await shot(page, "guide/roles-add-visitor", [
    { target: page.getByRole("main").getByRole("link", { name: "Sign in" }), label: 1 },
  ]);
});

test("guide/roles-demo", async ({ page }) => {
  await page.goto("/week");
  await expect(page.getByText("Demo — changes aren’t saved")).toBeVisible();
  await expect(page.getByRole("link", { name: "Grocery List" })).toBeVisible();
  await shot(page, "guide/roles-demo", [
    { target: page.locator(".demo-banner").getByRole("link", { name: "Sign in" }), label: 1 },
  ]);
});

test("guide/roles-sync-sign-in", async ({ page }) => {
  await queueTicks(page, 3, "sign-in");
  await openCollection(page);
  await expect(banner(page)).toContainText("Sign in to sync them.");
  await shot(page, "guide/roles-sync-sign-in", [
    { target: banner(page).getByRole("link", { name: "Sign in to sync them." }), label: 1 },
  ]);
});

// ---- Install and offline --------------------------------------------------------------------

test("guide/install-offline-editor", async ({ page }) => {
  await signInAsEditor(page);
  await openCollection(page);
  await page.context().setOffline(true);
  await expect(banner(page)).toHaveText("Offline — ticks will sync later.");
  await shot(page, "guide/install-offline-editor", [{ target: banner(page), label: 1 }]);
});

test("guide/install-offline-waiting", async ({ page }) => {
  await signInAsEditor(page);
  await queueTicks(page, 4);
  await openCollection(page);
  await page.context().setOffline(true);
  await expect(banner(page)).toHaveText(
    "Offline — ticks will sync later. 4 changes waiting to sync.",
  );
  await shot(page, "guide/install-offline-waiting", [{ target: banner(page), label: 1 }]);
});

test("guide/install-offline-edit-off", async ({ page }) => {
  await signInAsEditor(page);
  await page.goto(SOUP_PATH);
  await expect(page.getByRole("tab", { name: /^Ingredients/ })).toBeVisible();
  await page.context().setOffline(true);
  await expect(banner(page)).toHaveText("Offline — ticks will sync later.");
  const edit = page.getByRole("button", { name: "Edit", exact: true });
  await expect(edit).toBeDisabled();
  await page.evaluate(() => window.scrollBy(0, 420));
  await shot(page, "guide/install-offline-edit-off", [
    { target: page.getByRole("button", { name: /^Adjust/ }), label: 1 },
    { target: page.getByRole("button", { name: /^Cook/ }).first(), label: 2 },
    { target: edit, label: 3 },
  ]);
});

test("guide/install-offline-not-cached", async ({ page }) => {
  await openCollection(page);
  await page.context().setOffline(true);
  await card(page, "Overnight Oats").getByRole("link").click();
  const alert = page.getByRole("alert");
  await expect(alert).toHaveText("Not available offline.");
  await shot(page, "guide/install-offline-not-cached", [
    { target: alert, label: 1, corner: "top-right" },
    { target: page.getByRole("button", { name: "Try again" }), label: 2 },
  ]);
});

test("guide/install-updating", async ({ page }) => {
  await signInAsEditor(page);
  await page.route("**/api/sync*", async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...(await response.json()), read_only: "updating" } });
  });
  await openCollection(page);
  await expect(banner(page)).toHaveText("Updating — editing is back in a few minutes.");
  await shot(page, "guide/install-updating", [{ target: banner(page), label: 1 }]);
});

test("guide/install-paused", async ({ page }) => {
  await signInAsEditor(page);
  let down = false;
  await page.route("**/api/sync*", (route) => (down ? route.abort("failed") : route.continue()));
  await openCollection(page);
  down = true;
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(banner(page)).toHaveText("Editing is paused.", { timeout: 15_000 });
  await shot(page, "guide/install-paused", [{ target: banner(page), label: 1 }]);
});

test("guide/install-dropped", async ({ page }) => {
  await signInAsEditor(page);
  await queueTicks(page, 1, "drop");
  await openCollection(page);
  const toast = page.locator(".dropped-toast").getByText(/couldn’t be saved/);
  await expect(toast).toBeVisible();
  await shot(page, "guide/install-dropped", [{ target: toast, label: 1, corner: "top-right" }]);
});

// ---- The Collection -------------------------------------------------------------------------

test("guide/collection-overview", async ({ page }) => {
  await openCollection(page);
  await shot(page, "guide/collection-overview", [
    { target: page.getByRole("search"), label: 1 },
    { target: page.getByRole("button", { name: /^Filters/ }), label: 2 },
    { target: page.getByRole("list", { name: "Filter by Tag" }), label: 3 },
    { target: page.getByText(/^\d+ recipes$/), label: 4, corner: "top-right" },
    { target: card(page, "Everyday Seasoning Salt"), label: 5 },
  ]);
});

test("guide/collection-card", async ({ page }) => {
  await openCollection(page);
  const noodles = card(page, NOODLES);
  await shot(
    page,
    "guide/collection-card",
    [
      { target: noodles.locator(".plate"), label: 1 },
      { target: noodles.locator(".card-title"), label: 2 },
      { target: noodles.locator(".card-meta").first(), label: 3, corner: "bottom-left" },
      { target: noodles.locator(".difficulty"), label: 4, corner: "top-right" },
      { target: noodles.locator(".tags"), label: 5, corner: "bottom-left" },
    ],
    { element: noodles, padding: 48 },
  );
});

test("guide/collection-card-states", async ({ page }) => {
  await openCollection(page);
  const stew = card(page, "Grandma-Style");
  await shot(
    page,
    "guide/collection-card-states",
    [
      { target: stew.locator(".plate"), label: 1 },
      { target: stew.locator(".badge"), label: 2, corner: "bottom-left" },
    ],
    { element: stew, padding: 40 },
  );
});

test("guide/collection-card-suggested", async ({ page }) => {
  await openCollection(page);
  const soup = card(page, "Tomato Lentil Soup");
  await shot(
    page,
    "guide/collection-card-suggested",
    [{ target: soup.locator(".difficulty-suggested"), label: 1, corner: "top-right" }],
    { element: soup, padding: 40 },
  );
});

test("guide/collection-editor", { tag: "@desktop" }, async ({ page }) => {
  await signInAsEditor(page);
  await openCollection(page);
  await shot(page, "guide/collection-editor", [
    { target: page.getByRole("button", { name: /^Needs Review/ }), label: 1 },
    {
      target: card(page, "Everyday Seasoning Salt").getByRole("button", { name: /^\+ Week/ }),
      label: 2,
    },
    { target: place(page, "Recipes").locator(".place-dot"), label: 3, corner: "top-right" },
  ]);
});

test("guide/collection-needs-review", async ({ page }) => {
  await signInAsEditor(page);
  await openCollection(page);
  await page.getByRole("button", { name: /^Needs Review/ }).click();
  const beans = card(page, "Garlic Butter Green Beans");
  await expect(beans.getByText("Awaiting Review")).toBeVisible();
  const chicken = card(page, "Lemon Herb Roast Chicken");
  await shot(page, "guide/collection-needs-review", [
    { target: page.getByRole("button", { name: /^Needs Review/ }), label: 1 },
    { target: beans.locator(".badge-review"), label: 2 },
    { target: chicken.locator(".card-review"), label: 3, corner: "bottom-right" },
  ]);
});

test("guide/collection-filters", async ({ page }) => {
  await openCollection(page);
  await page.getByRole("button", { name: /^Filters/ }).click();
  const sheet = page.getByRole("dialog");
  await expect(sheet).toBeVisible();
  await sheet.locator("label", { has: page.getByRole("checkbox", { name: "Easy prep" }) }).click();
  await settled(page);
  const section = (name: string) => sheet.locator(".sheet-section").filter({ hasText: name });
  const legend = (name: string) => section(name).locator("h3, legend").first();
  await shot(
    page,
    "guide/collection-filters",
    [
      { target: legend("Tags"), label: 1, corner: "top-right" },
      { target: legend("Total Difficulty at most"), label: 2, corner: "top-right" },
      { target: legend("Easy"), label: 3, corner: "top-right" },
    ],
    { element: sheet },
  );
});

test("guide/collection-filters-bottom", async ({ page }) => {
  await openCollection(page);
  await page.getByRole("button", { name: /^Filters/ }).click();
  const sheet = page.getByRole("dialog");
  await expect(sheet).toBeVisible();
  await sheet.locator("label", { has: page.getByRole("checkbox", { name: "Easy prep" }) }).click();
  const time = sheet.locator(".sheet-section").filter({ hasText: "Stated Time at most" });
  await time.locator("label", { hasText: "30 min" }).click();
  await time.scrollIntoViewIfNeeded();
  await settled(page);
  await shot(
    page,
    "guide/collection-filters-bottom",
    [
      { target: time.locator("legend"), label: 4, corner: "top-right" },
      { target: sheet.getByRole("button", { name: "Clear" }), label: 5 },
      { target: sheet.getByRole("button", { name: /^Show|^No recipes/ }), label: 6 },
    ],
    { element: sheet },
  );
});

test("guide/collection-filters-active", async ({ page }) => {
  await openCollection(page);
  await page.getByRole("button", { name: "weeknight" }).click();
  await page.getByRole("searchbox", { name: "Search recipe titles" }).fill("tofu");
  await expect(page.getByText("1 recipe", { exact: true })).toBeVisible();
  await shot(page, "guide/collection-filters-active", [
    { target: page.getByRole("search"), label: 1 },
    { target: page.getByRole("button", { name: /^Filters · 1/ }), label: 2 },
    { target: page.getByRole("button", { name: "weeknight" }), label: 3 },
    { target: page.getByText("1 recipe", { exact: true }), label: 4, corner: "top-right" },
  ]);
});

test("guide/collection-no-match", async ({ page }) => {
  await openCollection(page);
  await page.getByRole("searchbox", { name: "Search recipe titles" }).fill("pizza");
  const status = page.getByText("No recipes match “pizza”.");
  await expect(status).toBeVisible();
  await shot(page, "guide/collection-no-match", [{ target: status, label: 1 }]);
});

// ---- Kitchen settings -----------------------------------------------------------------------

async function openKitchen(page: Page) {
  await page.goto("/kitchen-settings");
  await expect(page.getByRole("heading", { name: "Pantry Staples" })).toBeVisible();
  await expect(page.getByText("Household").first()).toBeVisible();
}

test("guide/kitchen-settings-visitor", async ({ page }) => {
  await openKitchen(page);
  await shot(page, "guide/kitchen-settings-visitor", [
    { target: page.getByRole("list", { name: "Store Categories" }), label: 1 },
  ]);
});

test("guide/kitchen-settings-staples-visitor", async ({ page }) => {
  await openKitchen(page);
  const staples = page
    .locator("section")
    .filter({ has: page.getByRole("heading", { name: "Pantry Staples" }) });
  await page.getByRole("searchbox", { name: "Search Canonical Ingredients" }).fill("oil");
  const oil = staples.getByRole("listitem").filter({ hasText: "olive oil" });
  await expect(oil).toBeVisible();
  await shot(
    page,
    "guide/kitchen-settings-staples-visitor",
    [
      { target: page.getByRole("searchbox", { name: "Search Canonical Ingredients" }), label: 1 },
      { target: oil.locator(".badge"), label: 2 },
    ],
    { element: staples },
  );
});

test("guide/kitchen-settings-editor", async ({ page }) => {
  await signInAsEditor(page);
  await openKitchen(page);
  await shot(page, "guide/kitchen-settings-editor", [
    { target: page.getByRole("button", { name: "Edit", exact: true }), label: 1 },
    { target: page.getByRole("list", { name: "Store Categories" }), label: 2 },
  ]);
});

test("guide/kitchen-settings-staples-editor", async ({ page }) => {
  await signInAsEditor(page);
  await openKitchen(page);
  const staples = page
    .locator("section")
    .filter({ has: page.getByRole("heading", { name: "Pantry Staples" }) });
  await page.getByRole("searchbox", { name: "Search Canonical Ingredients" }).fill("oil");
  const oil = staples.getByRole("listitem").filter({ hasText: "olive oil" });
  const chili = staples.getByRole("listitem").filter({ hasText: "chili oil" });
  await expect(oil).toBeVisible();
  await shot(
    page,
    "guide/kitchen-settings-staples-editor",
    [
      { target: page.getByRole("searchbox", { name: "Search Canonical Ingredients" }), label: 1 },
      { target: chili.locator(".queued-meta"), label: 2 },
      { target: oil.getByRole("button", { name: /Pantry Staple/ }), label: 3 },
      { target: chili.getByRole("button", { name: /Pantry Staple/ }), label: 4 },
    ],
    { element: staples },
  );
});

test("guide/kitchen-settings-edit", async ({ page }) => {
  await signInAsEditor(page);
  await openKitchen(page);
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  const name = page.getByRole("textbox", { name: "Name of Bakery" });
  await name.fill("Bread");
  await expect(page.getByRole("button", { name: "Save 1 change" })).toBeVisible();
  const form = page.locator("form.edit-form");
  const row = form.getByRole("listitem").filter({ has: name });
  await form.getByRole("button", { name: "Cancel" }).scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollBy(0, -160));
  await shot(page, "guide/kitchen-settings-edit", [
    { target: row.locator(".category-grip"), label: 1 },
    { target: name, label: 2 },
    { target: row.getByRole("button", { name: /^Move up/ }), label: 3 },
    { target: row.getByRole("button", { name: /^Move down/ }), label: 4 },
    { target: row.getByRole("button", { name: /^Delete/ }), label: 5 },
    { target: form.getByRole("button", { name: "Add a category" }), label: 6 },
    { target: form.getByRole("button", { name: "Save 1 change" }), label: 7 },
    { target: form.getByRole("button", { name: "Cancel" }), label: 8 },
  ]);
});

test("guide/kitchen-settings-delete", async ({ page }) => {
  await signInAsEditor(page);
  await openKitchen(page);
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByRole("button", { name: "Delete Frozen" }).click();
  const sheet = page.getByRole("dialog");
  await expect(sheet.getByRole("heading", { name: "Delete Frozen" })).toBeVisible();
  await sheet.locator("label", { hasText: /^Aisles$/ }).click();
  await settled(page);
  await shot(
    page,
    "guide/kitchen-settings-delete",
    [
      { target: sheet.locator(".sheet-lead"), label: 1, corner: "top-right" },
      { target: sheet.locator("fieldset"), label: 2, corner: "top-right" },
      { target: sheet.getByRole("button", { name: "Delete", exact: true }), label: 3 },
      { target: sheet.getByRole("button", { name: "Cancel" }), label: 4 },
    ],
    { element: sheet },
  );
});

test("guide/kitchen-settings-offline", async ({ page }) => {
  await signInAsEditor(page);
  await openKitchen(page);
  await page.context().setOffline(true);
  const note = page
    .getByText("You’re offline. Change the Kitchen settings once you’re back online.")
    .first();
  await expect(note).toBeVisible();
  await shot(page, "guide/kitchen-settings-offline", [
    { target: banner(page), label: 1 },
    { target: page.getByRole("button", { name: "Edit", exact: true }), label: 2 },
    { target: note, label: 3, corner: "top-right" },
  ]);
});
