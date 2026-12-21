import { useEffect } from "react";

// Whether a screen holds typed input it hasn't saved. While one does, the page doesn't reload into
// a new build, which would lose it.
let marks = 0;

export const hasUnsavedInput = () => marks > 0;

/** Marks unsaved input until the returned release is called; a second call does nothing. */
export function markUnsavedInput(): () => void {
  marks += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    marks -= 1;
  };
}

/** Holds a mark while `active`, letting go when it turns false or the screen goes. */
export function useUnsavedInput(active: boolean) {
  useEffect(() => (active ? markUnsavedInput() : undefined), [active]);
}
