// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { Collection, Recipe } from "./api/client";
import { ItemSheet, ReviewBar } from "./ReviewSheet";
import { type EnrichmentIssue, reviewOf } from "./review";
import {
  BONE_IN,
  BONELESS,
  collection,
  issueOn,
  match,
  NEW_CANONICAL,
  oursWith,
  parse,
  recipe,
  thighs,
  withLines,
  withWordings,
} from "./review.fixtures";
import { hasUnsavedInput } from "./unsavedInput";

it("accepts a line's correction without the fact only an ask is on, which only an edit settles", async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.open = false;
  };
  const r = recipe();
  const [correction] = r.issues as [EnrichmentIssue];
  const ask = {
    ...correction,
    id: "01K7TESTISSUE000000000009",
    fact_id: "i1.conversion",
    before: null,
    after: null,
    reason: "None of its portions fits its unit, so this line has no weight: pick a portion.",
  } as EnrichmentIssue;
  const asked = recipe({ issues: [{ ...correction, fact_id: "i1.parse" }, ask] });
  const onConfirm = vi.fn();
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  act(() =>
    root.render(
      <ItemSheet
        item={reviewOf(asked).get("i1")}
        recipe={asked}
        collection={collection}
        disabled={false}
        onConfirm={onConfirm}
        onEdit={vi.fn()}
        onClose={() => {}}
      />,
    ),
  );

  const accept = [...host.querySelectorAll("button")].find(
    (b) => b.textContent === "Accept correction",
  );
  await act(async () => accept?.click());

  expect(onConfirm).toHaveBeenCalledExactlyOnceWith(["i1.parse", "i1.match"]);
  act(() => root.unmount());
  host.remove();
});

it("holds a mark while a line is being edited, and lets go on Cancel or unmount", () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.open = false;
  };
  // jsdom has no scrollTo, which the edit form calls on its dialog.
  HTMLElement.prototype.scrollTo ??= () => {};
  const r = recipe();
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const click = (label: string) =>
    act(() => {
      const button = [...host.querySelectorAll("button")].find((b) => b.textContent === label);
      if (!button) throw new Error(`no ${label} button`);
      button.click();
    });
  expect(hasUnsavedInput()).toBe(false);
  act(() =>
    root.render(
      <ItemSheet
        item={reviewOf(r).get("i1")}
        recipe={r}
        collection={collection}
        disabled={false}
        onConfirm={vi.fn()}
        onEdit={vi.fn()}
        onClose={() => {}}
      />,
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
  host.remove();
  expect(hasUnsavedInput()).toBe(false);
});

