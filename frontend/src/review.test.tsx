import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, type Recipe } from "./api/client";
import {
  canChooseWeight,
  canonicalNote,
  defaultFood,
  defaultFrom,
  difficultyEdit,
  EDITOR_KEPT,
  foodOf,
  foodQuery,
  lineDraft,
  lineEdit,
  lineOf,
  needsFood,
  portionMisfit,
  readNumber,
  stepDraft,
  stepEdit,
  substitutionEdit,
} from "./factEdits";
import { canEdit, itemLine } from "./ItemEditForm";
import { reviewCounts } from "./needsReview";
import { effective } from "./ourVersion";
import { Ingredients, Steps } from "./RecipeScreen";
import { ItemDetail, NewCanonicalNote, ReviewBar } from "./ReviewSheet";
import {
  acceptable,
  confirmableOn,
  confirmedBy,
  confirmItems,
  confirmLabel,
  confirmSettles,
  type EnrichmentIssue,
  READY_TOAST,
  type ReviewItem,
  reviewItems,
  reviewLeft,
  reviewOf,
  runEdit,
  runReview,
  shownIn,
  tabCounts,
  undoBatch,
} from "./review";

const reloadCollection = vi.fn(async () => true);
const rememberRecipe = vi.fn();
vi.mock("./collection", () => ({
  engine: { getSnapshot: () => ({}), subscribe: () => () => {} },
  forgetCollection: () => {},
  reloadCollection: () => reloadCollection(),
  rememberRecipe: (recipe: Recipe) => rememberRecipe(recipe),
}));

import {
  BUTTER,
  collection,
  conversion,
  GARLIC,
  KNOWN_CANONICAL,
  match,
  NEW_CANONICAL,
  parse,
  recipe,
  stamp,
} from "./review.fixtures";

// The recipe with i1's conversion changed.
const withI1Conversion = (fields: object): Recipe => {
  const r = recipe();
  const i1 = r.facts.ingredients.i1;
  if (!i1?.conversion) throw new Error("fixture");
  const changed = { ...i1, conversion: { ...i1.conversion, ...fields } };
  return recipe({ facts: { ...r.facts, ingredients: { ...r.facts.ingredients, i1: changed } } });
};

const text = (markup: string) => markup.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

describe("reviewItems", () => {
  it("groups the facts the recipe has into Review Items, as the API does", () => {
    expect(reviewItems(recipe())).toEqual({
      i1: ["i1.parse", "i1.match", "i1.conversion"],
      i2: ["i2.parse", "i2.match", "i2.conversion"],
      i3: ["i3.parse"],
      "i3.substitutions": ["i3.substitutions"],
      s1: ["s1.segments", "s1.uses"],
      difficulty: ["difficulty"],
    });
  });

  it("leaves out a step with only segments' uses missing, but keeps what it has", () => {
    const facts = recipe().facts;
    const s1 = facts.steps.s1;
    if (!s1) throw new Error("fixture");
    const items = reviewItems(
      recipe({ facts: { ...facts, steps: { s1: { ...s1, segments: null } } } }),
    );
    expect(items.s1).toEqual(["s1.uses"]);
  });

  it("leaves out the suggested Difficulty when the editor set the recipe's own", () => {
    const own = recipe({ difficulty: { prep: 1, cook: 1, cleanup: 1 } });
    expect(reviewItems(own).difficulty).toBeUndefined();
    expect(tabCounts(reviewOf(own)).about).toBe(0);
  });
});

describe("reviewOf", () => {
  const items = reviewOf(recipe());
  const mark = (id: string) => items.get(id)?.mark;

  it("marks an item flagged by an open Enrichment Issue, unchecked or confirmed", () => {
    expect(mark("i1")).toBe("flagged");
    expect(mark("i2")).toBe("confirmed");
    expect(mark("i3")).toBe("unchecked");
    expect(mark("i3.substitutions")).toBe("unchecked");
    expect(mark("s1")).toBe("unchecked");
    expect(mark("difficulty")).toBe("unchecked");
    expect(items.has("i4")).toBe(false);
  });

  it("puts lines and substitutions on Ingredients, steps on Steps and the suggestion on About", () => {
    expect(tabCounts(items)).toEqual({ ingredients: 3, steps: 1, about: 1 });
  });

  it("says what kind of item each is", () => {
    expect(Object.fromEntries([...items].map(([id, item]) => [id, item.kind]))).toEqual({
      i1: "line",
      i2: "line",
      i3: "line",
      "i3.substitutions": "substitutions",
      s1: "step",
      difficulty: "difficulty",
    });
  });

  it("gives a flagged item its open issue's fact as well as its own", () => {
    expect(items.get("i1")?.factIds).toEqual(["i1.parse", "i1.match", "i1.conversion"]);
    expect(items.get("i1")?.issues.map((issue) => issue.before)).toEqual(["margarine"]);
  });

  it("Confirm N on this tab takes every unchecked item's facts, never a flagged one's", () => {
    expect(confirmableOn(items, "ingredients")).toEqual(["i3.parse", "i3.substitutions"]);
    expect(confirmableOn(items, "steps")).toEqual(["s1.segments", "s1.uses"]);
    expect(confirmableOn(items, "about")).toEqual(["difficulty"]);
  });
});

// Cases the API's test_enrichment_review.py checks too, so the two groupings can't drift apart.
type SharedCase = {
  name: string;
  facts: Record<string, boolean>;
  editor_difficulty: boolean;
  open_issues: string[];
  items: Record<string, string[]>;
  unconfirmed: number;
  flagged: number;
  settles_on_confirm: string[];
  confirm_settles: string[];
};
const shared: { cases: SharedCase[] } = JSON.parse(
  readFileSync(new URL("../../backend/tests/fixtures/review_items.json", import.meta.url), "utf8"),
);

const oneOfEach = (kind: string, confirmed: boolean): object =>
  ({
    parse: parse("flour", confirmed),
    match: match(KNOWN_CANONICAL, confirmed),
    conversion: conversion(confirmed, {}),
    substitutions: { ...stamp(confirmed), items: [] },
    segments: { ...stamp(confirmed), segments: [] },
    uses: { ...stamp(confirmed), uses: [] },
    difficulty: { ...stamp(confirmed), prep: 2, cook: 1, cleanup: 1 },
  })[kind] ?? {};

