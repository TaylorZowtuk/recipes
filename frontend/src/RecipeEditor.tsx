import { type Dispatch, type FormEvent, useState } from "react";
import { useNavigate } from "react-router";
import { chosenDifficulty } from "./addRecipe";
import { api, type Collection, type Recipe } from "./api/client";
import { forgetCollection, reloadCollection, rememberRecipe } from "./collection";
import {
  changeCount,
  type DeleteOutcome,
  type Draft,
  deleteOutcome,
  draftOperations,
  type EditAction,
  type EditOutcome,
  editOutcome,
  type RefusedAt,
  saveLabel,
} from "./editRecipe";
import { type OurTarget, OurVersionFields, OurVersionSheet } from "./OurVersionEditor";
import { ourRows } from "./ourVersionDraft";
import {
  DifficultyField,
  focusServings,
  PAUSED,
  PhotoPicker,
  ServingsField,
  TagsField,
  useEditBlock,
  useMounted,
} from "./RecipeFields";

// Off while offline or paused, like every edit that isn't queued.
function BlockedNote({ blocked }: { blocked: "offline" | "paused" | null }) {
  if (!blocked) return null;
  return (
    <p className="screen-note">
      {blocked === "offline" ? "You’re offline. Edit the recipe once you’re back online." : PAUSED}
    </p>
  );
}

export function EditButton({ onEdit }: { onEdit: () => void }) {
  const blocked = useEditBlock();
  return (
    <div className="edit-open">
      <button
        type="button"
        className="button button-secondary"
        disabled={!!blocked}
        onClick={onEdit}
      >
        Edit
      </button>
      <BlockedNote blocked={blocked} />
    </div>
  );
}

const EDIT_HEADING = "edit-recipe-heading";

export function focusEditHeading() {
  document.getElementById(EDIT_HEADING)?.focus({ preventScroll: true });
}

