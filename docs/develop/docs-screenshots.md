# Docs screenshots

The screenshots in these docs come from a Playwright script. Do not make them by hand. The script
draws numbered callouts on the elements that the text refers to, and saves each image into
`docs/images/`. When the app changes, run the script again to update every image.

![The Collection with three callouts](../images/example/collection.png){ width="320" }

| # | Control | What it does |
| --- | --- | --- |
| 1 | Search field | Finds recipes by title. |
| 2 | Tag chip | Shows only the recipes with that Tag. |
| 3 | Card | Opens the recipe. |

## The parts

| File | What it does |
| --- | --- |
| [`frontend/docs-screenshots/annotate.ts`](../../frontend/docs-screenshots/annotate.ts) | `shot()`: draws the callouts, saves the PNG, removes the callouts. `settle()`: waits for fonts, images and animations. |
| [`frontend/docs-screenshots/fixtures.ts`](../../frontend/docs-screenshots/fixtures.ts) | `test` and `expect` for docs screenshots, `signInAsEditor()` and `NOW`, the frozen clock's date. |
| [`frontend/docs-screenshots/playwright.config.ts`](../../frontend/docs-screenshots/playwright.config.ts) | The `phone` and `desktop` projects and the local build that the shots run against. |
| [`frontend/docs-screenshots/reading.spec.ts`](../../frontend/docs-screenshots/reading.spec.ts) | The Getting started overview and tour; the guide's pages on roles and sign-in, install and offline use, the Collection and Kitchen settings. |
| [`frontend/docs-screenshots/recipe.spec.ts`](../../frontend/docs-screenshots/recipe.spec.ts) | Read, Adjust and cook a recipe, Cooking Mode and timers; the concept pages on amounts and Difficulty. |
| [`frontend/docs-screenshots/adding.spec.ts`](../../frontend/docs-screenshots/adding.spec.ts) | The Getting started tutorial on adding a recipe; Add a recipe, Favorite Sites and the recipe lifecycle. |
| [`frontend/docs-screenshots/review.spec.ts`](../../frontend/docs-screenshots/review.spec.ts) | Review enrichment, Edit a recipe and Our Version; the concept pages on facts and Our Version. |
| [`frontend/docs-screenshots/plan.spec.ts`](../../frontend/docs-screenshots/plan.spec.ts) | The Week Plan, the Grocery List and the Fridge, in Getting started, the guide and the concept pages. |
| [`frontend/docs-screenshots/example.spec.ts`](../../frontend/docs-screenshots/example.spec.ts) | The examples on this page. |

There is one spec file for each area of the app, not for each docs section. A spec file holds the
images of every page about its area, in Getting started, the user guide and the concepts. Each test
makes one or more images.

The shots run against the same local build as `make e2e`: FastAPI on a fake DynamoDB (moto) that holds
the synthetic Collection, and the Vite preview of the PWA.

## Rules

!!! warning "The repo is public"
    Only synthetic data goes in a screenshot: the seeded Collection and the fake web. Never take a
    screenshot of a stack (staging or prod), of household data, or of Google's sign-in pages.

- Give each image a name of the form `<section>/<page>-<what>`, for example
  `guide/recipe-view-header`. The file is `docs/images/<section>/<page>-<what>.png`.
- Use the image's name as the test's title. Then `SHOTS=<name>` finds it.
- Put your tests in the spec file of the app area that the image shows.
- Keep each image below 300 KB. Prefer a viewport shot or an element shot to a full-page shot.
- Use the light scheme. Use the dark scheme only when the text is about the dark scheme.
- Commit the PNGs with the page that uses them.

## Add an annotated screenshot

1. Open the spec file of the app area that the image shows, for example
   `frontend/docs-screenshots/recipe.spec.ts` for a recipe page. If no spec file is about that area,
   make one.
2. Import `shot` from `./annotate`, and `test`, `expect` (and `signInAsEditor` if necessary) from
   `./fixtures`. Do not import `test` from `@playwright/test`: the fixtures freeze the clock, stub
   Google's script and fail the test on a page error.
3. Add a test. Go to the page and wait for its data: expect a text that shows only when the data is
   there. `shot()` waits for fonts, images and animations, but it cannot know when the data is there.
4. Do the clicks that open the state you need, for example a sheet.
5. Call `shot()` with the image name and one callout for each element that the text refers to.
6. Run the page's shots: `make docs-screenshots SHOTS=guide/recipe-view`.
7. Open the PNG and examine it. Make sure that each badge is visible, that no badge covers an
   important part, and that the page has no spinner.