// The case's recipe: a fact at an `our_version.` path is in its Our Version's facts map.
const sharedRecipe = (c: SharedCase) => {
  type Holders = Record<"i" | "s", Record<string, Record<string, object>>>;
  const theirs: Holders = { i: {}, s: {} };
  const ours: Holders = { i: {}, s: {} };
  let difficulty: object | null = null;
  for (const [path, confirmed] of Object.entries(c.facts)) {
    const mine = path.startsWith("our_version.");
    const [owner = "", kind = ""] = path.replace("our_version.", "").split(".");
    if (path === "difficulty") {
      difficulty = oneOfEach(path, confirmed);
    } else {
      const holder = (mine ? ours : theirs)[owner.startsWith("i") ? "i" : "s"];
      holder[owner] = { ...holder[owner], [kind]: oneOfEach(kind, confirmed) };
    }
  }
  const withOurs = Object.keys({ ...ours.i, ...ours.s }).length > 0;
  return recipe({
    facts: { ingredients: theirs.i, steps: theirs.s, difficulty } as unknown as Recipe["facts"],
    our_version: withOurs
      ? {
          ingredients: { edit: {}, remove: [], add: [] },
          steps: { edit: {}, remove: [], add: [] },
          facts: { ingredients: ours.i, steps: ours.s } as unknown as Recipe["facts"],
          note: null,
          edited_at: "2026-11-01T00:00:00Z",
        }
      : null,
    our_version_status: withOurs ? "awaiting_review" : null,
    difficulty: c.editor_difficulty ? { prep: 1, cook: 1, cleanup: 1 } : null,
    issues: c.open_issues.map((fact_id, n) => ({
      id: `01K7TESTISSUE0000000000${n}`,
      fact_id,
      before: null,
      after: null,
      reason: "Unsure.",
      status: "open" as const,
      confirm_batch: null,
      model: "test",
      settles_on_confirm: c.settles_on_confirm.includes(fact_id),
      line_id: null,
    })),
  });
};

describe.each(shared.cases)("the shared Review Items case: $name", (c) => {
  const shown = sharedRecipe(c);

  it("groups the facts and issues as the API does", () => {
    expect(reviewItems(shown)).toEqual(c.items);
    const items = reviewOf(shown);
    expect(Object.fromEntries([...items].map(([id, item]) => [id, item.factIds]))).toEqual(c.items);
  });

  it("leaves as much to review as the card counts", () => {
    expect(reviewLeft(reviewOf(shown))).toEqual({
      open_issues: c.open_issues.length,
      unconfirmed: c.unconfirmed,
      flagged: c.flagged,
    });
  });

  it("badges each tab with as many items as its review bar counts", () => {
    const items = reviewOf(shown);
    const tabs = ["ingredients", "steps", "about"] as const;
    const bars = Object.fromEntries(tabs.map((tab) => [tab, reviewLeft(items, tab).unconfirmed]));
    expect(tabCounts(items)).toEqual(bars);
  });

  it("settles on confirm the issues the API's confirm settles, offering Confirm only for those", () => {
    const settles = shown.issues.filter(confirmSettles).map((issue) => issue.fact_id);
    expect(settles).toEqual(c.confirm_settles);
    for (const item of reviewOf(shown).values())
      if (item.mark === "flagged")
        expect(acceptable(item)).toBe(
          item.issues.some((issue) => c.confirm_settles.includes(issue.fact_id)),
        );
  });
});

describe("the review bar on a tab holding every item", () => {
  // Shared case 3: three open issues on three items, one of them the only unconfirmed fact's.
  const c = shared.cases[2] as SharedCase;
  const shown = sharedRecipe(c);
  const items = reviewOf(shown);
  const bar = (tab: "ingredients" | "steps") =>
    renderToStaticMarkup(
      <ReviewBar
        items={items}
        tab={tab}
        recipe={shown}
        collection={collection}
        onConfirm={() => {}}
      />,
    );

  it("counts as the card does", () => {
    const card = reviewCounts(c);
    expect(card).toBe("3 to check, incl. 3 flagged");
    expect(text(bar("ingredients"))).toContain(card);
  });

  it("counts only the tab's items", () => {
    expect(reviewLeft(items, "steps")).toEqual({ open_issues: 0, unconfirmed: 0, flagged: 0 });
    expect(bar("steps")).toBe("");
  });
});

describe("an open Enrichment Issue on a fact the line lacks", () => {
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
  const items = reviewOf(recipe({ issues: [issue(11, "i3.match"), issue(12, "i4.match")] }));

  it("flags the line's item and adds the issue's fact to what confirming it sends", () => {
    expect(items.get("i3")).toMatchObject({
      tab: "ingredients",
      mark: "flagged",
      factIds: ["i3.parse", "i3.match"],
    });
  });

  it("gives a line with no facts an item of its own", () => {
    expect(items.get("i4")).toMatchObject({
      kind: "line",
      tab: "ingredients",
      mark: "flagged",
      factIds: ["i4.match"],
    });
  });
});

// The synthetic beans with an Our Version Awaiting Review: i1 edited, i5 added, s2 edited and
// segmented, s3 added and Confirmed, and s1 left alone but flagged, as it uses the butter line
// Our Version changed. Its ask proposes no correction.
const withOurs = (): Recipe => {
  const r = recipe();
  const segmented = (confirmed: boolean, text: string) => ({
    segments: { ...stamp(confirmed), segments: [{ t: "text" as const, v: text }] },
    uses: { ...stamp(confirmed), uses: [{ ref: "i5", portion: 1 }] },
  });
  const line = { parse: parse("butter", false, "tbsp"), match: null, conversion: null };
  return recipe({
    status: "ready",
    our_version_status: "awaiting_review",
    our_version: {
      ingredients: {
        edit: { i1: { text: "1 tbsp butter", component: null } },
        remove: [],
        add: [{ id: "i5", after: "i4", text: "1 lemon", component: null }],
      },
      steps: {
        edit: { s2: { text: "Serve hot.", component: null } },
        remove: [],
        add: [{ id: "s3", after: "s2", text: "Add the lemon.", component: null }],
      },
      facts: {
        ingredients: { i1: { ...line, substitutions: null } },
        steps: { s2: segmented(false, "Serve hot."), s3: segmented(true, "Add the lemon.") },
        difficulty: null,
      },
      note: null,
      edited_at: "2026-11-02T00:00:00Z",
    },
    issues: [
      ...r.issues,
      {
        id: "01K7TESTISSUE000000000021",
        fact_id: "our_version.s1.uses",
        before: null,
        after: null,
        reason: "Mentions butter, which Our Version changed.",
        status: "open",
        confirm_batch: null,
        model: "test",
        settles_on_confirm: true,
        line_id: null,
      },
    ],
  });
};

