"""The deterministic part of enrichment: an ingredient line read into its parse fact."""

import re
import unicodedata
from fractions import Fraction
from typing import Literal, cast

from ingredient_parser import parse_ingredient
from ingredient_parser.dataclasses import CompositeIngredientAmount, IngredientAmount
from pint import Unit

from recipes.models import MASS_UNITS, MAX_LABEL, VOLUME_UNITS, ParseFact, Quantity
from recipes.offers import VULGAR

OPTIONAL = re.compile(r"\boptional\b|\bgarnish\b|\bto serve\b", re.IGNORECASE)
# Pint's short symbols, except where a kitchen writes it otherwise. Pint reads each back.
SHORT_UNITS = {"cp": "cup"}
# The parser leaves "2 dozen" as text, writing "1 1/2" as "1#1$2" and "a dozen" as "dozen".
DOZEN = re.compile(r"^(?P<low>[\d#$./]*)(?:-(?P<high>[\d#$./]+))?\s*dozen$")
DOZEN_WORD = re.compile(r"\bdozen\b", re.IGNORECASE)
# Symbols ("▢", "✓"), and the invisible characters that join or style an emoji ("✔️").
MARKS = {"So", "Mn", "Me", "Cf"}
# Bullets that Unicode files as punctuation or maths, not as symbols like "▢" and "✓".
BULLETS = "\N{BULLET}\N{TRIANGULAR BULLET}\N{HYPHEN BULLET}\N{BULLET OPERATOR}\N{MIDDLE DOT}"
# The most confidence a line can have when one of its amounts isn't a number ("a few sprigs"),
# so an editor reviews it.
UNREAD_AMOUNT_CONFIDENCE = 0.5
# A name stating an alternative: "olive oil or butter", "lemon juice (or white vinegar)".
ALTERNATIVE = re.compile(r"\bor\b", re.IGNORECASE)
NUMBER_WORDS = "one|two|three|four|five|six|seven|eight|nine|ten"
# "part" or "parts" after a line's leading amount ("1 part cumin", "1 to 2 parts gin"), which the
# parser takes into the name. Not in "part-skim" or "part skim", which name the food.
PART = re.compile(
    rf"""(?P<amount>(?:[\d.{VULGAR}]|(?:{NUMBER_WORDS})\b)
    (?:[\d{VULGAR}\u2044./\-\u2013\s]|\b(?:to|or|and|{NUMBER_WORDS})\b)*)
    (?P<part>parts?)\b(?![-\u2010-\u2015]|\s+skim\b)""",
    re.IGNORECASE | re.VERBOSE,
)
# A mass or volume, whatever its capitals, that starts the line ("Cup milk") or follows an amount
# ("1 Tbsp", "14-Oz", "4 Fl. Oz.") and any packing ("1 firmly packed Cup", "1 (packed) Cup").
# Not "T", "t" or "Ts", whose case the parser reads, nor "Cups" in "3 Peanut Butter Cups".
MEASURES = "|".join(sorted(MASS_UNITS | VOLUME_UNITS, key=len, reverse=True))
MEASURE = re.compile(
    rf"""(?P<before>^|(?:[\d{VULGAR}]|\b(?:{NUMBER_WORDS}|eleven|twelve|fifteen|an?)\b)[\s-]*
    (?:\(?(?:(?:firmly|lightly|loosely)\s+)?packed\)?\s+)?)
    (?P<unit>{MEASURES.replace("fl oz", r"fl\.?\s+oz").replace(" ", r"\s+")})\b""",
    re.IGNORECASE | re.VERBOSE,
)

# A text that one pair of brackets wraps whole: "(minced)", "(peeled (and diced))". Not
# "(peeled), (diced)", whose first and last brackets are two pairs.
BRACKETED = re.compile(r"\((?P<inside>(?:[^()]|\([^()]*\))*)\)")


