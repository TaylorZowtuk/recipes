"""Reading an ingredient line into its parse fact: quantity, unit, name and preparation."""

import pytest
from ingredient_parser import parse_ingredient
from pint import UnitRegistry

from recipes.models import MAX_LABEL, Quantity, normalize_wording
from recipes.parse import parse_line, unmarked


@pytest.mark.parametrize(
    ("line", "low", "high"),
    [
        ("1-2 tbsp olive oil", 1, 2),
        ("1 to 2 cups flour", 1, 2),
        ("2-3 cloves garlic", 2, 3),
        ("1 1/2 cups milk", 1.5, 1.5),
        ("½ cup sugar", 0.5, 0.5),
        ("1½ cups water", 1.5, 1.5),
        ("1 ½ cups rice", 1.5, 1.5),
        ("900 g stewing beef, cubed", 900, 900),
        ("1 lb 8 oz pork shoulder", 1.5, 1.5),
    ],
)
def test_a_quantity_is_a_range_equal_at_both_ends_for_one_value(
    line: str, low: float, high: float
) -> None:
    quantity = parse_line(line).quantity

    assert quantity is not None
    assert (quantity.low, quantity.high) == (low, high)


@pytest.mark.parametrize("line", ["salt, to taste", "Berries, to serve", "olive oil, for frying"])
def test_a_line_without_an_amount_has_no_quantity_unit_or_kind(line: str) -> None:
    fact = parse_line(line)

    assert (fact.quantity, fact.unit, fact.unit_kind) == (None, None, None)


def test_an_amount_with_or_to_taste_keeps_its_amount() -> None:
    fact = parse_line("1 tsp chili oil, or to taste")

    assert fact.quantity is not None
    assert (fact.quantity.low, fact.unit, fact.unit_kind) == (1, "tsp", "volume")
    assert (fact.name, fact.comment) == ("chili oil", "or to taste")


@pytest.mark.parametrize(
    ("line", "unit", "kind"),
    [
        ("900 g stewing beef, cubed", "g", "mass"),
        ("1 kg flour", "kg", "mass"),
        ("2 1/2 lbs chicken thighs", "lb", "mass"),
        ("4 oz cheddar", "oz", "mass"),
        ("1-2 tbsp olive oil", "tbsp", "volume"),
        ("1 teaspoon cumin", "tsp", "volume"),
        ("½ cup sugar", "cup", "volume"),
        ("250 ml milk", "ml", "volume"),
        ("1 litre stock", "l", "volume"),
        ("2 eggs", None, "count"),
        ("3 cloves garlic, minced", "cloves", "count"),
        # The first of several amounts: the can, not the volume it holds.
        ("1 can (796 ml) diced tomatoes", "can", "count"),
    ],
)
def test_the_unit_kind_comes_from_the_units_dimension(
    line: str, unit: str | None, kind: str
) -> None:
    fact = parse_line(line)

    assert (fact.unit, fact.unit_kind) == (unit, kind)


def test_the_name_and_preparation_come_from_the_parser() -> None:
    fact = parse_line("900 g stewing beef, cubed")

    assert (fact.name, fact.preparation) == ("stewing beef", "cubed")
    assert parse_line("2 eggs").preparation is None


@pytest.mark.parametrize(
    ("line", "preparation"),
    [
        ("1 small shallot, (minced)", "minced"),
        ("3 cloves garlic, (minced)", "minced"),
        ("3 cloves garlic (minced)", "minced"),
        ("1 onion, (peeled and diced)", "peeled and diced"),
        ("1 onion, (peeled (and diced))", "peeled (and diced)"),
        ("1 small shallot, minced", "minced"),
        ("3 cloves garlic, minced", "minced"),
    ],
)
def test_a_preparation_wholly_in_brackets_is_unbracketed(line: str, preparation: str) -> None:
    assert parse_line(line).preparation == preparation


