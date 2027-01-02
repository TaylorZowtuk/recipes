import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, type Locator, type Page, type TestInfo, test } from "@playwright/test";
import { SCHEMA_VERSION } from "../src/schemaVersion";

// The local API's fake sign-in, fake web and service token (backend/src/recipes/local.py) aren't
// on a deployed stack.
test.skip(!!process.env.E2E_BASE_URL, "needs the local API's fake sign-in, fake web and token");

// In Playwright's WebKit, page.route stops seeing requests once the app registers a service worker.
test.use({ serviceWorkers: "block" });

// The request names the FDC Snapshot release the model's ids came from, which must be the API's:
// the committed snapshot's file name in backend/src/recipes/data, minus its extension.
const FDC_DIR = fileURLToPath(new URL("../../backend/src/recipes/data", import.meta.url));
const FDC_RELEASE = (readdirSync(FDC_DIR).find((f) => f.endsWith(".json.gz")) ?? "").replace(
  ".json.gz",
  "",
);

const SERVICE_TOKEN = { "x-plateful-service-token": "local-dev-service-token" };

// Every project shares one local API for the whole run, so each attempt adds its own Source and
// learns its own Canonical Ingredient and wording: once confirmed, a wording can't be learned again.
const attempt = ({ project, retry, repeatEachIndex }: TestInfo) =>
  `${project.name}-r${retry}-e${repeatEachIndex}`;

// A fresh ULID: a first character of 0 to 7, then 25 of Crockford's base 32.
const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const ulid = () =>
  `0${Array.from({ length: 25 }, () => CROCKFORD[Math.floor(Math.random() * 32)]).join("")}`;

const stamp = (provenance: string, estimated = false) => ({
  provenance,
  confidence: 0.8,
  estimated,
});

const parse = (low: number, unit: string, name: string) => ({
  ...stamp("parser"),
  quantity: { low, high: low },
  unit,
  unit_kind: "volume",
  name,
  preparation: null,
});

// FDC Snapshot foods: cooked white rice by the cup, and cooked brown rice, whose cup weighs 202 g.
const WHITE_RICE = { fdcId: 168878, cup: 83928 };
const BROWN_RICE = {
  fdcId: 169704,
  description:
    "Rice, brown, long-grain, cooked (Includes foods for USDA's Food Distribution Program)",
};

// FDC Snapshot foods for the other two lines: olive oil by the tablespoon and table salt by the tsp.
const OLIVE_OIL = { fdcId: 171413, tbsp: 88667 };
const SALT = { fdcId: 173468, tsp: 92594 };

// More FDC Snapshot foods: cooked couscous, whose cup weighs 157 g cooked and 528 g as the dry cup
// it yields, and cooked quinoa and millet by the cup, for a substitute.
const COUSCOUS = { fdcId: 169700, cooked: 85372 };
const QUINOA = { fdcId: 168917, cup: 83990 };
const MILLET = { fdcId: 168871, cup: 83921 };

// What the enrich CLI might find in the fake web's recipe (2 cups cooked rice, 1 tbsp olive oil,
// 1 tsp kosher salt; Warm the oil in a pan; Add the rice and salt, and stir until hot): a parse of
// each line, each matched to a new Canonical Ingredient and FDC portion (the API fills in its weight
// and nutrition), both steps' uses, the first step's segments, a suggested Difficulty, and
// one open Enrichment Issue on the rice's match.
function enrichment(rice: string) {
  const canonicalId = ulid();
  const oilId = ulid();
  const saltId = ulid();
  return {
    enrichment_version: 1,
    fdc_release: FDC_RELEASE,
    facts: {
      ingredients: {
        i1: {
          parse: parse(2, "cup", rice),
          match: {
            ...stamp("llm"),
            canonical_id: canonicalId,
            fdc_id: WHITE_RICE.fdcId,
            portion_id: WHITE_RICE.cup,
          },
        },
        i2: {
          parse: parse(1, "tbsp", "olive oil"),
          match: {
            ...stamp("llm"),
            canonical_id: oilId,
            fdc_id: OLIVE_OIL.fdcId,
            portion_id: OLIVE_OIL.tbsp,
          },
        },
        i3: {
          parse: parse(1, "tsp", "kosher salt"),
          match: {
            ...stamp("llm"),
            canonical_id: saltId,
            fdc_id: SALT.fdcId,
            portion_id: SALT.tsp,
          },
        },
      },
      steps: {
        s1: {
          segments: {
            ...stamp("llm"),
            segments: [
              { t: "text", v: "Warm the " },
              { t: "ingredient", ref: "i2", written: "oil", portion: 1 },
              { t: "text", v: " in a pan." },
            ],
          },
          uses: { ...stamp("llm"), uses: [{ ref: "i2", portion: 1 }] },
        },
        s2: {
          uses: {
            ...stamp("llm"),
            uses: [
              { ref: "i1", portion: 1 },
              { ref: "i3", portion: 1 },
            ],
          },
        },
      },
      difficulty: { ...stamp("llm", true), prep: 2, cook: 3, cleanup: 1 },
    },
    issues: [
      {
        id: ulid(),
        fact_id: "i1.match",
        before: "rice",
        after: rice,
        reason: "The line says cooked rice",
        model: null,
        status: "open",
        confirm_batch: null,
      },
    ],
    canonical_ingredients: [
      {
        id: canonicalId,
        name: rice,
        family: "rice",
        store_category_id: "aisles",
        version: 1,
        schema_version: SCHEMA_VERSION,
      },
      {
        id: oilId,
        name: `oil for ${rice}`,
        family: "oil",
        store_category_id: "aisles",
        version: 1,
        schema_version: SCHEMA_VERSION,
      },
      {
        id: saltId,
        name: `salt for ${rice}`,
        family: "salt",
        store_category_id: "aisles",
        version: 1,
        schema_version: SCHEMA_VERSION,
      },
    ],
    wordings: [{ wording: rice, canonical_id: canonicalId, schema_version: SCHEMA_VERSION }],
  };
}

