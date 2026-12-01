import type { Page } from "@playwright/test";

// The real API moves the Collection version on every write, and the PWA reads a bundle only at a
// version it doesn't hold. So `/api/sync`'s version moves whenever `state()` changes or `move()` is
// called, and the bundle at any such version is the real one with `patch` applied.
export async function stubCollection(
  page: Page,
  state: () => unknown,
  patch: (collection: Record<string, unknown>) => Record<string, unknown>,
  paused: () => boolean,
) {
  const MOVES = 1000;
  let moves = 0;
  let seen = JSON.stringify(state());
  await page.route("**/api/sync*", async (route) => {
    const now = JSON.stringify(state());
    if (now !== seen) [seen, moves] = [now, moves + 1];
    const response = await route.fetch();
    const sync = await response.json();
    await route.fulfill({
      response,
      json: {
        ...sync,
        collection_version: sync.collection_version * MOVES + moves,
        read_only: sync.read_only || paused(),
      },
    });
  });
  await page.route("**/api/v/collection/*", async (route) => {
    const url = new URL(route.request().url());
    const version = Number(url.pathname.split("/").at(-1));
    url.pathname = `/api/v/collection/${Math.floor(version / MOVES)}`;
    const response = await route.fetch({ url: url.toString() });
    const collection = await response.json();
    await route.fulfill({ response, json: { ...patch(collection), collection_version: version } });
  });
  return { move: () => (moves += 1) };
}
