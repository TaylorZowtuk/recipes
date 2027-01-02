"""The domain model: one shape for DynamoDB items and the API (recipe data model ADR)."""

import secrets
import unicodedata
from datetime import UTC, date, datetime
from itertools import chain
from typing import TYPE_CHECKING, Annotated, Literal, cast
from urllib.parse import urlsplit

from pydantic import (
    AfterValidator,
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
    model_validator,
)

if TYPE_CHECKING:
    from collections.abc import Callable

SCHEMA_VERSION = 3

# A ULID in Crockford base32. The first character is at most 7, since the timestamp is 48 bits.
Ulid = Annotated[str, StringConstraints(pattern=r"^[0-7][0-9A-HJKMNP-TV-Z]{25}$")]
_CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"
Rating = Annotated[int, Field(ge=1, le=3)]
# The servings an editor sets on a recipe.
EditorServings = Annotated[int, Field(strict=True, ge=1, le=1000)]
# A website's dedupe key, under DynamoDB's 2048-byte key with room for the guard's `SOURCE#` prefix.
MAX_KEY_BYTES = 2000
# A Source's link: http(s) in any case, since it's rendered as a link. The string is kept exactly,
# and no longer than a key, so tracking parameters dropped from the key can't swell the item.
WebUrl = Annotated[str, StringConstraints(pattern=r"(?i)^https?://\S+$", max_length=MAX_KEY_BYTES)]
# A Favorite Site's limits, and the list's, so the one item stays far below DynamoDB's 400 KB.
MAX_FAVORITE_SITES = 100
MAX_SITE_NOTE = 500
# An Original's limits, so a save past them is a 422 rather than an item past DynamoDB's 400 KB:
# each field's, and its whole size as JSON, which leaves the rest of the item room.
MAX_LABEL = 200
Line = Annotated[str, StringConstraints(max_length=2000)]
Label = Annotated[str, StringConstraints(max_length=MAX_LABEL)]
MAX_LINES = 500
MAX_ORIGINAL_BYTES = 350 * 1024
# A whole recipe as JSON, below DynamoDB's 400 KB item limit with room for its other attributes.
MAX_RECIPE_BYTES = 390_000
# A photo's content hash (recipes.images.image_id), which names its objects in the images bucket.
ImageId = Annotated[str, StringConstraints(pattern=r"^[0-9a-f]{32}$")]
# Where a focal point sits across or down its photo, from 0 at the left or top to 1.
Fraction = Annotated[float, Field(ge=0, le=1)]


def new_ulid() -> str:
    """A new ULID: the time in milliseconds, then 80 random bits, so ids sort by creation."""
    value = int(datetime.now(UTC).timestamp() * 1000) << 80 | secrets.randbits(80)
    return "".join(_CROCKFORD[value >> shift & 31] for shift in range(125, -1, -5))


class Model(BaseModel):
    # Every field is in what the API sends, defaults included, so the generated client says so.
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)


class WebsiteSource(Model):
    kind: Literal["website"] = "website"
    url: WebUrl
    site_name: Label
    captured_at: datetime


# A spreadsheet's id, as in a Google Sheets link's `/d/<id>/`, which keys its entries' guards.
SheetId = Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9_-]+$", max_length=MAX_LABEL)]


class SpreadsheetSource(Model):
    kind: Literal["spreadsheet"] = "spreadsheet"
    url: WebUrl
    sheet_id: SheetId
    entry_name: Annotated[str, StringConstraints(min_length=1, max_length=MAX_LABEL)]
    captured_at: datetime


Source = Annotated[WebsiteSource | SpreadsheetSource, Field(discriminator="kind")]


class IngredientLine(Model):
    id: Label
    component: Label | None = None
    text: Line


class Step(Model):
    id: Label
    component: Label | None = None
    text: Line


class RecipeYield(Model):
    text: Label
    servings: int | Annotated[float, Field(allow_inf_nan=False)] | None = None
    unit: str | None = None


class StatedTime(Model):
    """A Stated Time as written, with its seconds when the text could be read."""

    text: Label
    seconds: int | None = None


class StatedTimes(Model):
    prep: StatedTime | None = None
    cook: StatedTime | None = None
    total: StatedTime | None = None


RatioBasis = Literal["volume", "mass"]
# The units a Batch Size is in, for each ratio_basis.
BatchUnit = Literal["tsp", "tbsp", "cup", "ml", "l", "g", "kg", "oz", "lb"]
BATCH_UNITS: dict[RatioBasis, tuple[BatchUnit, ...]] = {
    "volume": ("tsp", "tbsp", "cup", "ml", "l"),
    "mass": ("g", "kg", "oz", "lb"),
}
BatchQuantity = Annotated[float, Field(strict=True, ge=0.001, le=10_000, allow_inf_nan=False)]


class BatchSize(Model):
    """How much of a Ratio Recipe to make, e.g. 7 tsp."""

    quantity: BatchQuantity
    unit: BatchUnit


