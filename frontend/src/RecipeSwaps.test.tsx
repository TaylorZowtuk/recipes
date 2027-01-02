// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, Route, Routes, useNavigate } from "react-router";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { Card, Recipe } from "./api/client";
import { nutrients, parse, riceFlour, servings, substitutions } from "./nutrition.fixtures";
import { RecipeScreen } from "./RecipeScreen";
import { conversion, stamp } from "./review.fixtures";

// Per-serving nutrition and swaps on the recipe page, tapped through in a DOM. The recipe serves 2:
// 200 g flour with a Confirmed substitute (¾ as much rice flour), 2 eggs, salt and unweighed milk.
const shown: { recipe?: Recipe; editor: boolean } = { editor: false };
vi.mock("./collection", () => ({
  useCollection: () => ({
    state: "ready",
    value: {
      cards: [card, other],
      canonical_ingredients: [],
      kitchen_settings: { store_categories: [] },
    },
  }),
  useRecipe: () => ({ state: "ready", value: shown.recipe }),
  useSync: () => undefined,
}));
vi.mock("./session", () => ({
  useIsEditor: () => shown.editor,
  EditorOnly: ({ children }: { children: unknown }) => (shown.editor ? children : null),
}));
vi.mock("./online", () => ({ useOnline: () => true }));
vi.mock("./AccountMenu", () => ({ AccountMenu: () => null }));
vi.mock("./weeks", () => ({}));
vi.mock("./timerSound", () => ({ unlockSound: () => {}, ring: () => {} }));

const card: Card = {
  id: "01K7TEST000000000000000001",
  title: "Synthetic Test Beans",
  site_name: "example.com",
  stated_seconds: 2700,
  status: "ready",
  preview: null,
  difficulty: null,
  difficulty_suggested: false,
  tags: [],
  needs_review: { open_issues: 0, unconfirmed: 0, flagged: 0 },
  recipe_version: 1,
  host: null,
  fridge: null,
  our_version_status: null,
  schema_version: 1,
};
const other: Card = { ...card, id: "01K7TEST000000000000000002", title: "Synthetic Other Beans" };

const source = {
  kind: "website",
  url: "https://example.com/beans",
  site_name: "example.com",
  captured_at: "2026-11-01T00:00:00Z",
} as const;
const serving = (count: number | null, status: Recipe["status"] = "ready") =>
  servings(count, { status, source });

let go: (path: string) => void = () => {};
function Navigator() {
  const navigate = useNavigate();
  go = (path) => {
    navigate(path);
  };
  return null;
}

let root: Root | undefined;
let host: HTMLDivElement;

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.open = false;
    this.dispatchEvent(new Event("close"));
  };
});

afterEach(() => {
  act(() => root?.unmount());
  host.remove();
  shown.editor = false;
});

const page = () => (
  <MemoryRouter initialEntries={[`/recipes/${card.id}/synthetic-test-beans`]}>
    <Navigator />
    <Routes>
      <Route path="/recipes/:id/:slug?" element={<RecipeScreen />} />
    </Routes>
  </MemoryRouter>
);

function open(recipe: Recipe = serving(2)) {
  shown.recipe = recipe;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root?.render(page()));
}

// The page with a newer recipe, as when a sync brings one.
function load(recipe: Recipe) {
  shown.recipe = recipe;
  act(() => root?.render(page()));
}

// Our Version holds its own substitute for the flour (as much oat flour) and makes the eggs 4.
function withOurVersion(): Recipe {
  const recipe = serving(2);
  const oatFlour = {
    ...riceFlour,
    wording: "oat flour",
    ratio: 1,
    fdc_id: 4,
    fdc: { ...riceFlour.fdc, per_100g: nutrients(300, 10, 5, 60, 0) },
  };
  const eggs = recipe.facts.ingredients.b!;
  recipe.our_version = {
    ingredients: {
      edit: { b: { text: "4 large eggs (optional)", component: null } },
      remove: [],
      add: [],
    },
    steps: { edit: {}, remove: [], add: [] },
    facts: {
      ingredients: {
        a: { ...recipe.facts.ingredients.a!, substitutions: { ...stamp(true), items: [oatFlour] } },
        b: { ...eggs, parse: parse("eggs", 4, "large", { optional: true }) },
      },
      steps: {},
      difficulty: null,
    },
    note: "More eggs.",
    edited_at: "2026-11-02T00:00:00Z",
  } as Recipe["our_version"];
  return recipe;
}

