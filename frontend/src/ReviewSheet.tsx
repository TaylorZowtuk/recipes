import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { assumedScale } from "./adjust";
import { decimal, formatAmount } from "./amount";
import type { Collection, Recipe } from "./api/client";
import { DifficultyMeters } from "./DifficultyMeters";
import { confirmedWording, lineName, type Wordings } from "./factEdits";
import { canEdit, ItemEditForm, type SaveEdit } from "./ItemEditForm";
import { reviewCounts } from "./needsReview";
import type { Mark, ReviewItem, ReviewTab } from "./review";
import {
  acceptable,
  confirmableOn,
  confirmedBy,
  confirmLabel,
  editInOurVersion,
  itemRecipe,
  lineWording,
  reviewLeft,
  uncheckedOn,
  wordingsConfirmedOn,
} from "./review";
import { Sheet } from "./Sheet";
import { useUnsavedInput } from "./unsavedInput";

// What the recipe view needs to show an editor Review Items: each item by id, opening one, the
// ids of the unconfirmed Canonical Ingredients, whose lines it marks new, and whether it shows Our
// Version, whose own items then show on its lines and steps.
export type ReviewTarget = {
  items: Map<string, ReviewItem>;
  open: (id: string) => void;
  newCanonicals: Set<string>;
  ours?: boolean;
};

const MARK_TEXT: Record<Mark, string> = {
  unchecked: "Unchecked",
  flagged: "Flagged",
  confirmed: "Confirmed",
};

// An empty circle, a flag or a tick, which screen readers hear as the word.
export function ReviewMark({ mark, shown = false }: { mark: Mark; shown?: boolean }) {
  return (
    <span className={`review-mark review-mark-${mark}`}>
      <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
        {mark === "unchecked" && <circle cx="8" cy="8" r="6" />}
        {mark === "flagged" && <path d="M4 15V2h8l-2 3.5L12 9H5.5" />}
        {mark === "confirmed" && <path d="M3 8.5l3.2 3.2L13 4.5" />}
      </svg>
      {shown ? MARK_TEXT[mark] : <span className="visually-hidden">{MARK_TEXT[mark]}: </span>}
    </span>
  );
}

// A Review Item as a button that opens its sheet, its mark before what it shows.
export function ReviewButton({
  item,
  review,
  children,
}: {
  item: ReviewItem;
  review: ReviewTarget;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className={`review-item review-item-${item.mark}`}
      aria-haspopup="dialog"
      onClick={() => review.open(item.id)}
    >
      <ReviewMark mark={item.mark} />
      <span className="review-item-body">{children}</span>
    </button>
  );
}

// Above the tab bar: what is left to review on this tab, counted and worded as the card does; and
// Confirm N on this tab, which takes every unchecked item and never a flagged one, and how many
// wordings that confirms for later recipes, a line that also describes the button to a screen
// reader. Nothing shows once the tab has nothing left.
export function ReviewBar({
  items,
  tab,
  recipe,
  collection,
  onConfirm,
  disabled = false,
  note,
}: {
  items: Map<string, ReviewItem>;
  tab: ReviewTab;
  recipe: Recipe;
  collection: Wordings;
  onConfirm: (factIds: string[]) => void;
  disabled?: boolean;
  note?: ReactNode;
}) {
  const wordingsId = useId();
  const unchecked = uncheckedOn(items, tab);
  const left = reviewLeft(items, tab);
  if (left.unconfirmed === 0) return null;
  const wordings = wordingsConfirmedOn(items, tab, recipe, collection);
  return (
    <div className="review-bar">
      <p className="review-bar-left">{reviewCounts(left)}</p>
      {unchecked.length > 0 ? (
        <button
          type="button"
          className="button"
          disabled={disabled}
          aria-describedby={wordings > 0 ? wordingsId : undefined}
          onClick={() => onConfirm(confirmableOn(items, tab))}
        >
          Confirm {unchecked.length} on this tab
        </button>
      ) : (
        <p className="review-bar-hint">Tap a flagged item to settle it.</p>
      )}
      {wordings > 0 && (
        <p id={wordingsId} className="review-bar-wordings">
          Also confirms {wordings} {wordings === 1 ? "wording" : "wordings"} for later recipes.
        </p>
      )}
      {note}
    </div>
  );
}

