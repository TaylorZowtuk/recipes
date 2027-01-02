import { describe, expect, it } from "vitest";
import type { Recipe } from "./api/client";
import {
  CHANGED_ELSEWHERE,
  CHANGED_NOT_REFRESHED,
  changeCount,
  type Draft,
  deleteOutcome,
  draftOf,
  draftOperations,
  editing,
  editOutcome,
  RATE_ALL,
  SAVED_NOT_REFRESHED,
  saveLabel,
  UNREACHABLE,
} from "./editRecipe";
import { ourDraftOf, removeItem } from "./ourVersionDraft";

const recipe = (fields: Partial<Recipe> = {}): Recipe =>
  ({
    id: "01K7TEST000000000000000001",
    version: 3,
    difficulty: { prep: 1, cook: 2, cleanup: 3 },
    tags: ["weeknight", "rice"],
    images: [{ id: "img1", width: 800, height: 600 }],
    preview: { image_id: "img1", focal_x: 0.5, focal_y: 0.5 },
    original: { ingredients: [{ id: "i1", text: "1 cup rice", component: null }], steps: [] },
    facts: { ingredients: {}, steps: {}, difficulty: null },
    our_version: null,
    ...fields,
  }) as Recipe;

const edited = (r: Recipe, change: Partial<Draft>): Draft => ({ ...draftOf(r), ...change });
const response = (status: number) => new Response(null, { status });

describe("draftOf", () => {
  it("starts from the recipe as it is, Tags as one comma-separated line", () => {
    expect(draftOf(recipe())).toEqual({
      difficulty: { prep: 1, cook: 2, cleanup: 3 },
      servings: "",
      tags: "weeknight, rice",
      preview: { image_id: "img1", focal_x: 0.5, focal_y: 0.5 },
      ours: ourDraftOf(recipe()),
    });
    expect(draftOf(recipe({ difficulty: null, tags: [], preview: null }))).toMatchObject({
      difficulty: {},
      tags: "",
      preview: null,
    });
  });
});

describe("a Suggested Difficulty", () => {
  // Enrichment's suggestion, in the recipe's facts; the editor hasn't set a Difficulty.
  const suggested = recipe({
    difficulty: null,
    facts: {
      ingredients: {},
      steps: {},
      difficulty: {
        prep: 2,
        cook: 1,
        cleanup: 1,
        provenance: "llm",
        confidence: 0.6,
        estimated: true,
        confirmed: false,
        confirmed_by: null,
        confirmed_at: null,
        confirm_batch: null,
      },
    },
  });

  it("isn't put in the draft as if the editor had set it", () => {
    expect(draftOf(suggested).difficulty).toEqual({});
  });

  it("isn't written by a save that leaves Difficulty alone", () => {
    const draft = edited(suggested, { tags: "soup" });
    expect(changeCount(suggested, draft)).toBe(1);
    expect(draftOperations(suggested, draft)).toEqual([{ op: "set_tags", tags: ["soup"] }]);
  });
});

describe("changeCount and draftOperations", () => {
  it("count Our Version as one change, sent after the others", () => {
    const r = recipe();
    const ours = removeItem(ourDraftOf(r), "ingredients", "i1");
    const draft = edited(r, { tags: "rice", ours });
    expect(changeCount(r, draft)).toBe(2);
    expect(draftOperations(r, draft)?.map((operation) => operation.op)).toEqual([
      "set_tags",
      "set_our_version",
    ]);
  });

  it("count nothing and send nothing for an untouched draft", () => {
    const r = recipe();
    expect(changeCount(r, draftOf(r))).toBe(0);
    expect(draftOperations(r, draftOf(r))).toEqual([]);
  });

  it("ignore retyped Tags that parse to the same list", () => {
    const r = recipe();
    const draft = edited(r, { tags: " weeknight ,rice, , Rice" });
    expect(changeCount(r, draft)).toBe(0);
    expect(draftOperations(r, draft)).toEqual([]);
  });

  it("send only what changed", () => {
    const r = recipe();
    const draft = edited(r, {
      tags: "weeknight, rice, quick",
      difficulty: { prep: 2, cook: 2, cleanup: 3 },
    });
    expect(changeCount(r, draft)).toBe(2);
    expect(draftOperations(r, draft)).toEqual([
      { op: "set_difficulty", difficulty: { prep: 2, cook: 2, cleanup: 3 } },
      { op: "set_tags", tags: ["weeknight", "rice", "quick"] },
    ]);
  });

  it("send a cleared Difficulty, no Tags and No photo as such", () => {
    const r = recipe();
    const draft = edited(r, { difficulty: {}, tags: "", preview: null });
    expect(changeCount(r, draft)).toBe(3);
    expect(draftOperations(r, draft)).toEqual([
      { op: "set_difficulty", difficulty: null },
      { op: "set_tags", tags: [] },
      { op: "set_preview", preview: null },
    ]);
  });

  it("count a moved Focal Point as a change to the Preview Photo", () => {
    const r = recipe();
    const preview = { image_id: "img1", focal_x: 0.3, focal_y: 0.5 };
    const draft = edited(r, { preview });
    expect(changeCount(r, draft)).toBe(1);
    expect(draftOperations(r, draft)).toEqual([{ op: "set_preview", preview }]);
  });

  it("count a part-rated Difficulty as a change, but send nothing until it's whole", () => {
    const r = recipe({ difficulty: null });
    const draft = edited(r, { difficulty: { prep: 2 } });
    expect(changeCount(r, draft)).toBe(1);
    expect(draftOperations(r, draft)).toBeUndefined();
  });
});

