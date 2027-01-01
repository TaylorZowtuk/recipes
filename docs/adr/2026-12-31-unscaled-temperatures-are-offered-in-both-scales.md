# A temperature written without a scale is offered as °F and as °C, and the model picks one

Superseded in part by [Two numbers that share a scale are one temperature, and both convert](2026-12-31-two-numbers-that-share-a-scale-are-one-temperature.md): "350 to 375 degrees" and "350° to 375°" are each one temperature with two numbers, offered once as °F and once as °C, and a temperature Segment also holds the second number. Everything else here stands.

Code found a temperature in a step only when its scale was written: "350°F", "180 degrees C". A step that says "cook to 165 degrees" offered nothing, so the number stayed plain text. It didn't follow the Metric/US choice, and nothing told a reader which scale it meant (TaylorZowtuk/recipes#211). The rest of the recipe usually makes the scale plain, but reading that takes judgment.

## Decision

### Both readings are offered

- A whole number with a degree sign or "degree(s)" and no scale gets two offers in the Work Packet, °F then °C. Each has its own id, the same `written`, and a `read_as` that names its scale.
- The model keeps the one that fits the rest of the recipe, such as its other temperatures and its units. It keeps neither when the number isn't a temperature, such as an angle.
- `enrich apply` refuses an answer that keeps both, naming the step. The API accepts a temperature Segment only when it is one of the readings code finds.
- An unscaled temperature joined to a number with no degrees of its own ("350 to 375 degrees") gets no offer, because only half of it would convert. When both numbers have their own ("350° to 375°"), each is offered.
- A negative and "350-degree" get no offer either, and stay plain text. So does a temperature whose scale is written in a way code can't read, such as "180 degrees centigrade" or "350° (F)".

### The scale is worked out, not stored

- A temperature Segment still holds only `c` and `written`. When `written` has no scale, `c` equal to its number means it was read as °C. Any other `c` means °F.

### The reading is shown

- **As written** adds the scale: "165 degrees (°F)". The scale it was read in shows the number exactly ("165°F"), and the other scale converts it to the nearest 5 ("75°C").
- The step's Review sheet says it too: "“165 degrees” → 74 °C, read as °F". No Enrichment Issue is raised.

## Why

- **Code offers and the model chooses,** as in [the enrichment pipeline](2026-09-26-enrichment-pipeline.md). Code works out both °C values, so the model still writes no number.
- **The stored value already tells the scales apart.** The two readings of a number are equal only at −40, and a negative gets no offer. So nothing new is stored and there is no Schema Migration.
- **An editor sees the reading without an issue.** The step is already a Review Item, and its sheet names the scale.

## Consequences

- An editor can't switch the scale in the Review sheet. One who disagrees rewrites the step in Our Version, with the scale in its words.
- A bulk import's recipe goes straight to Ready, so its reading is in use before an editor checks it. "(°F)" or "(°C)" beside the words shows a reader what was assumed, but only under **As written**: Metric and US show only the result.
- `ENRICHMENT_VERSION` goes up to 9. Recipes already stored aren't re-enriched: `enrich stale` lists them, and their unscaled temperatures stay plain text until they're re-enriched.
- Ranges written with a scale are left to TaylorZowtuk/recipes#213.

## Considered options

- **Infer the scale by a fixed rule in code,** such as °F above some number: rejected. "200 degrees" is a low oven in °F and a moderate one in °C, and only the rest of the recipe says which.
- **Only raise an Enrichment Issue:** rejected. The temperature would stay plain text and never convert, and each one would be one more thing for an editor to settle, though the recipe usually makes the scale plain.
- **Store the scale in its own field:** rejected. It needs a Schema Migration to hold what `c` and `written` already say.
