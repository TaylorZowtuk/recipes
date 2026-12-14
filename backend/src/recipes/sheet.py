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
from typing import Literal, cast

from pydantic import ValidationError

from recipes.fdc import unit_registry
from recipes.models import BatchSize, IngredientLine, Original, unit_kind

EXTRACTOR = "spreadsheet"

_AMOUNT = (
    r"(?P<whole>\d+)\s+(?P<num>\d+)/(?P<den>\d+)|(?P<fraction>\d+/\d+)|(?P<decimal>\d*\.\d+|\d+)"
)
# A line's amount, then any measure: `T` is a tablespoon and `t` a teaspoon, so case matters.
# `fl oz` is one measure (pint reads a bare `fl` as a femtolitre).
_LINE = re.compile(rf"^(?:{_AMOUNT})(?=\s|$)(?:\s+(?P<unit>fl\.?\s*oz|[A-Za-z]+)\.?(?=\s|$))?")
# A measured blend's default batch: by mass in g, by volume in tsp, each total to 3 places, which
# drops pint's float noise.
_TOTALS: tuple[tuple[Literal["volume", "mass"], str], ...] = (("mass", "g"), ("volume", "tsp"))
_PLACES = 3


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
    # Every line matches, as a blend's lines all start with an amount.
    matches = [match for line in lines if (match := _LINE.match(line))]
    units = [_unit(match["unit"] or "") for match in matches]
    kinds = {unit_kind(unit) for unit in units}
    for kind, total_unit in _TOTALS:
        if kinds == {kind}:
            total = sum(
                float(_amount(match)) * _per(unit, total_unit)
                for match, unit in zip(matches, units, strict=True)
            )
            return kind, BatchSize(quantity=round(total, _PLACES), unit=total_unit)
    return "volume", None


def _unit(written: str) -> str:
    """A measure as `unit_kind` and pint spell it: `T` and `t` as tbsp and tsp, `fl oz` as `floz`,
    a bare `fl` as no measure, and any other in lower case.
    """
    if written in {"T", "t"}:
        return "tbsp" if written == "T" else "tsp"
    unit = re.sub(r"[.\s]", "", written.lower())
    return "" if unit == "fl" else unit


def _per(unit: str, total_unit: str) -> float:
    """How many of `total_unit` one `unit` is."""
    return cast("float", unit_registry().Quantity(1, unit).m_as(total_unit))


def _amount(match: re.Match[str]) -> Fraction:
    if match["whole"]:
        return int(match["whole"]) + Fraction(int(match["num"]), int(match["den"]))
    return Fraction(match["fraction"] or match["decimal"])