const buttons = (scope: ParentNode = host) => [...scope.querySelectorAll("button")];
const named = (b: Element) => b.getAttribute("aria-label") ?? b.textContent ?? "";
const button = (name: string) => {
  const found = buttons().find((b) => named(b) === name);
  if (!found) throw new Error(`No button ${name}`);
  return found;
};
const tap = (name: string) => act(() => button(name).click());
const heroTime = () => host.querySelector(".hero-time")?.textContent;
const firstLine = () => host.querySelector(".ingredients li");
const lineName = () => firstLine()?.querySelector(".ingredient-name")?.textContent;
const lineAmount = () => firstLine()?.querySelector(".ingredient-amount")?.textContent;
const step = () => host.querySelector(".steps li .step-body")?.textContent;
const nutrition = () =>
  [...host.querySelectorAll(".nutrition div")].map(
    (row) => `${row.querySelector("dt")?.textContent} ${row.querySelector("dd")?.textContent}`,
  );

describe("nutrition per serving", () => {
  it("shows the kcal on the hero's time line", () => {
    open();
    expect(heroTime()).toBe("45 min · ≈ 175 kcal per serving, 1 ingredient not counted");
  });

  it("shows the kcal alone without a time, and none without servings or while Pending", () => {
    card.stated_seconds = null;
    try {
      open();
      expect(heroTime()).toBe("≈ 175 kcal per serving, 1 ingredient not counted");
    } finally {
      card.stated_seconds = 2700;
    }
    act(() => root?.unmount());
    host.remove();
    open(serving(null));
    expect(heroTime()).toBe("45 min");
    expect(host.querySelector(".nutrition")).toBeNull();
    act(() => root?.unmount());
    host.remove();
    open(serving(2, "pending"));
    expect(heroTime()).toBe("45 min");
  });

  it("shows no kcal and no nutrition in About when no line is counted", () => {
    const recipe = serving(2);
    for (const id of ["a", "b"]) {
      const line = recipe.facts.ingredients[id]!;
      line.conversion = { ...line.conversion!, confirmed: false };
    }
    open(recipe);
    expect(heroTime()).toBe("45 min");
    expect(host.querySelector(".nutrition")).toBeNull();
  });

  it("warns on the time line how many lines with an amount, or none known, aren't counted", () => {
    const recipe = serving(2);
    const lines = recipe.facts.ingredients;
    lines.d!.conversion = { ...lines.d!.conversion!, confirmed: true };
    open(recipe);
    // Only the salt, which has no amount, is left out.
    expect(heroTime()).toMatch(/^45 min · ≈ \d+ kcal per serving$/);
    expect(host.querySelector(".nutrition-not-counted")?.textContent).toBe("Not counted: salt");
    act(() => root?.unmount());
    host.remove();
    const more = serving(2);
    more.facts.ingredients.c!.parse = null;
    open(more);
    expect(heroTime()).toBe("45 min · ≈ 175 kcal per serving, 2 ingredients not counted");
  });

  it("warns of nothing when the kcal is unknown", () => {
    const recipe = serving(2);
    const a = recipe.facts.ingredients.a!;
    a.conversion = { ...a.conversion!, per_100g: { ...a.conversion!.per_100g, kcal: null } };
    open(recipe);
    expect(heroTime()).toBe("45 min");
    expect(nutrition()[0]).toBe("Protein ≈ 16 g");
  });

  it("doesn't change with the scale, though the amounts do", () => {
    open();
    const about = nutrition();
    tap("Adjust");
    tap("2×");
    expect(lineAmount()).toBe("400 g");
    expect(heroTime()).toBe("45 min · ≈ 175 kcal per serving, 1 ingredient not counted");
    expect(nutrition()).toEqual(about);
  });

  it("lists each nutrient as an estimate in About, with the lines not counted", () => {
    open();
    expect(nutrition()).toEqual([
      "Calories ≈ 175 kcal",
      "Protein ≈ 16 g",
      "Fat ≈ 10 g",
      "Carbs ≈ 21 g",
      "Sodium ≈ 120 mg",
    ]);
    expect(host.querySelector(".nutrition-not-counted")?.textContent).toBe(
      "Not counted: salt, milk",
    );
  });
});