class Original(Model):
    """The recipe exactly as captured from its Source. A Ratio Recipe's amounts are parts, of
    the volume or mass its `ratio_basis` says, with the Batch Size its Source gives, if any.
    """

    # `yield` is a Python keyword, so the field has another name in code only.
    model_config = ConfigDict(validate_by_name=True, serialize_by_alias=True)

    title: Annotated[str, StringConstraints(max_length=300)]
    description: Annotated[str, StringConstraints(max_length=5000)] | None = None
    author: Label | None = None
    extractor: Label
    ingredients: Annotated[list[IngredientLine], Field(max_length=MAX_LINES)]
    steps: Annotated[list[Step], Field(max_length=MAX_LINES)]
    recipe_yield: RecipeYield | None = Field(
        default=None, validation_alias="yield", serialization_alias="yield"
    )
    stated_times: StatedTimes = StatedTimes()
    amounts: Literal["absolute", "ratio"] = "absolute"
    ratio_basis: RatioBasis | None = None
    default_batch: BatchSize | None = None

    @model_validator(mode="after")
    def _ratio_fields_only_on_a_ratio_recipe(self) -> Original:
        if (self.amounts == "ratio") != (self.ratio_basis is not None):
            msg = "A Ratio Recipe, and only one, has a ratio_basis"
            raise ValueError(msg)
        batch, basis = self.default_batch, self.ratio_basis
        if batch and (basis is None or batch.unit not in BATCH_UNITS[basis]):
            msg = "A default_batch is a Ratio Recipe's, in a unit of its ratio_basis"
            raise ValueError(msg)
        return self

    @model_validator(mode="after")
    def _fits_an_item(self) -> Original:
        if len(self.model_dump_json().encode()) > MAX_ORIGINAL_BYTES:
            msg = f"An Original is at most {MAX_ORIGINAL_BYTES} bytes as JSON"
            raise ValueError(msg)
        return self


class Difficulty(Model):
    prep: Rating
    cook: Rating
    cleanup: Rating


class Image(Model):
    id: ImageId
    width: Annotated[int, Field(gt=0)]
    height: Annotated[int, Field(gt=0)]
    origin: WebUrl  # where the photo was fetched from


class Preview(Model):
    """A recipe's Preview Photo, cropped round about its Focal Point."""

    image_id: ImageId
    focal_x: Fraction
    focal_y: Fraction


EnrichmentStatus = Literal["pending", "awaiting_review", "ready"]
# How a recipe came into the Collection: "add_a_recipe" is an editor adding it from a website, and
# "bulk_import" skips Awaiting Review once enriched, unless an LLM extracted its Original.
IngestChannel = Literal["add_a_recipe", "bulk_import"]


Amount = Annotated[float, Field(ge=0, allow_inf_nan=False)]


class Quantity(Model):
    """An amount as a range, with `low` equal to `high` for a single value."""

    low: Amount
    high: Amount

    @model_validator(mode="after")
    def _runs_upward(self) -> Quantity:
        if self.high < self.low:
            msg = "A quantity's high is at least its low"
            raise ValueError(msg)
        return self


class Fact(Model):
    """What every enriched fact records: where it came from, and whether an editor confirmed it."""

    provenance: Literal["source", "parser", "fdc", "llm", "editor"]
    confidence: Fraction
    estimated: bool
    confirmed: bool = False
    confirmed_by: Label | None = None
    confirmed_at: datetime | None = None
    confirm_batch: Label | None = None


# The units a line's amount is a mass or a volume in, as the parser writes them (pint's short
# symbols) and as an editor may spell them. Any other unit counts something: "cloves", "can".
MASS_UNITS = frozenset(
    {"g", "gram", "grams", "kg", "kilogram", "kilograms", "mg", "milligram", "milligrams"}
    | {"oz", "ounce", "ounces", "lb", "lbs", "pound", "pounds"}
)
VOLUME_UNITS = frozenset(
    {"ml", "milliliter", "milliliters", "millilitre", "millilitres", "l", "liter", "liters"}
    | {"litre", "litres", "cl", "centiliter", "centiliters", "centilitre", "centilitres"}
    | {"dl", "deciliter", "deciliters", "decilitre", "decilitres", "cc", "cm3"}
    | {"tsp", "teaspoon", "teaspoons", "tbsp", "tablespoon", "tablespoons", "cup", "cups"}
    | {"floz", "fl oz", "fl", "pt", "pint", "pints", "qt", "quart", "quarts", "gal", "gallon"}
    | {"gallons", "jig"}
)


def unit_kind(unit: str | None) -> Literal["mass", "volume", "count"]:
    """Whether a line's unit weighs, measures a volume or counts, as the parser decides it."""
    spelled = (unit or "").strip().lower()
    if spelled in MASS_UNITS:
        return "mass"
    return "volume" if spelled in VOLUME_UNITS else "count"


class ParseFact(Fact):
    """An ingredient line read into its parts. No quantity means no amount, as in "to taste"."""

    quantity: Quantity | None
    unit: Label | None
    unit_kind: Literal["mass", "volume", "count"] | None
    name: Label
    short_name: Label | None = None
    preparation: Label | None
    comment: Label | None = None  # the line's remark: "or to taste", "plus more for serving"
    optional: bool = False  # "optional", "for garnish" or "to serve"


class MatchFact(Fact):
    """The line's Canonical Ingredient, with the FDC food and portion row the model or an editor
    chose. Every match has an FDC food: where none really fits, the closest one.
    """

    canonical_id: Ulid
    fdc_id: int
    portion_id: int | None


# The FDC Snapshot's two datasets.
Dataset = Literal["foundation", "sr_legacy"]


# A nutrient as FDC states it, which may be a little below zero: carbohydrate "by difference"
# is what's left of 100 g after the rest, rounding and all.
Nutrient = Annotated[float, Field(allow_inf_nan=False)]


class Per100g(Model):
    """The FDC Snapshot's nutrition for 100 g of the matched food, as FDC states it."""

    kcal: Nutrient | None
    protein_g: Nutrient | None
    fat_g: Nutrient | None
    carbs_g: Nutrient | None
    sodium_mg: Nutrient | None


class FdcNumbers(Model):
    """The FDC Snapshot's numbers for a food, copied in: a density for a volume, the grams in one
    count unit for a count, or the reason it doesn't convert, and its nutrition.
    """

    dataset: Dataset
    release: Label
    density_g_per_ml: Amount | None
    grams_per_count: Amount | None
    count_unit: Label | None
    refused: Label | None
    per_100g: Per100g


class ConversionFact(Fact, FdcNumbers):
    """How the line converts to grams, with its FDC food's numbers copied from the FDC Snapshot."""

    fdc_id: int


# How much of a substitute stands in for one unit of the line's amount, in the line's unit.
Ratio = Annotated[float, Field(gt=0, le=10, allow_inf_nan=False)]