// Edit: the draft's Difficulty, servings (not a Ratio Recipe's), Tags, Preview Photo and, once the
// recipe isn't Pending, Our Version, saved together in one PATCH at the recipe's version. Delete
// removes the recipe after a confirm. A conflict on either reloads the Collection and leaves Edit,
// showing the newer recipe.
export function RecipeEditor({
  recipe,
  title,
  collection,
  draft,
  problem,
  refusedAt,
  dispatch,
}: {
  recipe: Recipe;
  title: string;
  collection: Pick<Collection, "canonical_ingredients" | "kitchen_settings" | "wordings">;
  draft: Draft;
  problem?: string;
  refusedAt?: RefusedAt | undefined;
  dispatch: Dispatch<EditAction>;
}) {
  const blocked = useEditBlock();
  const mounted = useMounted();
  const navigate = useNavigate();
  const [busy, setBusy] = useState<"saving" | "deleting">();
  const [target, setTarget] = useState<OurTarget>();
  const ours = recipe.status !== "pending";
  // A refused Our Version line or step shows its problem by it, while the draft still has it.
  const at = ours && refusedAt;
  const byLine = !!at && ourRows(recipe, draft.ours)[at.part].some((row) => row.id === at.id);
  const count = changeCount(recipe, draft);
  const change = (change: Partial<Draft>) => dispatch({ type: "change", change });

  const settle = async (outcome: EditOutcome | DeleteOutcome) => {
    if (outcome.kind === "saved") rememberRecipe(outcome.recipe);
    const refreshed =
      outcome.kind === "saved" || outcome.kind === "conflict" ? await reloadCollection() : true;
    // The reload can take this editor away (a recipe deleted elsewhere drops its card), but the
    // page that owns `dispatch` stays, so the outcome's notice still goes to it.
    if (mounted.current) setBusy(undefined);
    const nowReady =
      outcome.kind === "saved" &&
      recipe.status === "awaiting_review" &&
      outcome.recipe.status === "ready";
    dispatch({ type: "settled", outcome, refreshed, nowReady });
  };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || count === 0) return;
    const operations = draftOperations(recipe, draft);
    if (!operations) {
      if (chosenDifficulty(draft.difficulty).complete) focusServings();
      return dispatch({ type: "incomplete" });
    }
    setBusy("saving");
    let outcome: EditOutcome;
    try {
      outcome = editOutcome(
        await api.PATCH("/api/recipes/{recipe_id}", {
          params: { path: { recipe_id: recipe.id } },
          body: { version: recipe.version, operations },
        }),
      );
    } catch {
      outcome = { kind: "failed" };
    }
    await settle(outcome);
  };

  const remove = async () => {
    if (busy || !window.confirm(`Delete “${title}”? This can’t be undone.`)) return;
    setBusy("deleting");
    let outcome: DeleteOutcome;
    try {
      outcome = deleteOutcome(
        await api.DELETE("/api/recipes/{recipe_id}", {
          params: { path: { recipe_id: recipe.id }, query: { version: recipe.version } },
        }),
      );
    } catch {
      outcome = { kind: "failed" };
    }
    if (outcome.kind === "deleted") {
      forgetCollection();
      // Replaced, so Back doesn't return to the deleted recipe.
      return navigate("/recipes", { replace: true });
    }
    await settle(outcome);
  };

  return (
    <>
      <form
        className="review-form edit-form"
        aria-labelledby={EDIT_HEADING}
        noValidate
        onSubmit={save}
      >
        <h2 id={EDIT_HEADING} tabIndex={-1} className="visually-hidden">
          Edit recipe
        </h2>
        <fieldset disabled={!!blocked} className="review-fields">
          <PhotoPicker
            title={title}
            images={recipe.images}
            emptyText="This recipe has no photos."
            preview={draft.preview}
            onPick={(preview) => change({ preview })}
          />
          <DifficultyField
            difficulty={draft.difficulty}
            onChange={(difficulty) => change({ difficulty })}
          />
          {recipe.original.amounts !== "ratio" && (
            <ServingsField
              servings={draft.servings}
              originalServings={recipe.original.yield?.servings}
              onChange={(servings) => change({ servings })}
            />
          )}
          <TagsField tags={draft.tags} onChange={(tags) => change({ tags })} />
          {ours && (
            <OurVersionFields
              recipe={recipe}
              draft={draft.ours}
              collection={collection}
              problem={byLine ? problem : undefined}
              refusedAt={refusedAt}
              onChange={(ours) => change({ ours })}
              onOpen={setTarget}
            />
          )}
        </fieldset>
        <div className="review-actions">
          <button
            type="submit"
            className="button"
            disabled={!!blocked || count === 0}
            aria-disabled={!!busy}
          >
            {busy === "saving" ? "Saving…" : saveLabel(count)}
          </button>
          <button
            type="button"
            className="button button-secondary"
            aria-disabled={!!busy}
            onClick={() => !busy && dispatch({ type: "cancel" })}
          >
            Cancel
          </button>
        </div>
        <BlockedNote blocked={blocked} />
        <p role="status" className="screen-note">
          {busy === "saving" ? "Saving the changes…" : busy === "deleting" ? "Deleting…" : ""}
        </p>
        {problem && !byLine && (
          <p role="alert" className="form-problem">
            {problem}
          </p>
        )}
        <div className="edit-delete">
          <button
            type="button"
            className="text-button text-button-danger"
            disabled={!!blocked}
            aria-disabled={!!busy}
            onClick={remove}
          >
            Delete recipe
          </button>
        </div>
      </form>
      {/* Outside the form, as the sheet holds a form of its own. */}
      <OurVersionSheet
        target={target}
        recipe={recipe}
        draft={draft.ours}
        collection={collection}
        disabled={!!blocked}
        note={blocked ? <BlockedNote blocked={blocked} /> : undefined}
        onChange={(ours) => change({ ours })}
        onClose={() => setTarget(undefined)}
      />
    </>
  );
}
