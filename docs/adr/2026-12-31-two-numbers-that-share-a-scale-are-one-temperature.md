# Two numbers that share a scale are one temperature, and both convert

Code read only the second number of "350-375°F". The first stayed plain text, so **Metric** showed "350-190°C" (TaylorZowtuk/recipes#213). "Reduce from 425 to 350°F" had the same fault. With no scale, "350 to 375 degrees" wasn't offered at all, by [the unscaled temperatures ADR](2026-12-31-unscaled-temperatures-are-offered-in-both-scales.md). This ADR replaces that rule, and its rule that "350° to 375°" is offered at each end.

## Decision

### What a pair is

- A pair is two whole numbers that share what is written after the second: a scale, or degrees with no scale. They are joined by a hyphen, an en dash, "to", "or", or "and" when "between" comes right before the first number. The first may have its own degree sign or "degrees" ("350°-375°F").
- A pair is one offer and one temperature Segment. `written` runs from the first number to the end of the scale or degrees, so "between" stays in the text before it.
- Two temperatures that each have a scale stay two: "350°F-375°F", "180°C (350°F)".
- A pair with no scale ("350 to 375 degrees", "350° to 375°") is offered twice, read as °F and as °C. Each reading covers both numbers, and the model keeps at most one.
- No part of a pair is offered alone.

### What is stored

- A temperature Segment gets an optional `second_c`, the second number in whole °C. It is null for a single temperature. `c` is the first number.
- The numbers keep the order they're written in, so `second_c` may be lower than `c`.
- The scale of a pair with no scale is still worked out, not stored: `c` is compared with the first number in `written`.

### What is shown

- **Metric** and **US** convert each number to the nearest 5, keep the recipe's joining words and put one scale at the end: "350 to 375 degrees F" shows "175 to 190°C". If both numbers come out the same, it shows once.
- **As written**, and a pair already in the chosen scale, show the words as written. A pair with no scale shows the scale it was read in, as a single temperature does.
- The step's Review sheet shows both °C values: "“250-275°F” → 121–135 °C".

### What isn't a pair

These are found as they were before:

- **A single-digit number before a three-digit one:** "gas mark 4 or 350°F". As a pair, **Metric** would show gas mark -15.
- **One temperature in two scales,** joined by "or", or falling across a hyphen or an en dash: "350 degrees or 180°C", "180 or 350°F", "350° or 180°", "350-180°C". As a pair, the first would read 350 as °C. A rising range such as "200-400°F" is a pair, though 400°F is about 200°C. Code takes two numbers as one temperature when one read as °F is within 10 °C of the other read as °C.
- **Three or more numbers:** "350, 375 or 400°F", "325 to 350 to 375°F". A number of two or more digits right before a comma or "and" counts as one of them, even when it is no temperature: "batches of 12, 350-375°F".
- **A first number that is part of a decimal, a fraction, a number with a thousands comma or a negative:** "37.5-40°C", "-18 to 4°C". Code would read only its last digits, or lose its sign.
- **Other joins:** an em dash, a minus sign, and "and" without "between".

## Why

- **Half a conversion is worse than none.** "350-190°C" reads as a real range, and it is wrong.
- **One Segment keeps the numbers together.** The model can't keep half of a pair, and the API refuses a pair with a changed or missing second number.
- **The joining words are already in `written`,** so the PWA takes them from there.
- **The optional field needs no Schema Migration,** as with [an optional card field](2026-11-03-favorite-site-matching-and-startup-creation.md). A Segment stored without it loads and shows as before.

## Consequences

- `ENRICHMENT_VERSION` goes up to 10. Recipes already stored aren't re-enriched: `enrich stale` lists them, and their pairs stay as stored, some half-converted, until they're re-enriched.
- "between 345 and 350°F" shows "between 175°C" in **Metric**, because equal numbers show once and "between" is outside the Segment.
- A list of three numbers with a scale still converts only the last.
- A real choice of two temperatures that look like one in two scales, such as "180 or 350°F", isn't read as a pair. Few recipes offer a choice that far apart.

## Considered options

- **Two Segments, one per number:** rejected. The first has no scale in its words, and the model could keep only one of them.
- **Store the joining words in their own field:** rejected. `written` already holds them.
- **Raise the schema version and migrate:** rejected. Stored Segments are valid as they are, and a migration can't find the missing number without reading each step again.
- **Require the second number to be higher:** rejected. "Reduce from 425 to 350°F" falls, and both numbers must still convert.