class EnrichmentSubstitution(Model):
    """Something the recipe says may stand in for the line, quoted as the recipe words it, with
    its Canonical Ingredient, how much to use, and its FDC food and FDC portion, as enrichment
    sends it: the API fills in the numbers.
    """

    wording: Label
    canonical_id: Ulid
    ratio: Ratio
    note: Label  # e.g. "use half as much if dried"
    fdc_id: int
    portion_id: int | None


class Substitution(EnrichmentSubstitution):
    """A substitute as stored, with its FDC food's numbers copied from the FDC Snapshot."""

    fdc: FdcNumbers


# The most substitutes a line holds, so recipe text steering the model can't swell the recipe.
MAX_SUBSTITUTES = 5


class SubstitutionsFact(Fact):
    """A line's substitutions, which an editor confirms together in one tap. Only Our Version
    holds an empty list, for a line the household substitutes nothing on: the Original stores
    none rather than an empty list.
    """

    items: Annotated[list[Substitution], Field(max_length=MAX_SUBSTITUTES)]


class EnrichmentSubstitutionsFact(Fact):
    """A line's substitutions as enrichment sends them, without their FDC numbers."""

    items: Annotated[list[EnrichmentSubstitution], Field(min_length=1, max_length=MAX_SUBSTITUTES)]


class EnrichmentLineFacts(Model):
    """A line's facts as enrichment sends them: the API builds its conversion from its match."""

    parse: ParseFact | None = None
    match: MatchFact | None = None
    substitutions: EnrichmentSubstitutionsFact | None = None


class IngredientFacts(Model):
    parse: ParseFact | None = None
    match: MatchFact | None = None
    conversion: ConversionFact | None = None
    substitutions: SubstitutionsFact | None = None


class TextSegment(Model):
    t: Literal["text"] = "text"
    v: Line


# How much of an ingredient line one mention or one step uses: more than none, and at most all of
# it.
Portion = Annotated[float, Field(gt=0, le=1, allow_inf_nan=False)]
# How far past 1 a line's portions may add up to, for floating point: nine ninths.
PORTION_TOLERANCE = 1e-9


class IngredientSegment(Model):
    """Where a step names an ingredient line, which renders its amount times its portion, scaled."""

    t: Literal["ingredient"] = "ingredient"
    ref: Label  # the ingredient line's id
    written: Line
    portion: Portion  # of the line, used where the step names it here


Seconds = Annotated[int, Field(ge=0)]


class DurationSegment(Model):
    """A time written in a step, as a range in seconds: a timer chimes at its low end."""

    t: Literal["duration"] = "duration"
    low_s: Seconds
    high_s: Seconds
    written: Line

    @model_validator(mode="after")
    def _runs_upward(self) -> DurationSegment:
        if self.high_s < self.low_s:
            msg = "A duration's high_s is at least its low_s"
            raise ValueError(msg)
        return self


class TemperatureSegment(Model):
    """A temperature written in a step, in whole degrees Celsius, or two that share a scale:
    "350-375°F", "425 to 350°F".
    """

    t: Literal["temperature"] = "temperature"
    c: int
    second_c: int | None = None  # the second of two, in the order written, so maybe the lower
    written: Line


Segment = Annotated[
    TextSegment | IngredientSegment | DurationSegment | TemperatureSegment,
    Field(discriminator="t"),
]


def written_as(segment: Segment) -> str:
    """The words of the step's text a segment is."""
    return segment.v if isinstance(segment, TextSegment) else segment.written


class SegmentsFact(Fact):
    """A step's text split into typed pieces, in order, which together are its text exactly."""

    segments: Annotated[list[Segment], Field(max_length=MAX_LINES)]


class StepUse(Model):
    ref: Label  # the ingredient line's id
    portion: Portion


class UsesFact(Fact):
    """The ingredient lines a step uses, with how much of each. Across all of a recipe's steps,
    an ingredient's `portion`s add up to at most 1. In a step with segments, each line's `portion`
    is its ingredient segments' Step Portions summed.
    """

    uses: Annotated[list[StepUse], Field(max_length=MAX_LINES)]


class StepFacts(Model):
    segments: SegmentsFact | None = None
    uses: UsesFact | None = None


class DifficultyFact(Fact, Difficulty):
    """The Difficulty enrichment suggests. An editor's own Difficulty always wins over it."""


class RecipeFacts(Model):
    """A recipe's facts, kept apart from its Original. A fact's path is its id: `i3.parse` is
    `ingredients["i3"].parse`, `s2.uses` is `steps["s2"].uses`, and `difficulty` is `difficulty`.
    """

    ingredients: dict[str, IngredientFacts] = {}
    steps: dict[str, StepFacts] = {}
    difficulty: DifficultyFact | None = None


class EnrichmentFacts(Model):
    """A recipe's facts as enrichment sends them, without any FDC numbers."""

    ingredients: dict[str, EnrichmentLineFacts] = {}
    steps: dict[str, StepFacts] = {}
    difficulty: DifficultyFact | None = None


class EnrichmentIssue(Model):
    """Something enrichment corrected or was unsure about, on the fact `fact_id` names, or what an
    editor's FDC food pick on another line left to check: a line no portion of the food fits
    (on its conversion), or a line prepared another way that may need another food (on its match).
    Those propose no correction (no `before` or `after`) and are settled by editing the line.
    One the API raises on a line or step proposes none either: `settles_on_confirm` when confirming
    it as it is settles the issue, as for a line enrichment left without a match, or a step with a
    line Our Version removed or a Step Portion it capped; else only an edit does, as for steps that
    together use more than all of a line, which names that line in `line_id`.
    """

    id: Ulid
    fact_id: Label  # e.g. "i3.match"
    before: Line | None = None
    after: Line | None = None
    reason: Line
    model: Label | None = None
    status: Literal["open", "resolved"] = "open"
    confirm_batch: Label | None = None
    settles_on_confirm: bool = False
    line_id: Label | None = None


