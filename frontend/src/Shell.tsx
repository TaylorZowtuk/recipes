import { useEffect, useMemo, useRef } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigationType } from "react-router";
import { AccountMenu } from "./AccountMenu";
import { useCollection, useSync } from "./collection";
import { droppedNotice } from "./groceryQueue";
import { FridgeIcon, RecipesIcon, SitesIcon, WeekIcon } from "./icons";
import { needsReview } from "./needsReview";
import { useOnline } from "./online";
import { focusTitle, hashTookFocus } from "./Screen";
import { EditorOnly, useIsEditor } from "./session";
import { syncStatus, waitingToSync } from "./syncStatus";
import { TimerDock } from "./TimerDock";
import { Toast } from "./Toast";
import { groceryQueue, useGroceryQueue } from "./weeks";

const tabs = [
  { to: "/recipes", label: "Recipes", icon: <RecipesIcon />, mark: <ReviewDot /> },
  { to: "/week", label: "Week", icon: <WeekIcon /> },
  { to: "/fridge", label: "Fridge", icon: <FridgeIcon /> },
  { to: "/sites", label: "Sites", icon: <SitesIcon /> },
];

// The permanent frame: the four places as a bottom tab bar on phones or a left rail on desktop,
// around whichever screen is open.
export function Shell() {
  const { key, hash } = useLocation();
  const navigationType = useNavigationType();
  const shownKey = useRef(key);

  // After each navigation, focus moves to the new screen's title, without scrolling the window, so
  // screen readers announce it. The first screen opened, and a navigation that replaces the screen
  // (the redirect from / or a tap on the current place), leave focus where it was, as does one to
  // a step that took focus, which the recipe's effect has done by now.
  useEffect(() => {
    if (shownKey.current === key) return;
    shownKey.current = key;
    if (navigationType === "REPLACE" || hashTookFocus(hash)) return;
    focusTitle();
  }, [key, hash, navigationType]);

  return (
    <div className="shell">
      <nav className="places" aria-label="Places">
        {tabs.map(({ to, label, icon, mark }) => (
          <NavLink key={to} to={to} className="place">
            {icon}
            <span>
              {label}
              {mark && <EditorOnly>{mark}</EditorOnly>}
            </span>
          </NavLink>
        ))}
        <AccountMenu placement="rail" />
      </nav>
      <SyncBanner />
      <Outlet />
      <TimerDock />
    </div>
  );
}

// An editor's slim banner when editing is off, as offline, and while Queued Changes wait to sync:
// offline, in a read-only mode, for sign-in, or once a replay couldn't get through. A change on its
// way while online isn't waiting, so a tick doesn't flash the banner. There's a link to sign in
// when the API asked for one. A visitor never queues, so changes waiting on a visitor's device are
// a lapsed editor's, who is asked to sign in too. An editor's status region stays mounted while
// empty, taking no room, so screen readers announce it when it fills. Changes the API refused for
// good are said in a toast, with the API's reason for one, whose height goes in
// --dropped-toast-height so a screen's own toast stacks above it. The banner's height goes in
// --sync-banner-height, so the account menu below it knows where it starts when the banner wraps.
function SyncBanner() {
  const editor = useIsEditor();
  const polled = { sync: useSync(), online: useOnline() };
  const status = editor && syncStatus(polled);
  const { changes, signIn, stalled, dropped } = useGroceryQueue();
  const held = !!status || signIn || stalled || !editor;
  const waiting = changes.length > 0 && held && waitingToSync(changes.length);
  const toast = useMemo(
    () => (dropped ? { text: droppedNotice(dropped.count, dropped.reason) } : null),
    [dropped],
  );
  const shown = editor || !!waiting;
  const banner = useRef<HTMLParagraphElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a banner shown anew is a new one to watch.
  useEffect(() => {
    const root = document.documentElement;
    const observer = new ResizeObserver(() =>
      root.style.setProperty("--sync-banner-height", `${banner.current?.offsetHeight ?? 0}px`),
    );
    if (banner.current) observer.observe(banner.current);
    return () => observer.disconnect();
  }, [shown]);
  const droppedRegion = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const region = droppedRegion.current?.firstElementChild;
    if (!(region instanceof HTMLElement)) return;
    const root = document.documentElement;
    const observer = new ResizeObserver(() =>
      root.style.setProperty("--dropped-toast-height", `${region.offsetHeight}px`),
    );
    observer.observe(region);
    return () => observer.disconnect();
  }, []);
  return (
    <>
      {shown && (
        <p ref={banner} role="status" className="sync-banner">
          {status}
          {status && waiting && " "}
          {waiting}
          {waiting && (signIn || !editor) && (
            <>
              {" "}
              <Link to="/sign-in">Sign in to sync them.</Link>
            </>
          )}
        </p>
      )}
      <div ref={droppedRegion} className="dropped-toast">
        <Toast toast={toast} onDone={groceryQueue.dismissDropped} />
      </div>
    </>
  );
}

// A dot on the Recipes tab while any card needs review, said as part of the tab's name.
function ReviewDot() {
  const collection = useCollection();
  if (collection.state !== "ready" || !collection.value.cards.some(needsReview)) return null;
  return (
    <>
      <span className="visually-hidden">(needs review)</span>
      <span className="place-dot" aria-hidden="true" />
    </>
  );
}
