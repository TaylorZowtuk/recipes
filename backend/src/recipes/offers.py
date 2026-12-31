"""The numbers written in recipe text, and the durations and temperatures code finds in a step's
text: what the Work Packet offers a model, and the only durations and temperatures a step's
segments may hold. It is kept apart from packet.py so the API can check a step's segments without
importing the parser.
"""

import math
import re
import unicodedata
from typing import Literal

from recipes.models import DurationSegment, TemperatureSegment

VULGAR = "¼½¾⅐⅑⅒⅓⅔⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞"
NUMBER = re.compile(
    rf"""(?P<whole>\d+)(?:\s+|-)(?P<num>\d+)/(?P<den>\d+)  # 1 1/2, 1-1/2
    |(?P<fnum>\d+)/(?P<fden>\d+)                          # 1/2
    |(?P<uwhole>\d+)?\s*(?P<vulgar>[{VULGAR}])            # ½, 1½, 1 ½
    |(?P<decimal>\d*\.\d+|\d+)                            # 2, 2.5, .5""",
    re.VERBOSE,
)
# A number written in a step: 1-1/2, 1 1/2, 1/2, 1½, 2.5 or 2. NUMBER reads its value. The
# hyphenated mixed number comes first, so "1-1/2" isn't read as a range from 1 to 1/2.
STEP_NUMBER = rf"\d+-\d+/\d+|\d+\s+\d+/\d+|\d+/\d+|(?:\d+\s*)?[{VULGAR}]|\d+(?:\.\d+)?"
# A time in a step: "8-10 minutes", "8 to 10 minutes", "1½ hours", "45 min", "30 secs", and as
# an adjective, "a 15-minute rest".
DURATION = re.compile(
    rf"(?<![\w.])(?P<low>{STEP_NUMBER})(?:\s*(?:-|\u2013|to)\s*(?P<high>{STEP_NUMBER}))?(?:-|\s*)"
    r"(?P<unit>hours?|hrs?|minutes?|mins?|seconds?|secs?)\b",
    re.IGNORECASE,
)
SECONDS_IN = {"h": 3600, "m": 60, "s": 1}
# A temperature in a step: "350°F", "180 °C", "180°c", "425 degrees F", "180C". A scale letter with
# a degree sign or "degrees" is any case; a bare one touches its number and is upper case, since
# "2c sugar" and "2 C" are cups.
TEMPERATURE = re.compile(
    r"(?<![\w.])(?P<degrees>\d+)"
    r"(?:(?:\s*[°º]\s*|\s+(?i:degrees?)\s+)(?P<scale>(?i:[FC]))(?i:ahrenheit|elsius)?|(?P<bare>[FC]))\b",
)
# A whole number of degrees with no scale after it: "350°", "165 degrees". Not a decimal, a
# fraction or a negative: a hyphen, en dash or minus sign may touch it only in a range, "350°-375°".
# Nor one whose scale is written in a way TEMPERATURE doesn't read, which has only one reading:
# "350° (F)", "180 degrees centigrade", "350 degrees Farenheit".
UNSCALED = re.compile(
    r"(?<![\w.])(?<!(?<![\w°º])[-\u2013\u2212])(?<!\d[,/])"
    r"(?P<degrees>\d+)(?:\s*[°º]|\s+(?i:degrees?)\b)"
    r"(?![\s(-]*(?i:[FC]\b|fahr|farh?en|cel[sc]ius|centigrade))",
)
# Two numbers that may be a temperature range, and whether each has degrees or a scale of its own:
# "350 to 375 degrees", "350° - 375", "between 350° and 375°". The high end is only looked ahead
# to, so it can be the low end of the next: "350, 375 or 400".
OWN_DEGREES = r"(?:\s*[°º]|\s+degrees?\b)(?:\s*[FC](?:ahrenheit|elsius)?\b)?|(?-i:[FC])\b"
TEMPERATURE_RANGE = re.compile(
    rf"(?P<between>\bbetween\s+)?(?<!\d)(?P<low>\d+)(?P<low_degrees>{OWN_DEGREES})?"
    r"\s*(?:[-\u2013\u2014\u2212]|to|or|(?(between)and|(?!)))\s*"
    rf"(?=(?P<high>\d+)(?P<high_degrees>{OWN_DEGREES})?)",
    re.IGNORECASE,
)