// The fake web titles a page after its last path segment, as Python's str.title() does.
const titleOf = (path: string) =>
  path
    .split("-")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(" ");

const cardOf = (page: Page, title: string) =>
  page.getByRole("list", { name: "Recipes" }).getByRole("link", { name: new RegExp(title) });

// Adds the fake web's recipe at the path, Pending enrichment, and returns its id.
async function addRecipe(page: Page, path: string) {
  const signedIn = await page.request.post("/api/session", {
    data: { credential: "fake:editor@example.com" },
  });
  expect(signedIn.ok(), "fake sign-in").toBe(true);
  await page.goto("/add");
  await page
    .getByRole("textbox", { name: "Recipe web address" })
    .fill(`https://plateful.test/${path}`);
  await page.getByRole("button", { name: "Fetch" }).click();
  await page.getByRole("button", { name: "Save recipe" }).click();
  await expect(page).toHaveURL(/\/recipes$/);
  const card = cardOf(page, titleOf(path));
  await expect(card).toContainText("Enrichment pending");
  const href = await card.getAttribute("href");
  return href?.split("/")[2] ?? "";
}

async function statusOf(page: Page, id: string) {
  const recipe = await page.request.get(`/api/recipes/${id}`);
  expect(recipe.ok(), "get recipe").toBe(true);
  return (await recipe.json()).status;
}

// The toast, apart from the sync status, which is a status region too.
const toast = (page: Page, text: string) => page.getByRole("status").filter({ hasText: text });
const undo = (page: Page) => page.getByRole("status").getByRole("button", { name: "Undo" });
const CHANGED = "This recipe changed on another device. Showing the newer version.";
const READY =
  "Confirmed. This recipe is now Ready, so it joins the Grocery List and fridge matching.";

