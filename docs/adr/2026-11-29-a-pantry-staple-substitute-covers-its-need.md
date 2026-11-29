# A Confirmed substitute that is a Pantry Staple covers its need, as a swap but not a match

Supersedes in part the [fridge matching ADR](2026-10-01-fridge-matching.md), where a need is had only when the Fridge holds its exact Canonical Ingredient or one of its Confirmed substitutes, and Pantry Staples are ignored only as a recipe's own needs.

## Decision

- **A need whose Confirmed substitute is a Pantry Staple is had, whether or not the staple is in the Fridge.** It is never missing, and the card shows the swap ("have olive oil for butter") so the cook knows to make it.
- **It is not a match.** A recipe is still listed only when it uses at least one Fridge ingredient, so staples alone never list one. The swap counts towards the "fewer swaps" tiebreak like any other.
- **The exact Canonical Ingredient comes first, then a held substitute that isn't a staple, then a staple substitute.** Only the first two are matches.

## Why

The household always has a Pantry Staple, and a Confirmed Substitution says the swap works, so a recipe whose butter can be olive oil isn't missing butter in this kitchen.

We rejected counting a staple substitute only when it's added to the Fridge. Nobody adds what they always have, so the Fridge listed butter as missing in a kitchen that always has olive oil. We rejected counting it as a match, because then a recipe would be listed for staples alone, which the old ADR's ranking rule keeps out.
