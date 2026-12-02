import { describe, expect, it } from "vitest";
import type { Sync } from "./api/client";
import { syncStatus, waitingToSync } from "./syncStatus";

const open: Sync = { collection_version: 3, schema_version: 1, read_only: null, weeks: null };

describe("syncStatus", () => {
  it("says nothing while editing is open", () => {
    expect(syncStatus({ sync: open, online: true })).toBeNull();
  });

  it("says nothing before the first poll answers", () => {
    expect(syncStatus({ sync: undefined, online: true })).toBeNull();
  });

  it("warns that editing is paused while the app is updating", () => {
    expect(syncStatus({ sync: { ...open, read_only: "updating" }, online: true })).toBe(
      "Updating — editing is back in a few minutes.",
    );
  });

  it("says ticks will sync later when the phone is offline", () => {
    expect(syncStatus({ sync: null, online: false })).toBe("Offline — ticks will sync later.");
    expect(syncStatus({ sync: open, online: false })).toBe("Offline — ticks will sync later.");
  });

  it("says editing is paused when the API is unreachable but the network is up", () => {
    expect(syncStatus({ sync: null, online: true })).toBe("Editing is paused.");
  });
});

describe("waitingToSync", () => {
  it("counts the changes waiting, one or several", () => {
    expect(waitingToSync(1)).toBe("1 change waiting to sync.");
    expect(waitingToSync(3)).toBe("3 changes waiting to sync.");
  });
});
