import type { Batch } from "./adjust";
import { fold } from "./fold";

// The cosmetic part of a recipe's URL: its title, lower-cased and without accents, with every run
// of other characters turned into one hyphen. The id alone finds the recipe.
export function slug(title: string): string {
  return (
    fold(title)
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "recipe"
  );
}

// A recipe's path, asking it to open at a scale when that isn't 1, or at a Batch Size
// (`?batch=6+tbsp`, which startingBatch reads).
export function recipePath(
  { id, title }: { id: string; title: string },
  at: number | Batch = 1,
): string {
  const path = `/recipes/${id}/${slug(title)}`;
  if (typeof at !== "number")
    return `${path}?${new URLSearchParams({ batch: `${at.quantity} ${at.unit}` })}`;
  return at === 1 ? path : `${path}?scale=${at}`;
}
