"""The servings a yield's text gives, as ingest and the schema upgrade chain read them."""

import re
from decimal import Decimal

_NUMBER = r"([0-9]{1,6}(?:\.[0-9]{1,3})?)"
# A number, or the two ends of a range. \u2013 and \u2014 are the en and em dash.
_COUNT = re.compile(rf"{_NUMBER}(?:\s*(?:to|[-\u2013\u2014])\s*{_NUMBER})?", re.IGNORECASE)

# Everything that runs on from a number, such as "1,000", "1 1/2" or "1½ to 2", taken whole
# (`?>` never gives any back), so that no part of it is read as a count of its own. \u2212 is the
# minus sign and \u2044 the fraction slash.
_DIGITS = r"[\d²³¹⁰-₉¼-¾⅐-↉]+"
_TOKEN = rf"[-\u2212]?{_DIGITS}(?:[.,/\u2044]{_DIGITS})*"
_JOIN = r"(?:\s*(?:to|or|and|[-\u2013\u2014\u2212/\u2044])\s*|\s+)"
_RUN = rf"(?<![\w.])((?>{_TOKEN}(?:{_JOIN}{_TOKEN})*))"
# "1 serving = 2 cookies" and "8 servings each" say what a serving is or what each piece gives, not
# how many servings the recipe makes, so the lookahead passes over them.
_SERVINGS = re.compile(
    r"\b(?:serves|servings)\b\s*:?\s*(?:(?:about|approximately|around)\s+)?"
    rf"{_RUN}(?!\w)|{_RUN}\s*servings?\b(?!\s*(?:=|(?:is|equals|each|size)\b))",
    re.IGNORECASE,
)


def servings_in(text: str) -> float | None:
    """The servings in a yield's text: a bare number, or the first number beside "serves" or
    "servings". A range gives its exact middle. Any other wording, and zero, gives none.
    """
    if count := _COUNT.fullmatch(text.strip()):
        return _middle(count)
    for match in _SERVINGS.finditer(text):
        if count := _COUNT.fullmatch(match[1] or match[2]):
            servings = _middle(count)
            # "2 cookies = 1 serving" also says what a serving is, so "1 serving" after another
            # number isn't the recipe's count.
            if match[2] and servings == 1 and re.search(_DIGITS, text[: match.start()]):
                continue
            return servings
    return None


def _middle(count: re.Match[str]) -> float | None:
    low, high = Decimal(count[1]), Decimal(count[2] or count[1])
    if not low or not high:
        return None
    middle = (low + high) / 2
    return int(middle) if middle == middle.to_integral_value() else float(middle)
