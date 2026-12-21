import pytest
from pydantic import ValidationError

from recipes.models import (
    MAX_ORIGINAL_BYTES,
    SCHEMA_VERSION,
    Card,
    EnrichmentSubstitutionsFact,
    Original,
    Recipe,
    SourceGuard,
    SpreadsheetSource,
    Step,
    SubstitutionsFact,
    WebsiteSource,
    Wording,
    card_for,
    new_ulid,
    normalize_wording,
    written_as,
)
from recipes.seed import CAPTURED_AT, RECIPES


@pytest.mark.parametrize("url", ["javascript:alert(1)", "data:text/html,hi", "example.com/x"])
def test_a_source_links_only_to_the_web(url: str) -> None:
    with pytest.raises(ValidationError):
        WebsiteSource(url=url, site_name="Example Kitchen", captured_at=CAPTURED_AT)
    with pytest.raises(ValidationError):
        SpreadsheetSource(url=url, sheet_id="sheet", entry_name="Entry", captured_at=CAPTURED_AT)


def test_a_source_keeps_its_url_exactly() -> None:
    url = "http://example.com/Recipe?id=7#top"

    source = WebsiteSource(url=url, site_name="Example Kitchen", captured_at=CAPTURED_AT)

    assert source.url == url


def test_new_ulids_are_valid_and_sort_by_creation() -> None:
    first, second = new_ulid(), new_ulid()

    for ulid in (first, second):
        assert SourceGuard(schema_version=SCHEMA_VERSION, recipe_id=ulid).recipe_id == ulid
    assert first[:10] <= second[:10], "the timestamp comes first"
    assert first != second


def test_an_original_fits_a_dynamodb_item_at_its_size_limit() -> None:
    def original(steps: list[Step], last: str) -> Original:
        return Original(
            title="Long Soup",
            extractor="recipe-scrapers",
            ingredients=[],
            steps=[*steps, Step(id="last", text=last)],
        )

    # Full steps until a last step's text can make up the rest, within its own 2000 characters.
    steps: list[Step] = []
    while len(original(steps, "").model_dump_json()) < MAX_ORIGINAL_BYTES - 1600:
        steps.append(Step(id=f"s{len(steps)}", text="x" * 1500))
    room = MAX_ORIGINAL_BYTES - len(original(steps, "").model_dump_json())

    assert len(original(steps, "x" * room).model_dump_json()) == MAX_ORIGINAL_BYTES
    with pytest.raises(ValidationError):
        original(steps, "x" * (room + 1))


@pytest.mark.parametrize(
    ("name", "wording"),
    [
        ("Boneless Chicken Thighs", "boneless chicken thighs"),
        ("  red   onion\t", "red onion"),
        ('"fresh basil."', "fresh basil"),
        ("salt, to taste", "salt, to taste"),
        ("eggs", "eggs"),
        ("▢ sea salt", "sea salt"),
        ("☐ sea salt", "sea salt"),
        ("• sea salt", "sea salt"),
        ("sea salt ✓", "sea salt"),
        ("✔️ sea salt", "sea salt"),
        ("sea salt ✔️", "sea salt"),
        ("\u200bsea salt", "sea salt"),
        ("cafe\u0301", "cafe\u0301"),
        ("«sea salt»", "sea salt"),
        ("salt & pepper", "salt & pepper"),
        ("salt • pepper", "salt • pepper"),
    ],
)
def test_a_wording_is_normalized_without_singularizing(name: str, wording: str) -> None:
    assert normalize_wording(name) == wording


@pytest.mark.parametrize("name", ["▢", " • ✓ ", "?!"])
def test_a_wording_of_only_punctuation_or_symbols_is_refused(name: str) -> None:
    with pytest.raises(ValidationError, match="more than punctuation"):
        Wording(wording=name, canonical_id=new_ulid(), schema_version=SCHEMA_VERSION)


@pytest.mark.parametrize(
    "recipe", [r for r in RECIPES if r.facts.steps], ids=lambda r: r.original.title
)
def test_the_seeds_step_segments_are_their_steps_text(recipe: Recipe) -> None:
    texts = {step.id: step.text for step in recipe.original.steps}
    lines = {line.id for line in recipe.original.ingredients}
    portions: dict[str, float] = {}
    for step_id, facts in recipe.facts.steps.items():
        if facts.segments:
            assert "".join(written_as(s) for s in facts.segments.segments) == texts[step_id]
        for use in facts.uses.uses if facts.uses else []:
            assert use.ref in lines
            portions[use.ref] = portions.get(use.ref, 0) + use.portion
    assert all(total <= 1 for total in portions.values())


FDC_NUMBERS = {
    "dataset": "sr_legacy",
    "release": "foundation-2026-04-01+sr_legacy-2018-04",
    "density_g_per_ml": 1.03,
    "grams_per_count": None,
    "count_unit": None,
    "refused": None,
    "per_100g": {"kcal": 60, "protein_g": 3, "fat_g": 3, "carbs_g": 5, "sodium_mg": 40},
}


def substitution(**fields: object) -> dict[str, object]:
    return {
        "wording": "whole milk",
        "canonical_id": "01K7Q0000000000000000000C3",
        "ratio": 1,
        "note": "a little thinner",
        "fdc_id": 1003,
        "portion_id": None,
        "fdc": FDC_NUMBERS,
        **fields,
    }


def substitutions(*items: dict[str, object]) -> SubstitutionsFact:
    return SubstitutionsFact.model_validate(
        {"provenance": "llm", "confidence": 0.6, "estimated": True, "items": list(items)}
    )


@pytest.mark.parametrize("ratio", [0.05, 1, 10])
def test_a_substitutions_ratio_is_more_than_none_and_at_most_ten(ratio: float) -> None:
    assert substitutions(substitution(ratio=ratio)).items[0].ratio == ratio


