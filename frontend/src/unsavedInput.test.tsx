// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it } from "vitest";
import { hasUnsavedInput, markUnsavedInput, useUnsavedInput } from "./unsavedInput";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it("has unsaved input while any mark is unreleased, and each release counts once", () => {
  expect(hasUnsavedInput()).toBe(false);
  const first = markUnsavedInput();
  const second = markUnsavedInput();
  expect(hasUnsavedInput()).toBe(true);
  first();
  first();
  expect(hasUnsavedInput()).toBe(true);
  second();
  expect(hasUnsavedInput()).toBe(false);
});

function Editor({ active }: { active: boolean }) {
  useUnsavedInput(active);
  return null;
}

it("holds a mark while the screen says it has unsaved input, and lets go on change or unmount", () => {
  const root = createRoot(document.createElement("div"));
  act(() => root.render(<Editor active={false} />));
  expect(hasUnsavedInput()).toBe(false);
  act(() => root.render(<Editor active />));
  expect(hasUnsavedInput()).toBe(true);
  act(() => root.render(<Editor active={false} />));
  expect(hasUnsavedInput()).toBe(false);
  act(() => root.render(<Editor active />));
  act(() => root.unmount());
  expect(hasUnsavedInput()).toBe(false);
});