def confirm_settles(issue: EnrichmentIssue) -> bool:
    """Whether confirming the issue's fact resolves it: it proposes a correction, which the
    confirm accepts, or it is one that confirming the fact as it is settles.
    """
    return issue.after is not None or issue.settles_on_confirm


def normalize_wording(name: str) -> str:
    """The Wording Cache's key for an ingredient's name: lowercase, with its whitespace collapsed
    and the punctuation and symbols around it ("▢", "•") stripped. Plurals stay as written.
    """
    wording = " ".join(name.lower().split())
    edges = [i for i, c in enumerate(wording) if not _edge(c)]
    return wording[edges[0] : edges[-1] + 1] if edges else ""


def _edge(character: str) -> bool:
    """Whether a wording sheds the character at its ends: whitespace, punctuation, a symbol, or an
    invisible character that styles one ("✔️"). An accent written as its own character stays.
    """
    category = unicodedata.category(character)
    return (
        character.isspace() or category[0] in "PS" or category == "Cf" or character in EMOJI_STYLE
    )


EMOJI_STYLE = "\N{VARIATION SELECTOR-15}\N{VARIATION SELECTOR-16}\N{COMBINING ENCLOSING KEYCAP}"


def _normalized(name: str) -> str:
    wording = normalize_wording(name)
    if not wording:
        msg = "A wording is more than punctuation"
        raise ValueError(msg)
    return wording


class CanonicalIngredient(Model):
    """`CANON` / `<id>`: the one name every wording of an ingredient maps to."""

    id: Ulid
    name: Label
    family: Annotated[Label, AfterValidator(str.lower)]  # e.g. "chicken"
    store_category_id: str  # one of the Kitchen settings' Store Categories
    pantry_staple: bool = False
    confirmed: bool = False
    confirm_batch: Label | None = None  # the Confirm Batch that confirmed it, which undo reverts
    version: int
    schema_version: int


class Wording(Model):
    """`WORDING` / `<wording>`: the Wording Cache's entry for one normalized wording. Enrichment
    may replace it until an editor confirms it.
    """

    wording: Annotated[Label, AfterValidator(_normalized)]
    canonical_id: Ulid
    confirmed: bool = False
    schema_version: int


# The most Enrichment Issues one enrichment raises, so it can't swell the recipe item.
MAX_ISSUES = 200


class Enrichment(Model):
    """What the enrich CLI found in a Pending recipe, keyed by the Original's line ids, with the
    Canonical Ingredients it creates and the wordings it learns. `fdc_release` is the FDC
    Snapshot release it chose FDC foods and FDC portions from, which must be the API's.
    """

    enrichment_version: int
    fdc_release: Label
    facts: EnrichmentFacts
    issues: Annotated[list[EnrichmentIssue], Field(max_length=MAX_ISSUES)] = []
    canonical_ingredients: list[CanonicalIngredient] = []
    wordings: list[Wording] = []

    @model_validator(mode="after")
    def _each_once(self) -> Enrichment:
        ids = [canonical.id for canonical in self.canonical_ingredients]
        wordings = [wording.wording for wording in self.wordings]
        if len(set(ids)) < len(ids) or len(set(wordings)) < len(wordings):
            msg = "Each Canonical Ingredient and wording is in an enrichment once"
            raise ValueError(msg)
        return self


class OurLine(Model):
    """An Our Version line, which replaces the Original's line or is added: its text, built from
    its parse, which Our Version's facts hold with the line's other facts.
    """

    text: Line
    component: Label | None = None


class AddedLine(OurLine):
    """A line Our Version adds, after the effective line `after` names, or first for none."""

    id: Label
    after: Label | None


class OurStep(Model):
    """An Our Version step, which replaces the Original's step or is added: only its text until
    enrich segments it.
    """

    text: Line
    component: Label | None = None


class AddedStep(OurStep):
    """A step Our Version adds, after the effective step `after` names, or first for none."""

    id: Label
    after: Label | None


class OurLines(Model):
    edit: Annotated[dict[str, OurLine], Field(max_length=MAX_LINES)] = {}
    remove: Annotated[list[Label], Field(max_length=MAX_LINES)] = []
    add: Annotated[list[AddedLine], Field(max_length=MAX_LINES)] = []


class OurSteps(Model):
    edit: Annotated[dict[str, OurStep], Field(max_length=MAX_LINES)] = {}
    remove: Annotated[list[Label], Field(max_length=MAX_LINES)] = []
    add: Annotated[list[AddedStep], Field(max_length=MAX_LINES)] = []


Note = Annotated[str, StringConstraints(max_length=5000)]


class OurVersion(Model):
    """The household's whole-line overlay on the Original, by line and step id. A line or step it
    leaves alone keeps the Original's text and facts; one it edits or adds has its facts in
    `facts`, addressed as the Original's are, so `our_version.i4.parse` is
    `facts.ingredients["i4"].parse`.
    """

    ingredients: OurLines = OurLines()
    steps: OurSteps = OurSteps()
    facts: RecipeFacts = RecipeFacts()
    note: Note | None = None
    edited_at: datetime