describe("Our Version's Review Items", () => {
  const items = reviewOf(withOurs());
  const item = (id: string) => items.get(id) as ReviewItem;

  it("are its own, prefixed, beside the Original's, which still count", () => {
    expect(reviewItems(withOurs())).toMatchObject({
      s1: ["s1.segments", "s1.uses"],
      "our_version.i1": ["our_version.i1.parse"],
      "our_version.s2": ["our_version.s2.segments", "our_version.s2.uses"],
      "our_version.s3": ["our_version.s3.segments", "our_version.s3.uses"],
      "our_version.s1": ["our_version.s1.uses"],
    });
  });

  it("gives an edited or added step the step kind, on Steps, marked by Our Version's facts", () => {
    expect(item("our_version.s2")).toMatchObject({ kind: "step", tab: "steps", mark: "unchecked" });
    expect(item("our_version.s3")).toMatchObject({ kind: "step", mark: "confirmed" });
    expect(item("our_version.i1")).toMatchObject({ kind: "line", tab: "ingredients" });
    expect(item("our_version.s1")).toMatchObject({ kind: "step", mark: "flagged" });
    expect(tabCounts(items)).toEqual({ ingredients: 4, steps: 3, about: 1 });
  });

  it("lets a flagged step be confirmed as it is, with the fact its ask is on", () => {
    const flagged = item("our_version.s1");
    expect(acceptable(flagged)).toBe(true);
    expect(confirmedBy(flagged)).toEqual(["our_version.s1.uses"]);
    expect(confirmLabel(flagged)).toBe("Confirm");
    expect(confirmLabel(item("i1"))).toBe("Accept correction");
    expect(confirmLabel(item("s1"))).toBe("Confirm");
  });

  // s2 uses the lemon line as s3 does, together more than all of it: only an edit settles that.
  const overUsed = (): Recipe => {
    const r = withOurs();
    const flag = {
      ...(r.issues.at(-1) as EnrichmentIssue),
      id: "01K7TESTISSUE000000000022",
      fact_id: "our_version.s2.uses",
      reason: "Step 3 uses the lemon too: together more than all of it.",
      settles_on_confirm: false,
      line_id: "i5",
    };
    return { ...r, issues: [...r.issues, flag] };
  };

  it("offers no Confirm for a step using too much, and says to edit it in Our Version", () => {
    const r = overUsed();
    const flagged = reviewOf(r).get("our_version.s2") as ReviewItem;
    expect(flagged.mark).toBe("flagged");
    expect(acceptable(flagged)).toBe(false);
    expect(confirmedBy(flagged)).toEqual(["our_version.s2.segments"]);
    const shown = text(
      renderToStaticMarkup(<ItemDetail item={flagged} recipe={r} collection={collection} />),
    );
    expect(shown).toContain("together more than all of it.");
    expect(shown).toContain(
      "Only an edit settles this: change the step in Edit, under Our Version.",
    );
    const settled = reviewOf(withOurs()).get("our_version.s1") as ReviewItem;
    expect(
      text(renderToStaticMarkup(<ItemDetail item={settled} recipe={r} collection={collection} />)),
    ).not.toContain("Only an edit");
  });

  it("in the Original, leaves out Our Version's items, which it doesn't show", () => {
    const original = shownIn(items, "original");
    expect([...original.keys()].filter((id) => id.startsWith("our_version."))).toEqual([]);
    expect(tabCounts(original)).toEqual({ ingredients: 3, steps: 1, about: 1 });
    expect(shownIn(items, "ours")).toBe(items);
  });

  it("show on the effective recipe in Our Version, and only the Original's in the Original", () => {
    const r = withOurs();
    const steps = (version: "ours" | "original") => {
      const shown = effective(r, version);
      return text(
        renderToStaticMarkup(
          <Steps
            original={shown.original}
            facts={shown.facts}
            review={{ items, open: () => {}, newCanonicals: new Set(), ours: version === "ours" }}
          />,
        ),
      );
    };
    // s1's own Our Version item is flagged; the edited s2 and added s3 are Our Version's items.
    expect(steps("ours")).toMatch(
      /Flagged.*Melt.*Unchecked.*Serve hot\..*Confirmed.*Add the lemon/,
    );
    expect(steps("original")).toMatch(/Unchecked.*Melt/);
    expect(steps("original")).not.toContain("Flagged");
  });

  it("shows an Our Version step's own facts and its ask in the sheet, with no Edit", () => {
    const r = withOurs();
    const shown = (id: string) =>
      text(renderToStaticMarkup(<ItemDetail item={item(id)} recipe={r} collection={collection} />));
    expect(shown("our_version.s3")).toMatch(/Add the lemon\..*lemon × 1/);
    expect(shown("our_version.s1")).toContain("Mentions butter, which Our Version changed.");
    expect(canEdit(item("our_version.s2"), r)).toBe(false);
    expect(canEdit(item("s1"), r)).toBe(true);
    // Not even a step or substitutions the Original's own item could edit.
    expect(canEdit(item("our_version.s1"), r)).toBe(false);
    const swaps = { ...item("i3.substitutions"), id: "our_version.i3.substitutions" };
    expect(canEdit(swaps, r)).toBe(false);
  });

  it("edits an Our Version line from its sheet, by its item id, prefilled from its own facts", () => {
    const r = withOurs();
    expect(canEdit(item("our_version.i1"), r)).toBe(true);
    const line = itemLine(item("our_version.i1"), r);
    expect(line).toMatchObject({ id: "our_version.i1", text: "1 tbsp butter" });
    expect(lineDraft(line)).toMatchObject({ unit: "tbsp", name: "butter" });
    const built = lineEdit(line, lineDraft(line));
    expect(built).toMatchObject({
      edit: { kind: "line", line_id: "our_version.i1", name: "butter" },
    });
  });
});

describe("confirm and undo", () => {
  const post = vi.spyOn(api, "POST");
  beforeEach(() => {
    post.mockReset();
    reloadCollection.mockClear();
    rememberRecipe.mockClear();
  });
  afterEach(() => vi.useRealTimers());

  const answer = (status: number, data?: unknown) =>
    ({
      data,
      error: data ? undefined : { detail: "x" },
      response: new Response(null, { status }),
    }) as never;

  it("confirms the facts at the recipe's version, then offers to undo that Confirm Batch", async () => {
    const confirmed = recipe({ version: 5 });
    post.mockResolvedValueOnce(
      answer(200, { recipe: confirmed, confirm_batch: "01K7TESTBATCH0000000000001", ready: false }),
    );
    const toast = await runReview(() => confirmItems(recipe(), ["i3.parse", "i3.substitutions"]));
    expect(post).toHaveBeenCalledWith("/api/recipes/{recipe_id}/confirm", {
      params: { path: { recipe_id: "01K7TEST000000000000000001" } },
      body: { version: 4, fact_ids: ["i3.parse", "i3.substitutions"] },
    });
    expect(rememberRecipe).toHaveBeenCalledWith(confirmed);
    expect(reloadCollection).toHaveBeenCalled();
    expect(toast).toEqual({ text: "Confirmed.", undo: "01K7TESTBATCH0000000000001" });

    post.mockResolvedValueOnce(answer(200, recipe({ version: 6 })));
    const undone = await runReview(() => undoBatch(confirmed, "01K7TESTBATCH0000000000001"));
    expect(post).toHaveBeenLastCalledWith("/api/recipes/{recipe_id}/confirm-batches/{batch}/undo", {
      params: {
        path: { recipe_id: "01K7TEST000000000000000001", batch: "01K7TESTBATCH0000000000001" },
      },
    });
    expect(undone).toEqual({ text: "Undone." });
  });

  it("says the recipe is now Ready when the confirm made it so, still with Undo", async () => {
    post.mockResolvedValueOnce(
      answer(200, {
        recipe: recipe({ status: "ready" }),
        confirm_batch: "01K7TESTBATCH0000000000002",
        ready: true,
      }),
    );
    const toast = await runReview(() => confirmItems(recipe(), ["difficulty"]));
    expect(toast).toEqual({ text: READY_TOAST, undo: "01K7TESTBATCH0000000000002" });
    expect(READY_TOAST).toMatch(/now Ready.*Grocery List and fridge matching/);
  });

  it("reloads on a stale version, saying the recipe changed elsewhere, with nothing to undo", async () => {
    post.mockResolvedValueOnce(answer(409));
    const toast = await runReview(() => confirmItems(recipe(), ["difficulty"]));
    expect(reloadCollection).toHaveBeenCalled();
    expect(toast).toEqual({
      text: "This recipe changed on another device. Showing the newer version.",
    });
  });

  it("says when Plateful can't be reached", async () => {
    post.mockRejectedValueOnce(new TypeError("offline"));
    const toast = await runReview(() => confirmItems(recipe(), ["difficulty"]));
    expect(reloadCollection).not.toHaveBeenCalled();
    expect(toast).toEqual({ text: "Couldn’t reach Plateful. Try again." });
  });

  it("keeps Undo on the toast when an undo couldn't reach Plateful, so it can be tried again", async () => {
    post.mockRejectedValueOnce(new TypeError("offline"));
    const batch = "01K7TESTBATCH0000000000003";
    const toast = await runReview(() => undoBatch(recipe(), batch), batch);
    expect(toast).toEqual({ text: "Couldn’t reach Plateful. Try again.", undo: batch });

    post.mockResolvedValueOnce(answer(404));
    const gone = await runReview(() => undoBatch(recipe(), batch), batch);
    expect(gone.undo).toBeUndefined();
  });
});

