# Recipes

A household's curated recipe collection, captured from where the recipes were found and extended with the household's own ratings, tags and adjustments.

## Language

### People

**Household**:
The couple who own the collection. There is one household, and it shares all of its data.
_Avoid_: User account, family

**Editor**:
A household member who is signed in, or a local CLI sending the Service Token, and can change the collection.
_Avoid_: Admin, owner

**Editor Allowlist**:
The emails of a stack's editors, kept in that stack's SSM parameters. Someone who signs in with Google is an editor only if their email is on it.
_Avoid_: Whitelist, user list

**Service Token**:
A permanent token per stack that local CLIs send in a header instead of signing in. The API treats a match as an editor.
_Avoid_: API key, password

**Visitor**:
Anyone viewing the collection without signing in. A visitor can read but cannot change anything. A visitor sees the household's recipes and settings as they are, but not its Week Plans or Grocery Lists: they see a Demo instead.
_Avoid_: Guest, anonymous user

**Demo**:
A made-up Week Plan and its Grocery List that a visitor sees in place of the household's own, built on their device from the Ready recipes in the collection. A visitor can change both, but the changes are never saved.
_Avoid_: Guest mode, preview (that word belongs to the Preview Photo), sample data

### Recipes and where they come from

**Collection**:
Every recipe the household has kept.
_Avoid_: Library, cookbook

**Recipe**:
One dish in the collection, together with everything the household has recorded about it.

**Card**:
A recipe's summary in the collection grid: its title, source site, the host of a website Source, a single total time taken from the Stated Times (the stated total, or else prep plus cook), Difficulty (or else the Suggested Difficulty, labelled as one), tags, Enrichment Status, Preview Photo (or the Empty Plate) and its counts for Needs Review. A card is always derived from its recipe and changes whenever the recipe does.
_Avoid_: Tile, summary, listing

**Candidate Photo**:
A photo found on a recipe's Source during ingest, stored in the images bucket and offered to the editor to pick from. Every candidate that stores is kept with the recipe, including those not picked; one that fails to store is dropped.
_Avoid_: Thumbnail, scraped image

**Preview Photo**:
The one Candidate Photo an editor picks to show a recipe, cropped round on its card and recipe header. A recipe may have none.
_Avoid_: Cover photo, hero image, thumbnail

**Focal Point**:
The point of the Preview Photo that its round crop keeps in view, given as fractions of the photo's width and height; the crop places it at the same fractions across and down the plate. The crop is worked out when the photo is shown and never stored.
_Avoid_: Crop, centre

**Empty Plate**:
What a card or recipe header shows in place of a Preview Photo when the recipe has none: an empty plate with the recipe's initial.
_Avoid_: Default image, blank photo

**Component**:
A named part of a recipe with its own ingredients and steps, such as "For the marinade" or "For the sauce". A recipe without components has one unnamed part.
_Avoid_: Section (that word belongs to store categories), group

**Ratio Recipe**:
A recipe whose amounts are relative parts rather than quantities, such as a spice blend of 2 parts garlic powder to 1 part cumin. Its parts only become amounts once a batch size is chosen. Its parts are by volume or by weight, and its Source may give it a default Batch Size: a measured blend's total as written, such as 4 tsp for a blend of 1 tbsp paprika and 1 tsp salt.
_Avoid_: Blend recipe, proportional recipe

**Batch Size**:
How much of a ratio recipe to make, e.g. 3 tbsp. It turns the recipe's parts into amounts: each line gets batch × its part ÷ the sum of the parts. A blend whose lines are all in parts has one, and so does a blend whose lines are all measured in its basis's kind; any other has none, and is planned by scale: one that mixes measures and bare numbers, or has a measure of the other kind, a count or a line not yet parsed, or has no parts at all. It is chosen on a Week Plan entry, in a unit of the recipe's basis, starting from the default Batch Size, and in the recipe's Adjust choices, where a recipe opened from the Week Plan starts at its entry's.
_Avoid_: Yield (that word is for ordinary recipes), scale

**Source**:
Where a recipe originally came from. A source can be a website, a spreadsheet, a video or a printed book or page. One source can hold several recipes, such as a spreadsheet of spice blends.
_Avoid_: Origin, provider

**Ingest**:
Bringing a recipe from its source into the collection.
_Avoid_: Import, scrape (scraping is only one way to ingest)

