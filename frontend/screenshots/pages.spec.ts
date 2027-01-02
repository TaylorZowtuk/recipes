import path from "node:path";
import { expect, test } from "@playwright/test";

// Add a page here when a UI change needs before/after screenshots of it. `loaded` is text that
// shows once a page's data has arrived, for pages that render before it does. `editor` signs in
// first (with the local API's fake sign-in), `menu` opens the account menu and `tab` opens that tab. `ingest` fetches
// that path on the local API's fake web in Add a recipe, made unique to the project. `click` presses
// the button with that name last (or each of a list, in order), such as Edit, without saving anything, and `shows` is text that
// shows once it has. `stubConfirm` answers a review confirm as if it made the recipe Ready, writing
// nothing, since every project shares the seeded recipe. `stubMatch` matches the seeded recipe's
// unchecked garlic line, which has no match, to garlic in the recipe the page loads. `stubWeek` answers every week with a
// fixed plan (WEEK_PLAN, or the one given) and stops the clock on a Wednesday, since every project
// shares the weeks too. `staples` marks those Canonical Ingredients Pantry Staples in the
// Collection the page loads, writing nothing, and `expand` opens the disclosure with that summary
// before any clicks. `after`
// moves the page's clock on that far once everything else is done, such as to a Timer's alarm.
// `offline` takes the page offline after the clicks, if any, and `fill` types into a field of the
// open sheet after them, before `shows`. `choose` then picks the open sheet's choice with that name
// and scrolls it to the middle of the sheet, and `scrollTo` scrolls the sheet's field with that
// label there. `fridge` fills this device's Fridge with those Canonical
// Ingredients before the page opens, and `queued` its Queued Changes, as the requests kept, whose
// replay fails as offline does, or gets the API's 403 that asks to sign in with `signIn`, writing
// nothing. `sync` answers `/api/sync` as the API does while it migrates ("updating"), or, once the
// page has loaded, fails it while the browser stays online ("down", as the kill switch does).
type Shot = {
  name: string;
  path: string;
  ready: string;
  loaded?: string;
  editor?: boolean;
  menu?: boolean;
  ingest?: string;
  tab?: string;
  click?: string | RegExp | (string | RegExp)[];
  shows?: string;
  stubConfirm?: boolean;
  stubMatch?: boolean;
  stubWeek?: boolean | typeof WEEK_PLAN;
  staples?: string[];
  expand?: string;
  after?: string;
  offline?: boolean;
  fill?: { field: string; text: string };
  choose?: string;
  scrollTo?: string;
  fridge?: string[];
  queued?: ({ monday: string } & ({ tick: unknown } | { extraId: string; extra: unknown }))[];
  signIn?: boolean;
  sync?: "updating" | "down";
};
const REVIEW_RECIPE = "/recipes/01K7SEED000000000000000007/garlic-butter-green-beans";
const planned = (entry: string, recipe_id: string, recipe_title: string, factor = 1) => ({
  entry_id: `01K7SHOT0000000000000000${entry}`,
  recipe_id,
  recipe_title,
  amount: { kind: "scale", factor },
});
const NOODLES = "Sesame Noodles with Crispy Tofu";
const WEEK_PLAN = {
  schema_version: 1,
  week_start: "2026-11-02",
  grocery_ticks: [] as string[],
  grocery_extras: {} as Record<
    string,
    { text: string; canonical_id: string | null; store_category_id: string }
  >,
  version: 3,
  days: [
    [planned("E1", "01K7SEED000000000000000002", NOODLES)],
    [],
    [
      planned("E2", "01K7SEED000000000000000002", NOODLES, 1.5),
      planned("E3", "01K7SEED000000000000000007", "Garlic Butter Green Beans", 0.5),
    ],
    [],
    [planned("E4", "01K7SEED000000000000000002", NOODLES, 2)],
    [planned("E5", "01K7GONE000000000000000000", "A Recipe No Longer in the Collection")],
    [
      {
        entry_id: "01K7SHOT0000000000000000E6",
        recipe_id: "01K7SEED000000000000000006",
        recipe_title: "Smoky Taco Seasoning",
        amount: { kind: "batch", quantity: 6, unit: "tbsp" },
      },
    ],
  ],
};
// Recipes Ready and not, an Other line at 2×, a tick, a tick made before the onions grew, an
// Extra on the lemons and one of its own.
const CHICKEN = "01K7SEED000000000000000001";
const LEMON = "01K7SEED0000000000000000C9";
const SALT = "01K7SEED0000000000000000CB";
const GROCERY_WEEK = {
  ...WEEK_PLAN,
  grocery_ticks: [`c:${LEMON}|count:4`, "c:01K7SEED0000000000000000C8|count:3"],
  grocery_extras: {
    x1: { text: "2 bags of lemons", canonical_id: LEMON, store_category_id: "produce" },
    x2: { text: "paper towels", canonical_id: null, store_category_id: "household" },
  },
  days: [
    [planned("G1", CHICKEN, "Lemon Herb Roast Chicken", 2)],
    [planned("G2", "01K7SEED000000000000000004", "Tomato Lentil Soup")],
    [planned("G3", "01K7SEED000000000000000003", "Overnight Oats")],
    [planned("G4", "01K7SEED000000000000000007", "Garlic Butter Green Beans")],
    [],
    [],
    [],
  ],
};
// Ticks waiting to sync, on synthetic Grocery Items no list shows.
const waitingTicks = (count: number) =>
  Array.from({ length: count }, (_, i) => ({
    monday: "2026-11-02",
    tick: { op: "tick", tick: `c:01K7SHOT0000000000000000T${i.toString(36)}|` },
  }));
