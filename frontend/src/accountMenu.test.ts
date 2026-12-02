import { describe, expect, it, vi } from "vitest";
import { accountMenuItems, signOutAsking, signOutQuestion } from "./accountMenu";

const labels = (isEditor: boolean) => accountMenuItems(isEditor).map((item) => item.label);

describe("the account menu", () => {
  it("offers a visitor Kitchen settings and sign-in", () => {
    expect(labels(false)).toEqual(["Kitchen settings", "Sign in"]);
  });

  it("offers an editor Add a recipe, Kitchen settings and sign-out", () => {
    expect(labels(true)).toEqual(["Add a recipe", "Kitchen settings", "Sign out"]);
  });

  it("links to each screen, and signs out in place", () => {
    expect(accountMenuItems(true)).toEqual([
      { label: "Add a recipe", to: "/add" },
      { label: "Kitchen settings", to: "/kitchen-settings" },
      { label: "Sign out", action: "sign-out" },
    ]);
    expect(accountMenuItems(false)).toEqual([
      { label: "Kitchen settings", to: "/kitchen-settings" },
      { label: "Sign in", to: "/sign-in" },
    ]);
  });
});

describe("signing out", () => {
  it("asks first how many changes haven't synced", () => {
    expect(signOutQuestion(1)).toBe("1 change hasn’t synced and will be lost. Sign out anyway?");
    expect(signOutQuestion(3)).toBe("3 changes haven’t synced and will be lost. Sign out anyway?");
  });

  const setup = (signedOut: boolean, answer = true) => ({
    ask: vi.fn(() => answer),
    signOut: vi.fn(async () => signedOut),
    forget: vi.fn(),
  });

  it("doesn't ask with nothing waiting, and forgets the queue and Week Plans once signed out", async () => {
    const deps = setup(true);
    expect(await signOutAsking({ waiting: 0, ...deps })).toBe(true);
    expect(deps.ask).not.toHaveBeenCalled();
    expect(deps.forget).toHaveBeenCalledOnce();
  });

  it("stays signed in, keeping everything, when the editor says no", async () => {
    const deps = setup(true, false);
    expect(await signOutAsking({ waiting: 3, ...deps })).toBeUndefined();
    expect(deps.ask).toHaveBeenCalledWith(
      "3 changes haven’t synced and will be lost. Sign out anyway?",
    );
    expect(deps.signOut).not.toHaveBeenCalled();
    expect(deps.forget).not.toHaveBeenCalled();
  });

  it("signs out when the editor says yes, and keeps everything when sign-out fails", async () => {
    const yes = setup(true);
    expect(await signOutAsking({ waiting: 2, ...yes })).toBe(true);
    expect(yes.forget).toHaveBeenCalledOnce();
    const offline = setup(false);
    expect(await signOutAsking({ waiting: 2, ...offline })).toBe(false);
    expect(offline.forget).not.toHaveBeenCalled();
  });
});