@pytest.mark.parametrize(
    ("line", "preparation"),
    [
        ("1 onion, (peeled), (diced)", "(peeled), (diced)"),
        ("2 carrots, peeled (and chopped)", "peeled (and chopped)"),
        ("2 carrots, (peeled) and chopped", "(peeled) and chopped"),
    ],
)
def test_a_preparation_only_partly_in_brackets_keeps_them(line: str, preparation: str) -> None:
    assert parse_line(line).preparation == preparation


@pytest.mark.parametrize(
    ("line", "comment"),
    [
        ("3 cloves garlic, minced, plus more for serving", "plus more for serving"),
        ("salt, to taste", "to taste"),
        ("1/4 cup cilantro (optional)", "optional"),
        # The parser's purpose, after its comment when there are both.
        ("olive oil, for frying", "for frying"),
        ("2 tbsp oil, or more, for frying", "or more, for frying"),
        ("2 eggs", None),
    ],
)
def test_the_lines_remark_is_its_comment_unbracketed(line: str, comment: str | None) -> None:
    assert parse_line(line).comment == comment


def test_a_unit_is_written_short_and_pint_reads_it_back() -> None:
    unit = parse_line("1-2 tbsp olive oil").unit

    assert unit is not None
    assert str(UnitRegistry().Unit(unit)) == "tablespoon"


@pytest.mark.parametrize(
    "line",
    ["1/4 cup cilantro (optional)", "2 tbsp parsley, chopped, for garnish", "Berries, to serve"],
)
def test_optional_garnish_and_to_serve_lines_are_optional(line: str) -> None:
    assert parse_line(line).optional


@pytest.mark.parametrize("line", ["salt, to taste", "2 eggs"])
def test_other_lines_are_not_optional(line: str) -> None:
    assert not parse_line(line).optional


def test_the_fact_is_the_parsers_unconfirmed_and_not_estimated() -> None:
    fact = parse_line("2 tbsp parsley, chopped, for garnish")

    assert (fact.provenance, fact.estimated, fact.confirmed) == ("parser", False, False)
    assert (fact.confirmed_by, fact.confirmed_at, fact.short_name) == (None, None, None)
    assert 0 < fact.confidence <= 1


def test_a_line_the_parser_is_unsure_of_has_lower_confidence() -> None:
    sure = parse_line("1 1/2 cups milk").confidence
    unsure = parse_line("1 can (796 ml) diced tomatoes").confidence

    assert unsure < 0.9 < sure


@pytest.mark.parametrize(
    ("line", "low", "high"),
    [
        ("2 dozen cookies", 24, 24),
        ("1 1/2 dozen rolls", 18, 18),
        ("½ dozen eggs", 6, 6),
        ("a dozen eggs", 12, 12),
        ("2-3 dozen eggs", 24, 36),
        ("2 Dozen eggs", 24, 24),
        ("2 DOZEN eggs", 24, 24),
    ],
)
def test_dozens_are_counted_in_twelves(line: str, low: float, high: float) -> None:
    fact = parse_line(line)

    assert fact.quantity is not None
    assert (fact.quantity.low, fact.quantity.high) == (low, high)
    assert (fact.unit, fact.unit_kind) == (None, "count")


def test_an_amount_that_isnt_a_number_is_kept_in_the_comment_and_flagged_for_review() -> None:
    fact = parse_line("a few sprigs thyme")

    assert (fact.quantity, fact.name) == (None, "thyme")
    assert fact.comment == "few sprigs"
    assert fact.confidence <= 0.5


def test_an_unread_amount_joins_the_lines_remark() -> None:
    fact = parse_line("a few sprigs thyme, or to taste")

    assert fact.comment == "or to taste, few sprigs"


@pytest.mark.parametrize("line", ["1 (14 oz) can", "For garnish"])
def test_a_line_whose_name_the_parser_cant_find_is_named_by_its_text(line: str) -> None:
    assert parse_line(line).name == line


