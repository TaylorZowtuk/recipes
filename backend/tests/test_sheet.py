"""A spreadsheet Source's entries: the blends a sheet's CSV export lays out as a grid of blocks."""

from pathlib import Path

import pytest

from recipes.models import BatchSize
from recipes.sheet import read_sheet

SHEET = (Path(__file__).parent / "fixtures" / "spice-sheet.csv").read_text(encoding="utf-8")


def column(*cells: str) -> str:
    """A one-column sheet export, a cell to a row."""
    return "".join(f'"{cell}"\n' for cell in cells)


def test_each_block_with_a_name_and_amounts_is_a_blend_in_reading_order() -> None:
    sheet = read_sheet(SHEET)

    assert [blend.title for blend in sheet.blends] == [
        "Harbour Fish Rub",
        "Backyard Grill Dust",
        "Orchard Baking Spice",
        "Midnight Chili Blend",
        "Sesame Finishing Salt",
    ]
    assert sheet.ignored == 3
    assert sheet.duplicates == []


def test_a_blend_keeps_its_lines_as_written_as_a_ratio_recipe_without_steps() -> None:
    [rub, *_] = read_sheet(SHEET).blends

    assert rub.model_dump(mode="json", by_alias=True) == {
        "title": "Harbour Fish Rub",
        "description": None,
        "author": None,
        "extractor": "spreadsheet",
        "ingredients": [
            {"id": "i1", "component": None, "text": "2 parts sweet paprika"},
            {"id": "i2", "component": None, "text": "1 part dried dill"},
            {"id": "i3", "component": None, "text": ".5 part lemon pepper"},
        ],
        "steps": [],
        "yield": None,
        "stated_times": {"prep": None, "cook": None, "total": None},
        "amounts": "ratio",
        "ratio_basis": "volume",
        "default_batch": None,
    }


def test_a_measured_blends_default_batch_is_its_measures_total_in_teaspoons() -> None:
    blends = {blend.title: blend for blend in read_sheet(SHEET).blends}

    dust = blends["Backyard Grill Dust"]
    assert [line.text for line in dust.ingredients][4] == ".5 tsp black pepper"
    assert dust.default_batch == BatchSize(quantity=9.25, unit="tsp")
    assert blends["Orchard Baking Spice"].default_batch is None
    assert blends["Midnight Chili Blend"].default_batch is None


def test_a_blend_measured_by_weight_is_by_mass_in_grams() -> None:
    salt = read_sheet(SHEET).blends[-1]

    assert (salt.ratio_basis, salt.default_batch) == ("mass", BatchSize(quantity=25, unit="g"))


@pytest.mark.parametrize(
    ("lines", "teaspoons"),
    [
        (
            [
                "1 Tbsp a",
                "1 1/4 tsp b",
                "1 tsp c",
                "1/2 tsp d",
                "1/2 tsp e",
                "1/2 tsp f",
                "1/4 tsp g",
            ],
            7,
        ),
        (["1 T a", "1 t b"], 4),
        (["1 tablespoon a", "2 teaspoons b", "1/4 cup c"], 17),
    ],
)
def test_measures_add_up_with_tbsp_and_cup_in_teaspoons(lines: list[str], teaspoons: float) -> None:
    [blend] = read_sheet(column("Test Blend", *lines)).blends

    assert blend.default_batch == BatchSize(quantity=teaspoons, unit="tsp")


@pytest.mark.parametrize(
    "lines",
    [
        ["1 tsp a", "2 parts b", "5 g c"],
        ["1 fl a", "1 tsp b"],  # a bare fl is no measure, so it's counted as parts
    ],
)
def test_a_blend_mixing_measures_and_parts_has_no_default_batch(lines: list[str]) -> None:
    [blend] = read_sheet(column("Test Blend", *lines)).blends

    assert (blend.ratio_basis, blend.default_batch) == ("volume", None)


