import type { CanonicalIngredient } from "./api/client";
import { alphabetical, byTitle, titleMatches } from "./titleSearch";

/** The fridge index the API writes onto each card, from the recipe's effective lines. */
export type FridgeIndex = {
  needs: { c: string; subs: string[] }[];
  optional: string[];
  unresolved: string[];
};

/** The parts of a card fridge matching reads. Cards stored before the index have none. */
export type FridgeCard = {
  id: string;
  title: string;
  status: "pending" | "awaiting_review" | "ready";
  fridge?: FridgeIndex | null;
};

type Ingredient = Pick<CanonicalIngredient, "id" | "name" | "pantry_staple">;

export type Swap = { have: string; for: string };

export type FridgeMatch<C extends FridgeCard = FridgeCard> = {
  card: C;
  /** Needs had exactly or by a held swap, plus optional lines in the Fridge. A Pantry Staple swap is no match. */
  matches: number;
  /** The names of needs not had, in the card's order, then unresolved lines as written. */
  missing: string[];
  swaps: Swap[];
};

export type FridgeGroup<C extends FridgeCard = FridgeCard> = {
  label: "Nothing missing" | "Missing 1" | "Missing 2" | "Missing 3+";
  matches: FridgeMatch<C>[];
};

const LABELS = ["Nothing missing", "Missing 1", "Missing 2", "Missing 3+"] as const;

/**
 * The Ready cards that use at least one Fridge ingredient, ranked by fewest missing, most matches,
 * fewest swaps and title, under the groups that have any. Pantry Staples are neither missing nor
 * matches; a need is had by its exact Canonical Ingredient, else a held Confirmed substitute, else a
 * Confirmed substitute that is a Pantry Staple (a swap, not a match), never its family.
 */
export function fridgeMatches<C extends FridgeCard>(
  cards: readonly C[],
  canonicalIngredients: readonly Ingredient[],
  fridge: ReadonlySet<string> | readonly string[],
): FridgeGroup<C>[] {
  const held = new Set(fridge);
  const byId = new Map(canonicalIngredients.map((c) => [c.id, c]));
  const name = (id: string) => byId.get(id)?.name ?? id;
  const staple = (id: string) => byId.get(id)?.pantry_staple === true;

  const found: FridgeMatch<C>[] = [];
  for (const card of cards) {
    if (card.status !== "ready" || !card.fridge) continue;
    let matches = 0;
    const missing: string[] = [];
    const swaps: Swap[] = [];
    for (const { c, subs } of card.fridge.needs) {
      if (staple(c)) continue;
      if (held.has(c)) {
        matches++;
        continue;
      }
      // A held non-staple substitute is a match; a staple one is always had but matches nothing.
      const sub = subs.find((s) => held.has(s) && !staple(s));
      const have = sub ?? subs.find(staple);
      if (have === undefined) missing.push(name(c));
      else swaps.push({ have: name(have), for: name(c) });
      if (sub !== undefined) matches++;
    }
    matches += card.fridge.optional.filter((id) => !staple(id) && held.has(id)).length;
    missing.push(...card.fridge.unresolved);
    if (matches > 0) found.push({ card, matches, missing, swaps });
  }

  found.sort(
    (a, b) =>
      a.missing.length - b.missing.length ||
      b.matches - a.matches ||
      a.swaps.length - b.swaps.length ||
      byTitle(a.card, b.card),
  );
  const groups = LABELS.map((label) => ({ label, matches: [] as FridgeMatch<C>[] }));
  for (const match of found) groups[Math.min(match.missing.length, 3)]?.matches.push(match);
  return groups.filter((g) => g.matches.length > 0);
}

const SHOWN_SUGGESTIONS = 6;

/** The Canonical Ingredients among `list` whose name, or any wording of them, contains the query: name matches first, then wording matches, each alphabetical. */
function queryMatches<I extends Pick<CanonicalIngredient, "id" | "name">>(
  query: string,
  list: readonly I[],
  wordings: readonly { wording: string; canonical_id: string }[],
): I[] {
  if (!query.trim()) return [];
  const byName = (a: I, b: I) => alphabetical(a.name, b.name);
  const named = list.filter((c) => titleMatches(c.name, query)).sort(byName);
  const worded = new Set(
    wordings.filter((w) => titleMatches(w.wording, query)).map((w) => w.canonical_id),
  );
  const viaWording = list.filter((c) => worded.has(c.id) && !named.includes(c)).sort(byName);
  return [...named, ...viaWording];
}

/** The Canonical Ingredients not yet in the Fridge that match the query, at most a handful. */
export function fridgeSuggestions<I extends Pick<CanonicalIngredient, "id" | "name">>(
  query: string,
  canonicalIngredients: readonly I[],
  wordings: readonly { wording: string; canonical_id: string }[],
  fridge: ReadonlySet<string> | readonly string[],
): I[] {
  const held = new Set(fridge);
  const offered = canonicalIngredients.filter((c) => !held.has(c.id));
  return queryMatches(query, offered, wordings).slice(0, SHOWN_SUGGESTIONS);
}

/** The Canonical Ingredients already in the Fridge that match the query, matched as fridgeSuggestions does. */
export function fridgeHeldMatches<I extends Pick<CanonicalIngredient, "id" | "name">>(
  query: string,
  canonicalIngredients: readonly I[],
  wordings: readonly { wording: string; canonical_id: string }[],
  fridge: ReadonlySet<string> | readonly string[],
): I[] {
  const held = new Set(fridge);
  return queryMatches(
    query,
    canonicalIngredients.filter((c) => held.has(c.id)),
    wordings,
  );
}