class Recipe(Model):
    id: Ulid
    schema_version: int
    version: int
    source: Source
    dedupe_key: str
    original: Original
    tags: list[str] = []
    difficulty: Difficulty | None = None
    # The editor's, used in place of the Original's yield's.
    servings: EditorServings | None = None
    images: list[Image] = []
    preview: Preview | None = None
    status: EnrichmentStatus
    ingest_channel: IngestChannel | None = None
    facts: RecipeFacts = RecipeFacts()
    enrichment_version: int | None = None
    fdc_release: Label | None = None
    issues: list[EnrichmentIssue] = []
    # The Confirm Batch that moved it from Awaiting Review to Ready, so undoing it moves it back.
    ready_batch: Label | None = None
    our_version: OurVersion | None = None
    # Where Our Version is in enrichment, apart from `status`; none without Our Version.
    our_version_status: EnrichmentStatus | None = None
    # The Confirm Batch that made Our Version Ready, so undoing it moves Our Version back.
    our_version_ready_batch: Label | None = None
    # The highest numbers any Our Version gave an added line's or step's id. They outlive Remove
    # Our Version, so no id is given twice and a Step tick never lands on a new step.
    our_version_last_line: int = 0
    our_version_last_step: int = 0

    @model_validator(mode="after")
    def _our_version_with_its_status(self) -> Recipe:
        if (self.our_version is None) != (self.our_version_status is None):
            msg = "A recipe has Our Version and its status together, or neither"
            raise ValueError(msg)
        return self


class EffectiveLine(IngredientLine):
    """A line of the effective recipe, and whether Our Version edited or added it."""

    change: Literal["edited", "added"] | None = None


class EffectiveStep(Step):
    """A step of the effective recipe, and whether Our Version edited or added it."""

    change: Literal["edited", "added"] | None = None


class Effective(Model):
    """The recipe as Our Version shows it: its lines and steps in order, and their facts by id."""

    ingredients: list[EffectiveLine]
    steps: list[EffectiveStep]
    facts: RecipeFacts


def effective(recipe: Recipe) -> Effective:
    """The recipe as Our Version shows it, or the Original without one, as the PWA's `effective`.
    An edited or added line or step has Our Version's facts (none for a step until enrich
    segments it); one left alone keeps the Original's, apart from the substitutions Our Version
    holds for it, even none, which replace the Original's; a removed one is left out. A step's
    Segment for a line not among the effective lines shows as its text, with no amount, and its
    uses drop it.
    """
    original, facts, ours = recipe.original, recipe.facts, recipe.our_version
    if ours is None:
        return Effective(
            ingredients=[EffectiveLine(**line.model_dump()) for line in original.ingredients],
            steps=[EffectiveStep(**step.model_dump()) for step in original.steps],
            facts=facts,
        )
    line_facts: dict[str, IngredientFacts] = {}
    step_facts: dict[str, StepFacts] = {}
    lines = overlay(original.ingredients, ours.ingredients.remove, ours.ingredients.add)

    def line_of(item: IngredientLine | AddedLine) -> EffectiveLine:
        edit = ours.ingredients.edit.get(item.id)
        added = isinstance(item, AddedLine)
        held = ours.facts.ingredients if added or edit else facts.ingredients
        if (found := held.get(item.id)) is not None:
            line_facts[item.id] = found
        if not added and edit is None:
            household = ours.facts.ingredients.get(item.id)
            if household is not None and household.substitutions is not None:
                theirs = line_facts.get(item.id, IngredientFacts())
                with_household = {"substitutions": household.substitutions}
                line_facts[item.id] = theirs.model_copy(update=with_household)
            return EffectiveLine(**item.model_dump())
        written = edit or item
        change = "added" if added else "edited"
        return EffectiveLine(
            id=item.id, component=written.component, text=written.text, change=change
        )

    def step_of(item: Step | AddedStep) -> EffectiveStep:
        edit = ours.steps.edit.get(item.id)
        added = isinstance(item, AddedStep)
        held = ours.facts.steps if added or edit else facts.steps
        if (found := held.get(item.id)) is not None:
            step_facts[item.id] = _without(found, {line.id for line in lines})
        if not added and edit is None:
            return EffectiveStep(**item.model_dump())
        written = edit or item
        change = "added" if added else "edited"
        return EffectiveStep(
            id=item.id, component=written.component, text=written.text, change=change
        )

    steps = overlay(original.steps, ours.steps.remove, ours.steps.add)
    return Effective(
        ingredients=[line_of(item) for item in lines],
        steps=[step_of(item) for item in steps],
        facts=facts.model_copy(update={"ingredients": line_facts, "steps": step_facts}),
    )


def _without(facts: StepFacts, kept: set[str]) -> StepFacts:
    """The step's facts with each Segment for a line not in `kept` shown as its text, with no
    amount, and its uses only of the kept lines.
    """
    segments, uses = facts.segments, facts.uses
    if segments is not None:
        shown = [
            (
                TextSegment(v=s.written)
                if isinstance(s, IngredientSegment) and s.ref not in kept
                else s
            )
            for s in segments.segments
        ]
        segments = segments.model_copy(update={"segments": shown})
    if uses is not None:
        uses = uses.model_copy(update={"uses": [u for u in uses.uses if u.ref in kept]})
    return StepFacts(segments=segments, uses=uses)


def overlay[T: (IngredientLine, Step), A: (AddedLine, AddedStep)](
    items: list[T], remove: list[str], add: list[A]
) -> list[T | A]:
    """The Original's items less the removed ones, each added item after the one its `after`
    names (first for none), several after the same one in the order Our Version lists them.
    """
    out: list[T | A] = []

    def place(after: str | None) -> None:
        for item in add:
            if item.after == after:
                out.append(item)
                place(item.id)

    place(None)
    for item in items:
        if item.id in remove:
            continue
        out.append(item)
        place(item.id)
    return out


# The prefix of a fact's path in Our Version: `our_version.i4.match`.
OUR_VERSION = "our_version."

# The facts an editor checks together as one Review Item, for an ingredient line and for a step.
LINE_ITEM = ("parse", "match", "conversion")
STEP_ITEM = ("segments", "uses")


def fact_paths(facts: RecipeFacts) -> list[str]:
    """The path of every fact the recipe has."""
    holders = chain(facts.ingredients.items(), facts.steps.items())
    paths = [
        f"{owner}.{kind}"
        for owner, holder in holders
        for kind in type(holder).model_fields
        if getattr(holder, kind)
    ]
    return paths + (["difficulty"] if facts.difficulty else [])