**Queued Ingest**:
A website Source that Add a recipe couldn't turn into a recipe with a plain fetch, kept so the Source stays reserved. It is either *waiting* for the local fallback chain or *needs a page*, where an editor has to paste the page's HTML. An editor can paste the page in either state, or discard the Queued Ingest, which frees its Source to be ingested again. It isn't a recipe and has no card. It has nothing to do with the Enrichment Status *Pending*, which is a saved recipe waiting for enrichment.
_Avoid_: Pending ingest (*Pending* is an Enrichment Status), draft, failed import

**Fallback Chain**:
What the local CLI tries, in order, on a waiting Queued Ingest: a browser loading the page, recipe-scrapers on the loaded page, then a model reading the page's text through a Work Packet. A page nothing can read is marked as needing its page. A fetch that fails for a reason that may pass (the site is rate limiting, has a server error or can't be reached) leaves the Queued Ingest waiting for the next run, with its reason updated to that one. The bulk import doesn't run it: a Source it can't read is left as a Queued Ingest for the chain, which finishes it as Add a recipe. A recipe a model read has the extractor `llm` and always stops at Awaiting Review.
_Avoid_: Fallback (alone), scraper

**Source Guard**:
The record that a Source is already in the collection, which stops it being ingested twice. It points at either a recipe or a Queued Ingest, and is checked before anything is fetched.
_Avoid_: Duplicate check, dedupe index

**Enrichment**:
Structured facts added to a recipe once, after it is ingested, and stored with it. This includes parsed ingredients, substitutions, nutrition estimates and grocery categories.
_Avoid_: AI processing, augmentation