type Stamped = { provenance: string; confidence: number; estimated: boolean };

// Where a fact came from and how sure enrichment was, as raw numbers.
function Source({ fact }: { fact: Stamped }) {
  return (
    <p className="review-source">
      {fact.provenance} · confidence {fact.confidence}
      {fact.estimated && " · estimated"}
    </p>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="sheet-section review-detail">
      <h3>{title}</h3>
      {children}
    </section>
  );
}

function Facts({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="review-facts">
      {rows
        .filter(([, value]) => value !== null && value !== undefined && value !== "")
        .map(([term, value]) => (
          <div key={term}>
            <dt>{term}</dt>
            <dd>{value}</dd>
          </div>
        ))}
    </dl>
  );
}

// A temperature in °C, both of two that share a scale, and the scale it was read in, for the editor
// to check, when the step states none.
function celsius(segment: Parameters<typeof assumedScale>[0]) {
  const { c, second_c } = segment;
  const scale = assumedScale(segment);
  return `${second_c == null ? c : `${c}–${second_c}`} °C${scale ? `, read as ${scale}` : ""}`;
}

// Where to settle a flagged Our Version step no confirm settles, which the sheet can't edit.
export const EDIT_IN_OUR_VERSION =
  "Only an edit settles this: change the step in Edit, under Our Version.";