@pytest.mark.parametrize("ratio", [0, -1, 10.5, float("inf"), float("nan")])
def test_a_substitution_ratio_out_of_bounds_is_refused(ratio: float) -> None:
    with pytest.raises(ValidationError):
        substitutions(substitution(ratio=ratio))


def test_enrichment_sends_at_least_one_substitute_for_a_line() -> None:
    with pytest.raises(ValidationError):
        EnrichmentSubstitutionsFact.model_validate(
            {"provenance": "llm", "confidence": 0.6, "estimated": True, "items": []}
        )


def test_a_stored_substitutions_fact_may_hold_none_for_our_versions_none_here() -> None:
    assert substitutions().items == []


def test_a_website_recipes_card_holds_its_host() -> None:
    website = RECIPES[0].model_copy(update={"dedupe_key": "https://example.com:8443/soup?serves=4"})

    assert card_for(website).host == "example.com:8443"
    assert card_for(RECIPES[0]).host == "example.com"


def test_a_spreadsheet_recipes_card_has_no_host() -> None:
    spreadsheet = next(r for r in RECIPES if isinstance(r.source, SpreadsheetSource))

    assert card_for(spreadsheet).host is None


def test_a_stored_card_without_a_host_still_loads() -> None:
    stored = card_for(RECIPES[0]).model_dump(mode="json", exclude={"host"})

    assert Card.model_validate(stored).host is None


def test_a_stored_card_without_a_flagged_count_still_loads() -> None:
    stored = card_for(RECIPES[0]).model_dump(mode="json", exclude={"needs_review": {"flagged"}})

    assert Card.model_validate(stored).needs_review.flagged == 0


def blend(**fields: object) -> dict[str, object]:
    """A synthetic Ratio Recipe's Original, as a spreadsheet Source captures it."""
    return {
        "title": "Pantry Grill Rub",
        "extractor": "spreadsheet",
        "ingredients": [{"id": "i1", "text": "2 parts paprika"}],
        "steps": [],
        "amounts": "ratio",
        "ratio_basis": "volume",
        **fields,
    }


def test_a_stored_original_without_its_amounts_loads_as_absolute() -> None:
    stored = RECIPES[0].original.model_dump(
        mode="json", exclude={"amounts", "ratio_basis", "default_batch"}
    )

    original = Original.model_validate(stored)

    assert (original.amounts, original.ratio_basis, original.default_batch) == (
        "absolute",
        None,
        None,
    )


@pytest.mark.parametrize(
    "fields",
    [
        {},
        {"ratio_basis": "mass"},
        {"default_batch": {"quantity": 7, "unit": "tsp"}},
        {"default_batch": {"quantity": 0.5, "unit": "cup"}},
        {"ratio_basis": "mass", "default_batch": {"quantity": 100, "unit": "g"}},
    ],
)
def test_a_ratio_recipe_has_its_basis_and_may_have_a_default_batch(
    fields: dict[str, object],
) -> None:
    original = Original.model_validate(blend(**fields))

    assert original.amounts == "ratio"
    assert original.ratio_basis == fields.get("ratio_basis", "volume")


@pytest.mark.parametrize(
    "fields",
    [
        pytest.param({"ratio_basis": None}, id="ratio without a basis"),
        pytest.param({"amounts": "absolute"}, id="a basis without ratio"),
        pytest.param(
            {
                "amounts": "absolute",
                "ratio_basis": None,
                "default_batch": {"quantity": 1, "unit": "tsp"},
            },
            id="a batch without ratio",
        ),
        pytest.param(
            {"default_batch": {"quantity": 100, "unit": "g"}}, id="a mass batch by volume"
        ),
        pytest.param(
            {"ratio_basis": "mass", "default_batch": {"quantity": 1, "unit": "tbsp"}},
            id="a volume batch by mass",
        ),
        pytest.param({"default_batch": {"quantity": 2, "unit": "cloves"}}, id="a counted batch"),
        pytest.param(
            {"default_batch": {"quantity": 2, "unit": "teaspoons"}}, id="a unit no entry takes"
        ),
        pytest.param({"default_batch": {"quantity": 1, "unit": "fl oz"}}, id="fluid ounces"),
        pytest.param({"default_batch": {"quantity": 10001, "unit": "tsp"}}, id="too much"),
        pytest.param({"default_batch": {"quantity": 0, "unit": "tsp"}}, id="no batch"),
        pytest.param({"default_batch": {"quantity": float("inf"), "unit": "tsp"}}, id="infinite"),
        pytest.param({"ratio_basis": "count"}, id="an unknown basis"),
    ],
)
def test_a_ratio_recipes_fields_out_of_place_are_refused(fields: dict[str, object]) -> None:
    with pytest.raises(ValidationError):
        Original.model_validate(blend(**fields))


@pytest.mark.parametrize(
    ("sheet_id", "entry_name"),
    [("", "Grill Rub"), ("sheet/1", "Grill Rub"), ("sheet", ""), ("sheet", "x" * 201)],
)
def test_a_spreadsheet_source_names_its_sheet_and_entry(sheet_id: str, entry_name: str) -> None:
    with pytest.raises(ValidationError):
        SpreadsheetSource(
            url="https://docs.example.com/d/sheet",
            sheet_id=sheet_id,
            entry_name=entry_name,
            captured_at=CAPTURED_AT,
        )


def test_the_seeds_spreadsheet_recipe_is_a_ratio_recipe() -> None:
    spreadsheet = next(r for r in RECIPES if isinstance(r.source, SpreadsheetSource))

    assert (spreadsheet.original.amounts, spreadsheet.original.ratio_basis) == ("ratio", "volume")
