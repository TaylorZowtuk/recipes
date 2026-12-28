import { isCookingModeOpen } from "./cookingMode";
import { timers } from "./timers";
import { hasUnsavedInput } from "./unsavedInput";

type Deps = { cooking: () => boolean; timers: () => number; unsaved: () => boolean };

const browserDeps: Deps = {
  cooking: isCookingModeOpen,
  timers: () => timers.snapshot().timers.length,
  unsaved: hasUnsavedInput,
};

// Whether the page may reload into a new build without losing anything: cooking mode is closed,
// the dock holds no Timer (running, paused or ringing, a Timer lives only in the page) and no
// screen has unsaved input.
export const isSafeMoment = (deps: Deps = browserDeps) =>
  !deps.cooking() && deps.timers() === 0 && !deps.unsaved();
