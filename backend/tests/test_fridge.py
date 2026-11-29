"""Card upkeep writes each card's fridge index from the recipe's effective lines."""

from recipes.models import (
    AddedLine,
    Card,
    FdcNumbers,
    FridgeIndex,
    FridgeNeed,
    IngredientFacts,
    IngredientLine,
    MatchFact,
    Original,
    OurLine,
    OurLines,
    OurVersion,
    ParseFact,
    Per100g,
    Quantity,
    Recipe,
    RecipeFacts,
    Substitution,
    SubstitutionsFact,
    card_for,
)
from recipes.seed import CAPTURED_AT, RECIPES

# Synthetic Canonical Ingredient ids.
LEEK = "01K7F000000000000000000001"
SHALLOT = "01K7F000000000000000000002"
ONION = "01K7F000000000000000000003"
CHIVES = "01K7F000000000000000000004"
CREAM = "01K7F000000000000000000005"
MILK = "01K7F000000000000000000006"
PEPPER = "01K7F000000000000000000007"
POTATO = "01K7F000000000000000000008"


def facts(
    canonical: str | None = None,
    *,
    amount: float | None = 1,
    optional: bool = False,
    subs: tuple[str, ...] = (),
    confirmed: bool = True,
) -> IngredientFacts:
    """A line's facts: a parse with `amount` (None for "to taste"), a match to `canonical` when
    given, and substitutes when given, Confirmed or not.
    """
    parse = ParseFact(
        provenance="llm",
        confidence=0.9,
        estimated=False,
        quantity=None if amount is None else Quantity(low=amount, high=amount),
        unit=None,
        unit_kind="count",
        name="something",
        preparation=None,
        optional=optional,
    )
    match = (
        MatchFact(
            provenance="llm",
            confidence=0.9,
            estimated=False,
            canonical_id=canonical,
            fdc_id=1,
            portion_id=None,
        )
        if canonical
        else None
    )
    substitutions = (
        SubstitutionsFact(
            provenance="llm",
            confidence=0.9,
            estimated=False,
            confirmed=confirmed,
            items=[
                Substitution(
                    wording="something else",
                    canonical_id=sub,
                    ratio=1,
                    note="",
                    fdc_id=1,
                    portion_id=None,
                    fdc=FdcNumbers(
                        dataset="sr_legacy",
                        release="r",
                        density_g_per_ml=None,
                        grams_per_count=None,
                        count_unit=None,
                        refused=None,
                        per_100g=Per100g(
                            kcal=None, protein_g=None, fat_g=None, carbs_g=None, sodium_mg=None
                        ),
                    ),
                )
                for sub in subs
            ],
        )
        if subs
        else None
    )
    return IngredientFacts(parse=parse, match=match, substitutions=substitutions)


def recipe(
    lines: dict[str, str],
    line_facts: dict[str, IngredientFacts],
    *,
    components: dict[str, str] | None = None,
    ours: OurVersion | None = None,
) -> Recipe:
    """A synthetic recipe with `lines` by id, their facts, and Our Version when given."""
    original = Original(
        title="Leek Soup",
        extractor="json-ld",
        ingredients=[
            IngredientLine(id=i, text=t, component=(components or {}).get(i))
            for i, t in lines.items()
        ],
        steps=[],
    )
    return RECIPES[0].model_copy(
        update={
            "original": original,
            "facts": RecipeFacts(ingredients=line_facts),
            "our_version": ours,
            "our_version_status": None if ours is None else "ready",
        }
    )


def index(
    lines: dict[str, str],
    line_facts: dict[str, IngredientFacts],
    *,
    components: dict[str, str] | None = None,
    ours: OurVersion | None = None,
) -> FridgeIndex:
    fridge = card_for(recipe(lines, line_facts, components=components, ours=ours)).fridge
    assert fridge is not None
    return fridge


def test_a_matched_line_is_a_need() -> None:
    assert index({"i1": "2 leeks"}, {"i1": facts(LEEK)}) == FridgeIndex(
        needs=[FridgeNeed(c=LEEK, subs=[])], optional=[], unresolved=[]
    )


def test_a_need_has_its_confirmed_substitutes_only() -> None:
    fridge = index(
        {"i1": "2 leeks", "i2": "1 cup cream"},
        {
            "i1": facts(LEEK, subs=(SHALLOT, ONION)),
            "i2": facts(CREAM, subs=(MILK,), confirmed=False),
        },
    )

    assert fridge.needs == [FridgeNeed(c=LEEK, subs=[SHALLOT, ONION]), FridgeNeed(c=CREAM, subs=[])]