test("an editor adds a recipe, then reviews it to Ready", async ({ page }, testInfo) => {
  const path = `peach-cobbler-${attempt(testInfo)}`;
  const id = await addRecipe(page, path);
  const rice = `cooked rice ${attempt(testInfo)}`;
  const data = enrichment(rice);
  // Names of this attempt's own, so no other test has Confirmed their wordings.
  data.facts.ingredients.i2.parse.name = `olive oil ${attempt(testInfo)}`;
  data.facts.ingredients.i3.parse.name = `kosher salt ${attempt(testInfo)}`;
  const enriched = await page.request.put(`/api/recipes/${id}/enrichment`, {
    headers: SERVICE_TOKEN,
    data,
  });
  expect(enriched.status(), await enriched.text()).toBe(200);
  expect(await statusOf(page, id)).toBe("awaiting_review");

  // It's in Needs Review, with what's flagged and left to check.
  await page.goto("/recipes");
  await page.getByRole("button", { name: /^Needs Review · \d+$/ }).click();
  const card = cardOf(page, titleOf(path));
  await expect(card).toContainText("Awaiting Review");
  await expect(card).toContainText("6 to check, incl. 1 flagged");
  await card.click();

  // Each tab counts what's left to check on it, flagged items included.
  const tab = (label: string, count = 0) =>
    page.getByRole("tab", { name: count ? `${label}, ${count} to check` : label, exact: true });
  await expect(tab("Ingredients", 3)).toBeVisible();
  await expect(tab("Steps", 2)).toBeVisible();
  await expect(tab("About", 1)).toBeVisible();

  // Confirm N on this tab takes the unchecked lines and leaves the flagged one.
  const ingredients = page.getByRole("tabpanel", { name: /^Ingredients/ });
  // The bar counts this tab as the card counts the recipe.
  await expect(ingredients).toContainText("3 to check, incl. 1 flagged");
  await expect(ingredients).toContainText("Also confirms 2 wordings for later recipes.");
  await ingredients.getByRole("button", { name: "Confirm 2 on this tab" }).click();
  await expect(toast(page, "Confirmed.")).toBeVisible();
  // The button is gone, so focus moves to the tab rather than dropping to the page.
  await expect(tab("Ingredients", 1)).toBeFocused();
  await expect(ingredients.getByRole("button", { name: /^Confirmed: olive oil/ })).toBeVisible();
  await expect(ingredients.getByRole("button", { name: /^Confirmed: kosher salt/ })).toBeVisible();
  const flagged = ingredients.getByRole("button", { name: /^Flagged: cooked rice/ });
  await expect(flagged).toBeVisible();
  await expect(tab("Ingredients", 1)).toBeVisible();
  await expect(ingredients).toContainText("Tap a flagged item to settle it.");

  // The flagged line's sheet shows the correction and that its Canonical Ingredient is new.
  await flagged.click();
  const sheet = page.getByRole("dialog", { name: "2 cups cooked rice" });
  // The note is in view as the sheet opens, not scrolled under its pinned actions.
  await expect(sheet.locator(".review-note")).toBeInViewport({ ratio: 1 });
  await expect(sheet).toContainText("Flagged");
  await expect(sheet).toContainText(`rice → ${rice}`);
  await expect(sheet).toContainText("The line says cooked rice");
  await expect(sheet).toContainText(
    `${rice} is a new Canonical Ingredient. Confirming adds ${rice} for every recipe that uses it.`,
  );
  // And what accepting does to its wording, which Undo won't reverse.
  const wording = sheet.locator(".wording-note");
  await expect(wording).toBeInViewport({ ratio: 1 });
  await expect(wording).toHaveText(
    `Later recipes will always match “${rice}” to ${rice}, even if you undo. If that isn’t always right, edit the name first.`,
  );
  await sheet.getByRole("button", { name: "Accept correction" }).click();
  await expect(sheet).toBeHidden();
  await expect(toast(page, "Confirmed.")).toBeVisible();
  await expect(ingredients.getByRole("button", { name: /^Confirmed: cooked rice/ })).toBeVisible();
  await expect(tab("Ingredients")).toBeVisible();

  // Undo puts it back as it was: flagged. Undo is gone then, so focus moves to the tab.
  await undo(page).click();
  await expect(toast(page, "Undone.")).toBeVisible();
  await expect(tab("Ingredients", 1)).toBeFocused();
  await expect(flagged).toBeVisible();
  await expect(tab("Ingredients", 1)).toBeVisible();

  // The wording stays Confirmed. Accepted again, the tab has nothing left to check.
  await flagged.click();
  await expect(wording).toHaveText(`“${rice}” is Confirmed as ${rice}.`);
  await sheet.getByRole("button", { name: "Accept correction" }).click();
  await expect(ingredients.getByRole("button", { name: /^Confirmed: cooked rice/ })).toBeVisible();
  await expect(tab("Ingredients")).toBeVisible();

  await tab("Steps", 2).click();
  const steps = page.getByRole("tabpanel", { name: /^Steps/ });
  await steps.getByRole("button", { name: "Confirm 2 on this tab" }).click();
  await expect(steps.getByRole("button", { name: /^Confirmed: / })).toHaveCount(2);
  await expect(tab("Steps")).toBeFocused();
  expect(await statusOf(page, id)).toBe("awaiting_review");

  // Confirming the last item makes the recipe Ready.
  await tab("About", 1).click();
  const about = page.getByRole("tabpanel", { name: /^About/ });
  await about.getByRole("button", { name: "Confirm 1 on this tab" }).click();
  await expect(toast(page, READY)).toBeVisible();
  await expect(tab("About")).toBeVisible();
  expect(await statusOf(page, id)).toBe("ready");

  // Undoing that last confirm sends it back to Awaiting Review.
  await undo(page).click();
  await expect(toast(page, "Undone.")).toBeVisible();
  await expect(tab("About", 1)).toBeVisible();
  expect(await statusOf(page, id)).toBe("awaiting_review");

  await about.getByRole("button", { name: "Confirm 1 on this tab" }).click();
  await expect(toast(page, READY)).toBeVisible();
  expect(await statusOf(page, id)).toBe("ready");
});

test("an editor confirms a line with no match as it is, and undo flags it again", async ({
  page,
}, testInfo) => {
  const path = `plain-pilaf-${attempt(testInfo)}`;
  const id = await addRecipe(page, path);
  const data = enrichment(`plain rice ${attempt(testInfo)}`);
  const { i1, i2, i3 } = data.facts.ingredients;
  const enriched = await page.request.put(`/api/recipes/${id}/enrichment`, {
    headers: SERVICE_TOKEN,
    data: {
      ...data,
      facts: { ...data.facts, ingredients: { i1, i2: { parse: i2.parse }, i3 } },
    },
  });
  expect(enriched.status(), await enriched.text()).toBe(200);
  await page.goto(`/recipes/${id}`);

  const ingredients = page.getByRole("tabpanel", { name: /^Ingredients/ });
  const flagged = ingredients.getByRole("button", { name: /^Flagged: olive oil/ });
  await flagged.click();
  const sheet = page.getByRole("dialog", { name: "1 tbsp olive oil" });
  await expect(sheet).toContainText(
    "olive oil has no match: pick its Canonical Ingredient, or confirm the line as it is",
  );
  await sheet.getByRole("button", { name: "Confirm", exact: true }).click();
  await expect(sheet).toBeHidden();
  await expect(toast(page, "Confirmed.")).toBeVisible();
  await expect(ingredients.getByRole("button", { name: /^Confirmed: olive oil/ })).toBeVisible();

  await undo(page).click();
  await expect(toast(page, "Undone.")).toBeVisible();
  await expect(flagged).toBeVisible();
});

