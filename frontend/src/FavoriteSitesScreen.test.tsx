// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CountedSite } from "./api/client";
import { FavoriteSitesScreen, SiteRow } from "./FavoriteSitesScreen";
import { hasUnsavedInput } from "./unsavedInput";

// The Favorite Sites the screen shows, and whether this device's person is an editor.
const shown: {
  sites?: CountedSite[];
  editor: boolean;
  offline?: boolean;
} = { editor: false };
vi.mock("./collection", () => ({
  useCollection: () =>
    shown.sites
      ? { state: "ready", value: { favorite_sites: { version: 1, sites: shown.sites } } }
      : { state: "failed", notFound: false, retry: () => {} },
  useSync: () => undefined,
}));
vi.mock("./session", () => ({
  useIsEditor: () => shown.editor,
  EditorOnly: ({ children }: { children: React.ReactNode }) => (shown.editor ? children : null),
}));
vi.mock("./online", () => ({ useOnline: () => !shown.offline }));
vi.mock("./AccountMenu", () => ({ AccountMenu: () => null }));

const KITCHEN: CountedSite = {
  id: "01K7TEST0000000000000000F1",
  name: "Synthetic Kitchen",
  address: "https://kitchen.example.com/",
  note: "Weeknight dinners.",
  recipe_count: 3,
};
const BAKES: CountedSite = {
  id: "01K7TEST0000000000000000F2",
  name: "Synthetic Bakes",
  address: "https://bakes.example.com/bread",
  note: "",
  recipe_count: 1,
};

const render = () =>
  renderToStaticMarkup(
    <MemoryRouter>
      <FavoriteSitesScreen />
    </MemoryRouter>,
  );

beforeEach(() => {
  shown.sites = [KITCHEN, BAKES];
  shown.editor = false;
  shown.offline = false;
});

describe("FavoriteSitesScreen", () => {
  it("lists each site's name, address as a new-tab link, note and recipe count, in order", () => {
    const html = render();
    expect(html.indexOf("Synthetic Kitchen")).toBeLessThan(html.indexOf("Synthetic Bakes"));
    expect(html).toContain('href="https://kitchen.example.com/"');
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toContain("Weeknight dinners.");
    expect(html).toContain("3 recipes");
    expect(html).toContain("1 recipe<");
  });

  it("says so when there are no sites", () => {
    shown.sites = [];
    expect(render()).toContain("No Favorite Sites yet.");
  });

  it("says when the Collection couldn't load", () => {
    shown.sites = undefined;
    expect(render()).toContain("The Favorite Sites couldn’t be loaded.");
  });

  it("gives a visitor no way to edit or add", () => {
    const html = render();
    expect(html).not.toContain(">Edit<");
    expect(html).not.toContain("Add a recipe from this site");
  });

  it("gives an editor Edit and Add a recipe from this site", () => {
    shown.editor = true;
    const html = render();
    expect(html).toContain(">Edit<");
    expect(html.match(/Add a recipe from this site/g)).toHaveLength(2);
  });

  it("turns both off while offline, and says why", () => {
    shown.editor = true;
    shown.offline = true;
    const html = render();
    expect(html.match(/<button[^>]*disabled/g)).toHaveLength(3);
    expect(html).toContain("You’re offline. Edit the Favorite Sites once you’re back online.");
  });

  describe("a Draft's row", () => {
    const row = (name: string) =>
      renderToStaticMarkup(
        <SiteRow
          site={{ key: KITCHEN.id, name, address: KITCHEN.address, note: "" }}
          count={undefined}
          legend={KITCHEN.name}
          canMoveUp
          canMoveDown
          dispatch={() => {}}
        />,
      );
    const buttons = (html: string) =>
      [...html.matchAll(/<button[^>]*>(.*?)<\/button>/g)].map(([, label]) =>
        label?.replace(/<[^>]*>/g, ""),
      );

    it("names the site in its buttons, as the Draft has it", () => {
      expect(buttons(row("Mine"))).toEqual(["Move up Mine", "Move down Mine", "Delete Mine"]);
    });

    it("falls back to the legend while the name is blank", () => {
      const named = KITCHEN.name;
      expect(buttons(row("  "))).toEqual([
        `Move up ${named}`,
        `Move down ${named}`,
        `Delete ${named}`,
      ]);
    });
  });
});

describe("FavoriteSitesScreen's unsaved input", () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

  it("holds a mark while Edit has a change, and lets go on Cancel or unmount", () => {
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
    expect(hasUnsavedInput()).toBe(false);
    act(() =>
      root.render(
        <MemoryRouter>
          <FavoriteSitesScreen />
        </MemoryRouter>,
      ),
    );
    click("Edit");
    expect(hasUnsavedInput()).toBe(false);
    click("Add a site");
    expect(hasUnsavedInput()).toBe(true);
    click("Cancel");
    expect(hasUnsavedInput()).toBe(false);
    click("Edit");
    click("Add a site");
    expect(hasUnsavedInput()).toBe(true);
    act(() => root.unmount());
    host.remove();
    expect(hasUnsavedInput()).toBe(false);
  });
});
