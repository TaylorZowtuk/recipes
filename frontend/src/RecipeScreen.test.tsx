// @vitest-environment jsdom
import { act, isValidElement, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter, Route, Routes } from "react-router";
import { describe, expect, it, vi } from "vitest";
import type { Card, Original, ParseFact, Recipe } from "./api/client";
import { Ingredients, RecipeScreen, Steps } from "./RecipeScreen";
import { stepTicks } from "./stepTicks";
import { timers } from "./timers";
import { hasUnsavedInput } from "./unsavedInput";

// The Collection the recipe page reads its card from, with the recipe itself loading until a test
// gives it one, and whether this device's person is an editor.
const shown: {
  cards: Card[];
  recipe?: Recipe;
  editor: boolean;
  offline?: boolean;
  newerLoading?: boolean;
} = {
  cards: [],
  editor: false,
};
vi.mock("./collection", () => ({
  useCollection: () => ({
    state: "ready",
    value: {
      cards: shown.cards,
      canonical_ingredients: [],
      wordings: [],
      kitchen_settings: { store_categories: [] },
    },
  }),
  useRecipe: () =>
    shown.recipe
      ? { state: "ready", value: shown.recipe, newerLoading: shown.newerLoading }
      : { state: "loading" },
  useSync: () => undefined,
}));
vi.mock("./session", () => ({
  useIsEditor: () => shown.editor,
  EditorOnly: ({ children }: { children: unknown }) => (shown.editor ? children : null),
}));
vi.mock("./online", () => ({ useOnline: () => !shown.offline }));
// The account menu reads the browser's session, which a server render has none of.
vi.mock("./AccountMenu", () => ({ AccountMenu: () => null }));
vi.mock("./weeks", () => ({}));
// A tap wakes the audio, which a server render has none of.
vi.mock("./timerSound", () => ({ unlockSound: () => {}, ring: () => {} }));

const original = (...lines: [string, string, string | null][]): Original => ({
  title: "Synthetic Test Noodles",
  description: null,
  author: null,
  extractor: "json-ld",
  ingredients: lines.map(([id, text, component]) => ({ id, text, component })),
  steps: [],
  yield: null,
  stated_times: { prep: null, cook: null, total: null },
  amounts: "absolute",
  ratio_basis: null,
  default_batch: null,
});

const parse = (
  fact: Partial<ParseFact>,
): { parse: ParseFact; match: null; conversion: null; substitutions: null } => ({
  match: null,
  conversion: null,
  substitutions: null,
  parse: {
    quantity: null,
    unit: null,
    unit_kind: null,
    name: "ingredient",
    short_name: null,
    preparation: null,
    comment: null,
    optional: false,
    provenance: "parser",
    confidence: 0.9,
    estimated: false,
    confirmed: false,
    confirmed_by: null,
    confirmed_at: null,
    confirm_batch: null,
    ...fact,
  },
});

// Each list item's parts, in order, as [class, text] pairs; a raw line is one text part.
function lines(markup: string): (string | [string, string])[][] {
  const doc = markup.replace(/<span class="ingredient-prep">(.*?)<\/span>/g, "$1");
  return [...doc.matchAll(/<li[^>]*>(.*?)<\/li>/g)].map(([, inner = ""]) => {
    const parts = [...inner.matchAll(/<span class="([^"]+)">(.*?)<\/span>/g)];
    return parts.length
      ? parts.map(([, cls = "", text = ""]): [string, string] => [cls, text])
      : [inner];
  });
}

type Tree = ReactElement<{ children?: unknown; onClick: () => void; className?: string }>;

// The <button> elements of what a component renders, opening the hook-free components inside it,
// since there's no DOM here to tap in.
function buttons(node: unknown): Tree[] {
  if (Array.isArray(node)) return node.flatMap(buttons);
  if (!isValidElement(node)) return [];
  const element = node as Tree;
  if (typeof element.type === "function")
    return buttons((element.type as (props: unknown) => unknown)(element.props));
  return [...(element.type === "button" ? [element] : []), ...buttons(element.props.children)];
}

