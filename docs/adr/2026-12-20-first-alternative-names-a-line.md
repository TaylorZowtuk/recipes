# A line stating an alternative is named by the first alternative

An ingredient line can offer a choice: "1 tbsp olive oil or butter", "2 cups vegetable or chicken stock", "1 tbsp lemon juice (or white vinegar)". The parser read each with its names unsplit, so the parse fact's name kept every alternative ("olive oil or butter"). Each combination then had its own [Wording Cache](2026-10-28-wording-cache-learns-unconfirmed.md) entry, which an editor's fix on "olive oil" never reached, and the FDC search mixed the two foods.

## Decision

- **The first alternative is the line's name.** When the unsplit name holds the word "or", the line is parsed again with the parser's name splitting on, and its first name is taken. The parser completes a shared part, so "vegetable or chicken stock" is named *vegetable stock*.
- **The other alternatives stay only in the line's text.** They don't go into the parse fact's comment or anywhere else in it. An alternative is only text the parser read in the name: it becomes a Substitution only when the substitutes pass quotes it. The [Substitutes Packet](2026-11-01-substitutions-from-the-recipe-and-suggested-difficulty.md) quotes a stated substitute from the line's text ("butter" from "olive oil or butter"), so it still records them. "salt or pepper, to taste" follows the same rule: its name is *salt*, and the substitutes pass decides whether pepper is a substitute.
- **The recipe view stops showing the other alternatives.** It draws a parsed line from its parse fact, not its text, so an enriched "1 tbsp olive oil or butter" shows as *olive oil*, 1 tbsp. Butter shows again under the line once an editor confirms it as a Substitution. Editing the line in Our Version rebuilds its text from the parse, so the edited line's text loses "or butter" too. We accept this: a clean name for the Wording Cache and the FDC search matters more, and the choice the recipe states reaches the cook as a Substitution.
- **Everything else comes from the unsplit reading,** as before: the amount, preparation, comment and `optional`. A line without "or" in its name, such as "salt and pepper" or "1 cup milk (dairy or oat)", parses exactly as before.
- **The line's confidence counts every alternative.** It's the lowest of the parser's confidences, including each split name's, so dropping an alternative the parser was unsure about doesn't raise it.
- **Lines parsed from now on.** Parse facts already stored keep their names. `ENRICHMENT_VERSION` goes up, so Re-enrichment's `stale` lists the recipes enriched before.

## Known edges

- "salt and pepper or olive oil" is named *salt*, as the parser splits at the "and" too.
- The parser completes a shared part even when the result isn't a food: "1 cup cheddar or monterey jack cheese" is named *cheddar jack cheese*. That completion is also what names "vegetable or chicken stock" *vegetable stock*, so it stays.

## Why not split on every conjunction

The parser also splits "salt and pepper" into *salt* and *pepper*, and it doesn't say which word it split at. "and" joins two ingredients the recipe uses together, so only "or" counts as an alternative.
