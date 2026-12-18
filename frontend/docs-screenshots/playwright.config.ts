import path from "node:path";
import { defineConfig, devices } from "@playwright/test";

// The docs site's annotated screenshots (`make docs-screenshots`), against the same local build
// as `make e2e`: FastAPI on the seeded moto stack and the Vite preview. Each image is made once: a
// test runs on the phone unless it's tagged @desktop, and then only on the desktop. Every spec
// shares one API, so the specs that save recipes (WRITES) run last: the other shots then always
// show the seeded Collection alone, whichever specs run.
const root = path.resolve(import.meta.dirname, "../..");

const settings = {
  serviceWorkers: "block", // in WebKit, page.route stops seeing requests once one registers
  reducedMotion: "reduce",
  colorScheme: "light",
  locale: "en-US",
  timezoneId: "UTC",
} as const;
const phone = { ...devices["iPhone 15"], deviceScaleFactor: 2, ...settings };
const desktop = { ...devices["Desktop Chrome"], ...settings };
const WRITES = /adding\.spec\.ts/;

export default defineConfig({
  testDir: ".",
  forbidOnly: !!process.env.CI,
  reporter: "list",
  use: { baseURL: "http://127.0.0.1:4173", trace: "retain-on-failure" },
  projects: [
    {
      name: "phone",
      grepInvert: /@desktop/,
      testIgnore: WRITES,
      use: phone,
    },
    {
      name: "desktop",
      grep: /@desktop/,
      testIgnore: WRITES,
      use: desktop,
    },
    {
      name: "phone-writes",
      grepInvert: /@desktop/,
      testMatch: WRITES,
      dependencies: ["phone", "desktop"],
      use: phone,
    },
    {
      name: "desktop-writes",
      grep: /@desktop/,
      testMatch: WRITES,
      dependencies: ["phone", "desktop"],
      use: desktop,
    },
  ],
  webServer: [
    {
      command: "uv run --locked python -m recipes.e2e_server",
      cwd: path.join(root, "backend"),
      url: "http://127.0.0.1:8787/api/sync",
      reuseExistingServer: false,
    },
    {
      command: "pnpm exec vite build && pnpm exec vite preview --host 127.0.0.1 --strictPort",
      cwd: path.join(root, "frontend"),
      url: "http://127.0.0.1:4173",
      reuseExistingServer: false,
    },
  ],
});