describe("the line sheet's wording text", () => {
  const sheet = (r: Recipe, c: Collection, id = "i1") => {
    const item = reviewOf(r).get(id);
    if (!item) throw new Error(`no item ${id}`);
    const host = document.createElement("div");
    host.innerHTML = renderToStaticMarkup(
      <ItemSheet
        item={item}
        recipe={r}
        collection={c}
        disabled={false}
        onConfirm={() => {}}
        onEdit={vi.fn()}
        onClose={() => {}}
      />,
    );
    return host;
  };
  const said = (r: Recipe, c: Collection, id?: string) =>
    sheet(r, c, id).querySelector(".sheet-actions .wording-note")?.textContent;
  const buttons = (r: Recipe, c: Collection) =>
    [...sheet(r, c).querySelectorAll(".sheet-actions button")].map((b) => b.textContent);

  const WILL =
    "Later recipes will always match “chicken thighs” to bone-in chicken thigh, even if you undo. If that isn’t always right, edit the name first.";
  const NOT_YET = "“chicken thighs” isn’t Confirmed yet.";
  const AS_BONE_IN = "“chicken thighs” is Confirmed as bone-in chicken thigh.";
  const KEEPS = `${AS_BONE_IN} Confirming keeps boneless chicken thigh on this line only.`;

  const none = withWordings();
  const boneIn = withWordings(["chicken thighs", BONE_IN, true]);
  const unchecked = withLines({ i1: thighs() });
  const confirmed = withLines({
    i1: thighs({ parse: parse("chicken thighs", true), match: match(BONE_IN, true) }),
  });
  const boneless = withLines({ i1: thighs({ match: match(BONELESS, false) }) });
  // Accept correction takes the parse, and an ask that only an edit settles holds the match back.
  const held = [issueOn("i1.parse", "chicken thighs"), issueOn("i1.match")];

  it("says confirming an unconfirmed wording's match is for every later recipe", () => {
    expect(said(unchecked, none)).toBe(WILL);
    // What enrichment learned for the wording doesn't count until an editor confirms it.
    expect(said(unchecked, withWordings(["chicken thighs", BONELESS, false]))).toBe(WILL);
  });

  it("says the same for Accept correction", () => {
    const flagged = withLines({ i1: thighs() }, { issues: [issueOn("i1.parse", "thighs")] });
    expect(buttons(flagged, none)).toContain("Accept correction");
    expect(said(flagged, none)).toBe(WILL);
  });

  it("says only that the wording isn't Confirmed when confirming wouldn't confirm its match", () => {
    expect(said(confirmed, none)).toBe(NOT_YET);
    const asked = withLines({ i1: thighs() }, { issues: [issueOn("i1.conversion")] });
    expect(buttons(asked, none)).toEqual(["Close", "Edit"]);
    expect(said(asked, none)).toBe(NOT_YET);
    const matchDone = withLines({ i1: thighs({ match: match(BONE_IN, true) }) });
    expect(buttons(matchDone, none)).toContain("Confirm");
    expect(said(matchDone, none)).toBe(NOT_YET);
  });

  it("promises nothing when Accept correction leaves the match held back", () => {
    const r = withLines({ i1: thighs() }, { issues: held });
    expect(buttons(r, none)).toContain("Accept correction");
    expect(said(r, none)).toBe(NOT_YET);
  });

  it("says the wording is Confirmed for the line's Canonical Ingredient, whatever is left", () => {
    for (const r of [unchecked, confirmed, withLines({ i1: thighs() }, { issues: held })])
      expect(said(r, boneIn)).toBe(AS_BONE_IN);
  });

  it("says confirming keeps another Canonical Ingredient on this line only", () => {
    expect(said(boneless, boneIn)).toBe(KEEPS);
  });

  it("says only what the wording is Confirmed as when confirming wouldn't confirm the other", () => {
    const done = withLines({ i1: thighs({ match: match(BONELESS, true) }) });
    expect(said(done, boneIn)).toBe(AS_BONE_IN);
    const facts = { i1: thighs({ match: match(BONELESS, false) }) };
    expect(said(withLines(facts, { issues: held }), boneIn)).toBe(AS_BONE_IN);
  });

  it("reads an Our Version line's own facts, and the Original's for the Original's", () => {
    const r = withLines({ i1: thighs({ parse: parse("drumsticks") }) }, oursWith(thighs()));
    expect(said(r, none, "our_version.i1")).toBe(WILL);
    expect(said(r, none)).toContain("“drumsticks”");
    const done = oursWith(thighs({ match: match(BONE_IN, true) }));
    expect(said(withLines({ i1: thighs() }, done), none, "our_version.i1")).toBe(NOT_YET);
  });

  it("shows beside the new Canonical Ingredient note, each on its own", () => {
    const r = withLines({ i1: thighs({ match: match(NEW_CANONICAL, false) }) });
    const actions = sheet(r, none).querySelector(".sheet-actions");
    expect(actions?.querySelectorAll(".review-note")).toHaveLength(1);
    expect(actions?.querySelector(".review-note")?.textContent).toContain("is a new Canonical");
    expect(said(r, none)).toContain("to butter, even if you undo.");
  });

  it.each([
    ["no parse", { parse: null }],
    ["no match", { match: null }],
    ["a name that normalizes to nothing", { parse: parse("▢") }],
    ["a Canonical Ingredient the Collection lacks", { match: match("01K7TESTGONE", false) }],
  ])("shows nothing for a line with %s", (_, fields) => {
    expect(said(withLines({ i1: thighs(fields) }), none)).toBeUndefined();
  });

  it.each(["i3.substitutions", "s1", "difficulty"])("shows nothing for %s", (id) => {
    const r = recipe();
    const i3 = { ...r.facts.ingredients.i3, match: match(BONE_IN, false) } as never;
    r.facts.ingredients.i3 = i3;
    expect(said(r, none, "i3")).toContain("“flour”");
    expect(said(r, none, id)).toBeUndefined();
  });
});

