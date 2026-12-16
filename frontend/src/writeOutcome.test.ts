import { describe, expect, it } from "vitest";
import type { Sync } from "./api/client";
import { batchOutcome, editBlock, replayOutcome } from "./writeOutcome";

describe("editBlock", () => {
  const open: Sync = { collection_version: 3, schema_version: 1, read_only: null, weeks: null };

  it("is nothing online with the API open, or while sync is still loading", () => {
    expect(editBlock(true, open)).toBeNull();
    expect(editBlock(true, undefined)).toBeNull();
  });

  it("is offline without a network, whatever sync said", () => {
    expect(editBlock(false, open)).toBe("offline");
    expect(editBlock(false, { ...open, read_only: "updating" })).toBe("offline");
  });

  it("is paused while the API is read-only", () => {
    expect(editBlock(true, { ...open, read_only: "updating" })).toBe("paused");
  });

  it("is paused online once the last sync poll failed, as when the kill switch tripped", () => {
    expect(editBlock(true, null)).toBe("paused");
  });
});

const answer = (status: number, body: { data?: object; error?: unknown }) => ({
  ...body,
  response: new Response(null, { status }),
});

describe("batchOutcome", () => {
  it("is saved on a 200", () => {
    expect(batchOutcome(answer(200, { data: { version: 2, sites: [] } })).kind).toBe("saved");
  });

  it("is a conflict on the API's 409", () => {
    expect(batchOutcome(answer(409, { error: { detail: "stale" } })).kind).toBe("conflict");
  });

  it("is not-an-editor on the API's 403, and failed on the WAF's", () => {
    expect(batchOutcome(answer(403, { error: { detail: "no" } })).kind).toBe("not-an-editor");
    expect(batchOutcome(answer(403, { error: "<html>" })).kind).toBe("failed");
  });

  it("carries the server's message on a 422", () => {
    expect(
      batchOutcome(answer(422, { error: { detail: "Two sites are on the same host" } })),
    ).toEqual({
      kind: "invalid",
      message: "Two sites are on the same host",
    });
  });

  it("carries the first message of a validation 422", () => {
    expect(
      batchOutcome(answer(422, { error: { detail: [{ msg: "Too long" }, { msg: "Other" }] } })),
    ).toEqual({ kind: "invalid", message: "Too long" });
  });

  it("is failed on a 422 with no message", () => {
    expect(batchOutcome(answer(422, { error: "<html>" })).kind).toBe("failed");
  });
});

describe("replayOutcome", () => {
  const answer = (status: number, error?: unknown) => ({
    error,
    response: new Response(null, { status }),
  });

  it("is saved on a 2xx", () => {
    expect(replayOutcome({ data: {}, response: new Response(null, { status: 200 }) })).toBe(
      "saved",
    );
  });

  it("retries after a lost network, a server error, throttling or the WAF's 403", () => {
    expect(replayOutcome(undefined)).toBe("retry");
    expect(replayOutcome(answer(500, { detail: "Internal" }))).toBe("retry");
    expect(replayOutcome(answer(503))).toBe("retry");
    expect(replayOutcome(answer(429))).toBe("retry");
    expect(replayOutcome(answer(403))).toBe("retry");
  });

  it("asks to sign in on the API's 403", () => {
    expect(replayOutcome(answer(403, { detail: "Only an editor can do that" }))).toBe("sign-in");
  });

  it("drops a change any other 4xx refuses", () => {
    expect(replayOutcome(answer(404, { detail: "No such week" }))).toBe("drop");
    expect(replayOutcome(answer(422, { detail: "Extras are full" }))).toBe("drop");
    expect(replayOutcome(answer(400))).toBe("drop");
  });
});