describe("Ingredients", () => {
  it("puts the name and preparation on the left and the amount on the right", () => {
    const markup = renderToStaticMarkup(
      <Ingredients
        original={original(["i1", "3 cloves garlic, minced", null])}
        facts={{
          ingredients: {
            i1: parse({
              quantity: { low: 3, high: 3 },
              unit: "cloves",
              name: "garlic",
              preparation: "minced",
            }),
          },
          steps: {},
          difficulty: null,
        }}
      />,
    );
    expect(lines(markup)).toEqual([
      [
        ["ingredient-name", "garlic, minced"],
        ["ingredient-amount", "3 cloves"],
      ],
    ]);
    expect(markup).toContain('<span class="ingredient-prep">, minced</span>');
    expect(markup.replace(/<[^>]+>/g, "")).toBe("garlic, minced 3 cloves");
  });

  it("follows the preparation with the line's remark, in the same secondary style", () => {
    const markup = renderToStaticMarkup(
      <Ingredients
        original={original(
          ["i1", "3 cloves garlic, minced, plus more for serving", null],
          ["i2", "1 tsp chili oil, or to taste", null],
        )}
        facts={{
          ingredients: {
            i1: parse({ name: "garlic", preparation: "minced", comment: "plus more for serving" }),
            i2: parse({
              quantity: { low: 1, high: 1 },
              unit: "tsp",
              name: "chili oil",
              comment: "or to taste",
            }),
          },
          steps: {},
          difficulty: null,
        }}
      />,
    );
    expect(lines(markup)).toEqual([
      [["ingredient-name", "garlic, minced, plus more for serving"]],
      [
        ["ingredient-name", "chili oil, or to taste"],
        ["ingredient-amount", "1 tsp"],
      ],
    ]);
    expect(markup).toContain('<span class="ingredient-prep">, or to taste</span>');
  });

  it("formats ranges, fractions and unit-less amounts, and shows no amount without a quantity", () => {
    const markup = renderToStaticMarkup(
      <Ingredients
        original={original(
          ["i1", "1-2 green onions", null],
          ["i2", "1 1/2 tbsp rice vinegar", null],
          ["i3", "2 eggs", null],
          ["i4", "salt, to taste", null],
        )}
        facts={{
          ingredients: {
            i1: parse({ quantity: { low: 1, high: 2 }, name: "green onions" }),
            i2: parse({ quantity: { low: 1.5, high: 1.5 }, unit: "tbsp", name: "rice vinegar" }),
            i3: parse({ quantity: { low: 2, high: 2 }, name: "eggs" }),
            i4: parse({ name: "salt" }),
          },
          steps: {},
          difficulty: null,
        }}
      />,
    );
    expect(lines(markup)).toEqual([
      [
        ["ingredient-name", "green onions"],
        ["ingredient-amount", "1–2"],
      ],
      [
        ["ingredient-name", "rice vinegar"],
        ["ingredient-amount", "1½ tbsp"],
      ],
      [
        ["ingredient-name", "eggs"],
        ["ingredient-amount", "2"],
      ],
      [["ingredient-name", "salt"]],
    ]);
  });

  it("shows a line without a parse fact as its raw text, under its Component heading", () => {
    const markup = renderToStaticMarkup(
      <Ingredients
        original={original(
          ["i1", "3 tbsp tahini", "For the sauce"],
          ["i2", "400 g firm tofu", "For the tofu"],
        )}
        facts={{
          ingredients: { i2: { parse: null, match: null, conversion: null, substitutions: null } },
          steps: {},
          difficulty: null,
        }}
      />,
    );
    expect([...markup.matchAll(/<h2>(.*?)<\/h2>/g)].map(([, h]) => h)).toEqual([
      "For the sauce",
      "For the tofu",
    ]);
    expect(lines(markup)).toEqual([["3 tbsp tahini"], ["400 g firm tofu"]]);
  });

  it("never shows a line's unconfirmed substitutions", () => {
    const markup = renderToStaticMarkup(
      <Ingredients
        original={original(["i1", "2 tbsp butter or margarine", null])}
        facts={{
          ingredients: {
            i1: {
              ...parse({ quantity: { low: 2, high: 2 }, unit: "tbsp", name: "butter" }),
              substitutions: {
                provenance: "llm",
                confidence: 0.7,
                estimated: true,
                confirmed: false,
                confirmed_by: null,
                confirmed_at: null,
                confirm_batch: null,
                items: [
                  {
                    wording: "margarine",
                    canonical_id: "01K7TEST0000000000000000C1",
                    ratio: 1,
                    note: "use the same amount",
                    fdc_id: 1,
                    portion_id: null,
                    fdc: {
                      dataset: "foundation",
                      release: "2025-04",
                      per_100g: {
                        kcal: 700,
                        protein_g: 1,
                        fat_g: 80,
                        carbs_g: 1,
                        sodium_mg: 700,
                      },
                      density_g_per_ml: 0.96,
                      count_unit: null,
                      grams_per_count: null,
                      refused: null,
                    },
                  },
                ],
              },
            },
          },
          steps: {},
          difficulty: null,
        }}
      />,
    );
    expect(markup.replace(/<[^>]+>/g, "")).toBe("butter 2 tbsp");
    expect(markup).not.toMatch(/margarine|same amount|swap/i);
  });

  it("shows every line as raw text when there are no facts at all", () => {
    const markup = renderToStaticMarkup(
      <Ingredients original={original(["i1", "3 tbsp tahini", null])} />,
    );
    expect(markup).toBe(
      '<section class="component"><ul class="ingredients"><li>3 tbsp tahini</li></ul></section>',
    );
  });
});

