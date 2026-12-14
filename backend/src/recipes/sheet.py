"""A spreadsheet Source's entries: the blends in a sheet's CSV export, each a Ratio Recipe.

The sheet is a grid of blocks. A block is a run of filled cells down one column: a blend's name,
then its lines, ending at the first blank cell. Blocks sit side by side and are stacked down the
sheet, so a block can start in any row. A block is a blend when it has a name and at least one
line, and every line starts with an amount (`2`, `1.5`, `.5`, `1 1/4`, `1/2`). Any other block,
such as a note at the top of the sheet, is ignored.
"""

import csv
import io
import re
from dataclasses import dataclass
from fractions import Fraction
from typing import Literal

from pydantic import ValidationError

from recipes.models import BatchSize, IngredientLine, Original

EXTRACTOR = "spreadsheet"

_AMOUNT = (
    r"(?P<whole>\d+)\s+(?P<num>\d+)/(?P<den>\d+)|(?P<fraction>\d+/\d+)|(?P<decimal>\d*\.\d+|\d+)"
)
# A line's amount, then any measure: `T` is a tablespoon and `t` a teaspoon, so case matters.
_LINE = re.compile(rf"^(?:{_AMOUNT})(?=\s|$)(?:\s+(?P<unit>[A-Za-z]+)\.?(?=\s|$))?")
# Each measure in teaspoons or grams, a single letter as written and a word in lower case.
_TEASPOONS = {
    "t": Fraction(1),
    "tsp": Fraction(1),
    "teaspoon": Fraction(1),
    "teaspoons": Fraction(1),
    "T": Fraction(3),
    "tbsp": Fraction(3),
    "tablespoon": Fraction(3),
    "tablespoons": Fraction(3),
    "cup": Fraction(48),
    "cups": Fraction(48),
}
_GRAMS = {
    "g": Fraction(1),
    "gram": Fraction(1),
    "grams": Fraction(1),
    "kg": Fraction(1000),
    "oz": Fraction("28.349523125"),
    "ounce": Fraction("28.349523125"),
    "ounces": Fraction("28.349523125"),
    "lb": Fraction("453.59237"),
    "lbs": Fraction("453.59237"),
}


@dataclass(frozen=True)
class Sheet:
    blends: list[Original]  # in reading order: down the sheet, then across
    ignored: int  # blocks that aren't blends
    duplicates: list[str]  # names a blend before them in the sheet already has
    failed: list[tuple[str, str]]  # blends that can't be read: each name, and why


def read_sheet(text: str) -> Sheet:
    """The blends in a sheet's CSV export, each named by its name cell."""
    rows = list(csv.reader(io.StringIO(text.removeprefix("﻿"), newline="")))
    blends: list[Original] = []
    ignored = 0
    duplicates: list[str] = []
    failed: list[tuple[str, str]] = []
    for block in sorted(_blocks(rows), key=lambda block: (block[0], block[1])):
        name, *lines = block[2]
        if not lines or not all(_LINE.match(line) for line in lines):
            ignored += 1
        elif name in {blend.title for blend in blends}:
            duplicates.append(name)
        else:
            try:
                blends.append(_blend(name, lines))
            except ZeroDivisionError:
                failed.append((name, "a line's amount divides by zero"))
            except ValidationError as error:
                failed.append((name, "; ".join(problem["msg"] for problem in error.errors())))
    return Sheet(blends=blends, ignored=ignored, duplicates=duplicates, failed=failed)


def _blocks(rows: list[list[str]]) -> list[tuple[int, int, list[str]]]:
    """Each run of filled cells down a column: the row and column it starts at, and its cells."""
    width = max((len(row) for row in rows), default=0)
    blocks: list[tuple[int, int, list[str]]] = []
    for col in range(width):
        cells = [row[col].strip() if col < len(row) else "" for row in rows]
        start = None
        for row, cell in enumerate([*cells, ""]):
            if cell and start is None:
                start = row
            elif not cell and start is not None:
                blocks.append((start, col, cells[start:row]))
                start = None
    return blocks


def _blend(name: str, lines: list[str]) -> Original:
    ratio_basis, default_batch = _measured(lines)
    return Original(
        title=name,
        extractor=EXTRACTOR,
        ingredients=[IngredientLine(id=f"i{n}", text=line) for n, line in enumerate(lines, 1)],
        steps=[],
        amounts="ratio",
        ratio_basis=ratio_basis,
        default_batch=default_batch,
    )


def _measured(lines: list[str]) -> tuple[Literal["volume", "mass"], BatchSize | None]:
    """By volume unless every line is weighed, with the measures' total as the default batch when
    every line has a measure of that kind.
    """
    teaspoons, grams = Fraction(0), Fraction(0)
    volumes = masses = 0
    for line in lines:
        match = _LINE.match(line)
        if match is None:  # never, as a blend's lines all start with an amount
            return "volume", None
        unit = match["unit"] or ""
        unit = unit if len(unit) == 1 else unit.lower()
        amount = _amount(match)
        if unit in _TEASPOONS:
            teaspoons += amount * _TEASPOONS[unit]
            volumes += 1
        elif unit in _GRAMS:
            grams += amount * _GRAMS[unit]
            masses += 1
    if masses == len(lines):
        return "mass", BatchSize(quantity=float(grams), unit="g")
    if volumes == len(lines):
        return "volume", BatchSize(quantity=float(teaspoons), unit="tsp")
    return "volume", None


def _amount(match: re.Match[str]) -> Fraction:
    if match["whole"]:
        return int(match["whole"]) + Fraction(int(match["num"]), int(match["den"]))
    return Fraction(match["fraction"] or match["decimal"])