@pytest.mark.parametrize(
    "line",
    ["x" * 300, "salt, " + "very " * 60 + "fine", "1 tbsp oil (" + "y " * 150 + ")"],
    ids=["one long word", "a long remark", "a long bracket"],
)
def test_a_long_line_is_cut_to_fit_each_part(line: str) -> None:
    fact = parse_line(line)

    for part in (fact.name, fact.preparation, fact.comment):
        assert part is None or len(part) <= MAX_LABEL


def test_a_name_past_its_limit_ends_in_an_ellipsis() -> None:
    assert parse_line("x" * 300).name == "x" * (MAX_LABEL - 1) + "…"


@pytest.mark.parametrize(
    ("line", "name", "comment"),
    [
        ("1 tbsp olive oil or butter", "olive oil", None),
        ("2 cups vegetable or chicken stock", "vegetable stock", None),
        ("1 tbsp lemon juice (or white vinegar)", "lemon juice", None),
        ("salt or pepper, to taste", "salt", "to taste"),
        ("1/2 cup butter or margarine, melted", "butter", None),
    ],
)
def test_a_line_stating_an_alternative_is_named_by_the_first(
    line: str, name: str, comment: str | None
) -> None:
    fact = parse_line(line)

    assert (fact.name, fact.comment) == (name, comment)
    assert not {"(", ")"} & set(fact.name + normalize_wording(fact.name))


def test_an_alternative_leaves_the_amount_and_preparation_as_they_were() -> None:
    fact = parse_line("1/2 cup butter or margarine, melted")

    assert fact.quantity is not None
    assert (fact.quantity.low, fact.unit, fact.preparation) == (0.5, "cup", "melted")


@pytest.mark.parametrize(
    "line", ["1 tbsp olive oil or butter", "1 tbsp lemon juice (or white vinegar)"]
)
def test_an_alternative_left_out_still_lowers_the_lines_confidence(line: str) -> None:
    split = parse_ingredient(line).name

    assert len(split) > 1
    assert parse_line(line).confidence <= min(name.confidence for name in split)


@pytest.mark.parametrize(
    ("line", "name", "comment"),
    [
        ("1 cup milk (dairy or oat)", "milk", "dairy or oat"),
        ("salt and pepper", "salt and pepper", None),
        ("1 tbsp coriander and cumin", "coriander and cumin", None),
        ("2 tbsp oil, or to taste", "oil", "or to taste"),
    ],
)
def test_a_line_without_an_alternative_keeps_its_whole_name(
    line: str, name: str, comment: str | None
) -> None:
    fact = parse_line(line)

    assert (fact.name, fact.comment) == (name, comment)


@pytest.mark.parametrize(
    ("line", "unmarked"),
    [
        ("▢ 1 tsp sea salt", "1 tsp sea salt"),
        ("▢ 1/4 tsp sea salt", "1/4 tsp sea salt"),
        ("▢ ¼ teaspoon sea salt", "¼ teaspoon sea salt"),
        ("▢ ½ cup olive oil", "½ cup olive oil"),
        ("▢ olive oil", "olive oil"),
        ("▢ 1 tbsp olive oil or butter", "1 tbsp olive oil or butter"),
        ("▢ 1 cup", "1 cup"),
        ("☐ 2 eggs", "2 eggs"),
        ("• 2 cups flour", "2 cups flour"),
        ("□■ 3 tbsp butter, melted", "3 tbsp butter, melted"),
        ("✓ 1 onion, diced", "1 onion, diced"),
        ("✔ parsley, to garnish", "parsley, to garnish"),
        ("✔️ parsley, to garnish", "parsley, to garnish"),
        ("☑️ 2 eggs", "2 eggs"),
        ("▢\u200b1 tsp salt", "1 tsp salt"),
        ("◦ 2 limes", "2 limes"),
        ("‣ 1 cup rice", "1 cup rice"),
        ("▪ 4 carrots", "4 carrots"),
        ("- 2 cups flour", "2 cups flour"),
        ("* 1 tsp cumin", "1 tsp cumin"),
        ("  •  1 can (796 ml) tomatoes", "1 can (796 ml) tomatoes"),
    ],
)
def test_a_leading_checkbox_or_list_marker_is_read_as_if_absent(line: str, unmarked: str) -> None:
    assert parse_line(line) == parse_line(unmarked)