def number_value(match: re.Match[str]) -> float | None:
    """The value of a NUMBER match, or None for a fraction with a zero denominator."""
    if match["den"]:
        den = int(match["den"])
        return int(match["whole"]) + int(match["num"]) / den if den else None
    if match["fden"]:
        den = int(match["fden"])
        return int(match["fnum"]) / den if den else None
    if match["vulgar"]:
        return int(match["uwhole"] or 0) + unicodedata.numeric(match["vulgar"])
    return float(match["decimal"])


def _step_number(text: str) -> float | None:
    match = NUMBER.fullmatch(text)
    return number_value(match) if match else None


# A duration or temperature found in a step's text, with where it starts.
type Found = tuple[int, DurationSegment | TemperatureSegment]


def _celsius(fahrenheit: int) -> int:
    return math.floor((fahrenheit - 32) * 5 / 9 + 0.5)


def read_as(segment: TemperatureSegment) -> Literal["°F", "°C"] | None:
    """The scale an unscaled temperature is read in, °C when its number is its degrees Celsius,
    or None for one written with its scale.
    """
    match = UNSCALED.fullmatch(segment.written)
    if match is None:
        return None
    return "°C" if segment.c == int(match["degrees"]) else "°F"


def _unscaled(text: str, durations: set[int]) -> list[Found]:
    """Both readings, °F then °C, of each unscaled temperature, but for one whose range's other end
    is a bare number, since only half of the range would convert. A number that starts a duration
    is no range's high end: "350° - 20 minutes".
    """
    half: set[int] = set()
    for match in TEMPERATURE_RANGE.finditer(text):
        if not match["low_degrees"]:
            half.add(match.start("high"))
        if not match["high_degrees"] and match.start("high") not in durations:
            half.add(match.start("low"))
    return [
        (match.start(), TemperatureSegment(c=c, written=match[0]))
        for match in UNSCALED.finditer(text)
        if match.start() not in half
        for c in (_celsius(int(match["degrees"])), int(match["degrees"]))
    ]


def find_offers(text: str) -> list[Found]:
    """The durations and temperatures written in a step's text, in the order they're written:
    a duration as a range of seconds, a temperature in whole degrees Celsius, twice when it's
    written without a scale: read as °F, then as °C.
    """
    found: list[Found] = []
    for match in DURATION.finditer(text):
        seconds = SECONDS_IN[match["unit"][0].lower()]
        low = _step_number(match["low"])
        high = _step_number(match["high"]) if match["high"] else low
        if low is None or high is None or high < low:
            continue
        found.append(
            (
                match.start(),
                DurationSegment(
                    low_s=round(low * seconds), high_s=round(high * seconds), written=match[0]
                ),
            )
        )
    found += _unscaled(text, {start for start, _ in found})
    for match in TEMPERATURE.finditer(text):
        degrees = int(match["degrees"])
        celsius = _celsius(degrees) if (match["scale"] or match["bare"]) in "Ff" else degrees
        found.append((match.start(), TemperatureSegment(c=celsius, written=match[0])))
    found.sort(key=lambda each: each[0])
    # Keep the first of two finds that overlap, but both readings of one unscaled temperature.
    kept: list[Found] = []
    for start, segment in found:
        if (
            not kept
            or start >= kept[-1][0] + len(kept[-1][1].written)
            or (start, segment.written) == (kept[-1][0], kept[-1][1].written)
        ):
            kept.append((start, segment))
    return kept
