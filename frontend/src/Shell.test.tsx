import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Card } from "./api/client";
import { Shell } from "./Shell";

const shown = {
  cards: [] as Card[],
  editor: false,
  queue: {
    changes: [] as unknown[],
    signIn: false,
    stalled: false,
    dropped: null as { count: number; reason?: string } | null,
  },
  online: true,
};
vi.mock("./collection", () => ({
  useCollection: () => ({ state: "ready", value: { cards: shown.cards } }),
  useSync: () => undefined,
}));
vi.mock("./session", () => ({
  useIsEditor: () => shown.editor,
  EditorOnly: ({ children }: { children: React.ReactNode }) => (shown.editor ? children : null),
}));
vi.mock("./online", () => ({ useOnline: () => shown.online }));
vi.mock("./AccountMenu", () => ({ AccountMenu: () => null }));
vi.mock("./weeks", () => ({
  useGroceryQueue: () => shown.queue,
  groceryQueue: { dismissDropped: () => {} },
}));

const card = (fields: Partial<Card>): Card => ({
  id: "01K7TEST000000000000000001",
  title: "Synthetic Test Noodles",
  site_name: null,
  stated_seconds: null,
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
  ...fields,
});

const render = () =>
  renderToStaticMarkup(
    <MemoryRouter initialEntries={["/week"]}>
      <Shell />
    </MemoryRouter>,
  );

describe("Shell", () => {
  beforeEach(() => {
    shown.queue = { changes: [], signIn: false, stalled: false, dropped: null };
    shown.online = true;
    shown.cards = [card({ needs_review: { open_issues: 1, unconfirmed: 1, flagged: 1 } })];
  });

  it("marks the Recipes tab with a dot for an editor while anything needs review", () => {
    shown.editor = true;
    const markup = render();
    expect(markup).toContain('class="place-dot"');
    expect(markup).toContain('Recipes<span class="visually-hidden">(needs review)</span>');
  });

  it("shows no dot once nothing needs review", () => {
    shown.editor = true;
    shown.cards = [card({})];
    expect(render()).not.toContain("place-dot");
  });

  it("mounts the timer dock, hidden with no timers", () => {
    expect(render()).toContain('<section class="timer-dock" aria-label="Timers" hidden="">');
  });

  it("shows a visitor no dot", () => {
    shown.editor = false;
    expect(render()).not.toContain("place-dot");
  });

  it("tells an editor how many changes are waiting, once a replay couldn't get through", () => {
    shown.editor = true;
    shown.queue.changes = [{}, {}, {}];
    shown.queue.stalled = true;
    expect(render()).toContain(
      '<p role="status" class="sync-banner">3 changes waiting to sync.</p>',
    );
  });

  it("says nothing of a change on its way while online, and says it's waiting while offline", () => {
    shown.editor = true;
    shown.queue.changes = [{}];
    expect(render()).toContain('<p role="status" class="sync-banner"></p>');
    shown.online = false;
    expect(render()).toContain(
      '<p role="status" class="sync-banner">Offline — ticks will sync later. 1 change waiting to sync.</p>',
    );
  });

  it("asks an editor the API refused to sign in, to sync them", () => {
    shown.editor = true;
    shown.queue = { changes: [{}], signIn: true, stalled: false, dropped: null };
    expect(render()).toContain(
      '1 change waiting to sync. <a href="/sign-in" data-discover="true">Sign in to sync them.</a>',
    );
  });

  it("asks someone whose session lapsed to sign in, and shows a visitor with nothing waiting nothing", () => {
    shown.editor = false;
    expect(render()).not.toContain("sync-banner");
    shown.queue.changes = [{}, {}];
    expect(render()).toContain(
      '2 changes waiting to sync. <a href="/sign-in" data-discover="true">Sign in to sync them.</a>',
    );
  });

  it("says when offline changes couldn't be saved", () => {
    shown.editor = true;
    shown.queue.dropped = { count: 2 };
    expect(render()).toContain("2 offline changes couldn’t be saved.");
  });

  it("says why the API refused the one change it dropped", () => {
    shown.editor = true;
    shown.queue.dropped = { count: 1, reason: "That Store Category is gone" };
    expect(render()).toContain("That Store Category is gone");
    expect(render()).not.toContain("couldn’t be saved");
  });
});
