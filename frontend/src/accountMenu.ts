import { changeCount } from "./groceryQueue";

// What the account button's menu offers, by role.
export type AccountMenuItem = { label: string } & ({ to: string } | { action: "sign-out" });

export function accountMenuItems(isEditor: boolean): AccountMenuItem[] {
  const settings = { label: "Kitchen settings", to: "/kitchen-settings" };
  return isEditor
    ? [{ label: "Add a recipe", to: "/add" }, settings, { label: "Sign out", action: "sign-out" }]
    : [settings, { label: "Sign in", to: "/sign-in" }];
}

// What sign-out asks first while Queued Changes wait to sync, which it discards.
export const signOutQuestion = (waiting: number) =>
  `${changeCount(waiting)} ${waiting === 1 ? "hasn’t" : "haven’t"} synced and will be lost. Sign out anyway?`;

// Signs out, asking first while changes wait to sync, and once signed out forgets them and the Week
// Plans with `forget`. Says whether it signed out, or nothing when the editor chose to stay.
export async function signOutAsking({
  waiting,
  ask,
  signOut,
  forget,
}: {
  waiting: number;
  ask: (question: string) => boolean;
  signOut: () => Promise<boolean>;
  forget: () => void;
}): Promise<boolean | undefined> {
  if (waiting > 0 && !ask(signOutQuestion(waiting))) return undefined;
  const signedOut = await signOut();
  if (signedOut) forget();
  return signedOut;
}