def review_items(recipe: Recipe) -> dict[str, list[str]]:
    """Each Review Item's fact paths, by the item's id, for the facts the recipe has: a line's
    parse, match and conversion (`i3`), a line's substitutions (`i3.substitutions`), a step's
    segments and uses (`s2`), and the suggested Difficulty (`difficulty`) unless the editor set
    the recipe's own. Our Version's facts make its own items, prefixed (`our_version.s2`), apart
    from the Original's, which still count. An open Enrichment Issue's fact joins its item, which
    it makes if the recipe lacks the item's facts, so the editor can accept its correction.
    """
    facts = recipe.facts
    items = _items(facts, "")
    if facts.difficulty and recipe.difficulty is None:
        items["difficulty"] = ["difficulty"]
    if recipe.our_version:
        items |= _items(recipe.our_version.facts, OUR_VERSION)
    items = {item: paths for item, paths in items.items() if paths}
    for fact_id in _open(recipe):
        paths = items.setdefault(item_of(fact_id), [])
        if fact_id not in paths:
            paths.append(fact_id)
    return items


def _items(facts: RecipeFacts, prefix: str) -> dict[str, list[str]]:
    """The Review Items of the lines and steps in `facts`, their ids and paths under `prefix`."""
    items: dict[str, list[str]] = {}
    for line_id, line in facts.ingredients.items():
        owner = f"{prefix}{line_id}"
        items[owner] = [f"{owner}.{kind}" for kind in LINE_ITEM if getattr(line, kind)]
        if line.substitutions:
            items[f"{owner}.substitutions"] = [f"{owner}.substitutions"]
    for step_id, step in facts.steps.items():
        owner = f"{prefix}{step_id}"
        items[owner] = [f"{owner}.{kind}" for kind in STEP_ITEM if getattr(step, kind)]
    return items


def _open(recipe: Recipe) -> list[str]:
    """The facts of the recipe's open Enrichment Issues."""
    return [issue.fact_id for issue in recipe.issues if issue.status == "open"]


def item_of(fact_id: str) -> str:
    """The Review Item a fact belongs to: `i3.match` to `i3`, `i3.substitutions` to itself, and
    `our_version.s2.uses` to `our_version.s2`.
    """
    if fact_id.startswith(OUR_VERSION):
        return OUR_VERSION + item_of(fact_id.removeprefix(OUR_VERSION))
    if fact_id == "difficulty" or fact_id.endswith(".substitutions"):
        return fact_id
    return fact_id.partition(".")[0]


def kept_items(facts: RecipeFacts) -> set[str]:
    """The Review Items re-enrichment keeps whole: each with a Confirmed fact."""
    return {
        item_of(path)
        for path in fact_paths(facts)
        if (fact := fact_at(facts, path)) and fact.confirmed
    }


# Every kind of fact a recipe stores.
type StoredFact = (
    ParseFact | MatchFact | ConversionFact | SubstitutionsFact | SegmentsFact | UsesFact
) | DifficultyFact


def fact_at(facts: RecipeFacts, path: str) -> StoredFact | None:
    """The fact at `path`, such as `i3.match`, `s2.uses` or `difficulty`, if the recipe has it."""
    if path == "difficulty":
        return facts.difficulty
    owner, _, kind = path.partition(".")
    holder = facts.ingredients.get(owner) or facts.steps.get(owner)
    if holder is None or kind not in type(holder).model_fields:
        return None
    return cast("StoredFact | None", getattr(holder, kind))


def fact_of(recipe: Recipe, path: str) -> StoredFact | None:
    """The fact at `path` in the Original's facts, or in Our Version's for `our_version.s2.uses`,
    if the recipe has it.
    """
    if not path.startswith(OUR_VERSION):
        return fact_at(recipe.facts, path)
    ours = recipe.our_version
    return fact_at(ours.facts, path.removeprefix(OUR_VERSION)) if ours else None


def recipe_fact_paths(recipe: Recipe) -> list[str]:
    """The path of every fact the recipe has, the Original's and then Our Version's."""
    ours = recipe.our_version
    theirs = [OUR_VERSION + path for path in fact_paths(ours.facts)] if ours else []
    return [*fact_paths(recipe.facts), *theirs]


class NeedsReview(Model):
    open_issues: int
    unconfirmed: int  # Review Items left to check: a fact not yet Confirmed, or an open issue
    # The Review Items left to check that carry an open Enrichment Issue. Cards stored before this
    # count have none, and gain it on their next write.
    flagged: int = 0


def needs_review(recipe: Recipe) -> NeedsReview:
    """What the recipe still has for an editor to check, the Original's and Our Version's."""
    return _left(recipe, review_items(recipe))


def _left(recipe: Recipe, items: dict[str, list[str]]) -> NeedsReview:
    """What is left to check of `items`, some of the recipe's Review Items."""
    open_facts = _open(recipe)
    paths = [path for item in items.values() for path in item]
    flagged = [any(path in open_facts for path in item) for item in items.values()]
    unconfirmed = [
        any(not fact.confirmed for path in item if (fact := fact_of(recipe, path)))
        for item in items.values()
    ]
    return NeedsReview(
        open_issues=sum(fact_id in paths for fact_id in open_facts),
        unconfirmed=sum(f or u for f, u in zip(flagged, unconfirmed, strict=True)),
        flagged=sum(flagged),
    )


def _left_in(recipe: Recipe, *, ours: bool) -> int:
    """How many of Our Version's Review Items, or else the Original's, are left to check."""
    items = review_items(recipe)
    mine = {item: paths for item, paths in items.items() if item.startswith(OUR_VERSION) == ours}
    return _left(recipe, mine).unconfirmed