describe("the recipe view, for an editor", () => {
  const items = reviewOf(recipe());
  const open = () => {};
  const newCanonicals = new Set([NEW_CANONICAL]);

  it("marks a line matched to a new Canonical Ingredient as new", () => {
    const markup = renderToStaticMarkup(
      <Ingredients
        original={recipe().original}
        facts={recipe().facts}
        review={{ items, open, newCanonicals }}
      />,
    );
    expect(markup.match(/<li>.*?<\/li>/g)?.filter((li) => li.includes("review-new"))).toEqual([
      expect.stringMatching(/butter<span class="review-new">new<\/span>/),
    ]);
  });

  it("marks each item and makes it a button that opens its sheet", () => {
    const markup = renderToStaticMarkup(
      <Ingredients
        original={recipe().original}
        facts={recipe().facts}
        review={{ items, open, newCanonicals }}
      />,
    );
    expect(markup).toContain("review-mark-flagged");
    expect(markup).toContain("review-mark-confirmed");
    expect(markup).toContain("review-mark-unchecked");
    expect([...markup.matchAll(/<button/g)]).toHaveLength(4);
    // The line without facts is no Review Item.
    expect(markup).toContain("<li>salt</li>");
    // Substitutions show to an editor under their own heading, as hidden until confirmed.
    expect(text(markup)).toMatch(/Substitutions.*hidden until confirmed.*rice flour/);
  });

  it("marks steps too", () => {
    const markup = renderToStaticMarkup(
      <Steps
        original={recipe().original}
        facts={recipe().facts}
        review={{ items, open, newCanonicals }}
      />,
    );
    expect([...markup.matchAll(/review-mark-unchecked/g)]).toHaveLength(1);
    expect(markup).toMatch(/<li [^>]*>Serve\.<\/li>/);
  });

  it("offers Confirm N on this tab, skipping flagged items, and nothing when none are left", () => {
    const bar = (r: Recipe) =>
      renderToStaticMarkup(
        <ReviewBar
          items={reviewOf(r)}
          tab="ingredients"
          recipe={r}
          collection={collection}
          onConfirm={open}
        />,
      );
    // As on the card: the items left to check, and the flagged ones among them.
    expect(text(bar(recipe()))).toContain("3 to check, incl. 1 flagged");
    expect(text(bar(recipe()))).toContain("Confirm 2 on this tab");
    const flaggedOnly = bar(
      recipe({
        facts: { ...recipe().facts, ingredients: { i1: recipe().facts.ingredients.i1 } as never },
      }),
    );
    expect(flaggedOnly).not.toContain("Confirm");
    expect(text(flaggedOnly)).toContain("1 to check, incl. 1 flagged");
  });
});

