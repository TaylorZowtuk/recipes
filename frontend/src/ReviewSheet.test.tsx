// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { ItemSheet } from "./ReviewSheet";
import { type EnrichmentIssue, reviewOf } from "./review";
import { collection, recipe } from "./review.fixtures";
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
