// Whether cooking mode is open. It is one part of the safe moment (safeMoment.ts): while it is
// open the page doesn't reload into a new build under the cook; a later return or poll does.
let opened = 0;

export const isCookingModeOpen = () => opened > 0;

/** Marks cooking mode open until the returned release is called; a second call does nothing. */
export function openCookingMode(): () => void {
  opened += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    opened -= 1;
  };
}
