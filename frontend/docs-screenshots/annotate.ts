import path from "node:path";
import type { Locator, Page } from "@playwright/test";

// Annotated screenshots for the docs site: `shot` draws a numbered callout on each element it's
// given, saves the page as docs/images/<name>.png and takes the callouts away again. The docs'
// prose refers to the numbers: "Tap Adjust (2)". See docs/develop/docs-screenshots.md.

export type Corner = "top-left" | "top-right" | "bottom-right" | "bottom-left";

export type Callout = {
  /** The element to outline. It must be visible when the shot is taken. */
  target: Locator;
  /** The badge's text: a number, a letter or a short word. */
  label: string | number;
  /** The corner of the outline the badge sits on. By default, the first one that fits. */
  corner?: Corner;
};

export type ShotOptions = {
  /** The whole page, not only the viewport: the viewport grows to the page's height for the shot. */
  fullPage?: boolean;
  /**
   * Only this element and `padding` CSS pixels around it, scrolled into view. If the viewport
   * can't show all of it, clear of the tab bar, the viewport grows to the page's height, as for
   * `fullPage`, and the tab bar is hidden for the shot.
   */
  element?: Locator;
  /** Around `element`, in CSS pixels. Default 16. */
  padding?: number;
};

type Box = { x: number; y: number; width: number; height: number };
type Placed = { box: Box; badge: Box; label: string };

const IMAGES = path.resolve(import.meta.dirname, "../../docs/images");
const OUTLINE_GAP = 4; // between the element and its outline
const BADGE = 28; // the badge's height, and its width for one character
const CORNERS: Corner[] = ["top-left", "top-right", "bottom-right", "bottom-left"];

/**
 * Saves docs/images/<name>.png with a numbered outline on each callout's target. With no callouts
 * it's a plain screenshot. Waits for fonts, images and animations first; waiting for the page's
 * data is the caller's job (expect the text that shows once it has arrived).
 */
export async function shot(
  page: Page,
  name: string,
  callouts: Callout[] = [],
  options: ShotOptions = {},
): Promise<string> {
  const file = path.join(IMAGES, `${name}.png`);
  await settle(page);

  // A full-page shot makes the viewport as tall as the page, so the tab bar and other fixed parts
  // stay where they belong (WebKit's own fullPage paints them mid-page), then puts it back. So does
  // an element shot whose element, scrolled into view, is still cut off by the viewport's edge or
  // hidden under the tab bar; that shot hides the tab bar.
  const viewport = page.viewportSize();
  const grow = async () => {
    if (!viewport) return;
    await page.evaluate(() => window.scrollTo(0, 0));
    const height = await page.evaluate(() => document.documentElement.scrollHeight);
    await page.setViewportSize({ width: viewport.width, height });
    await settle(page);
  };
  if (options.fullPage && !options.element) await grow();
  try {
    let clip: Box | undefined;
    if (options.element) {
      await options.element.scrollIntoViewIfNeeded();
      if (await hidden(options.element)) {
        await grow();
        // Grown, the element runs under the fixed tab bar, which would show in the clip's padding.
        await page.evaluate(() =>
          document.querySelector<HTMLElement>(".places")?.style.setProperty("visibility", "hidden"),
        );
        await options.element.scrollIntoViewIfNeeded();
      }
      clip = await clipAround(page, options.element, options.padding ?? 16);
    }
    const frame = clip ?? (await frameOf(page));
    const boxes: Box[] = [];
    for (const { target } of callouts) {
      const box = await target.boundingBox();
      if (!box) throw new Error(`Callout target is not visible: ${target}`);
      const outlined = outline(box);
      // Such as a chip scrolled sideways out of its row, or a card below the fold.
      if (!overlap(outlined, frame)) {
        throw new Error(`Callout target is outside the shot (scroll it into view): ${target}`);
      }
      boxes.push(outlined);
    }
    await page.evaluate(draw, place(callouts, boxes, frame));
    await page.screenshot({ path: file, clip, animations: "disabled", caret: "hide" });
  } finally {
    await page.evaluate(() => {
      document.getElementById("docs-callouts")?.remove();
      document.querySelector<HTMLElement>(".places")?.style.removeProperty("visibility");
    });
    if (viewport) await page.setViewportSize(viewport);
  }
  return file;
}

/** Waits for web fonts, every image (below the fold too) and running animations. */
export async function settle(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await document.fonts.ready;
    for (const image of document.images) image.loading = "eager";
  });
  await page.waitForFunction(() => Array.from(document.images).every((image) => image.complete));
  await page.evaluate(() =>
    Promise.all(document.getAnimations().map((a) => a.finished.catch(() => {}))),
  );
}

/** Whether the element's top or bottom edge is out of the viewport or under another element. */
async function hidden(element: Locator): Promise<boolean> {
  return element.evaluate((el) => {
    const box = el.getBoundingClientRect();
    const seen = (y: number) => {
      const hit = document.elementFromPoint(box.left + box.width / 2, y);
      return hit !== null && el.contains(hit);
    };
    return !seen(box.top + 1) || !seen(box.bottom - 1);
  });
}

