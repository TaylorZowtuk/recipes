// @vitest-environment jsdom
import { act, createRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, type CanonicalIngredient } from "./api/client";
import { AddExtra, SUGGEST_PAUSE_MS } from "./GroceryListScreen";
import { hasUnsavedInput } from "./unsavedInput";

const CATEGORIES = [
  { id: "produce", name: "Produce" },
  { id: "household", name: "Household" },
];
const BASIL = { id: "basil", name: "basil", store_category_id: "produce" } as CanonicalIngredient;

describe("adding an Extra, as an editor types it", () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  let root: Root;
  let host: HTMLDivElement;
  const onAdd = vi.fn(async () => true);
  const suggest = vi.spyOn(api, "POST");
  const answer = (store_category_id: string | null) =>
    suggest.mockImplementation((async () => ({
      data: { store_category_id },
      response: new Response(null, { status: 200 }),
    })) as never);
  const asked = () =>
    (suggest.mock.calls as unknown as [string, { body: { text: string } }][]).map(
      ([path, options]) => [path, options.body.text],
    );
  beforeEach(() => {
    onAdd.mockClear();
    suggest.mockReset();
    answer("household");
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  const open = ({ suggest = true, knows = ["basil"] } = {}) =>
    act(() =>
      root.render(
        <AddExtra
          categories={CATEGORIES}
          match={(text) => (knows.includes(text) ? { ...BASIL, name: text } : null)}
          suggest={suggest}
          working={false}
          field={createRef()}
          onFocus={() => {}}
          onAdd={onAdd}
        />,
      ),
    );
  const type = (value: string) =>
    act(() => {
      const input = host.querySelector("input");
      if (!input) throw new Error("no field");
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  const pick = (value: string) =>
    act(() => {
      const select = host.querySelector("select");
      if (!select) throw new Error("no dropdown");
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set?.call(
        select,
        value,
      );
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
  const add = () => act(async () => host.querySelector("button")?.click());
  const dropdown = () => host.querySelector("select");
  const said = () => host.querySelector('[role="status"]')?.textContent;
  // Lets the pause pass and the suggestion arrive.
  const settle = () => act(() => new Promise((done) => setTimeout(done, SUGGEST_PAUSE_MS + 100)));

  it("asks for a Store Category once typing pauses and has it chosen, so one Add saves it", async () => {
    open();
    type("dish soap");
    expect(asked()).toEqual([]);
    await settle();
    expect(asked()).toEqual([["/api/extras/store-category", "dish soap"]]);
    expect(host.querySelector("label[for$=-category]")?.textContent).toBe(
      "Store Category for “dish soap”",
    );
    expect(dropdown()?.value).toBe("household");
    await add();
    expect(onAdd.mock.calls).toEqual([
      [{ text: "dish soap", canonical_id: null, store_category_id: "household" }],
    ]);
  });

  it("says which Store Category it suggested, while the field keeps focus", async () => {
    open();
    host.querySelector("input")?.focus();
    type("dish soap");
    expect(said()).toBe("");
    await settle();
    expect(said()).toBe("Suggested Store Category for “dish soap”: Household");
    expect(document.activeElement).toBe(host.querySelector("input"));
    pick("produce");
    expect(said()).toBe("");
  });

  it("says nothing without a suggestion", async () => {
    answer(null);
    open();
    type("dish soap");
    await settle();
    expect(said()).toBe("");
    await add();
    expect(said()).toBe("");
  });

  it("asks only for the text typing paused on", async () => {
    open();
    type("dish");
    type("dish soap");
    await settle();
    expect(asked()).toEqual([["/api/extras/store-category", "dish soap"]]);
  });

  it("drops a suggestion once the text changes", async () => {
    open();
    type("dish soap");
    await settle();
    answer(null);
    type("dish soap refill");
    expect(dropdown()).toBeNull();
    await settle();
    expect(dropdown()).toBeNull();
  });

  it.each([
    ["rejects", () => suggest.mockRejectedValue(new TypeError("offline"))],
    [
      "answers an error",
      () =>
        suggest.mockImplementation((async () => ({
          data: undefined,
          error: { detail: "throttled" },
          response: new Response(null, { status: 503 }),
        })) as never),
    ],
  ])("doesn't keep an earlier suggestion when asking again %s", async (_, fail) => {
    open();
    type("dish soap");
    await settle();
    expect(dropdown()?.value).toBe("household");
    fail();
    type("dish sponge");
    await settle();
    type("dish soap");
    expect(dropdown()).toBeNull();
    await settle();
    expect(dropdown()).toBeNull();
  });

  it("drops the Store Category the editor picked once the text changes", async () => {
    answer(null);
    open();
    type("dish soap");
    await settle();
    await add();
    pick("produce");
    type("dish soap refill");
    await settle();
    expect(dropdown()).toBeNull();
    await add();
    expect(onAdd).not.toHaveBeenCalled();
    expect(dropdown()?.value).toBe("");
  });

  it.each([
    ["no suggestion", () => answer(null)],
    ["a suggestion outside the categories", () => answer("bakery")],
    [
      "a failed call",
      () =>
        suggest.mockImplementation((async () => ({
          error: "x",
          response: new Response(null, { status: 500 }),
        })) as never),
    ],
    ["a network failure", () => suggest.mockRejectedValue(new TypeError("offline"))],
  ])("with %s, asks for a Store Category only on Add, as before", async (_, given) => {
    given();
    open();
    type("dish soap");
    await settle();
    expect(dropdown()).toBeNull();
    await add();
    expect(onAdd).not.toHaveBeenCalled();
    expect(dropdown()?.value).toBe("");
  });

  it("keeps a Store Category the editor picked over a later suggestion", async () => {
    let answerLate = () => {};
    suggest.mockImplementation(
      (() =>
        new Promise((done) => {
          answerLate = () =>
            done({ data: { store_category_id: "household" }, response: new Response(null) });
        })) as never,
    );
    open();
    type("dish soap");
    await settle();
    await add();
    pick("produce");
    await act(async () => answerLate());
    expect(dropdown()?.value).toBe("produce");
    await add();
    expect(onAdd.mock.calls).toEqual([
      [{ text: "dish soap", canonical_id: null, store_category_id: "produce" }],
    ]);
  });

  it("doesn't ask about text the wording cache knows", async () => {
    open();
    type("basil");
    await settle();
    expect(asked()).toEqual([]);
  });

  // The Grocery List passes suggest={false} in a Demo, offline and while paused.
  it("doesn't ask when it isn't to suggest", async () => {
    open({ suggest: false });
    type("dish soap");
    await settle();
    expect(asked()).toEqual([]);
    expect(dropdown()).toBeNull();
  });

  it("keeps a suggestion on screen when it stops suggesting before Add", async () => {
    open();
    type("dish soap");
    await settle();
    dropdown()?.focus();
    open({ suggest: false });
    await settle();
    expect(asked()).toHaveLength(1);
    expect(dropdown()?.value).toBe("household");
    expect(document.activeElement).toBe(dropdown());
    expect(said()).toBe("Suggested Store Category for “dish soap”: Household");
    await add();
    expect(onAdd.mock.calls).toEqual([
      [{ text: "dish soap", canonical_id: null, store_category_id: "household" }],
    ]);
  });

  it("keeps a suggestion without asking again when it suggests again", async () => {
    open();
    type("dish soap");
    await settle();
    dropdown()?.focus();
    open({ suggest: false });
    await settle();
    answer(null);
    open();
    await settle();
    expect(asked()).toHaveLength(1);
    expect(dropdown()?.value).toBe("household");
    expect(document.activeElement).toBe(dropdown());
  });

  it("asks again about text it had no answer for when it suggests again", async () => {
    suggest.mockRejectedValue(new TypeError("offline"));
    open();
    type("dish soap");
    await settle();
    expect(dropdown()).toBeNull();
    open({ suggest: false });
    await settle();
    answer("household");
    open();
    await settle();
    expect(asked()).toHaveLength(2);
    expect(dropdown()?.value).toBe("household");
  });

  it("drops a suggestion once the wording cache knows the text", async () => {
    open();
    type("dish soap");
    await settle();
    open({ knows: ["basil", "dish soap"] });
    expect(dropdown()).toBeNull();
    expect(said()).toBe("");
  });

  it("holds a mark while text is typed, and lets go once it's added or the field goes", async () => {
    expect(hasUnsavedInput()).toBe(false);
    open();
    expect(hasUnsavedInput()).toBe(false);
    type("basil");
    expect(hasUnsavedInput()).toBe(true);
    await add();
    expect(hasUnsavedInput()).toBe(false);
    type("basil");
    expect(hasUnsavedInput()).toBe(true);
    act(() => root.unmount());
    expect(hasUnsavedInput()).toBe(false);
  });
});