def resolve(
    recipe: Recipe, on: Callable[[str], bool], batch: str | None = None
) -> list[EnrichmentIssue]:
    """The recipe's issues, with the open ones on facts `on` picks resolved in `batch`, or in no
    batch for an editor's edit.
    """
    return [
        issue.model_copy(update={"status": "resolved", "confirm_batch": batch})
        if issue.status == "open" and on(issue.fact_id)
        else issue
        for issue in recipe.issues
    ]


def settled(recipe: Recipe, ready_batch: str | None = None) -> Recipe:
    """The reviewed recipe, Ready in `ready_batch` if it was Awaiting Review and nothing of the
    Original's is left to check, whatever Our Version has left. An editor's edit or own
    Difficulty makes it Ready in no batch.
    """
    if recipe.status == "awaiting_review" and _left_in(recipe, ours=False) == 0:
        return recipe.model_copy(update={"status": "ready", "ready_batch": ready_batch})
    return recipe


def our_version_settled(recipe: Recipe, ready_batch: str | None = None) -> Recipe:
    """The recipe with its Our Version Ready in `ready_batch` if it was Awaiting Review and none
    of its Review Items is left to check: no unconfirmed fact and no open issue. An editor's edit
    makes it Ready in no batch.
    """
    if recipe.our_version_status == "awaiting_review" and _left_in(recipe, ours=True) == 0:
        return recipe.model_copy(
            update={"our_version_status": "ready", "our_version_ready_batch": ready_batch}
        )
    return recipe


def effective_difficulty(recipe: Recipe) -> tuple[Difficulty | None, bool]:
    """The recipe's Difficulty and whether it is only a suggestion: the editor's, or else
    enrichment's, which is a suggestion until an editor confirms it.
    """
    if recipe.difficulty is not None or (suggestion := recipe.facts.difficulty) is None:
        return recipe.difficulty, False
    difficulty = Difficulty.model_validate(
        suggestion.model_dump(include=set(Difficulty.model_fields))
    )
    return difficulty, not suggestion.confirmed


class FridgeNeed(Model):
    """A Canonical Ingredient the recipe needs, and the substitutes of its Confirmed
    substitutions.
    """

    c: Ulid
    subs: list[Ulid]


class FridgeIndex(Model):
    """What the Fridge matches a recipe on, from its effective lines across all Components: its
    needs, its optional lines' Canonical Ingredients, and its lines with none, as written.
    """

    needs: list[FridgeNeed]
    optional: list[Ulid]
    unresolved: list[Line]


class Card(Model):
    """A recipe's small summary for the Collection grid, kept up to date on every recipe write."""

    id: Ulid
    schema_version: int
    title: str
    site_name: str | None
    stated_seconds: int | None
    difficulty: Difficulty | None
    difficulty_suggested: bool = False  # the difficulty is enrichment's suggestion, not an editor's
    tags: list[str]
    status: EnrichmentStatus
    preview: Preview | None
    needs_review: NeedsReview
    recipe_version: int
    host: str | None = None  # a website recipe's; a card written before there were hosts has none
    our_version_status: EnrichmentStatus | None = None
    fridge: FridgeIndex | None = None  # a card written before the Fridge has none


def stated_seconds(times: StatedTimes) -> int | None:
    """The stated total, or else prep + cook when both are stated."""
    if times.total and times.total.seconds is not None:
        return times.total.seconds
    prep = times.prep.seconds if times.prep else None
    cook = times.cook.seconds if times.cook else None
    return None if prep is None or cook is None else prep + cook


def site_host(dedupe_key: str) -> str:
    """The host of a website's dedupe key: lower-case, without `www.`, with any non-default port.
    It names a website whose page gives no name, so it's cut to a Label's length like a page's own.
    """
    return urlsplit(dedupe_key).netloc[:MAX_LABEL]


def fridge_index(recipe: Recipe) -> FridgeIndex:
    """The recipe's fridge index over its effective lines. A "to taste" or optional line is
    optional, or left out with no Canonical Ingredient; any other line with no parse or match is
    unresolved. One need per Canonical Ingredient, its lines' Confirmed substitutes combined.
    """
    shown = effective(recipe)
    needs: dict[str, list[str]] = {}
    optional: list[str] = []
    unresolved: list[str] = []
    for line in shown.ingredients:
        facts = shown.facts.ingredients.get(line.id, IngredientFacts())
        parse, match, substitutions = facts.parse, facts.match, facts.substitutions
        canonical = match.canonical_id if match else None
        if parse is not None and (parse.quantity is None or parse.optional):
            if canonical is not None:
                optional.append(canonical)
            continue
        if parse is None or canonical is None:
            unresolved.append(line.text)
            continue
        subs = needs.setdefault(canonical, [])
        if substitutions is not None and substitutions.confirmed:
            for item in substitutions.items:
                if item.canonical_id != canonical and item.canonical_id not in subs:
                    subs.append(item.canonical_id)
    return FridgeIndex(
        needs=[FridgeNeed(c=c, subs=subs) for c, subs in needs.items()],
        optional=[c for c in dict.fromkeys(optional) if c not in needs],
        unresolved=unresolved,
    )


def card_for(recipe: Recipe) -> Card:
    """Card upkeep: the card is derived from its recipe and nothing else. It shows the editor's
    Difficulty, or else enrichment's, as a suggestion until it is confirmed.
    """
    difficulty, suggested = effective_difficulty(recipe)
    website = isinstance(recipe.source, WebsiteSource)
    return Card(
        id=recipe.id,
        schema_version=recipe.schema_version,
        title=recipe.original.title,
        site_name=recipe.source.site_name if isinstance(recipe.source, WebsiteSource) else None,
        stated_seconds=stated_seconds(recipe.original.stated_times),
        difficulty=difficulty,
        difficulty_suggested=suggested,
        tags=recipe.tags,
        status=recipe.status,
        preview=recipe.preview,
        needs_review=needs_review(recipe),
        recipe_version=recipe.version,
        host=site_host(recipe.dedupe_key) if website else None,
        our_version_status=recipe.our_version_status,
        fridge=fridge_index(recipe),
    )