@pytest.mark.parametrize("amount", ["2", "1.5", ".5", "1 1/4", "1/2", "10"])
def test_a_line_starting_with_an_amount_counts(amount: str) -> None:
    assert len(read_sheet(column("Test Blend", f"{amount} parts a")).blends) == 1


@pytest.mark.parametrize("line", ["a pinch of salt", "salt 2", "2x pepper", "½ part a", "Mix well"])
def test_a_block_with_a_line_not_starting_with_an_amount_is_not_a_blend(line: str) -> None:
    sheet = read_sheet(column("Test Blend", "1 part a", line))

    assert (sheet.blends, sheet.ignored) == ([], 1)


def test_a_name_alone_is_not_a_blend() -> None:
    sheet = read_sheet(column("Test Blend", "", "2 parts a"))

    assert (sheet.blends, sheet.ignored) == ([], 2)


def test_a_second_entry_of_the_same_name_is_a_duplicate_never_a_blend() -> None:
    sheet = read_sheet("Test Blend,Test Blend \n1 part a,2 parts b\n")

    assert [blend.ingredients[0].text for blend in sheet.blends] == ["1 part a"]
    assert sheet.duplicates == ["Test Blend"]


def test_a_byte_order_mark_is_not_part_of_the_first_name() -> None:
    [blend] = read_sheet("﻿" + column("Test Blend", "1 part a")).blends

    assert blend.title == "Test Blend"


@pytest.mark.parametrize(
    ("line", "reason"),
    [
        pytest.param("1/0 tsp a", "a line's amount divides by zero", id="divides by zero"),
        pytest.param(
            "0 tsp a", "Input should be greater than or equal to 0.001", id="an empty batch"
        ),
        pytest.param(f"1 part {'a' * 2001}", "String should have at most", id="an over-long line"),
    ],
)
def test_a_blend_that_cant_be_read_fails_alone_with_why(line: str, reason: str) -> None:
    sheet = read_sheet("Bad Blend,Good Blend\n" + f'"{line}",1 part b\n')

    assert [blend.title for blend in sheet.blends] == ["Good Blend"]
    [(name, why)] = sheet.failed
    assert name == "Bad Blend"
    assert reason in why


@pytest.mark.parametrize(
    ("lines", "grams"),
    [
        (["1 lb a", "2 oz b", ".5 kg c"], 1010.291),  # 453.59237 + 56.69904625 + 500, to 3 places
        (["2 pounds a", "1 ounce b", "500 mg c"], 936.034),
        (["10 G a", "1 kilogram b"], 1010),
    ],
)
def test_a_weighed_blend_totals_in_grams_whatever_it_is_weighed_in(
    lines: list[str], grams: float
) -> None:
    [blend] = read_sheet(column("Test Blend", *lines)).blends

    assert (blend.ratio_basis, blend.default_batch) == ("mass", BatchSize(quantity=grams, unit="g"))


@pytest.mark.parametrize(
    ("lines", "teaspoons"),
    [
        (["15 ml a", "5 mL b"], 4.058),  # 20 mL is 4.0577 tsp, to 3 places
        (["1 L a"], 202.884),
        (["1 fl oz a", "1 fl. oz b", "1 floz c"], 18),
        (["1 cup a", "1 pint b"], 144),
    ],
)
def test_a_blend_measured_in_any_volume_has_a_default_batch_in_teaspoons(
    lines: list[str], teaspoons: float
) -> None:
    [blend] = read_sheet(column("Test Blend", *lines)).blends

    assert (blend.ratio_basis, blend.default_batch) == (
        "volume",
        BatchSize(quantity=teaspoons, unit="tsp"),
    )


def test_a_measure_pint_doesnt_know_leaves_every_blend_readable() -> None:
    sheet = read_sheet("Taco blend,,Curry\n2 Tbs cumin,,1 tsp cumin\n1 tsp salt,,1 tsp salt\n")

    assert [(blend.title, blend.default_batch) for blend in sheet.blends] == [
        ("Taco blend", None),
        ("Curry", BatchSize(quantity=2, unit="tsp")),
    ]