def test_to_taste_and_optional_lines_are_optional_and_unmatched_ones_are_left_out() -> None:
    fridge = index(
        {"i1": "Pepper, to taste", "i2": "Chives, for garnish", "i3": "Something odd, optional"},
        {
            "i1": facts(PEPPER, amount=None),
            "i2": facts(CHIVES, optional=True),
            "i3": facts(None, optional=True),
        },
    )

    assert fridge == FridgeIndex(needs=[], optional=[PEPPER, CHIVES], unresolved=[])


def test_a_line_without_a_parse_or_a_match_is_unresolved_as_written() -> None:
    fridge = index(
        {"i1": "1 bunch something odd", "i2": "2 leeks", "i3": "3 mystery roots"},
        {"i2": facts(LEEK), "i3": facts(None)},
    )

    assert fridge.unresolved == ["1 bunch something odd", "3 mystery roots"]
    assert fridge.needs == [FridgeNeed(c=LEEK, subs=[])]


def test_every_component_is_indexed() -> None:
    fridge = index(
        {"i1": "2 leeks", "i2": "2 potatoes"},
        {"i1": facts(LEEK), "i2": facts(POTATO)},
        components={"i1": "For the soup", "i2": "For the topping"},
    )

    assert [need.c for need in fridge.needs] == [LEEK, POTATO]


def test_a_canonical_ingredient_is_one_need_with_its_substitutes_combined() -> None:
    fridge = index(
        {"i1": "1 leek", "i2": "Chives, to serve", "i3": "1 more leek", "i4": "Chives, to taste"},
        {
            "i1": facts(LEEK, subs=(SHALLOT,)),
            "i2": facts(CHIVES, amount=None),
            "i3": facts(LEEK, subs=(ONION, SHALLOT, LEEK)),
            "i4": facts(CHIVES, amount=None),
        },
    )

    assert fridge == FridgeIndex(
        needs=[FridgeNeed(c=LEEK, subs=[SHALLOT, ONION])], optional=[CHIVES], unresolved=[]
    )


def test_an_optional_line_is_not_listed_when_another_line_needs_it() -> None:
    fridge = index(
        {"i1": "Chives, to serve", "i2": "2 tbsp chives"},
        {"i1": facts(CHIVES, optional=True), "i2": facts(CHIVES)},
    )

    assert fridge == FridgeIndex(needs=[FridgeNeed(c=CHIVES, subs=[])], optional=[], unresolved=[])


def test_the_index_is_of_our_versions_lines_and_household_substitutions() -> None:
    ours = OurVersion(
        ingredients=OurLines(
            edit={"i2": OurLine(text="1 cup milk")},
            remove=["i3"],
            add=[AddedLine(id="i4", after="i1", text="1 odd root")],
        ),
        facts=RecipeFacts(
            ingredients={
                # The household's substitutes for a line it leaves alone replace the Original's.
                "i1": IngredientFacts(substitutions=facts(LEEK, subs=(ONION,)).substitutions),
                "i2": facts(MILK),
            }
        ),
        edited_at=CAPTURED_AT,
    )

    fridge = index(
        {"i1": "2 leeks", "i2": "1 cup cream", "i3": "2 potatoes"},
        {"i1": facts(LEEK, subs=(SHALLOT,)), "i2": facts(CREAM), "i3": facts(POTATO)},
        ours=ours,
    )

    assert fridge == FridgeIndex(
        needs=[FridgeNeed(c=LEEK, subs=[ONION]), FridgeNeed(c=MILK, subs=[])],
        optional=[],
        unresolved=["1 odd root"],
    )


def test_every_card_has_an_index_whatever_its_status() -> None:
    pending = next(r for r in RECIPES if r.status == "pending")

    fridge = card_for(pending).fridge

    assert fridge is not None
    assert fridge.needs == []
    assert fridge.unresolved == [line.text for line in pending.original.ingredients]


def test_the_index_serializes_as_the_adr_shapes_it() -> None:
    card = card_for(recipe({"i1": "2 leeks"}, {"i1": facts(LEEK, subs=(ONION,))}))

    assert card.model_dump(mode="json")["fridge"] == {
        "needs": [{"c": LEEK, "subs": [ONION]}],
        "optional": [],
        "unresolved": [],
    }


def test_a_stored_card_without_a_fridge_index_still_loads() -> None:
    stored = card_for(RECIPES[0]).model_dump(mode="json", exclude={"fridge"})

    assert Card.model_validate(stored).fridge is None