**Substitution**:
A substitute for an ingredient line that the recipe itself states, such as "butter or margarine", with an estimated ratio and the FDC numbers for the substitute. Enrichment records only what the recipe states, as unconfirmed. A household's own substitutions for a line go in Our Version, Confirmed with provenance `editor`, and replace the recipe-stated ones on that line without marking it changed; removing them all shows none there. The recipe view shows a line's Confirmed effective substitutions under it to every viewer. Only a Confirmed substitution is used, as a **swap**: fridge matching shows one, and the recipe view lets someone cook with one for now, the line showing the substitute (its amount the line's × the ratio) in the ingredients, the steps, the nutrition and Cooking mode. A swap stays on the device and resets on leaving the recipe or switching between Our Version and the Original. The stored fact is a Substitution; "swap" is only how one is shown or cooked with. An editor can change a substitute's FDC food and FDC portion; unlike a line's, that reaches no other line or recipe.
_Avoid_: Swap (for the stored fact), alternative, replacement

**Fact**:
One piece of enrichment that an editor confirms in one tap, such as an ingredient line's parse (its quantity, unit, name and preparation). It records its provenance (source, parser, FDC, LLM or editor), a confidence and whether it is estimated. Each fact belongs to one ingredient line, one step or the recipe. Facts are kept apart from the Original.
_Avoid_: Annotation, field

**Enrichment Version**:
The version of enrichment a recipe was enriched with, recorded on the recipe so out-of-date recipes can be found for re-enrichment.
_Avoid_: Enrichment run, parser version

**Re-enrichment**:
An explicit run of enrichment over the recipes it is told to enrich, or over those whose Enrichment Version or FDC Snapshot release is out of date. It shows each recipe's fact changes first and writes only when asked. Every Review Item with a Confirmed fact keeps its facts whole, and the recipe keeps its Enrichment Status. Any other line that ends up without a match gets an Enrichment Issue, in place of its old open one. It enriches only the Original, and Our Version's own facts stay as they are. It does check Our Version's steps against the new facts: an unchanged step that now mentions a line Our Version removed, or whose name or Canonical Ingredient Our Version changed, gets an Enrichment Issue, and when a line's Step Portions now add up past 1 across the effective steps, each Our Version step that uses the line gets one. A Ready Our Version becomes Awaiting Review. The open issues of a step whose facts it replaced are settled, as is an over-use issue whose line is back within 1, which can make an Awaiting Review Our Version Ready.
_Avoid_: Refresh, backfill

**Ingest Channel**:
How a recipe came into the collection: *Add a recipe*, where an editor adds one from a website, or the *bulk import*, which only the service token can claim. It decides whether enrichment stops at *Awaiting Review* (Add a recipe) or goes straight to *Ready* (bulk import), except that an `llm` Original stops at *Awaiting Review* even from the bulk import.
_Avoid_: Origin, import type

**Enrichment Status**:
Where a recipe is in enrichment: *Pending* (saved but not yet enriched), *Awaiting Review* (enriched and waiting for an editor to check it) or *Ready*. Only a Ready recipe is used for the grocery list and fridge matching. Our Version has its own Our Version Status, which never changes it.
_Avoid_: Processing state

**Enrichment Issue**:
Something enrichment corrected or was unsure about, and which an editor should check. It names the fact it is about, what it was before and after, and the reason. Each of the Original's lines that enrichment leaves without a match gets one that proposes no correction (it has no before or after): an editor picks its Canonical Ingredient, or confirms the line as it is. An editor's FDC food pick on another line with its wording can also leave an issue that proposes no correction and is settled by editing the line: on a line that took the food but no FDC portion fits its unit, asking for one, or on a line prepared another way, asking for its FDC food. An Our Version edit leaves one that proposes no correction on an unchanged step that mentions a line Our Version removed or renamed. Each issue that proposes no correction records whether confirming its fact as it is settles it: the unmatched line's and the affected step's do, as does the one for a Step Portion stored at what's left, while the one for a line used past 1 across the effective steps records that line and settles only by an edit that brings the line back within 1, or by editing or removing the Our Version step.
_Avoid_: Warning, error

**Work Packet**:
The JSON that a CLI hands a model to answer, checked against the packet before anything is written. Enrichment's holds, for every Pending recipe: each ingredient line with its parse, the numbers a quantity can be read as from it, and the Canonical Ingredients and FDC foods (with their portions) it may choose among; and each step's text, the durations and temperatures code found in it, each with an id, and default uses. Two numbers that share a scale ("350-375°F") are one temperature. A temperature written without a scale ("165 degrees") is offered twice, read as °F and as °C. For every Pending Our Version it holds the steps without Segments, against the effective lines with the parses they already have, none parsed again. The answer keeps those that really are durations and temperatures, at most one reading of each temperature, and gives each phrase in a step that names an ingredient line, with its Step Portion. The model's answer is checked against the packet, and a recipe whose answer chose anything it wasn't offered or left out a step it was asked to answer, or whose offer changed since the packet was made, is not written. A line it can't match may be left out. The fallback chain's holds the visible text of each page that recipe-scrapers couldn't read, and its answer is the recipe on that page, which is not written unless its title, ingredient lines and steps, and any description, author, yield and Stated Times it gives, appear in that text word for word. It is printed to stdout, holds page text, and is never committed.
_Avoid_: Prompt, batch

**Step Portion**:
The share of an ingredient line that one mention of it in a step uses, e.g. 0.5 for "half the garlic". The step shows the line's amount times it. Across all of a recipe's effective steps, a line's step portions add up to at most 1; enrichment of Our Version's steps stores a share past that at what's left, with an Enrichment Issue naming the other steps. The Original's own steps are held to 1 strictly. A change to the Original (a Review step edit or re-enrichment) that takes a line past 1 only across the effective steps isn't refused: each Our Version step that uses the line gets an Enrichment Issue naming the other steps, settled only by an edit, and the total may sit past 1 while it's open. It has nothing to do with an FDC food's portion, a household measure with its gram weight.
_Avoid_: Portion (alone), share, fraction

**FDC Snapshot**:
The pinned copy of USDA FoodData Central's Foundation Foods and SR Legacy kept in the repo, which every density, gram weight and nutrient value comes from. Its release is recorded on each recipe enriched with it.
_Avoid_: Nutrition database, USDA API

**Needs Review**:
What editors still have to check, across all recipes: each recipe's Review Items left to check, its Our Version's included, counted on its card as "M to check, incl. N flagged", where N is those of the M that carry an open Enrichment Issue.
_Avoid_: Inbox, queue

**Review Item**:
What an editor checks and confirms as one, in one tap, when reviewing a recipe's enrichment: an ingredient line (its parse, match and conversion), a line's substitutions, a step (its segments and uses) or the Suggested Difficulty, unless the editor set the recipe's own Difficulty. It is unconfirmed while any of its facts is. An open Enrichment Issue belongs to the item of the line, step or suggestion its fact is on, flags it, and that item exists for it even when the recipe lacks the fact. An item is left to check while it is unconfirmed or flagged, and Needs Review counts those items, not facts or issues. A recipe Awaiting Review becomes Ready once it has no Review Item left to check, and so does an Our Version Awaiting Review; a Ready recipe can still have Review Items from Our Version.
_Avoid_: Review row, fact group

**Confirmed**:
Describes an enriched fact that an editor has accepted or corrected. Confirmed facts are never changed when enrichment runs again.
_Avoid_: Approved, verified

**Confirm Batch**:
The Review Items an editor confirms in one go, with the Enrichment Issues they resolve and the Canonical Ingredients they confirm, all stamped with one id so that undo reverses exactly that batch. If the batch made the recipe, or its Our Version, Ready, undo moves it back to Awaiting Review.
_Avoid_: Approval, transaction

**Original**:
The recipe exactly as captured from its source. It never changes after ingest, with one exception: a Schema Migration filled in the servings of recipes stored without them, read from the Original's own stored yield text, with nothing fetched.
_Avoid_: Source version, scraped version

**Our Version**:
The household's own changes to a recipe's ingredients and steps, stored as a layer on top of the original. Each recipe has at most one. Its edited and added ingredient lines are the editor's, Confirmed, until a wording fixed on another line prepared another way leaves one's food unconfirmed with an issue; its edited and added steps wait for enrichment. It can also hold a line's household substitutions, on a line it otherwise leaves as the Original has it.
_Avoid_: Personal adjustment, variant, fork

**Our Version Status**:
Where a recipe's Our Version is in enrichment: *Pending* (it has something enrichment still has to do), *Awaiting Review* (waiting for an editor to check it: enriched, or given an Enrichment Issue by a wording fixed elsewhere, by a removed or renamed line an unchanged step mentions, or by a line whose Step Portions add up past 1 across the effective steps) or *Ready*. Saving an edited or added step makes it Pending, enrichment then makes it Awaiting Review, and confirming its last Review Item makes it Ready. A recipe without Our Version has none. It is separate from the recipe's Enrichment Status, which stays Ready, so the recipe stays on the grocery list and in fridge matching while its Our Version waits.
_Avoid_: Pending (alone, for Our Version), Our Version enrichment flag

**Effective lines**:
A recipe's ingredient lines and steps as the household cooks them: the Original with Our Version applied. Removed lines and steps are left out, added ones sit where Our Version put them, and an unchanged line or step keeps the Original's facts, except that a step's Segment for a removed line shows as its text and its uses drop that line. A recipe shows its effective lines by default, and the Original on request.
_Avoid_: Merged recipe, current version

### Ratings and organization

**Difficulty**:
How hard a recipe is, rated separately for **Prep**, **Cook** and **Cleanup**. Each is rated 1–3. **Total Difficulty** is their sum (3–9).
_Avoid_: Effort, complexity

**Suggested Difficulty**:
The Difficulty that enrichment guesses for a recipe, stored as its own unconfirmed fact apart from the editor's Difficulty. The card and recipe view show it, labelled as a suggestion, and the card's Difficulty filters use it, only while the editor hasn't set a Difficulty. Confirming it makes it the recipe's Difficulty.
_Avoid_: Auto difficulty, estimated difficulty

**Stated Time**:
The prep, cook or total time a source gives for a recipe, kept as written. It is separate from difficulty.
_Avoid_: Duration estimate

**Tag**:
A label an editor makes up and attaches to recipes so they can be filtered by it. Tags match case-insensitively across the Collection and keep the spelling first used, so "WEEKNIGHT" on a new recipe becomes the Collection's "weeknight".
_Avoid_: Category (that word belongs to store categories), label

**Draft**:
An editor's unsaved changes, either to a saved recipe's Difficulty, servings, Tags and Preview Photo, to the list of Favorite Sites, or to the Store Categories in Kitchen settings. It is held only in that page, never stored or sent until the editor saves it as one batch with "Save N changes", and Cancel or leaving the page discards it. A Queued Ingest is not a draft: it is a Source waiting to become a recipe. Marking a Pantry Staple saves at once, so it is never part of a draft.
_Avoid_: Pending changes (*Pending* is an Enrichment Status), unsaved edit

**Favorite Site**:
A recipe website the household trusts and returns to when looking for new recipes. It has a name, an address and a note, and the household sets the order of the list. Its recipe count is derived, never stored: the cards whose host is exactly its address's host, lowercased and without `www.`, so a path in the address is ignored and a subdomain is another host. Two Favorite Sites can't share a host.
_Avoid_: Bookmark, source (a source is where particular recipes came from)

### Cooking and shopping

**Canonical Ingredient**:
The single name that every wording of an ingredient maps to, e.g. "boneless chicken thighs" maps to *chicken thigh*. Each one belongs to a **family**, a lowercase word that groups canonical ingredients, e.g. *chicken* for *chicken thigh* and *chicken breast*, and to a Store Category. Enrichment creates them, and an editor confirms them or creates one while editing a line. It names what is bought, so it has no FDC food: each line's match holds its own, and lines of one Canonical Ingredient may have different ones ("1 cup rice" and "3 cups cooked rice").
_Avoid_: Normalized ingredient, food item

**Wording Cache**:
What enrichment has learned about which Canonical Ingredient each wording of an ingredient means, keyed by the wording in lowercase with its spacing tidied and the punctuation and symbols around it stripped ("Stewing  Beef." and "▢ stewing beef" are *stewing beef*). Enrichment offers a cached wording's Canonical Ingredient first and the model still checks it; once an editor confirms the wording, it is the only one offered and enrichment never changes it. An editor who changes a line's Canonical Ingredient, or its FDC food or portion, fixes its wording: the cache confirms the Canonical Ingredient, and every line of that wording in the Collection takes it. A line prepared exactly the same way also takes the FDC food, with an FDC portion that fits its own unit; a line prepared another way with no match yet takes it too, its food unconfirmed, and is asked for an FDC food; a line prepared another way keeps its own FDC food and is left as it is, unless its Canonical Ingredient changed: then it takes the new one, its food unconfirmed, and is asked for an FDC food.
_Avoid_: Alias table, synonym list

**Pantry Staple**:
A canonical ingredient the household always has on hand. Pantry staples are left off grocery lists, listed apart so one that has run out can come back as an Extra, and ignored in fridge matching, except that a Confirmed substitute that is a pantry staple covers its need there, as a swap.
_Avoid_: Basics, essentials

**Fridge**:
The canonical ingredients someone has said they have right now, used to find recipes they can cook. Each phone keeps its own, and it isn't shared with the household.
_Avoid_: Inventory, pantry

**Week Plan**:
The recipes the household places on each day of one Monday-to-Sunday week. A day can be empty or hold several recipes, such as a main, a side and a sauce. Past Week Plans are kept, and a recipe on a day that has passed counts as cooked, so the plan also records what was cooked. The household corrects that record by adding or removing recipes on past days.
_Avoid_: Meal plan, menu, schedule

**Timer**:
A countdown started from a duration in a step, one of several that can run at once in the dock while the app stays in the foreground. A range such as 8-10 minutes is one timer: it chimes at the low end, to say check it, and alarms at the high end until it is cancelled or given another minute. A single duration only alarms. A timer with more than a minute to go can also have a minute taken off. A timer stays in the dock until it is cancelled, and can't be started again while it's there. It lives in the page and is never stored.
_Avoid_: Countdown, stopwatch, reminder

**Adjust choices**:
How one recipe shows while cooking it: a scale (½× to 3×), or for a Ratio Recipe with a Batch Size its Batch Size, a unit system (as written, metric or US) and, for any ingredient tapped, its own unit. They stay on the device and reset on leaving the recipe. Metric and US convert only within a kind, a weight to a weight and a volume to a volume; spoons stay spoons.
_Avoid_: Settings, preferences

**Step tick**:
A cook's mark that one step of a recipe is done, set and cleared with the tick under the step's number; a ticked step dims. Step ticks stay on the device, keyed by the step's id, and are never shared or queued, unlike a Grocery Item's tick, which is shared by the household and queued while offline.
_Avoid_: Checkbox, progress, done mark

**Cooking mode**:
A recipe shown full-screen, one step at a time, for cooking from: its effective steps, or the Original's when Adjust shows the Original. It opens at the first step without a Step tick. The Adjust choices are fixed while it's open, and a newer version of the recipe waits until it closes. Finish clears the recipe's Step ticks.
_Avoid_: Cook view, step-by-step mode

**Servings**:
How many servings a recipe makes, which Nutrition per serving divides by. The Original's are read from its yield's text, when that is a bare number or range or says servings: "Serves 6" gives 6, a range gives its exact middle ("4-5 servings" is 4.5), and "24 cookies" gives none. An editor can set the recipe's own, a whole number from 1 to 1000, which is used in place of the Original's, whichever version is shown, until it is cleared. It is stored on the recipe, never in the Original, and the yield shown stays the source's text. A Ratio Recipe doesn't use servings.
_Avoid_: Yield (that is the source's text, such as "24 cookies"), portions

**Nutrition per serving**:
A serving's calories, protein, fat, carbs and sodium, estimated from the FDC Snapshot's numbers copied onto the effective lines, with any swaps, over the recipe's servings (the editor's if set, else the Original's), and marked "≈". It is never stored and doesn't change with the scale. A line that can't be weighed (no amount, or a conversion below the Confidence Threshold) is listed as not counted; with none counted, or no servings, there is no estimate. A Ratio Recipe has none, even at a Batch Size.
_Avoid_: Macros, nutrition facts

**Confidence Threshold**:
What a line's conversion must clear before a volume or count shows as a weight: confirmed, with a confidence of at least 0.8. Below it the line stays in its written unit. A weight it gives is marked "≈".
_Avoid_: Cutoff

**Grocery List**:
The shared list of ingredients to buy, combined from the recipes in one Week Plan, plus any extras. Items ticked off are shared by the household.
_Avoid_: Shopping list

**Grocery Item**:
One row on a Grocery List, and the thing that's ticked off. It combines every recipe's need for one canonical ingredient, including recipes that say only "to taste". A recipe line that couldn't be matched to a canonical ingredient becomes its own item under "Other", as written, and so does every line of a Ratio Recipe planned by scale.
_Avoid_: Line (a line belongs to a recipe), entry (an entry belongs to a Week Plan)

**Extra**:
A Grocery Item an editor adds by hand to one week's Grocery List, such as paper towels or a pantry staple that has run out.
_Avoid_: Custom item, manual item

**Queued Change**:
A Grocery Item's tick or untick, or an Extra added, changed or removed, that an editor's phone keeps until the API takes it, shown as already made meanwhile, with "N changes waiting to sync" while they can't get through. It can be made offline and in every read-only mode, where every other edit is off, and the phone sends them in order whenever it can. A refusal for want of an editor keeps them and asks the editor to sign in; one the API will always refuse is dropped, with "1 offline change couldn't be saved". Only sign-out discards them, after asking. It has nothing to do with a Queued Ingest.
_Avoid_: Pending change (Pending is an Enrichment Status), offline write

**Store Category**:
The aisle-style group a Grocery Item appears under on the grocery list, e.g. Produce or Spices. The household can edit these groups.
_Avoid_: Section, aisle

**Kitchen settings**:
The household's shared settings for its kitchen, such as the Store Categories and their order. A new collection starts with Household, Produce, Meat, Aisles, Spices, Dairy, Frozen and Bakery.
_Avoid_: Preferences, config

### Keeping the collection safe

**Backup Snapshot**:
A gzipped JSON Lines copy of a stack's whole table, a header line and then one item per line, taken each night and before each prod release and kept in that stack's backup bucket alongside copies of its images. Once a month an editor runs `backup pull`, which saves the latest Backup Snapshot and any images it lacks to a folder the household controls, through short-lived download links from the API. It has nothing to do with the FDC Snapshot.
_Avoid_: Snapshot (alone), dump, export

**Restore**:
Putting data back from a Backup Snapshot: one recipe or one Week Plan on the stack the snapshot came from, or a whole prod snapshot into staging. Items are upgraded to the current schema version and take versions above any the stack has served, so no phone keeps an old copy.
_Avoid_: Import, rollback, recover

**Backup Drill**:
A restore of a whole prod Backup Snapshot into staging, followed by the end-to-end tests and a look by hand there, which shows that the backups work. The restore checks every item, the tests show only that the app serves, and the look shows a real recipe, its photo and a Week Plan. It passes only when the workflow is green and the look is done, and leaves the household's data on staging.
_Avoid_: Restore test, refresh

**Schema Migration**:
Moving every item in a stack's table from the schema version in `META#schema` to the one the new code reads, run by `migrate run` in each deploy before the new API goes live. Each item goes through the upgrade chain, one step per version, and the chain is kept forever so an old Backup Snapshot can be upgraded too. A deploy that doesn't change the schema migrates nothing.
_Avoid_: Data migration, backfill

**Updating**:
The read-only mode while a Schema Migration runs, from `migrate run` opening the window, by putting the `META#updating` item, until `migrate end` closes it after the new API is live. The API refuses every editor write with a 503 meanwhile, and editors see "Updating — editing is back in a few minutes." A failed deploy leaves the table Updating until a later deploy, or a `make migrate-end`, closes it. A Backup Drill makes staging Updating while it loads, and a failed one leaves it so until a rerun.
_Avoid_: Maintenance mode

**Read-only mode**:
A time when an editor can read but not edit, as if offline: offline itself, Updating, or the API unreachable while the network is up, as when the kill switch has tripped ("Editing is paused."). Queued Changes are still made; every other edit is greyed out with the reason. Visitors see nothing different.
_Avoid_: Paused (alone), locked