describe("servings", () => {
  const given = recipe();
  given.original.yield = { text: "Serves 4 to 5", servings: 4.5, unit: null };

  it("start as the editor's, never the Original's", () => {
    expect(draftOf(recipe({ servings: 6 })).servings).toBe("6");
    expect(draftOf(given).servings).toBe("");
    expect(draftOperations(given, edited(given, { tags: "soup" }))).toEqual([
      { op: "set_tags", tags: ["soup"] },
    ]);
  });

  it.each(["1", "6", " 1000 "])("are sent when set to %j", (servings) => {
    const draft = edited(given, { servings });
    expect(changeCount(given, draft)).toBe(1);
    expect(draftOperations(given, draft)).toEqual([
      { op: "set_servings", servings: Number(servings) },
    ]);
  });

  it("are sent as null when cleared, and not at all when unchanged", () => {
    const r = recipe({ servings: 6 });
    expect(draftOperations(r, edited(r, { servings: " " }))).toEqual([
      { op: "set_servings", servings: null },
    ]);
    expect(changeCount(r, edited(r, { servings: "06" }))).toBe(0);
    expect(draftOperations(r, edited(r, { servings: "06" }))).toEqual([]);
  });

  it.each(["0", "1001", "4.5", "-2", "1e2", "four"])("block the save as %j", (servings) => {
    const r = recipe({ servings: 6 });
    const draft = edited(r, { servings });
    expect(changeCount(r, draft)).toBe(1);
    expect(draftOperations(r, draft)).toBeUndefined();
    // The field says why, so Save has nothing to add, not even an earlier save's problem.
    expect(editing({ draft, problem: UNREACHABLE }, { type: "incomplete" })).toEqual({ draft });
  });
});

describe("saveLabel", () => {
  it("names how many changes Save sends", () => {
    expect(saveLabel(0)).toBe("Save 0 changes");
    expect(saveLabel(1)).toBe("Save 1 change");
    expect(saveLabel(3)).toBe("Save 3 changes");
  });
});

describe("editOutcome and deleteOutcome", () => {
  it("are the saved recipe on a 200, and deleted on a 204", () => {
    const saved = recipe({ version: 4 });
    expect(editOutcome({ data: saved, response: response(200) })).toEqual({
      kind: "saved",
      recipe: saved,
    });
    expect(deleteOutcome({ response: response(204) })).toEqual({ kind: "deleted" });
  });

  it("are a conflict on a 409 for a stale version", () => {
    const stale = { detail: "Version conflict: reload and try again" };
    expect(editOutcome({ error: stale, response: response(409) })).toEqual({ kind: "conflict" });
    expect(deleteOutcome({ error: stale, response: response(409) })).toEqual({
      kind: "conflict",
    });
  });

  it("are a conflict on a 404, when another device deleted the recipe", () => {
    const gone = { detail: "No such recipe" };
    expect(editOutcome({ error: gone, response: response(404) })).toEqual({ kind: "conflict" });
    expect(deleteOutcome({ error: gone, response: response(404) })).toEqual({
      kind: "conflict",
    });
  });

  it("are a failure on a 404 that isn't the API's JSON", () => {
    expect(editOutcome({ error: "Not Found", response: response(404) })).toEqual({
      kind: "failed",
    });
    expect(deleteOutcome({ response: response(404) })).toEqual({ kind: "failed" });
  });

  it("tell a signed-out editor from a failure", () => {
    const forbidden = { detail: "Editors only" };
    expect(editOutcome({ error: forbidden, response: response(403) })).toEqual({
      kind: "not-an-editor",
    });
    expect(deleteOutcome({ response: response(503) })).toEqual({ kind: "failed" });
  });

  it("say what the API refused on a 422, such as an Our Version line", () => {
    const refused = { detail: "Line i3 needs a Canonical Ingredient choice" };
    expect(editOutcome({ error: refused, response: response(422) })).toEqual({
      kind: "invalid",
      message: "Line i3 needs a Canonical Ingredient choice",
    });
  });

  it("say which line the API refused, by the id the draft gave it", () => {
    const refused = {
      detail: [{ msg: "Line new-1 needs an FDC food", part: "ingredients", id: "new-1" }],
    };
    expect(editOutcome({ error: refused, response: response(422) })).toEqual({
      kind: "invalid",
      message: "Line new-1 needs an FDC food",
      at: { part: "ingredients", id: "new-1" },
    });
  });
});