describe("Steps", () => {
  it("marks a step's amount, reads naturally as text, and keeps a step without segments raw", () => {
    const fact = { provenance: "llm", confidence: 0.8, estimated: false } as const;
    const unconfirmed = {
      confirmed: false,
      confirmed_by: null,
      confirmed_at: null,
      confirm_batch: null,
    };
    const markup = renderToStaticMarkup(
      <Steps
        original={{
          ...original(["i1", "4 cloves garlic", null]),
          steps: [
            { id: "s1", component: null, text: "Add half the garlic." },
            { id: "s2", component: null, text: "Add the rest of the garlic." },
          ],
        }}
        facts={{
          ingredients: {
            i1: parse({ quantity: { low: 4, high: 4 }, unit: "cloves", name: "garlic" }),
          },
          steps: {
            s1: {
              segments: {
                ...fact,
                ...unconfirmed,
                segments: [
                  { t: "text", v: "Add " },
                  { t: "ingredient", ref: "i1", written: "half the garlic", portion: 0.5 },
                  { t: "text", v: "." },
                ],
              },
              uses: { ...fact, ...unconfirmed, uses: [{ ref: "i1", portion: 0.5 }] },
            },
            s2: {
              segments: null,
              uses: { ...fact, ...unconfirmed, uses: [{ ref: "i1", portion: 0.5 }] },
            },
          },
          difficulty: null,
        }}
      />,
    );
    expect(markup).toContain('<span class="step-amount">2 cloves</span> garlic');
    expect(
      [...markup.matchAll(/<li[^>]*>(.*?)<\/li>/g)].map(([, li = ""]) =>
        li.replace(/<[^>]+>/g, ""),
      ),
    ).toEqual(["Add 2 cloves garlic.", "Add the rest of the garlic."]);
  });

  describe("a duration", () => {
    const fact = { provenance: "llm", confidence: 0.8, estimated: false } as const;
    const confirmation = {
      confirmed: false,
      confirmed_by: null,
      confirmed_at: null,
      confirm_batch: null,
    };
    const fry = {
      ...original(),
      steps: [{ id: "s1", component: null, text: "Fry for 8-10 minutes." }],
    };
    const facts = {
      ingredients: {},
      difficulty: null,
      steps: {
        s1: {
          segments: {
            ...fact,
            ...confirmation,
            segments: [
              { t: "text" as const, v: "Fry for " },
              { t: "duration" as const, low_s: 480, high_s: 600, written: "8-10 minutes" },
              { t: "text" as const, v: "." },
            ],
          },
          uses: { ...fact, ...confirmation, uses: [] },
        },
      },
    };
    const item = {
      id: "s1",
      kind: "step" as const,
      tab: "steps" as const,
      factIds: ["s1.segments"],
      mark: "confirmed" as const,
      issues: [],
    };

    it("is a button that starts a timer, in a step with an id to jump to", () => {
      const markup = renderToStaticMarkup(<Steps recipeId="r1" original={fry} facts={facts} />);
      expect(markup).toContain('<li id="step-s1" tabindex="-1" class="step">');
      expect(markup).toContain(
        'Fry for <button type="button" class="step-timer" aria-label="Start a timer for 8-10 minutes">8-10 minutes</button>.',
      );
    });

    describe("in a Review Item", () => {
      const props = {
        recipeId: "r1",
        original: fry,
        facts,
        review: { items: new Map([["s1", item]]), open: vi.fn(), newCanonicals: new Set<string>() },
      };

      it("stays plain text there, with its timer button in a row after the item", () => {
        const markup = renderToStaticMarkup(<Steps {...props} />);
        const reviewItem = markup.match(/<button[^>]*review-item.*?<\/button>/)?.[0] ?? "";
        expect(reviewItem.replace(/<[^>]+>/g, "")).toContain("Fry for 8-10 minutes.");
        expect(reviewItem).not.toContain("step-timer");
        expect(markup.slice(markup.indexOf(reviewItem) + reviewItem.length)).toMatch(
          /^<div class="step-timers">.*aria-label="Start a timer for 8-10 minutes">8-10 minutes<\/button><\/div><\/div><\/li>/,
        );
      });

      it("never nests a button in a button", () => {
        const markup = renderToStaticMarkup(<Steps {...props} />);
        let depth = 0;
        for (const [tag] of markup.matchAll(/<\/?button/g)) {
          depth += tag === "<button" ? 1 : -1;
          expect(depth).toBeLessThanOrEqual(1);
        }
      });

      it("starts the timer on a tap", () => {
        const start = vi.spyOn(timers, "start").mockImplementation(() => {});
        const button = buttons(Steps(props)).find(
          ({ props: { className } }) => className === "step-timer",
        );
        button?.props.onClick();
        expect(start).toHaveBeenCalledWith(
          expect.objectContaining({ recipeId: "r1", stepId: "s1", position: 1, lowS: 480 }),
        );
        start.mockRestore();
      });
    });

    it("stays plain text on a captured recipe, with no recipe id yet", () => {
      const markup = renderToStaticMarkup(<Steps original={fry} facts={facts} />);
      expect(markup).toContain("Fry for 8-10 minutes.");
      expect(markup).not.toContain("<button");
    });
  });

  describe("a Step tick", () => {
    const parts = {
      ...original(),
      steps: [
        { id: "s1", component: "For the sauce", text: "Whisk the sauce." },
        { id: "s2", component: "For the noodles", text: "Boil the noodles." },
        { id: "s3", component: "For the noodles", text: "Toss with the sauce." },
      ],
    };
    const ticks = (markup: string) =>
      [...markup.matchAll(/<button[^>]*class="step-tick"[^>]*>/g)].map(([tag]) => tag);

    it("sits under each step's number, named by the number through every Component", () => {
      const markup = renderToStaticMarkup(<Steps recipeId="r-ticks-1" original={parts} />);
      expect(markup).toContain(
        '<li id="step-s3" tabindex="-1" class="step"><div class="step-mark"><span class="step-number" aria-hidden="true">3</span><button type="button" class="step-tick" aria-pressed="false" aria-label="Step 3 done">',
      );
      expect(ticks(markup).map((tag) => tag.match(/aria-label="([^"]+)"/)?.[1])).toEqual([
        "Step 1 done",
        "Step 2 done",
        "Step 3 done",
      ]);
    });

    it("is pressed on a ticked step, which dims", () => {
      const markup = renderToStaticMarkup(
        <Steps recipeId="r-ticks-2" original={parts} ticks={new Set(["s2", "s9"])} />,
      );
      expect(ticks(markup).map((tag) => tag.includes('aria-pressed="true"'))).toEqual([
        false,
        true,
        false,
      ]);
      expect(markup).toContain('<li id="step-s2" tabindex="-1" class="step step-ticked">');
      expect(markup).toContain('<li id="step-s1" tabindex="-1" class="step">');
    });

    it("toggles the step's tick on a tap", () => {
      const tick = buttons(Steps({ recipeId: "r-ticks-3", original: parts })).find(
        ({ props }) => props.className === "step-tick",
      );
      tick?.props.onClick();
      expect([...stepTicks.ticked("r-ticks-3", ["s1", "s2", "s3"])]).toEqual(["s1"]);
      stepTicks.clear("r-ticks-3");
    });

    it("never sits inside a Review Item's button", () => {
      const markup = renderToStaticMarkup(
        <Steps
          recipeId="r-ticks-4"
          original={parts}
          review={{
            items: new Map([
              [
                "s1",
                {
                  id: "s1",
                  kind: "step" as const,
                  tab: "steps" as const,
                  factIds: ["s1.segments"],
                  mark: "confirmed" as const,
                  issues: [],
                },
              ],
            ]),
            open: vi.fn(),
            newCanonicals: new Set<string>(),
          }}
        />,
      );
      const reviewItem = markup.match(/<button[^>]*review-item.*?<\/button>/)?.[0] ?? "";
      expect(reviewItem).not.toContain("step-tick");
      expect(ticks(markup)).toHaveLength(3);
    });

    it("isn't there on a captured recipe, with no recipe id yet", () => {
      const markup = renderToStaticMarkup(<Steps original={parts} />);
      expect(markup).not.toContain("step-tick");
      expect(markup).toContain('<li id="step-s1" tabindex="-1">');
    });
  });
});