def test_a_checkbox_before_a_fraction_leaves_the_amount_whole() -> None:
    fact = parse_line("▢ ½ cup olive oil")

    assert fact.quantity == Quantity(low=0.5, high=0.5)
    assert (fact.unit, fact.name) == ("cup", "olive oil")
    assert "▢" not in fact.model_dump_json()


@pytest.mark.parametrize("line", ["▢", "• ▢"])
def test_a_line_that_is_only_marks_is_named_by_its_text(line: str) -> None:
    assert parse_line(line).name == line


@pytest.mark.parametrize(
    "line",
    [
        "1. 2 cups flour",
        "(14 oz) can tomatoes",
        "½ cup olive oil",
        "-2 cups flour",
        "Salt",
        "#2",
        "~ 1 cup sugar",
    ],
)
def test_a_line_starting_with_a_digit_bracket_or_letter_keeps_its_start(line: str) -> None:
    assert unmarked(line) == line


@pytest.mark.parametrize(
    ("line", "low", "high", "unit", "name"),
    [
        ("1 part oregano", 1, 1, "part", "oregano"),
        ("1 part cumin", 1, 1, "part", "cumin"),
        ("1 part sugar", 1, 1, "part", "sugar"),
        ("6 parts sugar", 6, 6, "parts", "sugar"),
        ("1 part ground cumin", 1, 1, "part", "ground cumin"),
        ("1 part smoked paprika", 1, 1, "part", "smoked paprika"),
        ("3 parts thyme", 3, 3, "parts", "thyme"),
        ("0.5 part ground ginger", 0.5, 0.5, "part", "ground ginger"),
        (".5 part cumin", 0.5, 0.5, "part", "cumin"),
        ("1/2 part cumin", 0.5, 0.5, "part", "cumin"),
        ("½ part cumin", 0.5, 0.5, "part", "cumin"),
        ("1 1/2 parts cumin", 1.5, 1.5, "parts", "cumin"),
        ("1-2 parts cumin", 1, 2, "parts", "cumin"),
        ("1 to 2 parts cumin", 1, 2, "parts", "cumin"),
        ("1-2 parts gin", 1, 2, "parts", "gin"),
        ("1\u20132 parts gin", 1, 2, "parts", "gin"),
        ("1 to 2 parts gin", 1, 2, "parts", "gin"),
        ("1 1/2 parts gin", 1.5, 1.5, "parts", "gin"),
        ("1½ parts gin", 1.5, 1.5, "parts", "gin"),
        ("1-part gin", 1, 1, "part", "gin"),
        ("1 Part cumin", 1, 1, "part", "cumin"),
        ("2 parts tonic", 2, 2, "parts", "tonic"),
        ("one part gin", 1, 1, "part", "gin"),
        ("1 part garlic cloves", 1, 1, "part", "garlic"),
        ("1 Part gin or vodka", 1, 1, "part", "gin"),
    ],
)
def test_part_after_the_amount_is_the_unit_and_never_in_the_name(
    line: str, low: float, high: float, unit: str, name: str
) -> None:
    fact = parse_line(line)

    assert fact.quantity == Quantity(low=low, high=high)
    assert (fact.unit, fact.unit_kind, fact.name) == (unit, "count", name)


def test_a_line_in_parts_keeps_its_preparation() -> None:
    fact = parse_line("1 part cumin, toasted")

    assert (fact.unit, fact.name, fact.preparation) == ("part", "cumin", "toasted")


def test_a_checkbox_before_a_line_in_parts_is_read_as_if_absent() -> None:
    fact = parse_line("▢ 1 part cumin")

    assert fact == parse_line("1 part cumin")
    assert fact.unit == "part"