// Every fact path of the recipe's own facts, to confirm them all at once.
const factPaths = (facts: { ingredients: object; steps: object; difficulty: unknown }) => [
  ...[...Object.entries(facts.ingredients), ...Object.entries(facts.steps)].flatMap(
    ([owner, held]) =>
      Object.entries(held as object).flatMap(([kind, fact]) => (fact ? [`${owner}.${kind}`] : [])),
  ),
  ...(facts.difficulty ? ["difficulty"] : []),
];

test("an editor reviews Our Version's enriched step to Ready on a Ready recipe", async ({
  page,
}, testInfo) => {
  const path = `rice-pilaf-${attempt(testInfo)}`;
  const id = await addRecipe(page, path);
  const enriched = await page.request.put(`/api/recipes/${id}/enrichment`, {
    headers: SERVICE_TOKEN,
    data: enrichment(`pilaf rice ${attempt(testInfo)}`),
  });
  expect(enriched.status(), await enriched.text()).toBe(200);
  const current = async () => (await page.request.get(`/api/recipes/${id}`)).json();
  let recipe = await current();
  const confirmed = await page.request.post(`/api/recipes/${id}/confirm`, {
    data: { version: recipe.version, fact_ids: factPaths(recipe.facts) },
  });
  expect(confirmed.status(), await confirmed.text()).toBe(200);
  expect(await statusOf(page, id)).toBe("ready");

  // Our Version rewrites the second step, and enrich segments it.
  const text = "Add the rice and salt, and stir until steaming.";
  recipe = await current();
  const saved = await page.request.patch(`/api/recipes/${id}`, {
    data: {
      version: recipe.version,
      operations: [{ op: "set_our_version", our_version: { steps: { edit: { s2: { text } } } } }],
    },
  });
  expect(saved.status(), await saved.text()).toBe(200);
  recipe = await current();
  const segmented = await page.request.put(`/api/recipes/${id}/our-version/enrichment`, {
    headers: SERVICE_TOKEN,
    data: {
      version: recipe.version,
      steps: {
        s2: {
          segments: {
            ...stamp("llm"),
            segments: [
              { t: "text", v: "Add the " },
              { t: "ingredient", ref: "i1", written: "rice", portion: 1 },
              { t: "text", v: " and " },
              { t: "ingredient", ref: "i3", written: "salt", portion: 1 },
              { t: "text", v: ", and stir until steaming." },
            ],
          },
          uses: {
            ...stamp("llm"),
            uses: [
              { ref: "i1", portion: 1 },
              { ref: "i3", portion: 1 },
            ],
          },
        },
      },
    },
  });
  expect(segmented.status(), await segmented.text()).toBe(200);
  const ourStatus = async () => (await current()).our_version_status;
  expect(await ourStatus()).toBe("awaiting_review");

  // The Ready recipe is in Needs Review for Our Version's step alone.
  await page.goto("/recipes");
  await page.getByRole("button", { name: /^Needs Review · \d+$/ }).click();
  const card = cardOf(page, titleOf(path));
  await expect(card).toContainText("1 to check");
  await expect(card).not.toContainText("Awaiting Review");
  await card.click();

  // Our Version's step is the Review Item on the step it shows, and confirming it makes Our
  // Version Ready; undoing that moves it back.
  await page.getByRole("tab", { name: "Steps, 1 to check", exact: true }).click();
  const steps = page.getByRole("tabpanel", { name: /^Steps/ });
  await expect(steps.getByRole("button", { name: /^Unchecked: Add the/ })).toContainText(
    "stir until steaming",
  );
  await steps.getByRole("button", { name: "Confirm 1 on this tab" }).click();
  await expect(toast(page, "Confirmed.")).toBeVisible();
  await expect(steps.getByRole("button", { name: /^Confirmed: Add the/ })).toBeVisible();
  expect(await ourStatus()).toBe("ready");
  await undo(page).click();
  await expect(toast(page, "Undone.")).toBeVisible();
  await expect(steps.getByRole("button", { name: /^Unchecked: Add the/ })).toBeVisible();
  expect(await ourStatus()).toBe("awaiting_review");

  // The Original doesn't show Our Version's step, so it neither counts it nor confirms it.
  await page.getByRole("button", { name: /^Adjust/ }).click();
  const adjust = page.getByRole("dialog", { name: "Adjust" });
  await adjust.getByRole("button", { name: "Original", exact: true }).click();
  await adjust.getByRole("button", { name: "Done" }).click();
  await expect(page.getByRole("tab", { name: "Steps", exact: true })).toBeVisible();
  await expect(steps.getByRole("button", { name: /^Confirm \d+ on this tab$/ })).toHaveCount(0);
});