describe("RecipeScreen", () => {
  const card: Card = {
    id: "01K7TEST000000000000000001",
    title: "Synthetic Test Noodles",
    site_name: "example.com",
    stated_seconds: null,
    status: "awaiting_review",
    preview: null,
    difficulty: { prep: 2, cook: 1, cleanup: 1 },
    difficulty_suggested: true,
    tags: [],
    needs_review: { open_issues: 0, unconfirmed: 0, flagged: 0 },
    recipe_version: 1,
    host: null,
    fridge: null,
    our_version_status: null,
    schema_version: 1,
  };
  const render = (c: Card) => {
    shown.cards = [c];
    return renderToStaticMarkup(
      <MemoryRouter initialEntries={[`/recipes/${c.id}/synthetic-test-noodles`]}>
        <Routes>
          <Route path="/recipes/:id/:slug?" element={<RecipeScreen />} />
        </Routes>
      </MemoryRouter>,
    );
  };

  it("labels the hero's Suggested Difficulty as a suggestion", () => {
    const markup = render(card);
    expect(markup).toContain(
      'aria-label="Suggested difficulty: Prep 2 of 3, Cook 1 of 3, Cleanup 1 of 3, total 4 of 9"',
    );
    expect(markup).toContain(">Suggested</span>");
  });

  it("shows an editor's Difficulty in the hero with no suggestion label", () => {
    const markup = render({ ...card, difficulty_suggested: false });
    expect(markup).toContain(
      'aria-label="Difficulty: Prep 2 of 3, Cook 1 of 3, Cleanup 1 of 3, total 4 of 9"',
    );
    expect(markup).not.toContain("uggested");
  });
});

