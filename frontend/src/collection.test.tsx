import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api, type Card, queueApi, type Recipe } from "./api/client";
import { engine, reloadCollection, rememberRecipe, useRecipe } from "./collection";
import { SCHEMA_VERSION } from "./schemaVersion";

// A session whose role the test sets, telling its subscribers.
const role = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  const role = {
    isEditor: false,
    set(isEditor: boolean) {
      role.isEditor = isEditor;
      for (const listener of listeners) listener();
    },
    session: {
      getSnapshot: () => ({ isEditor: role.isEditor }),
      subscribe: (listener: () => void) => void listeners.add(listener),
    },
  };
  return role;
});
vi.mock("./session", () => ({ session: role.session }));

const ID = "01K7TESTCOLLECTION00000001";
const recipe = (version: number) => ({ id: ID, version }) as Recipe;
const card = (recipe_version: number) => ({ id: ID, recipe_version }) as Card;

// What useRecipe reports on first render, before any load settles.
function Shown({ at }: { at: Card }) {
  const loaded = useRecipe(at);
  return loaded.state === "ready"
    ? `v${loaded.value.version}${loaded.newerLoading ? " newer loading" : ""}`
    : loaded.state;
}
const shown = (at: Card) => renderToStaticMarkup(<Shown at={at} />);

describe("useRecipe", () => {
  it("shows the card's version from memory", () => {
    rememberRecipe(recipe(1));
    expect(shown(card(1))).toBe("v1");
  });

  it("keeps the older version on screen while the card's newer one loads, and says so", () => {
    rememberRecipe(recipe(1));
    expect(shown(card(2))).toBe("v1 newer loading");
  });
});

describe("signing in", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("starts the full prefetch for an editor signing in after the Collection loaded", async () => {
    vi.useFakeTimers();
    const ids = ["01K7TESTSIGNIN000000000001", "01K7TESTSIGNIN000000000002"];
    const requests: string[] = [];
    vi.stubGlobal("fetch", async (path: string) => {
      requests.push(path);
      if (path === "/api/sync")
        return Response.json({ collection_version: 7, schema_version: SCHEMA_VERSION });
      if (path === "/api/v/collection/7")
        return Response.json({
          collection_version: 7,
          cards: ids.map((id) => ({ id, recipe_version: 1, preview: null })),
        });
      return Response.json({ id: path, version: 1 });
    });

    await engine.collection();
    await vi.runAllTimersAsync();
    await engine.settled();
    expect(requests.filter((path) => path.startsWith("/api/v/recipes/"))).toEqual([]);

    role.set(true);
    await vi.runAllTimersAsync();
    await engine.settled();
    expect(requests.filter((path) => path.startsWith("/api/v/recipes/"))).toEqual(
      ids.map((id) => `/api/v/recipes/${id}/1/${SCHEMA_VERSION}`),
    );
  });
});

describe("watched weeks", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
    role.set(false);
  });

  it("asks after this week and next for an editor, and after no week for a visitor", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 11, 2, 12));
    const polls: string[] = [];
    vi.stubGlobal("fetch", async (path: string) => {
      if (path.startsWith("/api/sync")) polls.push(path);
      return new Response(null, { status: 500 });
    });
    role.set(true);
    await engine.poll().catch(() => {});
    role.set(false);
    await engine.poll().catch(() => {});
    expect(polls).toEqual(["/api/sync?weeks=2026-11-30&weeks=2026-12-07", "/api/sync"]);
  });
});

describe("reloadCollection", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("counts a bundle the API redirected to a newer version as reloaded", async () => {
    vi.stubGlobal("fetch", async (path: string) => {
      if (path.split("?")[0] === "/api/sync")
        return Response.json({ collection_version: 20, schema_version: SCHEMA_VERSION });
      if (path === "/api/v/collection/20") {
        // Another device wrote between the poll and the bundle, so the API redirected to 21.
        const response = Response.json({ collection_version: 21, cards: [] });
        return Object.defineProperty(response, "url", {
          value: "http://localhost/api/v/collection/21",
        });
      }
      return new Response(null, { status: 500 });
    });

    expect(await reloadCollection()).toBe(true);
    expect((await engine.collection()).collection_version).toBe(21);
    await engine.settled();
  });
});

describe("an edit refused as throttled or by a server error", () => {
  afterEach(() => vi.restoreAllMocks());

  const MONDAY = "2026-11-30";
  // Records each poll, which never answers.
  const spyOnPolls = () => vi.spyOn(engine, "refresh").mockReturnValue(new Promise(() => {}));
  const refused = (status: number) => ({
    baseUrl: "https://plateful.test",
    fetch: async () => new Response(null, { status }),
  });

  it("polls at once", async () => {
    for (const status of [429, 500, 503]) {
      const refresh = spyOnPolls();
      await api.PATCH("/api/weeks/{monday}", {
        params: { path: { monday: MONDAY } },
        body: { version: 1, operations: [] },
        ...refused(status),
      });
      expect(refresh, `status ${status}`).toHaveBeenCalledOnce();
      vi.restoreAllMocks();
    }
  });

  it("doesn't poll for a read, or for a Queued Change, which a poll would replay", async () => {
    const refresh = spyOnPolls();
    await api.GET("/api/weeks/{monday}", { params: { path: { monday: MONDAY } }, ...refused(500) });
    await queueApi.POST("/api/weeks/{monday}/ticks", {
      params: { path: { monday: MONDAY } },
      body: { op: "tick", tick: "c:onion|count:3" },
      ...refused(500),
    });
    await queueApi.PUT("/api/weeks/{monday}/extras/{extra_id}", {
      params: { path: { monday: MONDAY, extra_id: "01K7TESTEXTRA0000000000001" } },
      body: { text: "lemons", canonical_id: null, store_category_id: "produce" },
      ...refused(503),
    });
    expect(refresh).not.toHaveBeenCalled();
  });
});