8. In the Markdown page, add the image, then refer to the callouts as
   [Writing docs](writing-docs.md#screenshots) says.

### Example

```ts
import { shot } from "./annotate";
import { expect, signInAsEditor, test } from "./fixtures";

test("example/collection", async ({ page }) => {
  await page.goto("/recipes");
  await expect(page.getByText("Sesame Noodles with Crispy Tofu").first()).toBeVisible();

  await shot(page, "example/collection", [
    { target: page.getByRole("search"), label: 1 },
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
```

The second test makes this image:

![A recipe on the desktop, with the Adjust button called out](../images/example/recipe-adjust-desktop.png)

## The `shot()` API

```ts
shot(page: Page, name: string, callouts?: Callout[], options?: ShotOptions): Promise<string>
```

It returns the path of the PNG.

**`Callout`**

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `target` | `Locator` | Yes | The element to outline. It must be visible and at least partly in the shot. |
| `label` | `number` or `string` | Yes | The text in the badge: `1`, `"A"` or a short word. |
| `corner` | `"top-left"`, `"top-right"`, `"bottom-right"` or `"bottom-left"` | No | The corner of the outline for the badge. By default, the script uses the first corner where the badge stays in the shot and does not touch other badges or outlines. |

**`ShotOptions`**

| Field | Type | Default | Meaning |
| --- | --- | --- | --- |
| `fullPage` | `boolean` | `false` | The whole page. For the shot, the viewport becomes as tall as the page, so the tab bar stays at the bottom. |
| `element` | `Locator` | none | Only this element and `padding` around it, for example an open sheet. The script scrolls it into view first. If the element is still cut off or under the tab bar, the viewport becomes as tall as the page, as for `fullPage`, and the tab bar is hidden for the shot. |
| `padding` | `number` | `16` | The space around `element`, in CSS pixels. |

The kinds of shot:

| Kind | Call |
| --- | --- |
| Plain viewport | `shot(page, name)` |
| Viewport with callouts | `shot(page, name, [{ target, label: 1 }])` |
| One element or region | `shot(page, name, callouts, { element: page.getByRole("dialog") })` |
| Whole page | `shot(page, name, callouts, { fullPage: true })` |

The callouts are drawn above an open sheet, so you can call out the elements of a sheet.

## Refer to callouts in the text

The rules are in [Writing docs](writing-docs.md#screenshots): put the callout number in parentheses
after the name of the element, and give a callout table after an image that has three or more
callouts. For one or two callouts, the steps or the text can refer to them:

```markdown
![The Adjust sheet](../images/guide/adjust-sheet.png){ width="320" }

1. Tap **2×** (1) to double the amounts.
2. Tap **Metric** (2) to show the amounts in grams and millilitres.
```

- Use `{ width="320" }` on a phone image, so that it does not fill the page.
- Use the same number for the same element on all the images of a page, if possible.

## Phone or desktop

| Project | Device | When a test runs on it |
| --- | --- | --- |
| `phone` | iPhone 15 viewport in WebKit, 2× pixels, light scheme | Every test that has no `@desktop` tag. |
| `desktop` | Desktop Chrome (1280 × 720) in Chromium, light scheme | Only tests tagged `@desktop`. |

All specs share one API, and the specs run at the same time. So no test writes to the API: stub every
write with `page.route` (see [Shape data without changing it](#shape-data-without-changing-it)).
Then every shot shows the seeded Collection only.

Each test runs on one project only, so each image is made once. To use the desktop, add the tag:

```ts
test("guide/week-plan-desktop", { tag: "@desktop" }, async ({ page }) => { /* … */ });
```

To use the dark scheme in one test, put it in a group:

```ts
test.describe(() => {
  test.use({ colorScheme: "dark" });
  test("guide/install-dark", async ({ page }) => { /* … */ });
});
```

## Run the shots

| Command | What it does |
| --- | --- |
| `make docs-screenshots` | Makes every image. |
| `make docs-screenshots SHOTS=guide/collection` | Makes only the images whose test title matches. `SHOTS` is a Playwright `--grep` regular expression. It cannot hold `$`: make expands it. To make one image only, give a name that no other image's name starts with. |

Each run builds the PWA and starts a fresh API with the seeded Collection.

## Sign in as an Editor

Call `signInAsEditor(page)` before `page.goto()`. It signs in as `editor@example.com` with the local
API's fake sign-in, which only the local API accepts. Without it, the page shows what a Visitor sees.

## Get the data into shape

### The frozen clock

The fixtures stop the clock at `NOW`: Wednesday 4 November 2026, 12:00 UTC. "This week" is the week of
Monday 2 November 2026. A timer still runs. To move time on, for example to a timer's alarm, call
`page.clock.install()` and then `page.clock.fastForward("10:00")`.

### The synthetic Collection

[`backend/src/recipes/seed.py`](../../backend/src/recipes/seed.py) holds the seeded recipes. Their IDs
are fixed:

| ID | Title | State | Good for |
| --- | --- | --- | --- |
| `01K7SEED000000000000000001` | Lemon Herb Roast Chicken | Ready. Has an Our Version (less salt, garlic for thyme, a note) whose edited step waits for enrich (Our Version Status pending). | Our Version, markers, the Steps badge, timers (70-80 minutes) |
| `01K7SEED000000000000000002` | Sesame Noodles with Crispy Tofu | Ready, with components (For the sauce, For the tofu, For the noodles). Tags weeknight, vegetarian. | Recipe view, Adjust, Cooking mode, timers (8-10 minutes), "why it stays in this unit" |
| `01K7SEED000000000000000003` | Overnight Oats | Ready. Cups and ounces; a Confirmed yogurt-for-milk substitute. | Units in Adjust, swaps, the About tab's nutrition, the Fridge |
| `01K7SEED000000000000000004` | Tomato Lentil Soup | Ready. Its only Difficulty is enrichment's suggestion. | Suggested Difficulty, Grocery List aggregation |
| `01K7SEED000000000000000005` | Grandma-Style Slow-Simmered Beef and Barley Stew … | Pending (enrichment not run). Long title, no photo. | "Enrichment pending", long titles |
| `01K7SEED000000000000000006` | Smoky Taco Seasoning | Ready. A Ratio Recipe in parts, from a spreadsheet Source. No Batch Size by default. | Batch Size, Ratio Recipes |
| `01K7SEED000000000000000007` | Garlic Butter Green Beans | Awaiting Review: a new Canonical Ingredient (butter), a conversion, an open Enrichment Issue, a Confirmed substitute (unsalted butter), two numbers that share a scale (250-275°F), a temperature without a scale (200 degrees, read as °F). | Review, Review Items, editing facts, Needs Review |
| `01K7SEED000000000000000008` | Everyday Seasoning Salt | Ready. A measured Ratio Recipe with a default Batch Size of 3 tbsp. | Batch Size with a default |

A recipe page's path is `/recipes/<id>/<slug>`, for example
`/recipes/01K7SEED000000000000000002/sesame-noodles-with-crispy-tofu`.

The seed also has two Favorite Sites (Example Kitchen, Example Bakes), Store Categories and Canonical
Ingredients for the Grocery List, and Pantry Canonical Ingredients that no recipe uses. No Week Plan
is seeded: an Editor's week is empty, and a Visitor sees the Demo.

### The fake web

To add a recipe in a shot, use `https://plateful.test/<slug>`
([`backend/src/recipes/local.py`](../../backend/src/recipes/local.py)). The fake web never leaves the
machine.

| Address | Result |
| --- | --- |
| `https://plateful.test/<slug>` | A synthetic recipe titled after the slug, with three Candidate Photos. |
| `https://plateful.test/missing/<slug>` | Not found (404). Nothing is stored. |
| `https://plateful.test/blocked/<slug>` | Refused (403). A waiting Queued Ingest. |
| `https://plateful.test/robots-denied/<slug>` | robots.txt refuses it. A Queued Ingest that needs its page pasted. |
| `https://plateful.test/no-recipe/<slug>` | A page with no recipe. A waiting Queued Ingest. |
| Any other host | Unreachable. A waiting Queued Ingest. |

Each Source can be ingested once per run. Use a new slug for each test.

### Shape data without changing it

All the tests in one run share one API, and spec files run at the same time. So never write to the
API. Instead:

- Answer a request with `page.route()`, as
  [`frontend/screenshots/pages.spec.ts`](../../frontend/screenshots/pages.spec.ts) does. Its
  `stubWeek` gives a fixed Week Plan, `stubConfirm` answers a confirm without a write, and `staples`
  marks Pantry Staples in the Collection that the page loads.
- Put state in `localStorage` before the page opens with `page.addInitScript()`, for example the Fridge
  (`plateful.fridge`) or Queued Changes (`plateful.queue`).
- To show the result of a write, answer the write with `page.route()` and change what the page
  reads next. In
  [`adding.spec.ts`](../../frontend/docs-screenshots/adding.spec.ts), `fakeSave` answers a save and
  adds the new recipe's card to the Collection, and `onlyMyQueue` answers a refused ingest as a
  Queued Ingest.

## Troubleshooting

| Problem | Cause | Fix |
| --- | --- | --- |
| `Callout target is outside the shot` | The element is below the fold, or scrolled out of a row that scrolls sideways. | Call out an element that is in view, scroll first, or use `fullPage` or `element`. |
| `Callout target is not visible` | The element is not on the page, or it is hidden. | Check the locator. Wait for the page's data first. |
| `uncaught errors on the page` | The app threw an error. | Fix the app or the test's stubs. |
| A spinner or "Loading" in the image | The test did not wait for the data. | Expect a text that shows only after the data is there. |
| The image is larger than 300 KB | A tall full-page shot. | Use an element shot of the part that the text is about. |