describe("the item sheet", () => {
  const markup = (id: string, r = recipe()) => {
    const item = reviewOf(r).get(id);
    if (!item) throw new Error(`no item ${id}`);
    return renderToStaticMarkup(<ItemDetail item={item} recipe={r} collection={collection} />);
  };
  const detail = (id: string) => text(markup(id));

  it("shows a line's parse, Canonical Ingredient, weight and Enrichment Issue", () => {
    const shown = detail("i1");
    expect(shown).toMatch(/Amount 2 tbsp Name butter parser · confidence 0.9/);
    expect(shown).toMatch(/butter.*dairy.*Dairy &amp; Eggs/);
    expect(shown).toContain("0.96 g/ml");
    const long = withI1Conversion({ density_g_per_ml: 0.6289408222542799 });
    expect(text(markup("i1", long))).toContain("0.63 g/ml");
    expect(shown).toMatch(/fdc.*0\.8/);
    expect(shown).toMatch(/margarine → butter/);
    expect(shown).toContain("The line says butter.");
  });

  it("notes that confirming a new Canonical Ingredient adds it for every recipe", () => {
    const note = (id: string) => {
      const r = recipe();
      const item = reviewOf(r).get(id);
      if (!item) throw new Error(`no item ${id}`);
      return text(
        renderToStaticMarkup(<NewCanonicalNote item={item} recipe={r} collection={collection} />),
      ).trim();
    };
    expect(note("i1")).toBe(
      "butter is a new Canonical Ingredient. Confirming adds butter for every recipe that uses it.",
    );
    expect(note("i2")).toBe("");
    expect(note("i3.substitutions")).toBe("");
  });

  it("offers no Accept for an issue that proposes no correction, only Edit", () => {
    const r = recipe();
    const ask = {
      ...r.issues[0],
      id: "01K7TESTISSUE000000000009",
      fact_id: "i2.conversion",
      before: null,
      after: null,
      reason:
        "None of its portions fits its unit, so this line has no weight: pick a portion for it.",
    } as EnrichmentIssue;
    const asked = recipe({ issues: [...r.issues, ask] });
    const items = reviewOf(asked);
    expect(acceptable(items.get("i1") as ReviewItem)).toBe(true);
    expect(acceptable(items.get("i2") as ReviewItem)).toBe(false);
    expect(acceptable(items.get("s1") as ReviewItem)).toBe(true);
    const shown = text(markup("i2", asked));
    expect(shown).not.toContain("→");
    expect(shown).toContain("pick a portion for it.");
  });

  it("confirms a correction's facts, not a fact only an ask is on, which only an edit settles", () => {
    const r = recipe();
    const [correction, settled] = r.issues as [EnrichmentIssue, EnrichmentIssue];
    const ask = {
      ...correction,
      id: "01K7TESTISSUE000000000009",
      fact_id: "i1.conversion",
      before: null,
      after: null,
      reason: "None of its portions fits its unit, so this line has no weight: pick a portion.",
    } as EnrichmentIssue;
    const asked = recipe({
      issues: [{ ...correction, fact_id: "i1.parse" }, settled, ask],
    });
    const i1 = reviewOf(asked).get("i1") as ReviewItem;
    expect(acceptable(i1)).toBe(true);
    expect(confirmedBy(i1)).toEqual(["i1.parse", "i1.match"]);
    // A correction on the asked-about fact still confirms it.
    const both = recipe({ issues: [{ ...correction, fact_id: "i1.conversion" }, ask] });
    expect(confirmedBy(reviewOf(both).get("i1") as ReviewItem)).toEqual([
      "i1.parse",
      "i1.match",
      "i1.conversion",
    ]);
  });

  it("says why a weight stays in the written unit", () => {
    expect(detail("i2")).toContain("no weight per clove in FDC");
    expect(detail("i2")).toMatch(/garlic.*allium.*Produce/);
  });

  it("lists substitutions, a step's segments and uses, and the suggested Difficulty", () => {
    expect(detail("i3.substitutions")).toMatch(/rice flour.*0\.75.*use a little less/);
    expect(detail("s1")).toMatch(/the butter.*butter.*× 1/);
    expect(markup("difficulty")).toContain('aria-label="Suggested difficulty: Prep 2 of 3');
  });

  it("shows a temperature in °C, both of a pair, and the scale it was read in when the step states none", () => {
    const r = recipe();
    const s1 = r.facts.steps.s1;
    if (!s1?.segments) throw new Error("fixture");
    const segments = {
      ...s1.segments,
      segments: [
        { t: "temperature" as const, c: 74, second_c: null, written: "165 degrees" },
        { t: "temperature" as const, c: 180, second_c: null, written: "180 degrees" },
        { t: "temperature" as const, c: 218, second_c: null, written: "425°F" },
        { t: "temperature" as const, c: 121, second_c: 135, written: "250-275°F" },
        { t: "temperature" as const, c: 177, second_c: 191, written: "350 to 375 degrees" },
        // As cached before temperatures had a second number.
        { t: "temperature", c: 190, written: "375°F" } as {
          t: "temperature";
          c: number;
          second_c: null;
          written: string;
        },
      ],
    };
    const shown = markup(
      "s1",
      recipe({ facts: { ...r.facts, steps: { s1: { ...s1, segments } } } }),
    );
    expect(shown).toContain("<li>“165 degrees” → 74 °C, read as °F</li>");
    expect(shown).toContain("<li>“180 degrees” → 180 °C, read as °C</li>");
    expect(shown).toContain("<li>“425°F” → 218 °C</li>");
    expect(shown).toContain("<li>“250-275°F” → 121–135 °C</li>");
    expect(shown).toContain("<li>“350 to 375 degrees” → 177–191 °C, read as °F</li>");
    expect(shown).toContain("<li>“375°F” → 190 °C</li>");
  });
});