def test_a_line_of_only_an_amount_in_parts_is_named_by_its_text() -> None:
    fact = parse_line("1 part")

    assert (fact.name, fact.unit) == ("1 part", "part")


@pytest.mark.parametrize(
    ("line", "unit", "kind", "name"),
    [
        ("1 cup part-skim ricotta", "cup", "volume", "part-skim ricotta"),
        ("1 part-skim mozzarella", None, "count", "part-skim mozzarella"),
        ("1 part skim mozzarella", None, "count", "part skim mozzarella"),
        ("1 partially baked pie crust", None, "count", "partially baked pie crust"),
        ("1 part\u2013skim mozzarella", None, "count", "part-skim mozzarella"),
    ],
)
def test_part_inside_the_foods_name_is_not_a_unit(
    line: str, unit: str | None, kind: str, name: str
) -> None:
    fact = parse_line(line)

    assert fact.quantity == Quantity(low=1, high=1)
    assert (fact.unit, fact.unit_kind, fact.name) == (unit, kind, name)


def test_a_decimal_without_a_leading_zero_is_the_quantity() -> None:
    fact = parse_line(".125 cardamom")

    assert fact.quantity == Quantity(low=0.125, high=0.125)
    assert (fact.unit, fact.name) == (None, "cardamom")


@pytest.mark.parametrize(
    ("line", "amount", "unit", "kind", "name"),
    [
        ("1 Tbsp olive oil", (1, 1), "tbsp", "volume", "olive oil"),
        ("2 Tbsp olive oil", (2, 2), "tbsp", "volume", "olive oil"),
        ("1/2 Tbsp sea salt", (0.5, 0.5), "tbsp", "volume", "sea salt"),
        ("1 Tablespoon olive oil", (1, 1), "tbsp", "volume", "olive oil"),
        ("2 Tbsps olive oil", (2, 2), "tbsp", "volume", "olive oil"),
        ("2 Tsps salt", (2, 2), "tsp", "volume", "salt"),
        ("1 Tbsp. olive oil", (1, 1), "tbsp", "volume", "olive oil"),
        ("1-2 Tbsp oil", (1, 2), "tbsp", "volume", "oil"),
        ("1 Tsp salt", (1, 1), "tsp", "volume", "salt"),
        ("1 Cup milk", (1, 1), "cup", "volume", "milk"),
        ("2 Cups milk", (2, 2), "cup", "volume", "milk"),
        ("1½Cups milk", (1.5, 1.5), "cup", "volume", "milk"),
        ("One Cup milk", (1, 1), "cup", "volume", "milk"),
        ("1/2-Cup milk", (0.5, 0.5), "cup", "volume", "milk"),
        ("A Cup milk", (1, 1), "cup", "volume", "milk"),
        ("Twelve Ounces beef", (12, 12), "oz", "mass", "beef"),
        ("Eleven Cups milk", (11, 11), "cup", "volume", "milk"),
        ("Fifteen Ounces beans", (15, 15), "oz", "mass", "beans"),
        ("Sixteen Ounces beef", (16, 16), "oz", "mass", "beef"),
        ("One and One-Half Cups milk", (1.5, 1.5), "cup", "volume", "milk"),
        ("4 Fl Oz milk", (4, 4), "floz", "volume", "milk"),
        ("4 Fl. Oz. milk", (4, 4), "floz", "volume", "milk"),
        ("1 Fluid Ounce rum", (1, 1), "floz", "volume", "rum"),
        ("2 Fluid Ounces rum", (2, 2), "floz", "volume", "rum"),
        ("2 Tbs oil", (2, 2), "tbsp", "volume", "oil"),
        ("2 Pts cream", (2, 2), "pt", "volume", "cream"),
        ("1 Litre milk", (1, 1), "l", "volume", "milk"),
        ("1 Oz cheese", (1, 1), "oz", "mass", "cheese"),
        ("An Ounce cheese", (1, 1), "oz", "mass", "cheese"),
        ("1 Lb beef", (1, 1), "lb", "mass", "beef"),
        ("1 Kg flour", (1, 1), "kg", "mass", "flour"),
        # Two amounts in different measures are one amount, in the first's.
        ("1 Tbsp plus 1 Tsp salt", (4 / 3, 4 / 3), "tbsp", "volume", "salt"),
        ("1 Cup plus 2 Tbsp flour", (1.125, 1.125), "cup", "volume", "flour"),
        ("1 Lb 2 Oz beef", (1.125, 1.125), "lb", "mass", "beef"),
        # How the measure is packed, between its amount and it.
        ("1 packed Cup brown sugar", (1, 1), "cup", "volume", "brown sugar"),
        ("1/2 packed Cup basil", (0.5, 0.5), "cup", "volume", "basil"),
        ("1 firmly packed Cup brown sugar", (1, 1), "cup", "volume", "brown sugar"),
        ("1 (packed) Cup basil", (1, 1), "cup", "volume", "basil"),
        ("1 Loosely Packed Cup basil", (1, 1), "cup", "volume", "basil"),
        ("1 lightly packed Cup basil", (1, 1), "cup", "volume", "basil"),
        ("1 tightly packed Cup basil", (1, 1), "cup", "volume", "basil"),
        ("1 Packed Cup spinach", (1, 1), "cup", "volume", "spinach"),
        ("1 Firmly Packed Cup Brown Sugar", (1, 1), "cup", "volume", "Brown Sugar"),
        # All capitals, and the one-letter spellings whose case tells them apart.
        ("2 TBSP olive oil", (2, 2), "tbsp", "volume", "olive oil"),
        ("1 T olive oil", (1, 1), "tbsp", "volume", "olive oil"),
        ("1 t salt", (1, 1), "tsp", "volume", "salt"),
    ],
)
def test_a_measures_capitals_dont_change_how_it_is_read(
    line: str, amount: tuple[float, float], unit: str, kind: str, name: str
) -> None:
    fact = parse_line(line)

    assert fact.quantity is not None
    assert (fact.quantity.low, fact.quantity.high) == pytest.approx(amount)
    assert (fact.unit, fact.unit_kind, fact.name) == (unit, kind, name)