describe("swaps", () => {
  it("offers a swap for each Confirmed substitute only", () => {
    open();
    expect(button("Swap flour for rice flour").textContent).toBe("⇄ Swap");
    expect(buttons().filter((b) => named(b).startsWith("Swap"))).toHaveLength(1);
    act(() => root?.unmount());
    host.remove();
    shown.editor = true;
    const recipe = serving(2);
    recipe.facts.ingredients.a!.substitutions = substitutions(false);
    open(recipe);
    expect(buttons().filter((b) => named(b).startsWith("Swap"))).toEqual([]);
  });

  it("offers an editor no new swap on a line still to review, and one on a line that isn’t", () => {
    shown.editor = true;
    const recipe = serving(2);
    // The milk's conversion is unchecked, so the line is a Review Item.
    recipe.facts.ingredients.d!.substitutions = recipe.facts.ingredients.a!.substitutions;
    open(recipe);
    const swaps = buttons()
      .map(named)
      .filter((name) => name.startsWith("Swap"));
    expect(swaps).toEqual(["Swap flour for rice flour"]);
  });

  it("keeps a swap, and its swap back, on a line that becomes one still to review", () => {
    shown.editor = true;
    open();
    tap("Swap flour for rice flour");
    const newer = serving(2);
    newer.facts.ingredients.a!.parse!.confirmed = false;
    load(newer);
    expect(lineName()).toBe("rice flour");
    expect(lineAmount()).toBe("150 g");
    expect(step()).toMatch(/Whisk in 150 g rice flour\.$/);
    expect(heroTime()).toBe("45 min · ≈ 225 kcal per serving, 1 ingredient not counted");
    tap("Swap back to flour");
    expect(lineName()).toBe("flour");
    expect(step()).toMatch(/Whisk in 200 g flour\.$/);
    expect(heroTime()).toBe("45 min · ≈ 175 kcal per serving, 1 ingredient not counted");
    expect(buttons().filter((b) => named(b).startsWith("Swap"))).toEqual([]);
  });

  it("swaps the line, its step text and the nutrition, and swaps back", () => {
    open();
    tap("Swap flour for rice flour");
    expect(lineName()).toBe("rice flour");
    expect(lineAmount()).toBe("150 g");
    expect(step()).toBe("Whisk in 150 g rice flour.");
    expect(heroTime()).toBe("45 min · ≈ 225 kcal per serving, 1 ingredient not counted");
    expect(nutrition()[0]).toBe("Calories ≈ 225 kcal");
    tap("Swap back to flour");
    expect(lineName()).toBe("flour");
    expect(lineAmount()).toBe("200 g");
    expect(step()).toBe("Whisk in 200 g flour.");
    expect(heroTime()).toBe("45 min · ≈ 175 kcal per serving, 1 ingredient not counted");
  });

  it("shows a swapped-in substitute's note after the line it replaces, when it has one", () => {
    const recipe = serving(2);
    const items = [{ ...riceFlour, note: "sift it first" }];
    recipe.facts.ingredients.a!.substitutions = { ...substitutions(true), items };
    const under = () => firstLine()?.querySelector(".ingredient-substitute")?.textContent;
    open(recipe);
    expect(under()).toBe("or rice flour (×¾) · sift it first ⇄ Swap");
    tap("Swap flour for rice flour");
    expect(under()).toBe("in place of flour · sift it first ⇄ Swap back");
    load(serving(2));
    expect(under()).toBe("in place of flour ⇄ Swap back");
  });

  it("clears the swaps when Adjust switches the version, and the nutrition follows the version", () => {
    const recipe = withOurVersion();
    // Our Version measures the salt, with no weight for it, so it warns too.
    const ours = recipe.our_version!;
    ours.ingredients.edit.c = { text: "1 tsp salt", component: null };
    ours.facts.ingredients.c = { ...recipe.facts.ingredients.c!, parse: parse("salt", 1, "tsp") };
    open(recipe);
    // 200 g flour and 4 × 50 g eggs, serving 2.
    expect(heroTime()).toBe("45 min · ≈ 250 kcal per serving, 2 ingredients not counted");
    tap("Swap flour for oat flour");
    expect(lineName()).toBe("oat flour");
    expect(heroTime()).toBe("45 min · ≈ 450 kcal per serving, 2 ingredients not counted");
    tap("Adjust");
    tap("Original");
    expect(lineName()).toBe("flour");
    expect(step()).toBe("Whisk in 200 g flour.");
    expect(heroTime()).toBe("45 min · ≈ 175 kcal per serving, 1 ingredient not counted");
    expect(nutrition()[0]).toBe("Calories ≈ 175 kcal");
    expect(button("Swap flour for rice flour").textContent).toBe("⇄ Swap");
    tap("Our Version");
    expect(lineName()).toBe("flour");
    expect(heroTime()).toBe("45 min · ≈ 250 kcal per serving, 2 ingredients not counted");
    expect(nutrition()[0]).toBe("Calories ≈ 250 kcal");
  });

  it("announces a swap and a swap back, with the kcal", () => {
    open();
    const region = host.querySelector(".swap-announcement");
    expect(region?.getAttribute("aria-live")).toBe("polite");
    expect(region?.textContent).toBe("");
    tap("Swap flour for rice flour");
    expect(region?.textContent).toBe(
      "Swapped flour for rice flour. ≈ 225 kcal per serving, 1 ingredient not counted",
    );
    tap("Swap back to flour");
    expect(region?.textContent).toBe(
      "Swapped back to flour. ≈ 175 kcal per serving, 1 ingredient not counted",
    );
  });

  it("warns of a substitute that can't be counted, in the time line and the announcement", () => {
    const recipe = serving(2);
    const fdc = { ...riceFlour.fdc, density_g_per_ml: null, refused: "no weight" };
    const d = recipe.facts.ingredients.d!;
    d.conversion = conversion(true, { density_g_per_ml: 1 });
    d.substitutions = {
      ...substitutions(true),
      items: [{ ...riceFlour, wording: "soy milk", fdc }],
    };
    open(recipe);
    const region = host.querySelector(".swap-announcement");
    const before = heroTime();
    expect(before).toMatch(/kcal per serving$/);
    tap("Swap milk for soy milk");
    expect(heroTime()).toBe("45 min · ≈ 175 kcal per serving, 1 ingredient not counted");
    expect(region?.textContent).toBe(
      "Swapped milk for soy milk. ≈ 175 kcal per serving, 1 ingredient not counted",
    );
    tap("Swap back to milk");
    expect(heroTime()).toBe(before);
    expect(`45 min · ${region?.textContent?.replace("Swapped back to milk. ", "")}`).toBe(before);
  });

  it("keeps the chosen substitute when a newer recipe reorders the substitutes", () => {
    open();
    tap("Swap flour for rice flour");
    load(withFlourSubstitutes(["oat flour", "rice flour"]));
    expect(lineName()).toBe("rice flour");
    expect(button("Swap back to flour").textContent).toBe("⇄ Swap back");
    expect(button("Swap flour for oat flour").textContent).toBe("⇄ Swap");
  });

  it("drops a swap whose substitute a newer recipe no longer has", () => {
    open();
    tap("Swap flour for rice flour");
    load(withFlourSubstitutes(["oat flour"]));
    expect(lineName()).toBe("flour");
    expect(heroTime()).toBe("45 min · ≈ 175 kcal per serving, 1 ingredient not counted");
    expect(button("Swap flour for oat flour").textContent).toBe("⇄ Swap");
  });

  it("doesn't re-announce a swap when the kcal changes for another reason", () => {
    open();
    const region = host.querySelector(".swap-announcement");
    tap("Swap flour for rice flour");
    const said = "Swapped flour for rice flour. ≈ 225 kcal per serving, 1 ingredient not counted";
    expect(region?.textContent).toBe(said);
    // The eggs' numbers change, as when an editor confirms another line.
    const newer = serving(2);
    newer.facts.ingredients.b!.conversion!.per_100g = nutrients(300, 12, 10, 1, 140);
    load(newer);
    expect(heroTime()).not.toBe("45 min · ≈ 225 kcal per serving, 1 ingredient not counted");
    expect(region?.textContent).toBe(said);
  });

  it("swaps a Ratio Recipe's line in parts, with no nutrition", () => {
    const recipe = serving(2);
    recipe.original.amounts = "ratio";
    recipe.original.ratio_basis = "volume";
    recipe.facts.ingredients.a!.parse = parse("flour", 2, "parts");
    open(recipe);
    expect(heroTime()).toBe("45 min");
    expect(host.querySelector(".nutrition")).toBeNull();
    expect(lineAmount()).toBe("2 parts");
    tap("Swap flour for rice flour");
    expect(lineName()).toBe("rice flour");
    expect(lineAmount()).toBe("1½ parts");
    expect(step()).toBe("Whisk in 1½ parts rice flour.");
    expect(heroTime()).toBe("45 min");
    expect(host.querySelector(".nutrition")).toBeNull();
    expect(host.querySelector(".swap-announcement")?.textContent).toBe(
      "Swapped flour for rice flour.",
    );
  });

  it("resets on leaving the recipe", () => {
    open();
    tap("Swap flour for rice flour");
    act(() => go(`/recipes/${other.id}/synthetic-other-beans`));
    act(() => go(`/recipes/${card.id}/synthetic-test-beans`));
    expect(lineName()).toBe("flour");
    expect(heroTime()).toBe("45 min · ≈ 175 kcal per serving, 1 ingredient not counted");
  });
});

// The recipe with the flour's Confirmed substitutes worded as given, in that order.
function withFlourSubstitutes(wordings: string[]): Recipe {
  const recipe = serving(2);
  const items = wordings.map((wording) => ({ ...riceFlour, wording }));
  recipe.facts.ingredients.a!.substitutions = { ...substitutions(true), items };
  return recipe;
}