test("an editor edits Our Version's line from its sheet, and it's Confirmed", async ({
  page,
}, testInfo) => {
  const path = `salt-pilaf-${attempt(testInfo)}`;
  const id = await addRecipe(page, path);
  const enriched = await page.request.put(`/api/recipes/${id}/enrichment`, {
    headers: SERVICE_TOKEN,
    data: enrichment(`salt rice ${attempt(testInfo)}`),
  });
  expect(enriched.status(), await enriched.text()).toBe(200);
  const recipe = await (await page.request.get(`/api/recipes/${id}`)).json();
  const saved = await page.request.patch(`/api/recipes/${id}`, {
    data: {
      version: recipe.version,
      operations: [
        {
          op: "set_our_version",
          our_version: {
            ingredients: {
              edit: {
                i3: {
                  quantity: { low: 0.5, high: 0.5 },
                  unit: "tsp",
                  name: "kosher salt",
                  preparation: null,
                  comment: "or to taste",
                  fdc_id: SALT.fdcId,
                  portion_id: SALT.tsp,
                },
              },
            },
          },
        },
      ],
    },
  });
  expect(saved.status(), await saved.text()).toBe(200);
  await page.goto(`/recipes/${id}`);

  // Our Version's line, the editor's own and so Confirmed, opens its own sheet, whose Edit starts
  // from Our Version's parse.
  const ingredients = page.getByRole("tabpanel", { name: /^Ingredients/ });
  await ingredients.getByRole("button", { name: /^Confirmed: kosher salt/ }).click();
  const sheet = page.getByRole("dialog", { name: /kosher salt/ });
  await sheet.getByRole("button", { name: "Edit" }).click();
  const amount = sheet.getByRole("textbox", { name: "Amount" });
  await expect(amount).toHaveValue("½");
  await amount.fill("1/4");
  const comment = sheet.getByRole("textbox", { name: "Comment" });
  await expect(comment).toHaveValue("or to taste");
  await comment.fill("");
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(sheet).toBeHidden();
  await expect(toast(page, "Saved as Confirmed.")).toBeVisible();
  await expect(ingredients.getByRole("button", { name: /^Confirmed: kosher salt/ })).toContainText(
    "¼ tsp",
  );
  await expect(ingredients).not.toContainText("or to taste");
});

test("a review write that lost a race shows the newer recipe, says so, and stays on the tab", async ({
  page,
}, testInfo) => {
  const path = `lemon-rice-${attempt(testInfo)}`;
  const id = await addRecipe(page, path);
  const enriched = await page.request.put(`/api/recipes/${id}/enrichment`, {
    headers: SERVICE_TOKEN,
    data: enrichment(`lemon rice ${attempt(testInfo)}`),
  });
  expect(enriched.status(), await enriched.text()).toBe(200);

  // The same recipe open on two devices, both on Steps.
  const other = await page.context().newPage();
  const steps = (tab: Page) => tab.getByRole("tabpanel", { name: /^Steps/ });
  const stepsTab = (tab: Page) => tab.getByRole("tab", { name: /^Steps/ });
  for (const tab of [page, other]) {
    await tab.goto(`/recipes/${id}`);
    await stepsTab(tab).click();
  }

  // The first device confirms; the second confirms at the version it showed.
  const confirmed = page.waitForResponse((r) => r.url().endsWith("/confirm"));
  await steps(page).getByRole("button", { name: "Confirm 2 on this tab" }).click();
  const batch = (await (await confirmed).json()).confirm_batch;
  await expect(toast(page, "Confirmed.")).toBeVisible();
  await steps(other).getByRole("button", { name: "Confirm 2 on this tab" }).click();
  await expect(toast(other, CHANGED)).toBeVisible();
  await expect(stepsTab(other)).toHaveAttribute("aria-selected", "true");
  await expect(steps(other).getByRole("button", { name: /^Confirmed: / })).toHaveCount(2);

  // Another device undoes that Confirm Batch first, so this device's Undo finds nothing.
  const undone = await page.request.post(`/api/recipes/${id}/confirm-batches/${batch}/undo`);
  expect(undone.status(), await undone.text()).toBe(200);
  await undo(page).click();
  await expect(toast(page, CHANGED)).toBeVisible();
  await expect(stepsTab(page)).toHaveAttribute("aria-selected", "true");
  await expect(steps(page).getByRole("button", { name: /^Confirmed: / })).toHaveCount(0);

  // A sheet whose opener is gone when it closes returns focus to the selected tab.
  const opener = steps(page)
    .getByRole("button", { name: /^Unchecked: / })
    .first();
  await opener.click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await opener.evaluate((button) => button.remove());
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(stepsTab(page)).toBeFocused();
});

