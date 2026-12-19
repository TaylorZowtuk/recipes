import { test as base, expect, type Page } from "@playwright/test";

// The docs screenshots' `test`: every page gets a stand-in for Google's sign-in script, a clock
// stopped at NOW (so dates, the Demo and "this week" are the same on every run) and a check that
// nothing threw. Import `test` and `expect` from here, not from @playwright/test.

/** Wednesday 4 November 2026, noon: the week of Monday 2 November. */
export const NOW = new Date(2026, 10, 4, 12);

// Like Google's real script, it draws its button in an iframe whose document declares no colour
// scheme. Copied from screenshots/pages.spec.ts.
const fakeGoogle = `window.google = { accounts: { id: {
  initialize() {},
  renderButton(parent, options) {
    const dark = options.theme === "filled_black";
    const f = document.createElement("iframe");
    f.title = "Sign in with Google";
    f.style.cssText = "width:220px;height:52px;border:0";
    f.srcdoc = '<body style="margin:0;background:transparent"><button style="margin:6px;min-height:40px;padding:0 20px;border:1px solid '
      + (dark ? '#131314;background:#131314;color:#e3e3e3' : '#dadce0;background:#fff;color:#3c4043')
      + ';border-radius:20px;font:500 14px system-ui">Sign in with Google</button></body>';
    parent.replaceChildren(f);
  },
} } };`;

export const test = base.extend<{ page: Page }>({
  page: async ({ page }, use) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.route("https://accounts.google.com/gsi/client", (route) =>
      route.fulfill({ contentType: "text/javascript", body: fakeGoogle }),
    );
    await page.clock.setFixedTime(NOW);
    await use(page);
    // A route callback can still be in flight as a test ends, such as a sync poll.
    await page.unrouteAll({ behavior: "ignoreErrors" });
    expect(errors, "uncaught errors on the page").toEqual([]);
  },
});

export { expect };

/**
 * Signs this page's browser context in as an editor, with the local API's fake sign-in. Call it
 * before `page.goto`.
 */
export async function signInAsEditor(page: Page): Promise<void> {
  const response = await page.request.post("/api/session", {
    data: { credential: "fake:editor@example.com" },
  });
  expect(response.ok(), "fake editor sign-in").toBe(true);
}