const pages: Shot[] = [
  {
    name: "recipes",
    path: "/recipes",
    ready: "Collection",
    loaded: "Sesame Noodles with Crispy Tofu",
  },
  {
    name: "recipes-filters",
    path: "/recipes",
    ready: "Collection",
    loaded: "Sesame Noodles with Crispy Tofu",
    click: "Filters",
  },
  // A visitor's Demo, which the stopped clock keeps the same week.
  { name: "week", path: "/week", ready: "Week Plan", loaded: "Mon 2", stubWeek: true },
  {
    name: "grocery-list-demo",
    path: "/week/2026-11-02/grocery",
    ready: "Grocery List",
    loaded: "Produce",
    stubWeek: true,
  },
  {
    name: "week-editor",
    path: "/week",
    ready: "Week Plan",
    loaded: "Garlic Butter Green Beans",
    editor: true,
    stubWeek: true,
  },
  {
    name: "grocery-list",
    path: "/week/2026-11-02/grocery",
    ready: "Grocery List",
    loaded: "Produce",
    editor: true,
    stubWeek: GROCERY_WEEK,
  },
  // Berries ticked, the lemons unticked and an Extra added, while offline.
  {
    name: "grocery-list-offline-changes",
    path: "/week/2026-11-02/grocery",
    ready: "Grocery List",
    loaded: "Produce",
    editor: true,
    stubWeek: GROCERY_WEEK,
    queued: [
      { monday: "2026-11-02", tick: { op: "tick", tick: "c:01K7SEED0000000000000000CS|" } },
      { monday: "2026-11-02", tick: { op: "untick", tick: `c:${LEMON}|count:4` } },
      {
        monday: "2026-11-02",
        extraId: "x3",
        extra: { text: "dish soap", canonical_id: null, store_category_id: "household" },
      },
    ],
    offline: true,
    shows: "Offline — ticks will sync later. 3 changes waiting to sync.",
  },
  {
    name: "grocery-list-staples",
    path: "/week/2026-11-02/grocery",
    ready: "Grocery List",
    loaded: "Produce",
    editor: true,
    stubWeek: GROCERY_WEEK,
    staples: [SALT],
    expand: "Pantry staples (1)",
  },
  {
    name: "grocery-list-actions",
    path: "/week/2026-11-02/grocery",
    ready: "Grocery List",
    loaded: "Produce",
    editor: true,
    stubWeek: GROCERY_WEEK,
    click: "Actions for lemon",
    shows: "Remove added",
  },
  {
    name: "week-empty-editor",
    path: "/week",
    ready: "Week Plan",
    loaded: "This week",
    editor: true,
    click: "Next week",
    shows: "Next week",
  },
  {
    name: "week-picker",
    path: "/week",
    ready: "Week Plan",
    loaded: "Garlic Butter Green Beans",
    editor: true,
    stubWeek: true,
    click: /^\+ Add to Thu/,
    shows: "Overnight Oats",
  },
  {
    name: "week-scale",
    path: "/week",
    ready: "Week Plan",
    loaded: "Garlic Butter Green Beans",
    editor: true,
    stubWeek: true,
    click: /^Scale Garlic Butter Green Beans/,
    shows: "½×",
  },
  // A Ratio Recipe picked for a day, asking for its Batch Size.
  {
    name: "week-batch-ask",
    path: "/week",
    ready: "Week Plan",
    loaded: "Garlic Butter Green Beans",
    editor: true,
    stubWeek: true,
    click: [/^\+ Add to Thu/, "Smoky Taco Seasoning"],
    shows: "Batch Size",
  },
  {
    name: "week-batch-size",
    path: "/week",
    ready: "Week Plan",
    loaded: "Garlic Butter Green Beans",
    editor: true,
    stubWeek: true,
    click: /^Batch Size of Smoky Taco Seasoning/,
    shows: "Save",
  },
  {
    name: "recipes-editor",
    path: "/recipes",
    ready: "Collection",
    loaded: "✓ Mon, Wed, Fri",
    editor: true,
    stubWeek: true,
  },
  {
    name: "recipes-day-sheet",
    path: "/recipes",
    ready: "Collection",
    loaded: "✓ Mon, Wed, Fri",
    editor: true,
    stubWeek: true,
    click: new RegExp(`^✓ Mon, Wed, Fri: ${NOODLES}`),
    shows: "✓ Remove",
  },
  {
    name: "recipe-editor",
    path: "/recipes/01K7SEED000000000000000002/sesame-noodles-with-crispy-tofu",
    ready: NOODLES,
    loaded: "For the sauce",
    editor: true,
  },
  { name: "fridge", path: "/fridge", ready: "Fridge" },
  {
    name: "fridge-filled",
    path: "/fridge",
    ready: "Fridge",
    loaded: "Have plain yogurt for milk",
    // Garlic, rolled oats, plain yogurt, maple syrup, whole chicken and onion from the seed.
    fridge: ["C7", "CN", "CQ", "CR", "CA", "C8"].map((n) => `01K7SEED0000000000000000${n}`),
  },
  { name: "sites", path: "/sites", ready: "Favorite Sites", loaded: "Example Kitchen" },
  {
    name: "sites-editor",
    path: "/sites",
    ready: "Favorite Sites",
    loaded: "Example Kitchen",
    editor: true,
  },
  {
    name: "sites-edit",
    path: "/sites",
    ready: "Favorite Sites",
    loaded: "Example Kitchen",
    editor: true,
    click: "Edit",
    shows: "Add a site",
  },
  {
    name: "grocery-list-updating",
    path: "/week/2026-11-02/grocery",
    ready: "Grocery List",
    loaded: "Produce",
    editor: true,
    stubWeek: GROCERY_WEEK,
    sync: "updating",
    shows: "Updating — editing is back in a few minutes.",
  },
  {
    name: "kitchen-settings-paused",
    path: "/kitchen-settings",
    ready: "Kitchen settings",
    loaded: "Household",
    editor: true,
    sync: "down",
    shows: "Editing is paused.",
  },
  { name: "sign-in", path: "/sign-in", ready: "Editor sign-in" },
  { name: "account-menu", path: "/week", ready: "Week Plan", menu: true },
  {
    name: "sync-banner-offline",
    path: "/recipes",
    ready: "Collection",
    loaded: NOODLES,
    editor: true,
    queued: waitingTicks(12),
    offline: true,
    shows: "Offline — ticks will sync later. 12 changes waiting to sync.",
  },
  // The menu under a banner that wraps on a phone.
  {
    name: "account-menu-sync-banner",
    path: "/recipes",
    ready: "Collection",
    loaded: NOODLES,
    editor: true,
    menu: true,
    queued: waitingTicks(12),
    offline: true,
    shows: "Offline — ticks will sync later. 12 changes waiting to sync.",
  },
  // An editor whose session ended, once the API refused the replay.
  {
    name: "sync-banner-sign-in",
    path: "/recipes",
    ready: "Collection",
    loaded: NOODLES,
    queued: waitingTicks(3),
    signIn: true,
    shows: "Sign in to sync them.",
  },
  { name: "account-menu-editor", path: "/week", ready: "Week Plan", menu: true, editor: true },
  {
    name: "kitchen-settings",
    path: "/kitchen-settings",
    ready: "Kitchen settings",
    loaded: "Household",
  },
  {
    name: "kitchen-settings-editor",
    path: "/kitchen-settings",
    ready: "Kitchen settings",
    loaded: "Household",
    editor: true,
  },
  {
    name: "kitchen-settings-edit",
    path: "/kitchen-settings",
    ready: "Kitchen settings",
    loaded: "Household",
    editor: true,
    click: "Edit",
    shows: "Add a category",
  },
  { name: "add-recipe", path: "/add", ready: "Add a recipe" },
  { name: "add-recipe-editor", path: "/add", ready: "Add a recipe", editor: true },
  {
    name: "add-recipe-review",
    path: "/add",
    ready: "Add a recipe",
    editor: true,
    ingest: "screenshot-lemon-rice",
    loaded: "3 photos",
  },
  {
    name: "add-recipe-queued",
    path: "/add",
    ready: "Add a recipe",
    editor: true,
    ingest: "blocked/screenshot-soup",
    loaded:
      "The recipe couldn’t be fetched, so it’s waiting for the fallback. It’s in the list below, where you can paste its page now.",
  },
  {
    name: "add-recipe-needs-page",
    path: "/add",
    ready: "Add a recipe",
    editor: true,
    ingest: "robots-denied/screenshot-listed-stew",
    loaded:
      "This site doesn’t allow automated fetching, so the recipe needs its page pasted in. It’s in the list below.",
  },
  {
    name: "add-recipe-paste",
    path: "/add",
    ready: "Add a recipe",
    editor: true,
    ingest: "robots-denied/screenshot-stew",
    loaded:
      "This site doesn’t allow automated fetching, so the recipe needs its page pasted in. It’s in the list below.",
    click: /^Paste its page/,
    shows: "The page’s source (HTML)",
  },
  {
    name: "recipe",
    path: "/recipes/01K7SEED000000000000000002/sesame-noodles-with-crispy-tofu",
    ready: "Sesame Noodles with Crispy Tofu",
    loaded: "For the sauce",
  },
  {
    name: "recipe-adjust",
    path: "/recipes/01K7SEED000000000000000002/sesame-noodles-with-crispy-tofu",
    ready: "Sesame Noodles with Crispy Tofu",
    loaded: "For the sauce",
    click: [/^Adjust/, "2×", "Metric"],
    shows: "As written",
  },
  {
    name: "recipe-batch-size",
    path: "/recipes/01K7SEED000000000000000006/smoky-taco-seasoning",
    ready: "Smoky Taco Seasoning",
    loaded: "3 parts",
    click: /^Adjust/,
    fill: { field: "Amount", text: "9 1/2" },
    shows: "1½ tsp",
  },
  {
    name: "recipe-adjust-why",
    path: "/recipes/01K7SEED000000000000000002/sesame-noodles-with-crispy-tofu",
    ready: "Sesame Noodles with Crispy Tofu",
    loaded: "For the sauce",
    click: "2 tbsp soy sauce, why it stays in this unit",
    shows: "No weight known for this ingredient yet",
  },
  {
    name: "recipe-oats",
    path: "/recipes/01K7SEED000000000000000003/overnight-oats",
    ready: "Overnight Oats",
    loaded: "rolled oats",
  },
  {
    name: "recipe-oats-swapped",
    path: "/recipes/01K7SEED000000000000000003/overnight-oats",
    ready: "Overnight Oats",
    loaded: "rolled oats",
    click: "Swap milk for yogurt",
    shows: "⇄ Swap back",
  },
  {
    name: "recipe-oats-about",
    path: "/recipes/01K7SEED000000000000000003/overnight-oats",
    ready: "Overnight Oats",
    loaded: "rolled oats",
    tab: "About",
    shows: "Nutrition per serving",
  },
  {
    name: "recipe-steps",
    path: "/recipes/01K7SEED000000000000000002/sesame-noodles-with-crispy-tofu",
    ready: "Sesame Noodles with Crispy Tofu",
    loaded: "For the sauce",
    tab: "Steps",
  },
  {
    name: "recipe-steps-temperature",
    path: REVIEW_RECIPE,
    ready: "Garlic Butter Green Beans",
    loaded: "side",
    tab: "Steps",
  },
  {
    name: "recipe-steps-temperature-metric",
    path: REVIEW_RECIPE,
    ready: "Garlic Butter Green Beans",
    loaded: "side",
    tab: "Steps",
    click: [/^Adjust/, "Metric", "Done"],
  },
  {
    name: "recipe-steps-timer",
    path: "/recipes/01K7SEED000000000000000002/sesame-noodles-with-crispy-tofu",
    ready: "Sesame Noodles with Crispy Tofu",
    loaded: "For the sauce",
    tab: "Steps",
    click: "Start a timer for 8-10 minutes",
    shows: "Step 3 · 8-10 minutes",
  },
  {
    name: "recipe-cooking",
    path: "/recipes/01K7SEED000000000000000002/sesame-noodles-with-crispy-tofu",
    ready: "Sesame Noodles with Crispy Tofu",
    loaded: "For the sauce",
    click: "Cook",
    shows: "Step 1 of 5",
  },
  {
    name: "recipe-cooking-timer",
    path: "/recipes/01K7SEED000000000000000002/sesame-noodles-with-crispy-tofu",
    ready: "Sesame Noodles with Crispy Tofu",
    loaded: "For the sauce",
    click: ["Cook", "Next", "Next", "Start a timer for 8-10 minutes"],
    shows: "Step 3 · 8-10 minutes",
  },
  {
    name: "recipe-steps-timer-editor",
    path: "/recipes/01K7SEED000000000000000001/lemon-herb-roast-chicken",
    ready: "Lemon Herb Roast Chicken",
    loaded: "Lemon Herb Roast Chicken",
    editor: true,
    tab: "Steps",
    click: "Start a timer for 70-80 minutes",
    shows: "Step 4 · 70-80 minutes",
  },
  {
    name: "recipe-steps-timer-alarm",
    path: "/recipes/01K7SEED000000000000000002/sesame-noodles-with-crispy-tofu",
    ready: "Sesame Noodles with Crispy Tofu",
    loaded: "For the sauce",
    tab: "Steps",
    click: "Start a timer for 8-10 minutes",
    shows: "Step 3 · 8-10 minutes",
    after: "10:00",
  },
  {
    name: "recipe-edit",
    path: "/recipes/01K7SEED000000000000000002/sesame-noodles-with-crispy-tofu",
    ready: "Sesame Noodles with Crispy Tofu",
    loaded: "For the sauce",
    editor: true,
    click: "Edit",
  },
  {
    name: "recipe-edit-our-version-line",
    path: "/recipes/01K7SEED000000000000000002/sesame-noodles-with-crispy-tofu",
    ready: "Sesame Noodles with Crispy Tofu",
    loaded: "For the sauce",
    editor: true,
    click: ["Edit", /^Edit 1 tsp chili oil/],
    shows: "Line",
    scrollTo: "Preparation",
  },
  {
    name: "recipes-needs-review",
    path: "/recipes",
    ready: "Collection",
    loaded: "Sesame Noodles with Crispy Tofu",
    editor: true,
    click: /^Needs Review · \d+$/,
    shows: "Awaiting Review",
  },
  {
    name: "recipe-review",
    path: REVIEW_RECIPE,
    ready: "Garlic Butter Green Beans",
    loaded: "3 to check, incl. 1 flagged",
    editor: true,
  },
  {
    name: "recipe-review-wordings",
    path: REVIEW_RECIPE,
    ready: "Garlic Butter Green Beans",
    loaded: "3 to check, incl. 1 flagged",
    editor: true,
    stubMatch: true,
    shows: "Also confirms 1 wording for later recipes.",
  },
  {
    name: "recipe-review-sheet",
    path: REVIEW_RECIPE,
    ready: "Garlic Butter Green Beans",
    loaded: "3 to check, incl. 1 flagged",
    editor: true,
    click: /^Flagged: butter/,
    shows: "The line says butter, so it is a new Canonical Ingredient, not margarine.",
  },
  {
    name: "recipe-review-edit-line",
    path: REVIEW_RECIPE,
    ready: "Garlic Butter Green Beans",
    loaded: "3 to check, incl. 1 flagged",
    editor: true,
    click: [/^Flagged: butter/, "Edit"],
    shows: "Line",
    scrollTo: "Preparation",
  },
  {
    name: "recipe-review-edit-line-food",
    path: REVIEW_RECIPE,
    ready: "Garlic Butter Green Beans",
    loaded: "3 to check, incl. 1 flagged",
    editor: true,
    click: [/^Flagged: butter/, "Edit"],
    shows: "Butter, salted · SR Legacy",
    choose: "1 cup (227 g)",
  },
  {
    name: "recipe-review-edit-line-renamed",
    path: REVIEW_RECIPE,
    ready: "Garlic Butter Green Beans",
    loaded: "3 to check, incl. 1 flagged",
    editor: true,
    click: [/^Flagged: butter/, "Edit"],
    fill: { field: "Name", text: "salted butter" },
    shows: "The name’s wording changed, so choose its Canonical Ingredient.",
  },
  {
    name: "recipe-review-edit-substitute-food",
    path: REVIEW_RECIPE,
    ready: "Garlic Butter Green Beans",
    loaded: "3 to check, incl. 1 flagged",
    editor: true,
    click: [/unsalted butter ≈ ×1 for butter$/, "Edit"],
    shows: "Butter, without salt · SR Legacy",
    choose: "1 cup (227 g)",
  },
  {
    name: "recipe-review-edit-offline",
    path: REVIEW_RECIPE,
    ready: "Garlic Butter Green Beans",
    loaded: "3 to check, incl. 1 flagged",
    editor: true,
    offline: true,
    click: [/^Flagged: butter/, "Edit"],
    shows: "You’re offline. Review the recipe once you’re back online.",
  },
  {
    name: "recipe-review-edit-difficulty",
    path: "/recipes/01K7SEED000000000000000004/tomato-lentil-soup",
    ready: "Tomato Lentil Soup",
    editor: true,
    tab: "About",
    click: [/Suggested difficulty/, "Edit"],
    shows: "Cleanup",
  },
  {
    name: "recipe-review-step-sheet",
    path: REVIEW_RECIPE,
    ready: "Garlic Butter Green Beans",
    loaded: "3 to check, incl. 1 flagged",
    editor: true,
    tab: "Steps",
    click: /^Unchecked: Melt/,
    shows: "“200 degrees” → 93 °C, read as °F",
  },
  {
    name: "recipe-review-ready-toast",
    path: REVIEW_RECIPE,
    ready: "Garlic Butter Green Beans",
    loaded: "3 to check, incl. 1 flagged",
    editor: true,
    tab: "Steps",
    stubConfirm: true,
    click: "Confirm 1 on this tab",
    shows: "Confirmed. This recipe is now Ready, so it joins the Grocery List and fridge matching.",
  },
];

