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
SCALED_DEGREES = (
    r"(?:(?:\s*[°º]\s*|\s+(?i:degrees?)\s+)(?P<scale>(?i:[FC]))(?i:ahrenheit|elsius)?"
    r"|(?P<bare>[FC]))\b"
)
TEMPERATURE = re.compile(rf"(?<![\w.])(?P<degrees>\d+){SCALED_DEGREES}")
# A whole number of degrees with no scale after it: "350°", "165 degrees". Not a decimal, a
# fraction or a negative: a hyphen, en dash or minus sign may touch it only in a range, "350°-375°".
# Nor one whose scale is written in a way TEMPERATURE doesn't read, which has only one reading:
# "350° (F)", "350 degrees °F", "180 degrees centigrade".
WHOLE = r"(?<![\w.])(?<!(?<![\w°º])[-\u2013\u2212])(?<!\d[,/])"
DEGREES = r"(?:\s*[°º]|\s+(?i:degrees?)\b)"
UNSCALED_DEGREES = rf"{DEGREES}(?![\s(°º-]*(?i:[FC]\b|fahr|farh?en|cel[sc]ius|centigrade))"
UNSCALED = re.compile(rf"{WHOLE}(?P<degrees>\d+){UNSCALED_DEGREES}")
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
# The first of two joined numbers, and a check, before the second, that a single digit isn't joined
# to three: "gas mark 4 or 350°F".
FIRST = r"(?P<first>(?P<digit>\d)(?!\d)|\d{2,})"
NOT_A_GAS_MARK = r"(?(digit)(?!\d{3}(?!\d)))"
# Two whole numbers that share the degrees written after the second, with a scale or without:
# "350-375°F", "350° to 375°F", "between 350 and 375 degrees". The first may have its own degrees,
# but no scale.
PAIR = re.compile(
    rf"(?:\b(?P<between>(?i:between))\s+)?{WHOLE}{FIRST}{DEGREES}?"
    r"\s*(?P<join>[-\u2013]|(?i:to|or)|(?(between)(?i:and)|(?!)))\s*"
    rf"{NOT_A_GAS_MARK}(?P<second>\d+)(?:{SCALED_DEGREES}|{UNSCALED_DEGREES})",
)
# A number with no scale, joined to or listed before another, which is then no pair's first:
# "325 to 350 to 375°F", "350, 375 or 400°F".
LISTED = re.compile(
    rf"(?<!\d){FIRST}{DEGREES}?\s*(?:[-\u2013\u2014\u2212,]|(?i:to|or|and))\s*(?:(?i:to|or|and)\s*)?"
    rf"{NOT_A_GAS_MARK}(?=(?P<next>\d))",
)
# How far apart, in °C, a temperature's °F and °C may be when a recipe gives both, each rounded.
SAME_TEMPERATURE = 10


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
    """The scale an unscaled temperature is read in, °C when its first number is its degrees
    Celsius, or None for one written with its scale.
    """
    number = re.match(r"\d+", segment.written)
    if number is None or re.search("[fc]", segment.written, re.IGNORECASE):
        return None
    return "°C" if segment.c == int(number[0]) else "°F"


def _in_two_scales(first: int, join: str, second: int) -> bool:
    """Whether two joined numbers are one temperature in °F and in °C, either way round after "or".
    After a dash only falling numbers are, "350-180°C", since "200-400°F" is a range.
    """
    if join.lower() != "or" and (join not in "-\u2013" or first < second):
        return False
    return any(
        abs(_celsius(fahrenheit) - celsius) <= SAME_TEMPERATURE
        for fahrenheit, celsius in ((first, second), (second, first))
    )


def _pairs(text: str, durations: set[int]) -> list[Found]:
    """Each two numbers that share a scale, as one temperature: both readings, °F then °C, of a
    pair without one. Not two of three or more joined numbers, nor one temperature in two scales:
    "350 degrees or 180°C". A number that starts a duration isn't joined to an unscaled pair.
    """
    listed = {match.start("next") for match in LISTED.finditer(text)}
    joined = {
        match.start("low")
        for match in TEMPERATURE_RANGE.finditer(text)
        if match.start("high") not in durations
    }
    found: list[Found] = []
    for match in PAIR.finditer(text):
        first, second = int(match["first"]), int(match["second"])
        start = match.start("first")
        scale = match["scale"] or match["bare"]
        if (
            start in listed
            or (not scale and match.start("second") in joined)
            or _in_two_scales(first, match["join"], second)
        ):
            continue
        fahrenheit = (_celsius(first), _celsius(second))
        readings = [fahrenheit, (first, second)]
        if scale:
            readings = [fahrenheit if scale in "Ff" else (first, second)]
        found += [
            (start, TemperatureSegment(c=c, second_c=second_c, written=text[start : match.end()]))
            for c, second_c in readings
        ]
    return found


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
    a duration as a range of seconds, a temperature in whole degrees Celsius, with a second number
    when two share a scale, and twice when it's written without a scale: read as °F, then as °C.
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
    durations = {start for start, _ in found}
    # Pairs come before single temperatures, so that of two that start together the pair is kept.
    found += _pairs(text, durations)
    found += _unscaled(text, durations)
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