describe("a refusal's place", () => {
  it("is the step when the 422 names one", () => {
    const refused = { detail: [{ msg: "Step s3 is wrong", part: "steps", id: "s3" }] };
    const outcome = editOutcome({ error: refused, response: response(422) });
    expect(outcome).toMatchObject({ kind: "invalid", at: { part: "steps", id: "s3" } });
  });

  it("is nowhere when the 422 names a part that isn't one", () => {
    const refused = { detail: [{ msg: "Line i1 is wrong", part: "bogus", id: "i1" }] };
    expect(editOutcome({ error: refused, response: response(422) })).toEqual({
      kind: "invalid",
      message: "Line i1 is wrong",
    });
  });
});

describe("editing", () => {
  const r = recipe();
  const open = editing({ draft: null }, { type: "open", recipe: r });

  it("opens Edit with the recipe as the draft", () => {
    expect(open).toEqual({ draft: draftOf(r) });
  });

  it("keeps changes in the draft", () => {
    const changed = editing(open, { type: "change", change: { tags: "soup" } });
    expect(changed.draft).toEqual({ ...draftOf(r), tags: "soup" });
  });

  it("discards the draft on Cancel", () => {
    const changed = editing(open, { type: "change", change: { tags: "soup" } });
    expect(editing(changed, { type: "cancel" })).toEqual({ draft: null });
  });

  it("asks for a whole Difficulty, keeping the draft", () => {
    const partial = editing(open, { type: "change", change: { difficulty: { prep: 2 } } });
    expect(editing(partial, { type: "incomplete" })).toEqual({
      draft: partial.draft,
      problem: RATE_ALL,
    });
  });

  it("leaves Edit once saved", () => {
    expect(
      editing(open, {
        type: "settled",
        outcome: { kind: "saved", recipe: r },
        refreshed: true,
      }),
    ).toEqual({ draft: null });
  });

  it("says so when the save made the recipe Ready", () => {
    expect(
      editing(open, {
        type: "settled",
        outcome: { kind: "saved", recipe: r },
        refreshed: true,
        nowReady: true,
      }).notice,
    ).toBe("Saved. This recipe is now Ready, so it joins the Grocery List and fridge matching.");
  });

  it("leaves Edit once saved but says so when the Collection couldn't refresh", () => {
    expect(
      editing(open, {
        type: "settled",
        outcome: { kind: "saved", recipe: r },
        refreshed: false,
      }),
    ).toEqual({ draft: null, notice: SAVED_NOT_REFRESHED });
  });

  it("discards the draft on a conflict and says the newer version is showing", () => {
    const changed = editing(open, { type: "change", change: { tags: "soup" } });
    expect(
      editing(changed, { type: "settled", outcome: { kind: "conflict" }, refreshed: true }),
    ).toEqual({ draft: null, notice: CHANGED_ELSEWHERE });
  });

  it("doesn't claim the newer version shows when the Collection couldn't refresh", () => {
    const changed = editing(open, { type: "change", change: { tags: "soup" } });
    expect(
      editing(changed, { type: "settled", outcome: { kind: "conflict" }, refreshed: false }),
    ).toEqual({ draft: null, notice: CHANGED_NOT_REFRESHED });
  });

  it("keeps the draft when the save failed, to try again", () => {
    const failed = editing(open, {
      type: "settled",
      outcome: { kind: "failed" },
      refreshed: true,
    });
    expect(failed.draft).toEqual(open.draft);
    expect(failed.problem).toBe("Couldn’t reach Plateful. Try again.");
  });

  it("keeps the draft and shows what the API refused", () => {
    const refused = editing(open, {
      type: "settled",
      outcome: { kind: "invalid", message: "Line i3 needs a Canonical Ingredient choice" },
      refreshed: true,
    });
    expect(refused.draft).toEqual(open.draft);
    expect(refused.problem).toBe("Line i3 needs a Canonical Ingredient choice");
  });

  it("keeps where the refused line is until another problem replaces it", () => {
    const at = { part: "ingredients" as const, id: "i3" };
    const refused = editing(open, {
      type: "settled",
      outcome: { kind: "invalid", message: "Line i3 needs an FDC food", at },
      refreshed: true,
    });
    expect(refused.at).toEqual(at);
    const failed = editing(refused, {
      type: "settled",
      outcome: { kind: "failed" },
      refreshed: true,
    });
    expect(failed.at).toBeUndefined();
  });

  it("forgets where the refused line is once a whole Difficulty or a sign-in is asked for", () => {
    const at = { part: "ingredients" as const, id: "i3" };
    const refused = editing(open, {
      type: "settled",
      outcome: { kind: "invalid", message: "Line i3 needs an FDC food", at },
      refreshed: true,
    });
    expect(editing(refused, { type: "incomplete" }).at).toBeUndefined();
    const signedOut = editing(refused, {
      type: "settled",
      outcome: { kind: "not-an-editor" },
      refreshed: true,
    });
    expect(signedOut.at).toBeUndefined();
  });

  it("clears an old notice when Edit opens again", () => {
    const conflicted = editing(open, {
      type: "settled",
      outcome: { kind: "conflict" },
      refreshed: true,
    });
    expect(editing(conflicted, { type: "open", recipe: r })).toEqual({ draft: draftOf(r) });
  });
});