describe("RecipeScreen review", () => {
  const unconfirmed = {
    provenance: "llm",
    confidence: 0.7,
    estimated: true,
    confirmed: false,
    confirmed_by: null,
    confirmed_at: null,
    confirm_batch: null,
  } as const;
  const fdc = {
    dataset: "sr_legacy",
    release: "2018-04",
    per_100g: { kcal: 700, protein_g: 1, fat_g: 80, carbs_g: 0, sodium_mg: 600 },
    density_g_per_ml: 0.96,
    count_unit: null,
    grams_per_count: null,
    refused: null,
  } as const;
  // A Ready recipe whose facts are still unconfirmed: a weight, a substitution and a suggestion.
  const recipe = (status: Recipe["status"]): Recipe =>
    ({
      id: "01K7TEST000000000000000002",
      version: 2,
      status,
      difficulty: null,
      tags: [],
      images: [],
      preview: null,
      issues: [],
      source: {
        kind: "website",
        url: "https://example.com/beans",
        site_name: "example.com",
        captured_at: "2026-11-01T00:00:00Z",
      },
      original: {
        ...original(["i1", "2 tbsp butter or margarine", null]),
        steps: [{ id: "s1", text: "Melt the butter.", component: null }],
      },
      facts: {
        ingredients: {
          i1: {
            ...parse({ quantity: { low: 2, high: 2 }, unit: "tbsp", name: "butter" }),
            conversion: { ...unconfirmed, provenance: "fdc", fdc_id: 1, ...fdc },
            substitutions: {
              ...unconfirmed,
              items: [
                {
                  wording: "margarine",
                  canonical_id: "01K7TEST0000000000000000C1",
                  ratio: 1,
                  note: "use the same amount",
                  fdc_id: 1,
                  portion_id: null,
                  fdc,
                },
              ],
            },
          },
        },
        steps: {},
        difficulty: { ...unconfirmed, prep: 2, cook: 1, cleanup: 1 },
      },
    }) as unknown as Recipe;
  const card: Card = {
    id: "01K7TEST000000000000000002",
    title: "Synthetic Test Beans",
    site_name: "example.com",
    stated_seconds: null,
    status: "ready",
    preview: null,
    difficulty: { prep: 2, cook: 1, cleanup: 1 },
    difficulty_suggested: true,
    tags: [],
    needs_review: { open_issues: 0, unconfirmed: 3, flagged: 0 },
    recipe_version: 2,
    host: null,
    fridge: null,
    our_version_status: null,
    schema_version: 1,
  };
  const render = (
    editor: boolean,
    status: Recipe["status"] = "ready",
    change: (r: Recipe) => Recipe = (r) => r,
  ) => {
    shown.cards = [{ ...card, status }];
    shown.recipe = change(recipe(status));
    shown.editor = editor;
    try {
      return renderToStaticMarkup(
        <MemoryRouter initialEntries={[`/recipes/${card.id}/synthetic-test-beans`]}>
          <Routes>
            <Route path="/recipes/:id/:slug?" element={<RecipeScreen />} />
          </Routes>
        </MemoryRouter>,
      );
    } finally {
      shown.recipe = undefined;
      shown.editor = false;
    }
  };
  // Each tab's accessible name: its aria-label if it has one, else its text.
  const tabs = (markup: string) =>
    [...markup.matchAll(/<button([^>]*role="tab"[^>]*)>(.*?)<\/button>/g)].map(
      ([, attrs = "", t = ""]) =>
        attrs.match(/aria-label="([^"]*)"/)?.[1] ?? t.replace(/<[^>]+>/g, ""),
    );

  it("dims a step this device has ticked", () => {
    shown.cards = [card];
    shown.recipe = recipe("ready");
    stepTicks.tick(card.id, "s1");
    const markup = renderToStaticMarkup(
      <MemoryRouter initialEntries={[`/recipes/${card.id}/synthetic-test-beans#step-s1`]}>
        <Routes>
          <Route path="/recipes/:id/:slug?" element={<RecipeScreen />} />
        </Routes>
      </MemoryRouter>,
    );
    stepTicks.clear(card.id);
    shown.recipe = undefined;
    expect(markup).toContain('<li id="step-s1" tabindex="-1" class="step step-ticked">');
    expect(markup).toContain('aria-pressed="true" aria-label="Step 1 done"');
  });

  it("opens on the Steps tab at a step's address", () => {
    const selected = (path: string) => {
      shown.cards = [card];
      shown.recipe = recipe("ready");
      const markup = renderToStaticMarkup(
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/recipes/:id/:slug?" element={<RecipeScreen />} />
          </Routes>
        </MemoryRouter>,
      );
      shown.recipe = undefined;
      return markup.match(/aria-selected="true"[^>]*>([^<]*)/)?.[1];
    };
    const path = `/recipes/${card.id}/synthetic-test-beans`;
    expect(selected(path)).toBe("Ingredients");
    expect(selected(`${path}#step-s1`)).toBe("Steps");
  });

  it("shows an editor each tab's count of unchecked Review Items", () => {
    const markup = render(true, "awaiting_review");
    expect(tabs(markup)).toEqual(["Ingredients, 2 to check", "Steps", "About, 1 to check"]);
    expect(markup).toContain("review-mark-unchecked");
  });

  it("shows an editor an item that only an open Enrichment Issue makes, with nothing suggested", () => {
    const issue = (n: number, fact_id: string) => ({
      id: `01K7TESTISSUE00000000000${n}`,
      fact_id,
      before: null,
      after: null,
      reason: "Unsure.",
      status: "open" as const,
      confirm_batch: null,
      model: "test",
      settles_on_confirm: false,
      line_id: null,
    });
    const markup = render(true, "awaiting_review", (r) => ({
      ...r,
      issues: [issue(11, "difficulty"), issue(12, "i1.substitutions")],
      facts: {
        ...r.facts,
        difficulty: null,
        ingredients: { i1: { ...r.facts.ingredients.i1, substitutions: null } } as never,
      },
    }));
    const text = markup.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    expect(text).toContain("Suggested Difficulty Flagged: No Difficulty suggested");
    expect(text).toContain("Flagged: No substitutions suggested for butter");
  });

  it("turns an editor's review controls off while offline, saying why", () => {
    shown.offline = true;
    try {
      const markup = render(true, "awaiting_review");
      const confirms = [...markup.matchAll(/<button[^>]*>Confirm \d+ on this tab<\/button>/g)];
      expect(confirms).toHaveLength(2);
      for (const [button] of confirms) expect(button).toContain('disabled=""');
      expect(markup).toContain("You’re offline. Review the recipe once you’re back online.");
    } finally {
      shown.offline = false;
    }
  });

  it("turns an editor's review controls off while a newer version of the recipe loads", () => {
    shown.newerLoading = true;
    try {
      const markup = render(true, "awaiting_review");
      const confirms = [...markup.matchAll(/<button[^>]*>Confirm \d+ on this tab<\/button>/g)];
      expect(confirms).toHaveLength(2);
      for (const [button] of confirms) expect(button).toContain('disabled=""');
    } finally {
      shown.newerLoading = false;
    }
  });

  it("shows a visitor no counts, marks or review controls", () => {
    const markup = render(false, "awaiting_review");
    expect(tabs(markup)).toEqual(["Ingredients", "Steps", "About"]);
    expect(markup).not.toMatch(/review-|to check|Confirm/);
  });

  it("keeps a Ready recipe's unconfirmed facts safe: written units, no substitutions, a suggestion", () => {
    const markup = render(false);
    const ingredients = markup.match(/<ul class="ingredients">(.*?)<\/ul>/)?.[1] ?? "";
    expect(ingredients.replace(/<[^>]+>/g, "")).toBe("butter 2 tbsp");
    expect(markup).not.toMatch(/margarine|same amount|\bg\/ml|≈/);
    expect(markup).toContain(">Suggested</span>");
    expect(markup).toContain('aria-label="Suggested difficulty: Prep 2 of 3');
  });

  // The recipe's own margarine Confirmed, or Our Version holding `items` for its one line.
  const confirmedOriginal = (r: Recipe): Recipe => {
    const i1 = r.facts.ingredients.i1 as NonNullable<Recipe["facts"]["ingredients"]["i1"]>;
    const subs = i1.substitutions as NonNullable<typeof i1.substitutions>;
    const confirmed = { ...subs, confirmed: true, confirmed_by: "editor" };
    return {
      ...r,
      facts: { ...r.facts, ingredients: { i1: { ...i1, substitutions: confirmed } } },
    };
  };
  const household =
    (items: object[]) =>
    (r: Recipe): Recipe =>
      ({
        ...confirmedOriginal(r),
        our_version: {
          ingredients: { edit: {}, remove: [], add: [] },
          steps: { edit: {}, remove: [], add: [] },
          facts: {
            ingredients: {
              i1: {
                parse: null,
                match: null,
                conversion: null,
                substitutions: {
                  provenance: "editor",
                  confidence: 1,
                  estimated: false,
                  confirmed: true,
                  confirmed_by: "editor",
                  confirmed_at: "2026-11-02T00:00:00Z",
                  confirm_batch: null,
                  items,
                },
              },
            },
            steps: {},
            difficulty: null,
          },
          note: null,
          edited_at: "2026-11-02T00:00:00Z",
        },
      }) as unknown as Recipe;
  const coconut = {
    wording: "coconut oil",
    canonical_id: "01K7TEST0000000000000000C2",
    ratio: 0.75,
    note: "",
    fdc_id: 2,
    portion_id: null,
    fdc,
  };
  const substitutes = (markup: string) =>
    [...markup.matchAll(/<span class="ingredient-substitute">(.*?)<\/span>/g)].map(([, t = ""]) =>
      t.replace(/ <button.*<\/button>/, ""),
    );

  it("shows every viewer a line's Confirmed substitutions under it, with any note", () => {
    const markup = render(false, "ready", confirmedOriginal);
    expect(substitutes(markup)).toEqual(["or margarine (×1) · use the same amount"]);
    expect(markup).toMatch(/2 tbsp.*or margarine.*<\/li>/);
  });

  it("shows Our Version's substitutions for a line in place of the Original's", () => {
    const markup = render(false, "ready", household([coconut]));
    expect(substitutes(markup)).toEqual(["or coconut oil (×¾)"]);
    expect(markup).not.toContain("margarine");
  });

  it("shows none on a line Our Version holds none for, even where the Original has some", () => {
    expect(substitutes(render(false, "ready", household([])))).toEqual([]);
    // Nor does an editor's review list it, as Our Version's are edited in Edit.
    const markup = render(true, "awaiting_review", household([]));
    expect(markup).not.toMatch(/margarine|No substitutions suggested|hidden until confirmed/);
  });

  it("holds a mark while an editor's Edit is open, and lets go on Cancel or unmount", () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    shown.cards = [card];
    shown.recipe = recipe("ready");
    shown.editor = true;
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    const click = (label: string) =>
      act(() => {
        const button = [...host.querySelectorAll("button")].find((b) => b.textContent === label);
        if (!button) throw new Error(`no ${label} button`);
        button.click();
      });
    try {
      expect(hasUnsavedInput()).toBe(false);
      act(() =>
        root.render(
          <MemoryRouter initialEntries={[`/recipes/${card.id}/synthetic-test-beans`]}>
            <Routes>
              <Route path="/recipes/:id/:slug?" element={<RecipeScreen />} />
            </Routes>
          </MemoryRouter>,
        ),
      );
      expect(hasUnsavedInput()).toBe(false);
      click("Edit");
      expect(hasUnsavedInput()).toBe(true);
      click("Cancel");
      expect(hasUnsavedInput()).toBe(false);
      click("Edit");
      expect(hasUnsavedInput()).toBe(true);
      act(() => root.unmount());
      expect(hasUnsavedInput()).toBe(false);
    } finally {
      host.remove();
      shown.recipe = undefined;
      shown.editor = false;
    }
  });
});