describe("the review bar's wordings", () => {
  type Tab = "ingredients" | "steps" | "about";
  const bar = (r: Recipe, c: Collection, tab: Tab = "ingredients") => {
    const host = document.createElement("div");
    host.innerHTML = renderToStaticMarkup(
      <ReviewBar items={reviewOf(r)} tab={tab} recipe={r} collection={c} onConfirm={() => {}} />,
    );
    return host;
  };
  const line = (r: Recipe, c: Collection, tab?: Tab) =>
    bar(r, c, tab).querySelector(".review-bar-wordings")?.textContent;
  const named = (name: string) => thighs({ parse: parse(name) });
  const also = (wordings: string) => `Also confirms ${wordings} for later recipes.`;

  it("counts each wording the button newly confirms once", () => {
    const r = withLines({ i1: named("Thighs"), i2: named("thighs,"), i3: named("drumsticks") });
    expect(line(r, withWordings())).toBe(also("2 wordings"));
    expect(line(r, withWordings(["drumsticks", BONE_IN, false]))).toBe(also("2 wordings"));
  });

  it("leaves out Confirmed wordings, flagged lines, Confirmed matches and empty names", () => {
    const r = withLines(
      {
        i1: named("drumsticks"),
        i2: named("wings"),
        i3: thighs({ match: match(BONE_IN, true) }),
        i4: named("▢"),
        i5: named("breasts"),
      },
      { issues: [issueOn("i2.parse", "wings")] },
    );
    expect(line(r, withWordings(["breasts", BONELESS, true]))).toBe(also("1 wording"));
  });

  it("counts an Our Version line by its own name", () => {
    const r = withLines({ i1: named("thighs") }, oursWith(named("drumsticks")));
    expect(line(r, withWordings())).toBe(also("2 wordings"));
    expect(line(r, withWordings(["drumsticks", BONE_IN, true]))).toBe(also("1 wording"));
  });

  it("says nothing at zero, as on Steps and About", () => {
    const r = recipe();
    expect(line(r, withWordings())).toBeUndefined();
    const lines = { ...r.facts, ingredients: { i1: thighs() } };
    const all = recipe({ facts: lines, issues: [] });
    expect(line(all, withWordings())).toBe(also("1 wording"));
    expect(line(all, withWordings(), "steps")).toBeUndefined();
    expect(line(all, withWordings(), "about")).toBeUndefined();
    expect(line(all, withWordings(["chicken thighs", BONE_IN, true]))).toBeUndefined();
  });

  it("describes the button only while it shows", () => {
    const r = withLines({ i1: thighs() });
    const shown = bar(r, withWordings());
    const id = shown.querySelector("button")?.getAttribute("aria-describedby");
    expect(id).toBeTruthy();
    expect(shown.querySelector(".review-bar-wordings")?.id).toBe(id);
    const zero = bar(r, withWordings(["chicken thighs", BONE_IN, true])).querySelector("button");
    expect(zero).not.toBeNull();
    expect(zero?.hasAttribute("aria-describedby")).toBe(false);
  });
});