test("the toast waits while Undo has focus or the mouse, keeps focus on a failed Undo, and Undo is off while offline", async ({
  page,
  context,
}, testInfo) => {
  const path = `pear-crumble-${attempt(testInfo)}`;
  const id = await addRecipe(page, path);
  const enriched = await page.request.put(`/api/recipes/${id}/enrichment`, {
    headers: SERVICE_TOKEN,
    data: enrichment(`pearl rice ${attempt(testInfo)}`),
  });
  expect(enriched.status(), await enriched.text()).toBe(200);
  await page.clock.install();
  await page.goto(`/recipes/${id}`);
  await page.getByRole("tab", { name: /^Steps/ }).click();
  const steps = page.getByRole("tabpanel", { name: /^Steps/ });
  await steps.getByRole("button", { name: "Confirm 2 on this tab" }).click();
  await expect(toast(page, "Confirmed.")).toBeVisible();

  // Undo has focus, so the toast stays past its 10 seconds; it goes once focus leaves.
  await undo(page).focus();
  await page.clock.runFor(15_000);
  await expect(toast(page, "Confirmed.")).toBeVisible();
  await page.getByRole("tab", { name: /^Steps/ }).focus();
  await page.mouse.move(0, 0);
  // The timer restarts once the page has seen focus leave, so run the clock until it has.
  await expect(async () => {
    await page.clock.runFor(11_000);
    await expect(toast(page, "Confirmed.")).toBeHidden({ timeout: 500 });
  }).toPass();

  // Offline, a new toast's Undo is off and says why.
  await page.getByRole("tab", { name: /^About/ }).click();
  const about = page.getByRole("tabpanel", { name: /^About/ });
  await about.getByRole("button", { name: "Confirm 1 on this tab" }).click();
  await expect(toast(page, "Confirmed.")).toBeVisible();

  // With the mouse over it, the toast stays too.
  if (testInfo.project.name.startsWith("desktop")) {
    await undo(page).hover();
    await page.clock.runFor(15_000);
    await expect(toast(page, "Confirmed.")).toBeVisible();
    await page.mouse.move(0, 0);
  }

  // An Undo that fails keeps its button, and focus stays on it.
  await page.route("**/confirm-batches/*/undo", (route) => route.abort());
  await undo(page).focus();
  await page.keyboard.press("Enter");
  await expect(toast(page, "Couldn’t reach Plateful. Try again.")).toBeVisible();
  await expect(undo(page)).toBeFocused();
  await page.unroute("**/confirm-batches/*/undo");

  await context.setOffline(true);
  await expect(undo(page)).toBeDisabled();
  await expect(toast(page, "Couldn’t reach Plateful.")).toContainText(
    "You’re offline. Undo once you’re back online.",
  );
  await context.setOffline(false);
  await expect(undo(page)).toBeEnabled();
});

test("an editor edits a line's amount from its sheet, and it's Confirmed", async ({
  page,
}, testInfo) => {
  const path = `plum-pilaf-${attempt(testInfo)}`;
  const id = await addRecipe(page, path);
  const rice = `plum rice ${attempt(testInfo)}`;
  const enriched = await page.request.put(`/api/recipes/${id}/enrichment`, {
    headers: SERVICE_TOKEN,
    data: enrichment(rice),
  });
  expect(enriched.status(), await enriched.text()).toBe(200);
  await page.goto(`/recipes/${id}`);

  const ingredients = page.getByRole("tabpanel", { name: /^Ingredients/ });
  await ingredients.getByRole("button", { name: new RegExp(`^Flagged: ${rice}`) }).click();
  const sheet = page.getByRole("dialog", { name: "2 cups cooked rice" });
  // Even from a detail scrolled down, the form opens at the sheet's top, its heading in view.
  await sheet.evaluate((dialog) => dialog.scrollTo(0, dialog.scrollHeight));
  await sheet.getByRole("button", { name: "Edit" }).click();
  const amount = sheet.getByRole("textbox", { name: "Amount" });
  await expect(amount).toBeFocused();
  await expect(amount).toHaveValue("2");
  await expect(sheet.getByRole("heading", { name: "2 cups cooked rice" })).toBeInViewport();

  // Cancel goes back to the detail; Edit again, and Save, saves it Confirmed.
  await sheet.getByRole("button", { name: "Cancel" }).click();
  await expect(sheet.getByRole("button", { name: "Edit" })).toBeFocused();
  await sheet.getByRole("button", { name: "Edit" }).click();
  await amount.fill("3");
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(sheet).toBeHidden();
  await expect(toast(page, "Saved as Confirmed.")).toBeVisible();
  await expect(undo(page)).toHaveCount(0);
  await expect(
    ingredients.getByRole("button", { name: new RegExp(`^Confirmed: ${rice}`) }),
  ).toContainText("3 cups");
});

test("an editor picks a food and portion on a line and sees its weight", async ({
  page,
}, testInfo) => {
  const path = `pear-pilaf-${attempt(testInfo)}`;
  const id = await addRecipe(page, path);
  const rice = `pear rice ${attempt(testInfo)}`;
  const enriched = await page.request.put(`/api/recipes/${id}/enrichment`, {
    headers: SERVICE_TOKEN,
    data: enrichment(rice),
  });
  expect(enriched.status(), await enriched.text()).toBe(200);
  await page.goto(`/recipes/${id}`);

  const ingredients = page.getByRole("tabpanel", { name: /^Ingredients/ });
  await ingredients.getByRole("button", { name: new RegExp(`^Flagged: ${rice}`) }).click();
  const sheet = page.getByRole("dialog", { name: "2 cups cooked rice" });
  await sheet.getByRole("button", { name: "Edit" }).click();

  // The search runs on the FDC Snapshot through the local API.
  await sheet
    .getByRole("textbox", { name: "Find an FDC food" })
    .fill("brown rice long-grain cooked");
  // A choice's radio is hidden, so the editor taps its label.
  const choice = (name: string) =>
    sheet.locator("label", { has: page.getByRole("radio", { name, exact: true }) });
  await choice(`${BROWN_RICE.description} · SR Legacy`).click();
  await expect(sheet.getByRole("radio", { name: "No portion" })).toBeChecked();
  await choice("1 cup (202 g)").click();
  await expect(sheet.getByRole("radio", { name: "1 cup (202 g)" })).toBeChecked();
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(sheet).toBeHidden();
  await expect(toast(page, "Saved as Confirmed.")).toBeVisible();

  // 202 g in a cup of 236.6 ml.
  await ingredients.getByRole("button", { name: new RegExp(`^Confirmed: ${rice}`) }).click();
  await expect(sheet).toContainText(/Weight\s*0\.85\d* g\/ml/);
  await expect(sheet).toContainText(`FDC ${BROWN_RICE.fdcId}`);
});