// In Playwright's WebKit, page.route stops seeing requests once the app registers a service worker.
test.use({ serviceWorkers: "block" });

const outDir = process.env.SCREENSHOT_DIR ?? "screenshots-out";
// Set for the base branch's run, which may predate some of the pages.
const mayBeMissing = !!process.env.SCREENSHOT_MAY_BE_MISSING;

// A stand-in for Google's sign-in script, so the sign-in page looks the same on every run. Like the
// real one, it draws the button in an iframe whose document declares no colour scheme.
const fakeGoogle = `window.google = { accounts: { id: {
  initialize() {},
  renderButton(parent, options) {
    const dark = options.theme === "filled_black";
    const f = document.createElement("iframe");
    f.title = "Sign in with Google";
    f.style.cssText = "width:220px;height:52px;border:0";
    f.srcdoc = '<body style="margin:0;background:transparent"><button style="margin:6px;min-height:40px;padding:0 20px;border:1px solid '
      + (dark ? '#131314;background:#131314;color:#e3e3e3' : '#dadce0;background:#fff;color:#3c4043')
      + ';border-radius:20px;font:500 14px system-ui">Sign in with Google</button></body>';
    parent.replaceChildren(f);
  },
} } };`;

for (const shot of pages) {
  const { name, path: url, ready, loaded, editor, menu, ingest, tab, click, shows } = shot;
  test(name, async ({ page }, testInfo) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.route("https://accounts.google.com/gsi/client", (route) =>
      route.fulfill({ contentType: "text/javascript", body: fakeGoogle }),
    );
    if (shot.stubConfirm) {
      await page.route("**/api/recipes/*/confirm", async (route) => {
        const id = new URL(route.request().url()).pathname.split("/")[3];
        const recipe = await (await page.request.get(`/api/recipes/${id}`)).json();
        await route.fulfill({
          json: { recipe, confirm_batch: "01K7SHOT00000000000000000B", ready: true },
        });
      });
    }
    if (shot.stubMatch) {
      await page.route("**/api/v/recipes/01K7SEED000000000000000007/**", async (route) => {
        const response = await route.fetch();
        const recipe = await response.json();
        recipe.facts.ingredients.i3.match = {
          provenance: "llm",
          confidence: 0.9,
          estimated: false,
          confirmed: false,
          canonical_id: "01K7SEED0000000000000000C7",
          fdc_id: 169230,
          portion_id: 84480,
        };
        await route.fulfill({ response, json: recipe });
      });
    }
    if (shot.stubWeek) {
      await page.clock.setFixedTime(new Date(2026, 10, 4, 12));
      const week = shot.stubWeek === true ? WEEK_PLAN : shot.stubWeek;
      await page.route("**/api/weeks/*", (route) => route.fulfill({ json: week }));
    }
    if (shot.staples) {
      const staples = shot.staples;
      await page.route("**/api/v/collection/*", async (route) => {
        const response = await route.fetch();
        const collection = await response.json();
        const canonical_ingredients = collection.canonical_ingredients.map((c: { id: string }) =>
          staples.includes(c.id) ? { ...c, pantry_staple: true } : c,
        );
        await route.fulfill({ response, json: { ...collection, canonical_ingredients } });
      });
    }
    let syncDown = false;
    if (shot.sync) {
      const kind = shot.sync;
      await page.route("**/api/sync*", async (route) => {
        if (kind === "down") {
          if (syncDown) return route.abort("failed");
          return route.continue();
        }
        const response = await route.fetch();
        await route.fulfill({
          response,
          json: { ...(await response.json()), read_only: "updating" },
        });
      });
    }
    if (shot.after) await page.clock.install();
    if (shot.fridge) {
      await page.addInitScript(
        (ids) => localStorage.setItem("plateful.fridge", ids),
        JSON.stringify(shot.fridge),
      );
    }
    if (shot.queued) {
      const refusal = { status: 403, json: { detail: "Only an editor can do that" } };
      await page.route("**/api/weeks/*/**", (route) =>
        shot.signIn ? route.fulfill(refusal) : route.abort("internetdisconnected"),
      );
      await page.addInitScript(
        (queue) => localStorage.setItem("plateful.queue", queue),
        JSON.stringify({ format: 1, changes: shot.queued }),
      );
    }
    if (editor) {
      const signedIn = await page.request.post("/api/session", {
        data: { credential: "fake:editor@example.com" },
      });
      test.skip(mayBeMissing && !signedIn.ok(), "no sign-in on this branch");
      expect(signedIn.ok(), "fake sign-in").toBe(true);
    }
    await page.goto(url);
    const heading = page.getByRole("heading", { level: 1, name: ready, exact: true });
    if (mayBeMissing) {
      const shown = await heading.waitFor({ timeout: 3000 }).then(
        () => true,
        () => false,
      );
      // Skip only when the app itself rendered. BASE may predate the shell, so the sign is that
      // #root has content and nothing threw, not this branch's navigation.
      expect(errors, "uncaught errors").toEqual([]);
      await expect(page.locator("#root > *").first()).toBeAttached();
      test.skip(!shown, `no "${ready}" heading at ${url}: the page is new`);
    } else {
      await expect(heading).toBeVisible();
    }
    if (ingest) {
      const field = page.getByRole("textbox", { name: "Recipe web address" });
      if (mayBeMissing) {
        const shown = await field.waitFor({ timeout: 3000 }).then(
          () => true,
          () => false,
        );
        test.skip(!shown, "no Add a recipe form on this branch");
      }
      await field.fill(`https://plateful.test/${ingest}-${testInfo.project.name}`);
      await page.getByRole("button", { name: "Fetch" }).click();
    }
    if (loaded) {
      const content = page.getByText(loaded, { exact: true }).first();
      // BASE may show the page without this data yet, so it gets a short wait and no failure.
      if (mayBeMissing) await content.waitFor({ timeout: 3000 }).catch(() => {});
      else await expect(content).toBeVisible();
    }
    if (tab) {
      await page.getByRole("tab", { name: tab }).click();
      await expect(page.getByRole("tab", { name: tab })).toHaveAttribute("aria-selected", "true");
      await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));
    }
    if (menu) {
      const account = page.getByRole("button", { name: "Account" });
      if (mayBeMissing) {
        const shown = await account.waitFor({ timeout: 3000 }).then(
          () => true,
          () => false,
        );
        test.skip(!shown, "no account menu on this branch");
      }
      await account.click();
      await expect(page.getByRole("menu", { name: "Account" })).toBeVisible();
      await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));
      if (editor) await expect(page.getByRole("menuitem", { name: "Sign out" })).toBeVisible();
    }
    if (shot.expand) {
      const summary = page.locator("summary", { hasText: shot.expand });
      if (mayBeMissing) {
        const shown = await summary.waitFor({ timeout: 3000 }).then(
          () => true,
          () => false,
        );
        test.skip(!shown, `no ${shot.expand} on this branch`);
      }
      await summary.click();
      await expect(page.locator("details", { has: summary })).toHaveAttribute("open", "");
    }
    if (click) {
      // Later presses are inside what the first one opened: a sheet, which makes the page behind it
      // inert, or the Edit recipe form.
      for (const [step, name] of [click].flat().entries()) {
        const opened = page
          .getByRole("dialog")
          .or(page.getByRole("form", { name: "Edit recipe", exact: true }));
        const scope = step ? opened : page;
        const button = scope.getByRole("button", { name, exact: true }).first();
        if (mayBeMissing) {
          const shown = await button.waitFor({ timeout: 3000 }).then(
            () => true,
            () => false,
          );
          test.skip(!shown, `no ${name} button on this branch`);
        }
        await button.click();
      }
    }
    if (shot.sync === "down") {
      syncDown = true;
      await page.evaluate(() => window.dispatchEvent(new Event("online")));
    }
    if (shot.offline) await page.context().setOffline(true);
    if (shot.fill) {
      const field = page.getByRole("dialog").getByRole("textbox", { name: shot.fill.field });
      await field.fill(shot.fill.text);
    }
    if (shows) {
      const shown = page.getByText(shows, { exact: true }).first();
      if (mayBeMissing) await shown.waitFor({ timeout: 3000 }).catch(() => {});
      else await expect(shown).toBeVisible();
    }
    if (shot.choose) {
      const sheet = page.getByRole("dialog");
      const radio = sheet.getByRole("radio", { name: shot.choose, exact: true });
      if (mayBeMissing) {
        const shown = await radio.waitFor({ state: "attached", timeout: 3000 }).then(
          () => true,
          () => false,
        );
        test.skip(!shown, `no ${shot.choose} choice on this branch`);
      }
      // A choice's radio is hidden, so its label is what takes the tap.
      const choice = sheet.locator("label", {
        has: page.getByRole("radio", { name: shot.choose, exact: true }),
      });
      await choice.click();
      await expect(radio).toBeChecked();
      await choice.evaluate((label) => label.scrollIntoView({ block: "center" }));
    }
    if (shot.scrollTo) {
      const field = page.getByRole("dialog").getByRole("textbox", { name: shot.scrollTo });
      await field.evaluate((input) => input.scrollIntoView({ block: "center" }));
    }
    if (click) {
      // A press can cancel an animation a reload started, which then never finishes.
      await page.evaluate(() =>
        Promise.all(document.getAnimations().map((a) => a.finished.catch(() => {}))),
      );
    }
    if (shot.after) {
      await page.clock.fastForward(shot.after);
      await expect(page.getByText("Time’s up", { exact: true })).toBeVisible();
    }
    // Photos load after the data that names them. A full-page shot shows those below the fold too,
    // which WebKit otherwise leaves unloaded.
    await page.evaluate(() => {
      for (const image of document.images) image.loading = "eager";
    });
    await page.waitForFunction(() => Array.from(document.images).every((image) => image.complete));
    expect(errors, "uncaught errors").toEqual([]);
    await page.screenshot({
      path: path.join(outDir, testInfo.project.name, `${name}.png`),
      fullPage: true,
    });
  });
}