// Everything enrichment says about a Review Item, for an editor to check before confirming it.
export function ItemDetail({
  item,
  recipe,
  collection,
}: {
  item: ReviewItem;
  recipe: Recipe;
  collection: Pick<Collection, "canonical_ingredients" | "kitchen_settings">;
}) {
  const { owner, seen } = itemRecipe(item, recipe);
  const line = seen.facts.ingredients[owner];
  const step = seen.facts.steps[owner];
  const sections: ReactNode[] = [];

  // An item an open Enrichment Issue alone makes has no facts of its own to show.
  if (item.kind === "difficulty") {
    if (recipe.facts.difficulty)
      sections.push(
        <Section key="difficulty" title="Suggested Difficulty">
          <DifficultyMeters difficulty={recipe.facts.difficulty} suggested />
          <Source fact={recipe.facts.difficulty} />
        </Section>,
      );
  } else if (item.kind === "substitutions") {
    if (line?.substitutions)
      sections.push(
        <Section key="substitutions" title="Substitutions">
          <ul className="review-list">
            {line.substitutions.items.map((sub) => (
              <li key={sub.wording}>
                {sub.wording} × {sub.ratio}
                {sub.note && ` · ${sub.note}`}
              </li>
            ))}
          </ul>
          <Source fact={line.substitutions} />
        </Section>,
      );
  } else if (item.kind === "line" && line) {
    const { parse, match, conversion } = line;
    if (parse) {
      sections.push(
        <Section key="parse" title="Parse">
          <Facts
            rows={[
              ["Amount", parse.quantity && formatAmount(parse.quantity, parse.unit)],
              ["Name", parse.name],
              ["Preparation", parse.preparation],
              ["Comment", parse.comment],
              ["Optional", parse.optional ? "Yes" : null],
            ]}
          />
          <Source fact={parse} />
        </Section>,
      );
    }
    if (match) {
      const canonical = collection.canonical_ingredients.find((c) => c.id === match.canonical_id);
      const category = collection.kitchen_settings.store_categories.find(
        (c) => c.id === canonical?.store_category_id,
      );
      sections.push(
        <Section key="match" title="Canonical Ingredient">
          <Facts
            rows={[
              [
                "Name",
                <>
                  {canonical?.name ?? match.canonical_id}
                  {canonical && !canonical.confirmed && <span className="review-new">new</span>}
                </>,
              ],
              ["Family", canonical?.family],
              ["Store Category", category?.name ?? canonical?.store_category_id],
            ]}
          />
          <Source fact={match} />
        </Section>,
      );
    }
    if (conversion) {
      const weight = conversion.refused
        ? `Stays in the written unit: ${conversion.refused}`
        : conversion.density_g_per_ml !== null
          ? `${decimal(conversion.density_g_per_ml)} g/ml`
          : `${decimal(conversion.grams_per_count ?? 0)} g per ${conversion.count_unit ?? "count"}`;
      sections.push(
        <Section key="conversion" title="Weight">
          <p>{weight}</p>
          <Source fact={conversion} />
          <p className="review-source">
            FDC {conversion.fdc_id} · {conversion.dataset} {conversion.release}
          </p>
        </Section>,
      );
    }
  } else if (item.kind === "step" && step) {
    if (step.segments) {
      sections.push(
        <Section key="segments" title="Segments">
          <ul className="review-list">
            {step.segments.segments.map((segment, n) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: a step's segments never reorder.
              <li key={n}>
                {segment.t === "text"
                  ? `“${segment.v}”`
                  : segment.t === "ingredient"
                    ? `“${segment.written}” → ${lineName(seen, segment.ref)} × ${segment.portion}`
                    : segment.t === "duration"
                      ? `“${segment.written}” → ${segment.low_s}–${segment.high_s} s`
                      : `“${segment.written}” → ${celsius(segment)}`}
              </li>
            ))}
          </ul>
          <Source fact={step.segments} />
        </Section>,
      );
    }
    if (step.uses) {
      sections.push(
        <Section key="uses" title="Uses">
          <ul className="review-list">
            {step.uses.uses.map((use) => (
              <li key={use.ref}>
                {lineName(seen, use.ref)} × {use.portion}
              </li>
            ))}
          </ul>
          <Source fact={step.uses} />
        </Section>,
      );
    }
  }

  return (
    <>
      {sections}
      {item.issues.map((issue) => (
        <Section key={issue.id} title="Enrichment Issue">
          {(issue.before || issue.after) && (
            <p>
              {issue.before ?? "nothing"} → {issue.after ?? "nothing"}
            </p>
          )}
          <p>{issue.reason}</p>
        </Section>
      ))}
      {editInOurVersion(item) && <p className="review-note">{EDIT_IN_OUR_VERSION}</p>}
    </>
  );
}

// Above the sheet's buttons, pinned with them, so it's in view before the editor confirms: that
// confirming the line's new Canonical Ingredient adds it for every recipe.
export function NewCanonicalNote({
  item,
  recipe,
  collection,
}: {
  item: ReviewItem;
  recipe: Recipe;
  collection: Pick<Collection, "canonical_ingredients">;
}) {
  const { owner, seen } = itemRecipe(item, recipe);
  const match = item.kind === "line" ? seen.facts.ingredients[owner]?.match : undefined;
  const canonical = collection.canonical_ingredients.find((c) => c.id === match?.canonical_id);
  if (!canonical || canonical.confirmed) return null;
  return (
    <p className="review-note">
      {canonical.name} is a new Canonical Ingredient. Confirming adds {canonical.name} for every
      recipe that uses it.
    </p>
  );
}

// Pinned with the sheet's buttons too: what the line's wording is Confirmed as in the Wording Cache,
// if it is, and what confirming the line does to it.
function WordingNote({
  item,
  recipe,
  collection,
}: {
  item: ReviewItem;
  recipe: Recipe;
  collection: Wordings;
}) {
  const line = lineWording(item, recipe);
  const nameOf = (id: string | undefined) =>
    collection.canonical_ingredients.find((c) => c.id === id)?.name;
  const canonical = nameOf(line?.canonicalId);
  if (!line || !canonical) return null;
  const wording = `“${line.wording}”`;
  const cached = confirmedWording(collection, line.wording);
  let said: string;
  if (cached) {
    said = `${wording} is Confirmed as ${nameOf(cached.canonical_id)}.`;
    if (line.confirms && cached.canonical_id !== line.canonicalId)
      said += ` Confirming keeps ${canonical} on this line only.`;
  } else if (line.confirms) {
    said = `Later recipes will always match ${wording} to ${canonical}, even if you undo. If that isn’t always right, edit the name first.`;
  } else {
    said = `${wording} isn’t Confirmed yet.`;
  }
  return <p className="wording-note">{said}</p>;
}