// The enrichment, with its rice line matched to another food and FDC portion.
function matchedTo(data: ReturnType<typeof enrichment>, fdcId: number, portionId: number) {
  const { i1 } = data.facts.ingredients;
  i1.match = { ...i1.match, fdc_id: fdcId, portion_id: portionId };
  return data;
}

test("an editor picks another FDC portion of a line's food and sees its new weight", async ({
  page,
}, testInfo) => {
  const path = `date-pilaf-${attempt(testInfo)}`;
  const id = await addRecipe(page, path);
  const rice = `date rice ${attempt(testInfo)}`;
  const enriched = await page.request.put(`/api/recipes/${id}/enrichment`, {
    headers: SERVICE_TOKEN,
    data: matchedTo(enrichment(rice), COUSCOUS.fdcId, COUSCOUS.cooked),
  });
  expect(enriched.status(), await enriched.text()).toBe(200);
  await page.goto(`/recipes/${id}`);

  const ingredients = page.getByRole("tabpanel", { name: /^Ingredients/ });
  await ingredients.getByRole("button", { name: new RegExp(`^Flagged: ${rice}`) }).click();
  const sheet = page.getByRole("dialog", { name: "2 cups cooked rice" });
  await sheet.getByRole("button", { name: "Edit" }).click();
  await expect(sheet.getByRole("radio", { name: "Couscous, cooked · SR Legacy" })).toBeChecked();
  await expect(sheet.getByRole("radio", { name: "1 cup, cooked (157 g)" })).toBeChecked();
  const choice = (name: string) =>
    sheet.locator("label", { has: page.getByRole("radio", { name, exact: true }) });
  await choice("1 cup, dry, yields (528 g)").click();
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(sheet).toBeHidden();
  await expect(toast(page, "Saved as Confirmed.")).toBeVisible();

  // 528 g in a cup of 236.6 ml.
  await ingredients.getByRole("button", { name: new RegExp(`^Confirmed: ${rice}`) }).click();
  await expect(sheet).toContainText(/Weight\s*2\.23\d* g\/ml/);
  await expect(sheet).toContainText(`FDC ${COUSCOUS.fdcId}`);
});

test("an editor changes a substitute's FDC food and FDC portion", async ({ page }, testInfo) => {
  const path = `fig-pilaf-${attempt(testInfo)}`;
  const id = await addRecipe(page, path);
  const rice = `fig rice ${attempt(testInfo)}`;
  const data = enrichment(rice);
  const { i1 } = data.facts.ingredients;
  // A substitute is another Canonical Ingredient than its line's, new like the line's.
  const [riceCanonical] = data.canonical_ingredients;
  const quinoaCanonical = { ...riceCanonical, id: ulid(), name: `fig quinoa ${attempt(testInfo)}` };
  const quinoa = {
    wording: "quinoa",
    canonical_id: quinoaCanonical.id,
    ratio: 1,
    note: "",
    fdc_id: QUINOA.fdcId,
    portion_id: QUINOA.cup,
  };
  const enriched = await page.request.put(`/api/recipes/${id}/enrichment`, {
    headers: SERVICE_TOKEN,
    data: {
      ...data,
      canonical_ingredients: [...data.canonical_ingredients, quinoaCanonical],
      facts: {
        ...data.facts,
        ingredients: {
          ...data.facts.ingredients,
          i1: { ...i1, substitutions: { ...stamp("llm", true), items: [quinoa] } },
        },
      },
    },
  });
  expect(enriched.status(), await enriched.text()).toBe(200);
  await page.goto(`/recipes/${id}`);

  const ingredients = page.getByRole("tabpanel", { name: /^Ingredients/ });
  const substitutes = ingredients.getByRole("button", { name: /quinoa ≈ ×1 for/ });
  await substitutes.click();
  const sheet = page.getByRole("dialog");
  await sheet.getByRole("button", { name: "Edit" }).click();
  const choice = (name: string) =>
    sheet.locator("label", { has: page.getByRole("radio", { name, exact: true }) });
  // It starts with the substitute's own food and FDC portion, and no Weight choice.
  await expect(sheet.getByRole("radio", { name: "Quinoa, cooked · SR Legacy" })).toBeChecked();
  await expect(sheet.getByRole("radio", { name: "1 cup (185 g)" })).toBeChecked();
  await expect(sheet.getByRole("group", { name: "Weight" })).toHaveCount(0);
  await sheet.getByRole("textbox", { name: "Find an FDC food" }).fill("millet cooked");
  await choice("Millet, cooked · SR Legacy").click();
  await choice("1 cup (174 g)").click();
  const saved = page.waitForResponse((r) => r.url().endsWith(`/api/recipes/${id}/edit`));
  await sheet.getByRole("button", { name: "Save quinoa" }).click();
  const answer = await (await saved).json();
  expect(answer.recipe.facts.ingredients.i1.substitutions.items[0]).toMatchObject({
    wording: "quinoa",
    fdc_id: MILLET.fdcId,
    portion_id: MILLET.cup,
  });
  await expect(sheet).toBeHidden();
  await expect(toast(page, "Saved as Confirmed.")).toBeVisible();

  // Nothing else shows a substitute's food, so its form, opened again, does.
  await substitutes.click();
  await sheet.getByRole("button", { name: "Edit" }).click();
  await expect(sheet.getByRole("radio", { name: "Millet, cooked · SR Legacy" })).toBeChecked();
  await expect(sheet.getByRole("radio", { name: "1 cup (174 g)" })).toBeChecked();
});

