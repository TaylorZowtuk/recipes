import { useMemo, useRef, useState } from "react";
import { RecipeCard } from "./CollectionScreen";
import { useCollection } from "./collection";
import { fridgeHeldMatches, fridgeMatches, fridgeSuggestions } from "./fridge";
import { fridgeStore, useFridge } from "./fridgeStore";
import { CloseIcon, SearchIcon } from "./icons";
import { LoadFailed } from "./LoadFailed";
import { Screen } from "./Screen";
import { alphabetical } from "./titleSearch";

// The Fridge tab: a typeahead over the Canonical Ingredients and their wordings adds to this
// device's Fridge, shown as removable chips, and the Ready recipes that use any of it are listed
// by how much is missing. It reads only the cached Collection and device storage, so anyone can
// use it, offline too.
export function FridgeScreen() {
  const collection = useCollection();
  const fridge = useFridge();
  const [query, setQuery] = useState("");
  const search = useRef<HTMLInputElement>(null);
  const status = useRef<HTMLParagraphElement>(null);
  const loaded = collection.state === "ready" ? collection.value : undefined;
  const ingredients = loaded?.canonical_ingredients ?? [];
  const suggestions = loaded ? fridgeSuggestions(query, ingredients, loaded.wordings, fridge) : [];
  const alreadyHeld = loaded ? fridgeHeldMatches(query, ingredients, loaded.wordings, fridge) : [];
  const held = ingredients
    .filter((c) => fridge.has(c.id))
    .sort((a, b) => alphabetical(a.name, b.name));
  const groups = useMemo(
    () => (loaded ? fridgeMatches(loaded.cards, loaded.canonical_ingredients, fridge) : []),
    [loaded, fridge],
  );
  const shown = groups.reduce((n, group) => n + group.matches.length, 0);
  const q = query.trim();

  // Each change moves focus back to the search, since the button pressed is gone.
  const change = (apply: () => void) => {
    apply();
    search.current?.focus();
  };

  return (
    <Screen title="Fridge">
      <search className="search">
        <SearchIcon />
        <input
          ref={search}
          type="search"
          aria-label="Add an ingredient you have"
          placeholder="Add what you have"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </search>
      {suggestions.length > 0 && (
        <ul className="chips chips-wrap fridge-chips" aria-label="Suggestions">
          {suggestions.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                className="chip"
                aria-label={`Add ${c.name}`}
                onClick={() =>
                  change(() => {
                    fridgeStore.add(c.id);
                    setQuery("");
                  })
                }
              >
                + {c.name}
              </button>
            </li>
          ))}
        </ul>
      )}
      {/* Always rendered, so screen readers hear when nothing is left to add. */}
      <p role="status" className="screen-note">
        {loaded && q && suggestions.length === 0 && typeaheadNote(q, alreadyHeld)}
      </p>
      {held.length > 0 && (
        <div className="fridge-held">
          <ul className="chips chips-wrap" aria-label="In the Fridge">
            {held.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  className="chip chip-held"
                  aria-label={`Remove ${c.name}`}
                  onClick={() => change(() => fridgeStore.remove(c.id))}
                >
                  {c.name}
                  <CloseIcon />
                </button>
              </li>
            ))}
          </ul>
          <button
            type="button"
            className="text-button"
            onClick={() => change(() => fridgeStore.clear())}
          >
            Clear
          </button>
        </div>
      )}
      {/* Always rendered, so screen readers hear each change. */}
      <p ref={status} role="status" tabIndex={-1} className="result-count">
        {collection.state === "loading" && "Loading the Collection…"}
        {loaded && resultCount(fridge.size, shown)}
      </p>
      {collection.state === "failed" && (
        <LoadFailed
          what="The Collection"
          offline={collection.offline}
          retry={collection.retry}
          status={status}
        />
      )}
      {groups.map(({ label, matches }) => {
        const cards = (
          <ul className="card-grid" aria-label={label}>
            {matches.map(({ card, missing, swaps }) => (
              <li key={card.id}>
                <RecipeCard card={card}>
                  {(missing.length > 0 || swaps.length > 0) && (
                    <div className="fridge-notes">
                      {missing.length > 0 && <p>Missing: {missing.join(", ")}</p>}
                      {swaps.map((swap) => (
                        <p key={`${swap.have}/${swap.for}`} className="fridge-swap">
                          Have {swap.have} for {swap.for}
                        </p>
                      ))}
                    </div>
                  )}
                </RecipeCard>
              </li>
            ))}
          </ul>
        );
        return (
          <section key={label} className="fridge-group">
            <h2>{label}</h2>
            {/* The longest reach starts folded, so the closer matches lead. */}
            {label === "Missing 3+" ? (
              <details>
                <summary>
                  {matches.length === 1 ? "Show 1 recipe" : `Show ${matches.length} recipes`}
                </summary>
                {cards}
              </details>
            ) : (
              cards
            )}
          </section>
        );
      })}
    </Screen>
  );
}

function typeaheadNote(q: string, alreadyHeld: { name: string }[]): string {
  if (alreadyHeld.length === 0) return `No Canonical Ingredient matches “${q}”.`;
  const names = alreadyHeld.map((c) => c.name).join(", ");
  return `${names} ${alreadyHeld.length === 1 ? "is" : "are"} already in your Fridge.`;
}

function resultCount(held: number, shown: number): string {
  if (held === 0) return "Add what you have, and the recipes you can cook with it show here.";
  if (shown === 0) return "No Ready recipe uses what’s in your Fridge.";
  return shown === 1
    ? "1 recipe uses what’s in your Fridge"
    : `${shown} recipes use what’s in your Fridge`;
}
