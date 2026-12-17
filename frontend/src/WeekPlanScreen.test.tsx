// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Card, Recipe, WeekPlan } from "./api/client";
import { DaySheet } from "./DaySheet";
import { parse, recipe } from "./review.fixtures";
import { WeekPlanScreen } from "./WeekPlanScreen";
import { dayLabel } from "./weekDates";

// Planning a recipe from the Week tab and from its day sheet, tapped through in a DOM, on a
// Wednesday. `loading` is the recipe being read.
const MONDAY = "2026-11-23";
const THU = dayLabel(MONDAY, 3);

const fake = vi.hoisted(() => ({
  edits: [] as unknown[],
  days: [] as unknown[][],
  loading: undefined as Promise<unknown> | undefined,
  resolve: (_: unknown) => {},
  reject: (_: unknown) => {},
  cards: [] as unknown[],
}));
vi.mock("./collection", () => ({
  useCollection: () => ({ state: "ready", value: { cards: fake.cards } }),
  loadRecipe: () => fake.loading,
}));
vi.mock("./weeks", () => {
  const week = (monday: string) => ({
    plan: { week_start: monday, days: fake.days },
    failed: false,
    writing: false,
    retry: () => {},
  });
  const edits = () => ({
    edit: async (operations: unknown) => void fake.edits.push(operations),
    busy: () => {},
    toast: null,
    dismiss: () => {},
  });
  return {
    useToday: () => "2026-11-25",
    useWeek: week,
    useWeekEdit: edits,
    useWeekSource: (monday: string) => ({ ...week(monday), ...edits(), blocked: null }),
  };
});
vi.mock("./session", () => ({ useIsEditor: () => true }));
vi.mock("./RecipeFields", () => ({ PAUSED: "", useEditBlock: () => null }));
vi.mock("./AccountMenu", () => ({ AccountMenu: () => null }));

const card = { id: "01K7TEST000000000000000001", title: "Synthetic Spice Blend" } as Card;
const entry = {
  entry_id: "e1",
  recipe_id: card.id,
  recipe_title: card.title,
  amount: { kind: "batch", quantity: 3, unit: "tbsp" },
} as WeekPlan["days"][number][number];

// A synthetic blend of two equal parts by volume, with no default Batch Size.
function blend(): Recipe {
  const r = recipe({ status: "ready" });
  const lines = ["2 parts paprika", "2 parts cumin"].map((text, n) => ({
    id: `i${n + 1}`,
    text,
    component: null,
  }));
  r.original = { ...r.original, ingredients: lines, amounts: "ratio", ratio_basis: "volume" };
  r.facts.ingredients = Object.fromEntries(
    lines.map(({ id, text }) => [
      id,
      { parse: parse(text, true, "parts"), match: null, conversion: null, substitutions: null },
    ]),
  );
  return r;
}

let root: Root;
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
beforeEach(() => {
  fake.edits = [];
  fake.days = [[], [], [], [], [], [], []];
  fake.cards = [card];
  fake.loading = new Promise((resolve, reject) => Object.assign(fake, { resolve, reject }));
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const render = (screen: ReactNode) =>
  act(() => root.render(<MemoryRouter initialEntries={["/week"]}>{screen}</MemoryRouter>));
const button = (name: string | RegExp) => {
  const found = [...host.querySelectorAll("button")].find((b) => {
    const label = b.getAttribute("aria-label") ?? b.textContent ?? "";
    return typeof name === "string" ? label === name : name.test(label);
  });
  if (!found) throw new Error(`No button ${name}`);
  return found;
};
const tap = (name: string | RegExp) => act(() => button(name).click());
const settle = (recipe: Recipe) => act(async () => fake.resolve(recipe));
const fail = () => act(async () => fake.reject(new Error("offline")));
const typeAmount = (text: string) =>
  act(() => {
    const input = host.querySelector("dialog[open] input") as HTMLInputElement;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
const sheet = () => host.querySelector("dialog[open]");
const batch = (quantity: number) => ({ kind: "batch", quantity, unit: "tbsp" });

function pickForThursday() {
  render(<WeekPlanScreen />);
  tap(`+ Add to ${THU}`);
  act(() => (host.querySelector(".picker-row") as HTMLButtonElement).click());
}
const weekBusy = () => button(/^\+ Add to Thu/).getAttribute("aria-disabled") === "true";

describe("a recipe picked on the Week tab", () => {
  it("asks for a blend's Batch Size, naming it once, and places it at that", async () => {
    pickForThursday();
    expect(weekBusy()).toBe(true);
    await settle(blend());
    expect(weekBusy()).toBe(false);
    expect(sheet()?.textContent).toContain(`How much to make on ${THU}?`);
    expect(sheet()?.querySelector("legend")?.className).toBe("visually-hidden");
    typeAmount("6");
    tap(`Add to ${THU}`);
    expect(fake.edits).toEqual([[{ op: "place", day: 3, recipe_id: card.id, amount: batch(6) }]]);
  });

  it.each(["0.0009", "10001", "0", "lots"])("says what to type instead of %s", async (text) => {
    pickForThursday();
    await settle(blend());
    typeAmount(text);
    tap(`Add to ${THU}`);
    expect(sheet()?.querySelector('[role="alert"]')?.textContent).toBe(
      "Type how much to make, from 0.001 to 10,000, such as 6, 1.5 or 1 1/2.",
    );
    expect(fake.edits).toEqual([]);
  });

  it.each([
    ["a blend to ask about", blend()],
    ["an ordinary recipe", recipe({ status: "ready" })],
  ])("is dropped when the week changes while it loads: %s", async (_, loaded) => {
    pickForThursday();
    tap("Next week");
    expect(weekBusy()).toBe(false);
    await settle(loaded);
    expect(sheet()).toBeNull();
    expect(fake.edits).toEqual([]);
  });

  it("still goes on the day when another tab is opened while it loads", async () => {
    pickForThursday();
    render(<p>Another tab</p>);
    await settle(recipe({ status: "ready" }));
    expect(fake.edits).toEqual([[{ op: "place", day: 3, recipe_id: card.id }]]);
  });

  it("goes on the day with no amount when it can't be loaded, leaving the week usable", async () => {
    pickForThursday();
    await fail();
    expect(fake.edits).toEqual([[{ op: "place", day: 3, recipe_id: card.id }]]);
    expect(weekBusy()).toBe(false);
  });
});

describe("the day sheet", () => {
  const open = () => render(<DaySheet recipe={card} onClose={() => {}} />);

  it("still adds the blend when the day gains it while the Batch Size is asked for", async () => {
    open();
    await settle(blend());
    tap(`Add ${card.title} to ${THU}`);
    expect(sheet()?.querySelector("legend")?.className).toBe("");
    typeAmount("6");
    fake.days = fake.days.map((entries, day) => (day === 3 ? [entry] : entries));
    open();
    tap(`Add to ${THU}`);
    expect(fake.edits).toEqual([[{ op: "place", day: 3, recipe_id: card.id, amount: batch(6) }]]);
  });

  it("adds a recipe that can't be loaded with no amount", async () => {
    open();
    await fail();
    tap(`Add ${card.title} to ${THU}`);
    expect(fake.edits).toEqual([[{ op: "place", day: 3, recipe_id: card.id }]]);
  });
});