// The seed's Garlic Butter Green Beans matches its butter to Butter, salted, so choosing butter
// for another recipe's line starts its food there, found by the API across the Collection.
test("choosing a Canonical Ingredient starts the food from another recipe's line", async ({
  page,
}, testInfo) => {
  const path = `quince-pilaf-${attempt(testInfo)}`;
  const id = await addRecipe(page, path);
  const rice = `quince rice ${attempt(testInfo)}`;
  const enriched = await page.request.put(`/api/recipes/${id}/enrichment`, {
    headers: SERVICE_TOKEN,
    data: enrichment(rice),
  });
  expect(enriched.status(), await enriched.text()).toBe(200);
  await page.goto(`/recipes/${id}`);

  const ingredients = page.getByRole("tabpanel", { name: /^Ingredients/ });
  await ingredients.getByRole("button", { name: new RegExp(`^Flagged: ${rice}`) }).click();
  const sheet = page.getByRole("dialog", { name: "2 cups cooked rice" });
  await sheet.getByRole("button", { name: "Edit" }).click();
  const choice = (name: string) =>
    sheet.locator("label", { has: page.getByRole("radio", { name, exact: true }) });
  await sheet.getByRole("textbox", { name: "Find or create one" }).fill("butter");
  await choice("butter").click();
  await expect(sheet.getByRole("textbox", { name: "Find an FDC food" })).toHaveValue("butter");
  await expect(sheet.getByRole("radio", { name: "Butter, salted · SR Legacy" })).toBeChecked();
  await expect(sheet.getByRole("radio", { name: "No portion" })).toBeChecked();
  await sheet.getByRole("button", { name: "Cancel" }).click();
});

// WebKit doesn't scroll a field into view on its own here, so the form keeps the focused field
// clear of the pinned foot: when focus moves to it, and when the foot grows with a note.
test("a focused field in a line's sheet stays clear of its foot", async ({
  page,
  context,
}, testInfo) => {
  const path = `fig-farro-${attempt(testInfo)}`;
  const id = await addRecipe(page, path);
  const enriched = await page.request.put(`/api/recipes/${id}/enrichment`, {
    headers: SERVICE_TOKEN,
    data: enrichment(`fig farro ${attempt(testInfo)}`),
  });
  expect(enriched.status(), await enriched.text()).toBe(200);
  await page.goto(`/recipes/${id}`);

  const ingredients = page.getByRole("tabpanel", { name: /^Ingredients/ });
  await ingredients.getByRole("button", { name: /^Unchecked: olive oil/ }).click();
  const sheet = page.getByRole("dialog", { name: "1 tbsp olive oil" });
  await sheet.getByRole("button", { name: "Edit" }).click();
  await expect(sheet.getByRole("textbox", { name: "Amount" })).toBeFocused();
  const foot = sheet.locator(".sheet-actions");
  const clear = async (name: string) => clearOf(sheet.getByRole("textbox", { name, exact: true }));
  const clearOf = async (field: Locator, shown: Locator = field) => {
    await expect(field).toBeFocused();
    // WebKit scrolls by whole pixels, so allow a fraction of one.
    await expect(async () => {
      const box = await shown.boundingBox();
      const top = (await foot.boundingBox())?.y;
      expect(
        box && top !== undefined && box.y + box.height <= top + 1,
        JSON.stringify({ box, top }),
      ).toBe(true);
    }).toPass({ timeout: 2000 });
  };

  const name = sheet.getByRole("textbox", { name: "Name", exact: true });
  await name.focus();
  await clear("Name");
  await page.keyboard.press("Tab");
  await clear("Preparation");
  // A choice's radio is hidden, so its label is what must clear the foot.
  const choice = sheet
    .locator("label")
    .filter({ has: page.getByRole("radio") })
    .last();
  await choice.getByRole("radio").focus();
  await clearOf(choice.getByRole("radio"), choice);

  await name.focus();
  await clear("Name");
  await context.setOffline(true);
  await expect(foot).toContainText("You’re offline.");
  await clear("Name");
  await context.setOffline(false);
});