describe("editing a Review Item", () => {
  const post = vi.spyOn(api, "POST");
  beforeEach(() => {
    post.mockReset();
    reloadCollection.mockClear();
    rememberRecipe.mockClear();
  });

  const answer = (status: number, data?: unknown, detail: unknown = "x") =>
    ({
      data,
      error: data ? undefined : { detail },
      response: new Response(null, { status }),
    }) as never;

  const withI1Quantity = (low: number) => {
    const r = recipe();
    const i1 = r.facts.ingredients.i1;
    if (!i1?.parse) throw new Error("fixture");
    return {
      ...r.facts,
      ingredients: {
        ...r.facts.ingredients,
        i1: { ...i1, parse: { ...i1.parse, quantity: { low, high: low } } },
      },
    };
  };

  const built = (result: ReturnType<typeof lineEdit>) => {
    if ("problem" in result || result.edit.kind !== "line") throw new Error("not a line edit");
    return result.edit;
  };

  it("reads amounts as an editor types them, and shows them the same way", () => {
    expect(readNumber("2")).toBe(2);
    expect(readNumber(" 1.5 ")).toBe(1.5);
    expect(readNumber("1/2")).toBe(0.5);
    expect(readNumber("1 1/2")).toBe(1.5);
    expect(readNumber("a pinch")).toBeUndefined();
    expect(readNumber("1/0")).toBeUndefined();
    // The kitchen fractions the recipe shows, which the form shows too.
    expect(readNumber("½")).toBe(0.5);
    expect(readNumber("1 ½")).toBe(1.5);
    expect(readNumber("1½")).toBe(1.5);
    expect(readNumber("⅓")).toBe(1 / 3);
    expect(readNumber("½½")).toBeUndefined();
    const shown = (low: number) =>
      lineDraft(lineOf(recipe({ facts: withI1Quantity(low) }), "i1")).low;
    expect(shown(1.5)).toBe("1½");
    expect(shown(0.333)).toBe("⅓");
    expect(shown(0.96)).toBe("0.96");
  });

  it("saves the stored amount of a line whose amount the editor didn't change", () => {
    // As shown, these round: ⅓, 1.23 and 0.
    for (const low of [0.333, 1.234, 0.004]) {
      const r = recipe({ facts: withI1Quantity(low) });
      const draft = lineDraft(lineOf(r, "i1"));
      expect(built(lineEdit(lineOf(r, "i1"), { ...draft, preparation: "soft" })).quantity).toEqual({
        low,
        high: low,
      });
    }
    const r = recipe({ facts: withI1Quantity(0.333) });
    const draft = { ...lineDraft(lineOf(r, "i1")), high: "1.234" };
    expect(built(lineEdit(lineOf(r, "i1"), draft)).quantity).toEqual({ low: 0.333, high: 1.234 });
  });

  it("saves a line as the editor reads it, keeping its Canonical Ingredient and weight", () => {
    const draft = lineDraft(lineOf(recipe(), "i1"));
    expect(draft).toMatchObject({ low: "2", high: "", unit: "tbsp", name: "butter" });
    expect(
      built(lineEdit(lineOf(recipe(), "i1"), { ...draft, low: "1 1/2", preparation: "soft" })),
    ).toEqual({
      kind: "line",
      line_id: "i1",
      quantity: { low: 1.5, high: 1.5 },
      unit: "tbsp",
      name: "butter",
      preparation: "soft",
      comment: null,
      fdc_id: BUTTER.fdcId,
      portion_id: BUTTER.tbsp,
    });
    // No amount, as in "to taste", and a range.
    expect(built(lineEdit(lineOf(recipe(), "i1"), { ...draft, low: "", unit: "" }))).toMatchObject({
      quantity: null,
      unit: null,
    });
    expect(built(lineEdit(lineOf(recipe(), "i1"), { ...draft, high: "3" }))).toMatchObject({
      quantity: { low: 2, high: 3 },
    });
  });

  it("saves a line's comment as the editor leaves it: untouched, changed or cleared", () => {
    const r = recipe();
    const i1 = r.facts.ingredients.i1;
    if (i1?.parse) i1.parse.comment = "or to taste";
    const line = lineOf(r, "i1");
    const draft = lineDraft(line);
    expect(draft.comment).toBe("or to taste");
    expect(built(lineEdit(line, draft)).comment).toBe("or to taste");
    expect(built(lineEdit(line, { ...draft, comment: " for the pan " })).comment).toBe(
      "for the pan",
    );
    expect(built(lineEdit(line, { ...draft, comment: " " })).comment).toBeNull();
  });

  it("refuses a line it can't save, saying why", () => {
    const draft = lineDraft(lineOf(recipe(), "i1"));
    expect(lineEdit(lineOf(recipe(), "i1"), { ...draft, low: "lots" })).toEqual({
      problem: "Give the amount as a number, such as 2, 1.5 or 1 1/2, or leave it empty.",
      field: "Amount",
    });
    expect(lineEdit(lineOf(recipe(), "i1"), { ...draft, high: "1" })).toEqual({
      problem: "The amount’s upper end can’t be below its lower end.",
      field: "Up to",
    });
    expect(lineEdit(lineOf(recipe(), "i1"), { ...draft, name: " " })).toEqual({
      problem: "Give the ingredient a name.",
      field: "Name",
    });
    expect(
      lineEdit(lineOf(recipe(), "i1"), {
        ...draft,
        canonical: { kind: "new", name: "salted butter", family: "", storeCategoryId: "" },
      }),
    ).toEqual({
      problem: "Give the new Canonical Ingredient a family and a Store Category.",
      field: "Family",
    });
  });

  it("sends a chosen or new Canonical Ingredient, and a weight choice only when it changed", () => {
    const draft = lineDraft(lineOf(recipe(), "i1"));
    expect(
      built(
        lineEdit(lineOf(recipe(), "i1"), {
          ...draft,
          canonical: { kind: "existing", id: KNOWN_CANONICAL },
          food: { fdcId: GARLIC.fdcId, portionId: null, converts: false },
          foodFor: KNOWN_CANONICAL,
        }),
      ).canonical,
    ).toEqual({ kind: "existing", id: KNOWN_CANONICAL });
    expect(
      built(
        lineEdit(lineOf(recipe(), "i1"), {
          ...draft,
          canonical: {
            kind: "new",
            name: " salted butter ",
            family: "Dairy",
            storeCategoryId: "dairy-eggs",
          },
          food: { fdcId: BUTTER.fdcId, portionId: null, converts: false },
          foodFor: "new",
        }),
      ).canonical,
    ).toEqual({
      kind: "new",
      name: "salted butter",
      family: "dairy",
      store_category_id: "dairy-eggs",
    });
    expect(draft.keepWeight).toBe(false);
    expect(built(lineEdit(lineOf(recipe(), "i1"), draft))).not.toHaveProperty("keep_weight");
    expect(
      built(lineEdit(lineOf(recipe(), "i1"), { ...draft, keepWeight: true })).keep_weight,
    ).toBe(true);
  });

  // The note is a live region, so it quotes neither the typed name nor the new one's name, and
  // changes only with the pick.
  it("says a changed Canonical Ingredient applies to every recipe with the wording", () => {
    const draft = lineDraft(lineOf(recipe(), "i1"));
    expect(canonicalNote(draft, collection)).toBeNull();
    expect(
      canonicalNote({ ...draft, canonical: { kind: "existing", id: KNOWN_CANONICAL } }, collection),
    ).toBe("Every line worded like this one, in every recipe, will use garlic.");
    expect(
      canonicalNote(
        {
          ...draft,
          canonical: { kind: "new", name: "salted butter", family: "dairy", storeCategoryId: "" },
        },
        collection,
      ),
    ).toBe(
      "Every line worded like this one, in every recipe, will use the new Canonical Ingredient.",
    );
  });

  it("sends the line's FDC food and portion, as chosen or none", () => {
    const draft = lineDraft(lineOf(recipe(), "i1"));
    expect(draft.food).toEqual({ fdcId: BUTTER.fdcId, portionId: BUTTER.tbsp, converts: true });
    const cup = { ...draft, food: { fdcId: BUTTER.fdcId, portionId: BUTTER.cup, converts: true } };
    expect(built(lineEdit(lineOf(recipe(), "i1"), cup))).toMatchObject({
      fdc_id: BUTTER.fdcId,
      portion_id: BUTTER.cup,
    });
    const none = { ...draft, food: { fdcId: GARLIC.fdcId, portionId: null, converts: false } };
    expect(built(lineEdit(lineOf(recipe(), "i1"), none))).toMatchObject({
      fdc_id: GARLIC.fdcId,
      portion_id: null,
    });
  });

  it("refuses a line with no FDC food, asking for the closest one", () => {
    const draft = lineDraft(lineOf(recipe(), "i3"));
    expect(draft.food).toBeNull();
    expect(
      lineEdit(lineOf(recipe(), "i3"), {
        ...draft,
        canonical: { kind: "existing", id: KNOWN_CANONICAL },
        food: null,
        foodFor: KNOWN_CANONICAL,
      }),
    ).toEqual({
      problem: "Choose an FDC food for this line: the closest one if none fits.",
      field: "Find an FDC food",
    });
  });

  it("starts with the line's food, and leaves another Canonical Ingredient's to the API", () => {
    const r = recipe();
    expect(defaultFood(lineOf(r, "i1"), { kind: "keep" })).toEqual({
      fdcId: BUTTER.fdcId,
      portionId: BUTTER.tbsp,
      converts: true,
    });
    // Choosing its own again keeps it.
    expect(defaultFood(lineOf(r, "i1"), { kind: "existing", id: NEW_CANONICAL })).toEqual({
      fdcId: BUTTER.fdcId,
      portionId: BUTTER.tbsp,
      converts: true,
    });
    expect(defaultFrom(lineOf(r, "i1"), { kind: "existing", id: NEW_CANONICAL })).toBeUndefined();
    // Another one's food comes from the Collection, which only the API holds.
    expect(defaultFood(lineOf(r, "i1"), { kind: "existing", id: KNOWN_CANONICAL })).toBeNull();
    expect(defaultFrom(lineOf(r, "i1"), { kind: "existing", id: KNOWN_CANONICAL })).toBe(
      KNOWN_CANONICAL,
    );
    const newPick = { kind: "new" as const, name: "ghee", family: "", storeCategoryId: "" };
    expect(defaultFood(lineOf(r, "i1"), newPick)).toBeNull();
    expect(defaultFrom(lineOf(r, "i1"), newPick)).toBeUndefined();
    // A line with no Canonical Ingredient has none.
    expect(defaultFood(lineOf(r, "i3"), { kind: "keep" })).toBeNull();
  });

  it("keeps a food chosen for the pick, and goes back to the default once the pick changes", () => {
    const draft = lineDraft(lineOf(recipe(), "i1"));
    const chosen = { ...draft, food: { fdcId: 173430, portionId: null, converts: false } };
    expect(foodOf(lineOf(recipe(), "i1"), chosen)).toEqual(chosen.food);
    const garlic = { ...chosen, canonical: { kind: "existing" as const, id: KNOWN_CANONICAL } };
    expect(foodOf(lineOf(recipe(), "i1"), garlic)).toBeNull();
  });

  it("saves a line with no Canonical Ingredient with no FDC food, and asks for none", () => {
    const draft = lineDraft(lineOf(recipe(), "i3"));
    expect(needsFood(lineOf(recipe(), "i3"), draft.canonical)).toBe(false);
    expect(built(lineEdit(lineOf(recipe(), "i3"), draft))).toMatchObject({
      fdc_id: null,
      portion_id: null,
    });
    expect(needsFood(lineOf(recipe(), "i1"), draft.canonical)).toBe(true);
    expect(needsFood(lineOf(recipe(), "i3"), { kind: "existing", id: KNOWN_CANONICAL })).toBe(true);
  });

  it("keeps a line kept in its written unit kept with a new food, and converts only by a portion", () => {
    const kept = withI1Conversion({ refused: EDITOR_KEPT });
    const draft = lineDraft(lineOf(kept, "i1"));
    expect(draft.keepWeight).toBe(true);
    // The same food, kept as it was: nothing to say.
    expect(built(lineEdit(lineOf(kept, "i1"), draft))).not.toHaveProperty("keep_weight");
    const melted = { fdcId: 173430, portionId: 92512, converts: true };
    expect(built(lineEdit(lineOf(kept, "i1"), { ...draft, food: melted })).keep_weight).toBe(true);
    // With no portion there's nothing to convert by, so no choice to keep or convert.
    const none = { fdcId: 173430, portionId: null, converts: false };
    expect(canChooseWeight(lineOf(kept, "i1"), { ...draft, food: none })).toBe(false);
    expect(built(lineEdit(lineOf(kept, "i1"), { ...draft, food: none }))).not.toHaveProperty(
      "keep_weight",
    );
    expect(canChooseWeight(lineOf(kept, "i1"), { ...draft, food: melted })).toBe(true);
  });

  it("starts converting a line its stored portion couldn't weigh", () => {
    const draft = lineDraft(lineOf(recipe(), "i2"));
    expect(draft.keepWeight).toBe(false);
    expect(canChooseWeight(lineOf(recipe(), "i2"), draft)).toBe(false);
  });

  it("says when the API says a portion doesn't fit the line's unit, so the line gets no weight", () => {
    const clove = { density_g_per_ml: null, grams_per_count: 3, count_unit: "clove" };
    expect(portionMisfit("tbsp", { ...clove, fits: false })).toBe(
      "This portion is counted in clove, but the line is in tbsp, so the line gets no weight.",
    );
    expect(portionMisfit("cloves", { ...clove, fits: true })).toBeNull();
    expect(portionMisfit("tbsp", { ...clove, fits: null })).toBeNull();
    const cup = { density_g_per_ml: 0.5, grams_per_count: null, count_unit: null };
    expect(portionMisfit(null, { ...cup, fits: false })).toBe(
      "This portion is a volume, but the line is a count with no unit, so the line gets no weight.",
    );
    const ounce = { density_g_per_ml: null, grams_per_count: null, count_unit: null };
    expect(portionMisfit("cup", { ...ounce, fits: false })).toBe(
      "This portion is neither a volume nor a count, but the line is in cup, so the line gets no weight.",
    );
    // A substitute stands in for the line's amount in the line's unit, so its portion fits that.
    expect(portionMisfit("tbsp", { ...clove, fits: false }, "substitute")).toBe(
      "This portion is counted in clove, but the line is in tbsp, so the substitute gets no weight.",
    );
  });

  it("searches the FDC foods by the Canonical Ingredient's name, else the line's", () => {
    const r = recipe();
    expect(foodQuery(lineOf(r, "i1"), { kind: "keep" }, collection)).toBe("butter");
    expect(foodQuery(lineOf(r, "i1"), { kind: "existing", id: KNOWN_CANONICAL }, collection)).toBe(
      "garlic",
    );
    const newPick = { kind: "new" as const, name: "ghee", family: "", storeCategoryId: "" };
    expect(foodQuery(lineOf(r, "i1"), newPick, collection)).toBe("ghee");
    expect(foodQuery(lineOf(r, "i3"), { kind: "keep" }, collection)).toBe("flour");
  });

  it("saves a step's portions and timers", () => {
    const r = recipe();
    const s1 = r.facts.steps.s1;
    if (!s1?.segments) throw new Error("fixture");
    const timed = recipe({
      facts: {
        ...r.facts,
        steps: {
          s1: {
            ...s1,
            segments: {
              ...s1.segments,
              segments: [
                ...s1.segments.segments,
                { t: "duration", written: "5 to 7 minutes", low_s: 300, high_s: 420 },
              ],
            },
          },
        },
      },
    });
    const draft = stepDraft(timed, "s1");
    expect(draft).toMatchObject({ portions: ["1"], timers: [{ low: "5", high: "7" }] });
    expect(
      stepEdit("s1", { ...draft, portions: ["1/2"], timers: [{ low: "4", high: "4.5" }] }),
    ).toEqual({
      edit: {
        kind: "step",
        step_id: "s1",
        portions: [0.5],
        durations: [{ low_s: 240, high_s: 270 }],
      },
    });
    expect(stepEdit("s1", { ...draft, portions: ["2"], timers: [] })).toEqual({
      problem: "Give each portion as a number above 0 and at most 1, such as 1/2.",
      field: "portion-0",
    });
    expect(
      stepEdit("s1", { ...draft, portions: ["1"], timers: [{ low: "5", high: "2" }] }),
    ).toEqual({
      problem: "Give each timer in minutes above 0, its upper end not below its lower end.",
      field: "timer-0",
    });
  });

  it("saves the stored portions and timers of a step the editor didn't change", () => {
    const r = recipe();
    const s1 = r.facts.steps.s1;
    if (!s1?.segments) throw new Error("fixture");
    // As shown, ⅛ for both: saved from the text, the portion is 0.125 and the timer 8 s.
    const odd = recipe({
      facts: {
        ...r.facts,
        steps: {
          s1: {
            ...s1,
            segments: {
              ...s1.segments,
              segments: [
                ...s1.segments.segments.map((segment) =>
                  segment.t === "ingredient" ? { ...segment, portion: 0.13 } : segment,
                ),
                { t: "duration", written: "7 seconds", low_s: 7, high_s: 7 },
              ],
            },
          },
        },
      },
    });
    expect(stepEdit("s1", stepDraft(odd, "s1"))).toEqual({
      edit: {
        kind: "step",
        step_id: "s1",
        portions: [0.13],
        durations: [{ low_s: 7, high_s: 7 }],
      },
    });
  });

  it("saves or removes a substitute, and saves the Difficulty", () => {
    const food = { fdcId: 2, portionId: 7 };
    expect(substitutionEdit("i3", 0, "0.5", " half as much ", food)).toEqual({
      edit: {
        kind: "substitution",
        line_id: "i3",
        index: 0,
        ratio: 0.5,
        note: "half as much",
        fdc_id: 2,
        portion_id: 7,
      },
    });
    expect(substitutionEdit("i3", 0, "1", "", { fdcId: 3, portionId: null })).toEqual({
      edit: expect.objectContaining({ fdc_id: 3, portion_id: null }),
    });
    expect(substitutionEdit("i3", 0, "11", "", food)).toEqual({
      problem: "Give the ratio as a number above 0 and at most 10.",
      field: "Ratio",
    });
    expect(difficultyEdit({ prep: 1, cook: 2, cleanup: 3 })).toEqual({
      edit: { kind: "difficulty", prep: 1, cook: 2, cleanup: 3 },
    });
    expect(difficultyEdit({ prep: 1 })).toEqual({ problem: "Rate all of Prep, Cook and Cleanup." });
  });

  it("posts the edit at the recipe's version and shows the saved recipe, Confirmed, with no Undo", async () => {
    const saved = recipe({ version: 5 });
    post.mockResolvedValueOnce(
      answer(200, { recipe: saved, ready: false, also_updated: [], not_updated: [], too_big: [] }),
    );
    const edit = { kind: "remove_substitution" as const, line_id: "i3", index: 0 };
    expect(await runEdit(recipe(), edit, collection)).toEqual({
      toast: { text: "Saved as Confirmed." },
    });
    expect(post).toHaveBeenCalledWith("/api/recipes/{recipe_id}/edit", {
      params: { path: { recipe_id: "01K7TEST000000000000000001" } },
      body: { version: 4, edit },
    });
    expect(rememberRecipe).toHaveBeenCalledWith(saved);
    expect(reloadCollection).toHaveBeenCalled();

    post.mockResolvedValueOnce(
      answer(200, {
        recipe: saved,
        ready: true,
        also_updated: ["01K7TEST000000000000000002"],
        not_updated: [],
        too_big: [],
      }),
    );
    expect(await runEdit(recipe(), edit, collection)).toEqual({
      toast: {
        text: "Saved as Confirmed. This recipe is now Ready, so it joins the Grocery List and fridge matching. 1 other recipe with the same wording changed too.",
      },
    });
  });

  it("says how many other recipes with the wording weren't updated, and how to retry", async () => {
    const saved = recipe({ version: 5 });
    const edit = {
      kind: "line" as const,
      line_id: "i1",
      quantity: null,
      unit: null,
      name: "butter",
      preparation: null,
      fdc_id: GARLIC.fdcId,
      portion_id: null,
      canonical: { kind: "existing" as const, id: KNOWN_CANONICAL },
    };
    const others = ["01K7TEST000000000000000002", "01K7TEST000000000000000003"];
    post.mockResolvedValueOnce(
      answer(200, {
        recipe: saved,
        ready: false,
        also_updated: [],
        not_updated: others,
        too_big: [],
      }),
    );
    expect(await runEdit(recipe(), edit, collection)).toEqual({
      toast: {
        text: "Saved as Confirmed. 2 other recipes with the same wording weren’t updated. Choose garlic again for this line to retry.",
      },
    });
    post.mockResolvedValueOnce(
      answer(200, {
        recipe: saved,
        ready: false,
        also_updated: [others[0]],
        not_updated: [others[1]],
        too_big: [],
      }),
    );
    expect(await runEdit(recipe(), edit, collection)).toEqual({
      toast: {
        text: "Saved as Confirmed. 1 other recipe with the same wording changed too. 1 other recipe with the same wording wasn’t updated. Choose garlic again for this line to retry.",
      },
    });
    // A new Canonical Ingredient isn't in the Collection the edit was made against.
    post.mockResolvedValueOnce(
      answer(200, {
        recipe: saved,
        ready: false,
        also_updated: [],
        not_updated: [others[0]],
        too_big: [],
      }),
    );
    const created = {
      ...edit,
      canonical: {
        kind: "new" as const,
        name: "salted butter",
        family: "dairy",
        store_category_id: "dairy-eggs",
      },
    };
    expect(await runEdit(recipe(), created, collection)).toEqual({
      toast: {
        text: "Saved as Confirmed. 1 other recipe with the same wording wasn’t updated. Choose salted butter again for this line to retry.",
      },
    });
  });

  it("says how many other recipes are too big to update, apart from those to retry", async () => {
    const saved = recipe({ version: 5 });
    const edit = {
      kind: "line" as const,
      line_id: "i1",
      quantity: null,
      unit: null,
      name: "butter",
      preparation: null,
      fdc_id: GARLIC.fdcId,
      portion_id: null,
      canonical: { kind: "existing" as const, id: KNOWN_CANONICAL },
    };
    const others = [
      "01K7TEST000000000000000002",
      "01K7TEST000000000000000003",
      "01K7TEST000000000000000004",
    ];
    post.mockResolvedValueOnce(
      answer(200, {
        recipe: saved,
        ready: false,
        also_updated: [],
        not_updated: [],
        too_big: [others[0]],
      }),
    );
    expect(await runEdit(recipe(), edit, collection)).toEqual({
      toast: {
        text: "Saved as Confirmed. 1 other recipe with the same wording is too big to update.",
      },
    });
    post.mockResolvedValueOnce(
      answer(200, {
        recipe: saved,
        ready: false,
        also_updated: [],
        not_updated: [others[0]],
        too_big: others.slice(1),
      }),
    );
    expect(await runEdit(recipe(), edit, collection)).toEqual({
      toast: {
        text: "Saved as Confirmed. 1 other recipe with the same wording wasn’t updated. Choose garlic again for this line to retry. 2 other recipes with the same wording are too big to update.",
      },
    });
  });

  it("reloads on a stale version, saying the recipe changed elsewhere", async () => {
    post.mockResolvedValueOnce(answer(409));
    const toast = await runEdit(
      recipe(),
      { kind: "difficulty", prep: 1, cook: 1, cleanup: 1 },
      collection,
    );
    expect(reloadCollection).toHaveBeenCalled();
    expect(rememberRecipe).not.toHaveBeenCalled();
    expect(toast).toEqual({
      toast: { text: "This recipe changed on another device. Showing the newer version." },
    });
  });

  it("keeps the form open with the reason when the API refuses the edit or can't be reached", async () => {
    post.mockResolvedValueOnce(answer(422, undefined, "The steps use more than all of i1"));
    const edit = { kind: "step" as const, step_id: "s1", portions: [1], durations: [] };
    expect(await runEdit(recipe(), edit, collection)).toEqual({
      problem: "The steps use more than all of i1",
    });
    post.mockRejectedValueOnce(new TypeError("offline"));
    expect(await runEdit(recipe(), edit, collection)).toEqual({
      problem: "Couldn’t reach Plateful. Try again.",
    });
    expect(reloadCollection).not.toHaveBeenCalled();
  });
});