@pytest.mark.parametrize(
    ("line", "quantity", "unit", "kind", "name"),
    [
        ("1 Pound cake", 1, None, "count", "Pound cake"),
        ("1 Pound cake (or angel cake)", 1, None, "count", "Pound cake"),
        ("2 slices Pound Cake", 2, "slices", "count", "Pound Cake"),
        ("3 Reese's Peanut Butter Cups", 3, None, "count", "Reese's Peanut Butter Cups"),
        ("3 Peanut Butter Cups", 3, None, "count", "Peanut Butter Cups"),
        ("1 Cup Pound Cake crumbs", 1, "cup", "volume", "Pound Cake crumbs"),
    ],
)
def test_a_measures_word_in_the_name_keeps_its_capitals(
    line: str, quantity: float, unit: str | None, kind: str, name: str
) -> None:
    fact = parse_line(line)

    assert fact.quantity == Quantity(low=quantity, high=quantity)
    assert (fact.unit, fact.unit_kind, fact.name) == (unit, kind, name)


@pytest.mark.parametrize("line", ["Gram flour", "Gram flour, for dusting"])
def test_a_measures_word_starting_the_line_is_in_the_name(line: str) -> None:
    fact = parse_line(line)

    assert (fact.quantity, fact.unit, fact.name) == (None, None, "Gram flour")


@pytest.mark.parametrize(
    ("line", "unit", "name"),
    [("2 Cloves garlic", "Cloves", "garlic"), ("1 Can beans", "Can", "beans")],
)
def test_a_unit_that_counts_is_kept_as_written(line: str, unit: str, name: str) -> None:
    fact = parse_line(line)

    assert (fact.unit, fact.unit_kind, fact.name) == (unit, "count", name)
