import { expect, it, vi } from "vitest";
import { openCookingMode } from "./cookingMode";
import { isSafeMoment } from "./safeMoment";
import { timers } from "./timers";
import { markUnsavedInput } from "./unsavedInput";

vi.mock("./timerSound", () => ({ unlockSound: () => {}, ring: () => {} }));

const clear = { cooking: () => false, timers: () => 0, unsaved: () => false };

it("is a safe moment only with cooking mode closed, no Timer in the dock and no unsaved input", () => {
  expect(isSafeMoment(clear)).toBe(true);
  expect(isSafeMoment({ ...clear, cooking: () => true })).toBe(false);
  expect(isSafeMoment({ ...clear, timers: () => 1 })).toBe(false);
  expect(isSafeMoment({ ...clear, unsaved: () => true })).toBe(false);
});

it("reads cooking mode, the Timer dock and unsaved input by default", () => {
  expect(isSafeMoment()).toBe(true);

  const close = openCookingMode();
  expect(isSafeMoment()).toBe(false);
  close();

  const release = markUnsavedInput();
  expect(isSafeMoment()).toBe(false);
  release();

  timers.start({
    recipeId: "r1",
    recipeTitle: "Synthetic Test Beans",
    stepId: "s1",
    stepNumber: 1,
    position: 0,
    written: "10 minutes",
    lowS: 600,
    highS: 600,
  });
  timers.pause("r1/s1/0");
  // A paused Timer still counts: a reload would lose it.
  expect(isSafeMoment()).toBe(false);
  timers.cancel("r1/s1/0");
  expect(isSafeMoment()).toBe(true);
});
