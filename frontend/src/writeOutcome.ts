import type { Sync } from "./api/client";

// What an API write answered, as `api` returns it.
export type Answer<T> = { data?: T; error?: unknown; response: Response };

// Why the API refused a write.
export type WriteRefusal = { kind: "conflict" | "not-an-editor" | "failed" };

// The API's JSON error body, or undefined when something else answered, such as the WAF.
export function apiError(error: unknown): object | undefined {
  return typeof error === "object" && error !== null ? error : undefined;
}

// What became of a Queued Change sent again, from its answer, undefined when the network failed. A
// 2xx is `saved`. A server error, throttling or the WAF's 403 may pass, so it's `retry`. The API's
// 403 means the editor has to sign in. Any other refusal won't change on a retry, so it's `drop`.
export function replayOutcome(
  answer: Answer<unknown> | undefined,
): "saved" | "retry" | "sign-in" | "drop" {
  if (!answer) return "retry";
  const { status } = answer.response;
  if (answer.response.ok) return "saved";
  if (status === 403) return writeRefusal(answer).kind === "not-an-editor" ? "sign-in" : "retry";
  return status >= 400 && status < 500 && status !== 429 ? "drop" : "retry";
}

// A 409 from the API is a conflict. A 403 is not-an-editor only when the body is the API's JSON:
// the WAF's rate-limit block is a 403 too.
export function writeRefusal({ error, response }: Answer<unknown>): WriteRefusal {
  const body = apiError(error);
  if (response.status === 409 && body) return { kind: "conflict" };
  if (response.status === 403 && body && "detail" in body) return { kind: "not-an-editor" };
  return { kind: "failed" };
}

// A write at a recipe's version: a 404 from the API is a conflict too, since another device
// deleted the recipe, and like a stale version it calls for reloading, not retrying.
export function versionedRefusal(answer: Answer<unknown>): WriteRefusal {
  return answer.response.status === 404 && apiError(answer.error)
    ? { kind: "conflict" }
    : writeRefusal(answer);
}

// How a batched list edit went.
export type BatchOutcome = { kind: "saved" } | { kind: "invalid"; message: string } | WriteRefusal;

// What a 422 says: an HTTPException's detail, or the first of a validation error's.
export function refusalMessage(error: unknown): string | undefined {
  const detail = (apiError(error) as { detail?: string | { msg: string }[] } | undefined)?.detail;
  return Array.isArray(detail) ? detail[0]?.msg : detail;
}

// What the API answered a PATCH of a whole list, such as the Favorite Sites.
export function batchOutcome(answer: Answer<unknown>): BatchOutcome {
  if (answer.response.status === 200 && answer.data) return { kind: "saved" };
  const message = answer.response.status === 422 && refusalMessage(answer.error);
  return message ? { kind: "invalid", message } : writeRefusal(answer);
}

// Every write but a Grocery Item's tick and an Extra's is never queued, so they're off offline and
// in the read-only modes, which behave like offline: the API read-only, or its last sync poll
// failed online, as when the kill switch tripped. Null while open, and before the first poll answers.
export function editBlock(
  online: boolean,
  sync: Sync | null | undefined,
): "offline" | "paused" | null {
  if (!online) return "offline";
  return sync === null || sync?.read_only ? "paused" : null;
}