def parse_line(text: str) -> ParseFact:
    """The parser's reading of one line. Its confidence is the lowest of the parser's own
    confidences in the parts it filled: the name, the amount, the preparation and the remarks.
    A "part" or "parts" after the leading amount is the unit, and isn't given to the parser.
    A measure is read the same whatever its capitals, and the name keeps the line's own.
    """
    line = unmarked(text) or text  # the parser fails on an empty line
    part = PART.match(line)
    read_as = f"{part['amount'].rstrip(' -\u2013')} {line[part.end() :]}" if part else line
    # The parser keeps "N dozen" as an amount only when "dozen" is lowercase, and knows "Tbsp" as
    # a measure only as "tbsp". Lowercasing them leaves every character at its place in the line.
    lowered = MEASURE.sub(
        lambda found: found["before"] + found["unit"].lower(), DOZEN_WORD.sub("dozen", read_as)
    )
    parsed = parse_ingredient(lowered, separate_names=False)
    # A line can state several amounts, as "1 can (796 ml)" does. The first one read as a number is
    # the one the line counts in. Any amount that isn't a number is kept as written in the remarks.
    read = [(a, _amount(a)) for a in parsed.amount]
    amount = next((amount for _, amount in read if amount), None)
    unread = [a.text for a, amount in read if not amount]
    confidences = [part.confidence for part in parsed.name]
    name = " ".join(part.text for part in parsed.name)
    if ALTERNATIVE.search(name):
        # The parser splits the alternatives apart, completing a shared part ("vegetable stock",
        # "chicken stock"). The first is the name; the line's text keeps the rest.
        alternatives = parse_ingredient(lowered).name
        if alternatives:
            name = alternatives[0].text
            confidences.extend(alternative.confidence for alternative in alternatives)
    start = lowered.find(name)
    if start >= 0:  # the name as the line writes it: "Pound cake"
        name = read_as[start : start + len(name)]
    if parsed.preparation:
        confidences.append(parsed.preparation.confidence)
    # The line's remarks are the parser's comment, unbracketed, then its purpose ("for frying").
    remarks = [part for part in (parsed.comment, parsed.purpose) if part]
    confidences.extend(part.confidence for part in remarks)
    comment = ", ".join(
        [part.text.removeprefix("(").removesuffix(")") for part in remarks] + unread
    )
    if unread:
        confidences.append(UNREAD_AMOUNT_CONFIDENCE)
    quantity, unit, unit_kind = None, None, None
    if amount:
        quantity, written, confidence = amount
        unit, unit_kind = _short(written), _kind(written)
        if part:
            unit, unit_kind = part["part"].lower(), "count"
        confidences.append(confidence)
    return ParseFact(
        provenance="parser",
        confidence=min(confidences, default=0),
        estimated=False,
        quantity=quantity,
        unit=unit,
        unit_kind=unit_kind,
        name=_label(name or line),
        preparation=_label(_unbracketed(parsed.preparation.text)) if parsed.preparation else None,
        comment=_label(comment) or None,
        optional=bool(OPTIONAL.search(line)),
    )


def unmarked(text: str) -> str:
    """The line without the checkboxes and bullets before it ("▢ 1 tsp salt", "- 2 eggs"), and
    the whitespace after them. Digits, fractions, brackets and letters start a line as written.
    """
    rest = text.lstrip()
    while rest and (
        unicodedata.category(rest[0]) in MARKS
        or rest[0] in BULLETS
        or (rest[0] in "-*" and rest[1:2].isspace())
    ):
        rest = rest[1:].lstrip()
    return rest


def _unbracketed(text: str) -> str:
    """The text inside the one pair of brackets around it all, and any other text as it is."""
    wrapped = BRACKETED.fullmatch(text)
    return wrapped["inside"] if wrapped else text


def _label(text: str) -> str:
    """Text cut to a label's limit, ending in an ellipsis when it was cut."""
    if len(text) <= MAX_LABEL:
        return text
    return text[: MAX_LABEL - 1].rstrip() + "…"


def _amount(
    amount: IngredientAmount | CompositeIngredientAmount,
) -> tuple[Quantity, Unit | str, float] | None:
    """An amount's quantity, unit and confidence, if its quantity is a number."""
    if isinstance(amount, CompositeIngredientAmount):  # "1 lb 2 oz", as one amount in one unit
        combined = amount.combined()
        value = cast("float", combined.m_as(combined.units))
        return Quantity(low=value, high=value), combined.units, amount.confidence
    if isinstance(amount.quantity, Fraction):
        quantity = Quantity(low=float(amount.quantity), high=float(amount.quantity_max))
        return quantity, amount.unit, amount.confidence
    if dozen := DOZEN.match(amount.quantity):
        low = _number(dozen["low"]) * 12
        high = _number(dozen["high"]) * 12 if dozen["high"] else low
        return Quantity(low=float(low), high=float(high)), "", amount.confidence
    return None


def _number(text: str) -> Fraction:
    """The parser's written number ("2", "1#1$2" for 1½), and 1 when there is none ("a dozen")."""
    parts = text.replace("#", " ").replace("$", "/").split()
    return sum((Fraction(part) for part in parts), Fraction(0)) or Fraction(1)


def _short(unit: Unit | str) -> str | None:
    """A unit pint knows as its short symbol ("tbsp", "g"), and any other as written ("cloves").
    "2 eggs" has no unit.
    """
    if isinstance(unit, str):
        return unit or None
    symbol = f"{unit:~}"
    return SHORT_UNITS.get(symbol, symbol)


def _kind(unit: Unit | str) -> Literal["mass", "volume", "count"]:
    """Mass or volume by the unit's dimension, and otherwise a count: "2 eggs", "1 can"."""
    if isinstance(unit, Unit):
        if unit.is_compatible_with("gram"):
            return "mass"
        if unit.is_compatible_with("liter"):
            return "volume"
    return "count"