async function clipAround(page: Page, element: Locator, padding: number): Promise<Box> {
  const box = await element.boundingBox();
  if (!box) throw new Error(`Shot element is not visible: ${element}`);
  const viewport = await frameOf(page);
  const x = Math.max(0, box.x - padding);
  const y = Math.max(0, box.y - padding);
  return {
    x,
    y,
    width: Math.min(viewport.width, box.x + box.width + padding) - x,
    height: Math.min(viewport.height, box.y + box.height + padding) - y,
  };
}

async function frameOf(page: Page): Promise<Box> {
  const size = await page.evaluate(() => ({
    width: window.innerWidth,
    height: window.innerHeight,
  }));
  return { x: 0, y: 0, ...size };
}

function outline(box: Box): Box {
  return {
    x: box.x - OUTLINE_GAP,
    y: box.y - OUTLINE_GAP,
    width: box.width + 2 * OUTLINE_GAP,
    height: box.height + 2 * OUTLINE_GAP,
  };
}

function overlap(a: Box, b: Box): number {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

function outside(badge: Box, frame: Box): number {
  return (
    Math.max(0, frame.x - badge.x) +
    Math.max(0, frame.y - badge.y) +
    Math.max(0, badge.x + badge.width - (frame.x + frame.width)) +
    Math.max(0, badge.y + badge.height - (frame.y + frame.height))
  );
}

// Each badge goes on a corner of its outline, centred on it: the first corner (or the one the
// callout names) that stays in the frame, clear of badges already placed and of other outlines.
// When none fits, the badge moves inside the outline's corner, then is pushed into the frame.
function place(callouts: Callout[], boxes: Box[], frame: Box): Placed[] {
  const placed: Placed[] = [];
  callouts.forEach((callout, i) => {
    const box = boxes[i] as Box;
    const label = String(callout.label);
    const width = Math.max(BADGE, 10 + 9 * label.length);
    const candidates = (callout.corner ? [callout.corner] : CORNERS).flatMap((corner, order) =>
      [false, true].map((inside) => {
        const right = corner.endsWith("right");
        const bottom = corner.startsWith("bottom");
        const cx = right ? box.x + box.width : box.x;
        const cy = bottom ? box.y + box.height : box.y;
        const x = inside ? (right ? cx - width : cx) : cx - width / 2;
        const y = inside ? (bottom ? cy - BADGE : cy) : cy - BADGE / 2;
        const badge = { x, y, width, height: BADGE };
        const score =
          1000 * outside(badge, frame) +
          10 * placed.reduce((sum, p) => sum + overlap(badge, p.badge), 0) +
          boxes.reduce((sum, other, j) => sum + (j === i ? 0 : overlap(badge, other)), 0) / 10 +
          order +
          (inside ? 5 : 0);
        return { badge, score };
      }),
    );
    const best = candidates.reduce((a, b) => (b.score < a.score ? b : a));
    const badge = {
      ...best.badge,
      x: Math.min(Math.max(best.badge.x, frame.x), frame.x + frame.width - width),
      y: Math.min(Math.max(best.badge.y, frame.y), frame.y + frame.height - BADGE),
    };
    placed.push({ box, badge, label });
  });
  return placed;
}

// Runs in the page. The overlay is a manual popover, which the top layer puts above the app's open
// <dialog> sheets.
function draw(placed: Placed[]) {
  const RED = "#E5484D";
  const overlay = document.createElement("div");
  overlay.id = "docs-callouts";
  overlay.setAttribute("aria-hidden", "true");
  overlay.popover = "manual";
  overlay.style.cssText =
    "pointer-events:none;margin:0;padding:0;border:0;background:transparent;overflow:visible;" +
    "position:fixed;inset:0;width:100vw;height:100vh;max-width:none;max-height:none";
  const px = (box: Box) =>
    `left:${box.x}px;top:${box.y}px;width:${box.width}px;height:${box.height}px;`;
  for (const { box, badge, label } of placed) {
    const outline = document.createElement("div");
    outline.style.cssText = `position:absolute;box-sizing:border-box;${px(box)}border:3px solid ${RED};border-radius:8px;box-shadow:0 0 0 2px #fff,0 0 6px 2px rgba(0,0,0,.35)`;
    const tag = document.createElement("div");
    tag.textContent = label;
    tag.style.cssText = `position:absolute;box-sizing:border-box;${px(badge)}border:2px solid #fff;border-radius:14px;background:${RED};color:#fff;font:700 15px/24px system-ui,-apple-system,"Segoe UI",sans-serif;text-align:center;box-shadow:0 1px 4px rgba(0,0,0,.5)`;
    overlay.append(outline, tag);
  }
  document.body.append(overlay);
  overlay.showPopover();
}