// What a Review Item is called in its sheet's title.
function itemTitle(item: ReviewItem, recipe: Recipe) {
  const { owner, seen } = itemRecipe(item, recipe);
  const line = seen.original.ingredients.find((l) => l.id === owner)?.text ?? item.id;
  switch (item.kind) {
    case "difficulty":
      return "Suggested Difficulty";
    case "substitutions":
      return `Substitutions for ${line}`;
    case "line":
      return line;
    case "step":
      return seen.original.steps.find((s) => s.id === owner)?.text ?? item.id;
  }
}

// The sheet for one Review Item, shown while there is one: its detail, then Confirm, or Accept
// correction while flagged by an issue that proposes one, and Edit, which shows the item's edit
// form in the same sheet until it's saved or cancelled. Escape, Close or a tap outside it closes
// it; `onClose` should be safe to call twice, as Close calls it and the sheet calls it again once
// it has closed.
export function ItemSheet({
  item,
  recipe,
  collection,
  disabled,
  note,
  onConfirm,
  onEdit,
  onClose,
}: {
  item: ReviewItem | undefined;
  recipe: Recipe;
  collection: Pick<Collection, "canonical_ingredients" | "kitchen_settings" | "wordings">;
  disabled: boolean;
  note?: ReactNode;
  onConfirm: (factIds: string[]) => void;
  onEdit: SaveEdit;
  onClose: () => void;
}) {
  const [editingId, setEditingId] = useState<string>();
  const editing = !!item && editingId === item.id;
  useUnsavedInput(editing);
  // Cancel returns focus to Edit.
  const editButton = useRef<HTMLButtonElement>(null);
  const wasEditing = useRef(false);
  useEffect(() => {
    if (wasEditing.current && !editing) editButton.current?.focus();
    wasEditing.current = editing;
  }, [editing]);
  const close = () => {
    wasEditing.current = false;
    setEditingId(undefined);
    onClose();
  };
  return (
    <Sheet open={!!item} title={item ? itemTitle(item, recipe) : ""} onClose={close}>
      {item && (
        <>
          <p className="review-sheet-mark">
            <ReviewMark mark={item.mark} shown />
          </p>
          {editing ? (
            <ItemEditForm
              item={item}
              recipe={recipe}
              collection={collection}
              disabled={disabled}
              note={note}
              onSave={onEdit}
              onCancel={() => setEditingId(undefined)}
            />
          ) : (
            <>
              <ItemDetail item={item} recipe={recipe} collection={collection} />
              {note}
              <div className="sheet-actions">
                <NewCanonicalNote item={item} recipe={recipe} collection={collection} />
                <WordingNote item={item} recipe={recipe} collection={collection} />
                <button type="button" className="button button-secondary" onClick={close}>
                  Close
                </button>
                {canEdit(item, recipe) && (
                  <button
                    ref={editButton}
                    type="button"
                    className="button button-secondary"
                    disabled={disabled}
                    onClick={() => setEditingId(item.id)}
                  >
                    Edit
                  </button>
                )}
                {acceptable(item) && (
                  <button
                    type="button"
                    className="button"
                    disabled={disabled}
                    onClick={() => {
                      close();
                      onConfirm(confirmedBy(item));
                    }}
                  >
                    {confirmLabel(item)}
                  </button>
                )}
              </div>
            </>
          )}
        </>
      )}
    </Sheet>
  );
}