class StoreCategory(Model):
    id: str
    name: str


class KitchenSettings(Model):
    schema_version: int
    version: int
    store_categories: list[StoreCategory]  # in the order the Grocery List shows them


class FavoriteSite(Model):
    id: Ulid
    name: Label
    address: WebUrl  # kept as written: only its host is matched
    note: str  # empty when there is none


class FavoriteSites(Model):
    """`SETTINGS#favorite-sites`: every Favorite Site, in one item."""

    schema_version: int
    version: int
    sites: list[FavoriteSite]  # in the order the Sites tab shows them


def _is_a_monday(value: str) -> str:
    if date.fromisoformat(value).weekday() != 0:
        msg = "A week is named by its Monday"
        raise ValueError(msg)
    return value


# A week's Monday as YYYY-MM-DD, the one spelling, since it names the week's item.
Monday = Annotated[
    str, StringConstraints(pattern=r"^[0-9]{4}-[0-9]{2}-[0-9]{2}$"), AfterValidator(_is_a_monday)
]

# The steps an entry's scale moves in. Strict, so true and "1" aren't taken for 1.
SCALE_FACTORS = (0.5, 1, 1.5, 2, 3)


def _is_a_step(value: float) -> float:
    if value not in SCALE_FACTORS:
        msg = f"A factor is one of {SCALE_FACTORS}"
        raise ValueError(msg)
    return value


ScaleFactor = Annotated[
    float,
    Field(strict=True, json_schema_extra={"enum": list(SCALE_FACTORS)}),
    AfterValidator(_is_a_step),
]


class ScaleAmount(Model):
    kind: Literal["scale"]
    factor: ScaleFactor


class BatchAmount(Model):
    """A Ratio Recipe's Batch Size, in a unit of its ratio_basis."""

    kind: Literal["batch"]
    quantity: BatchQuantity
    unit: BatchUnit


# How much of a recipe an entry makes: a scale, or a Batch Size for a Ratio Recipe.
EntryAmount = Annotated[ScaleAmount | BatchAmount, Field(discriminator="kind")]


class WeekPlanEntry(Model):
    """One recipe on one day. `recipe_title` is a copy, so history survives a deleted recipe, and
    `entry_id` stays the same for the entry's life, because grocery tick keys use it.
    """

    entry_id: Ulid
    recipe_id: Ulid
    recipe_title: str
    amount: EntryAmount


MAX_EXTRA_TEXT = 200
# A week's Extras share its item with the plan, which DynamoDB caps at 400 KB.
MAX_EXTRAS = 200
# A client makes the id, so a phone can add an Extra offline and remove it again.
ExtraId = Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9_-]{1,64}$")]


class GroceryExtra(Model):
    """Something added to the week's Grocery List by hand. It has no amount: the text says it if
    it matters ("2 L olive oil"). `canonical_id` is the Canonical Ingredient its wording matched.
    """

    text: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=MAX_EXTRA_TEXT)
    ]
    canonical_id: Ulid | None
    store_category_id: Annotated[str, StringConstraints(min_length=1, max_length=MAX_LABEL)]


class WeekPlan(Model):
    """A Monday-to-Sunday week, one list of entries per day. `version` counts plan writes, from 0
    for a week with no item. Grocery ticks and Extras change without moving it, and move
    `grocery_version` instead, so a phone notices them without a plan write ever conflicting.
    """

    schema_version: int
    week_start: Monday
    days: Annotated[list[list[WeekPlanEntry]], Field(min_length=7, max_length=7)]
    grocery_ticks: list[str] = []  # the item has no such attribute until something is ticked
    # Keyed by Extra id. The item has no such attribute until the first Extra is added.
    grocery_extras: dict[ExtraId, GroceryExtra] = {}
    # Counts tick and Extra writes. The item has no such attribute until the first of them.
    grocery_version: Annotated[int, Field(ge=0)] = 0
    version: Annotated[int, Field(ge=0)]


class WeekVersions(Model):
    """What sync reports of a watched week: its plan's `version` and its `grocery_version`, both 0
    for a week with no item.
    """

    version: int
    grocery_version: int


class CollectionMeta(Model):
    """`META#collection`: bumped by every write to shared collection data."""

    schema_version: int
    collection_version: int


class SourceGuard(Model):
    """`SOURCE#<dedupe key>`: claims a Source for the one recipe taken from it, or for the Queued
    Ingest that reserves it until that recipe is ingested.
    """

    schema_version: int
    recipe_id: Ulid | None = None
    queued_ingest_id: Ulid | None = None

    @model_validator(mode="after")
    def _points_at_one(self) -> SourceGuard:
        if (self.recipe_id is None) == (self.queued_ingest_id is None):
            msg = "A Source guard points at a recipe or a Queued Ingest"
            raise ValueError(msg)
        return self


# `waiting` is for the CLI's fallbacks; `needs_page` waits for an editor to paste the page.
QueuedIngestState = Literal["waiting", "needs_page"]
# Why the automated ingest stopped: robots.txt refused it, the site answered 403 or another 4xx
# or led off the public internet (blocked), 429 (rate_limited) or 5xx (server_error), it was
# unreachable, or had no recipe.
QueuedIngestReason = Literal[
    "robots", "blocked", "rate_limited", "server_error", "unreachable", "no_recipe"
]


class QueuedIngest(Model):
    """`INGEST` / `<id>`: a Source an automated ingest couldn't capture, kept until a fallback does.
    Not a recipe, so it has no card and isn't in the Collection.
    """

    schema_version: int
    id: Ulid
    source: Source
    dedupe_key: str
    state: QueuedIngestState
    reason: QueuedIngestReason
    queued_at: datetime


class SchemaMeta(Model):
    """`META#schema`: the schema version of every item in the table."""

    schema_version: int
