"""The servings a yield's text gives."""

import pytest

from recipes.servings import servings_in


@pytest.mark.parametrize(
    ("text", "servings"),
    [
        ("6", 6),
        ("6.0", 6),
        ("4 to 6", 5),
        ("4-6", 5),
        ("4\u20136", 5),
        ("4 \u2014 6", 5),
        ("6 servings", 6),
        ("6 SERVINGS", 6),
        ("1 serving", 1),
        ("4 serving(s)", 4),
        ("Serves 6", 6),
        ("Serves\u00a06.", 6),
        ("Servings: 6", 6),
        ("Serves about 4", 4),
        ("Serves approximately 4", 4),
        ("Serves around 4", 4),
        ("About 4 servings", 4),
        ("Serves 4-6 people", 5),
        ("4-5 servings", 4.5),
        ("4 to 5 servings", 4.5),
        ("Makes 24 cookies, serves 12", 12),
        ("1 loaf (12 servings)", 12),
        ("1 loaf \u2013 12 servings", 12),
        ("6 servings, 2 cups each", 6),
        ("6 Servings (5 cups of sauce)", 6),
        ("Serves 4, 2 cups each", 4),
        ("Serves 1", 1),
        ("12 servings (1/2 cup each)", 12),
        ("1 serving = 2 tacos, 6 servings", 6),
        ("4 TO 6 servings", 5),
        ("Serves 1\u00bd, 6 servings", 6),
        ("1 cake = 8 servings", 8),
        ("Yield = 1 serving", 1),
        ("1 serving (1 cup)", 1),
        ("2 tacos = 1 serving, 6 servings", 6),
        ("12 cookies, serves 1", 1),
    ],
)
def test_a_bare_number_or_one_beside_a_serving_word_is_servings(text: str, servings: float) -> None:
    found = servings_in(text)

    assert found == servings
    assert type(found) is type(servings)


@pytest.mark.parametrize(
    "text",
    [
        "",
        "24 cookies",
        "5 cups",
        "0",
        "serves 0",
        "0 servings",
        "-4",
        "-4 servings",
        "Serves -4",
        "Serving size: 1 cup",
        "2 cups per serving",
        "2 cup servings",
        "6 portions",
        "serves six",
        "Preserves 4 lemons",
        "\u00b2",
        "1\u00bd",
        "1\u00bd servings",
        "1 1/2 servings",
        "1 / 2 servings",
        "1\u00bd to 2 servings",
        "Serves 1\u00bd",
        "Serves 1 1/2",
        "1,000 servings",
        "1,500 servings",
        "1 500 servings",
        "Serves 1,000",
        "Serves 12oz",
        "Serves 4-5oz",
        "0-4 servings",
        ".5 servings",
        "4 or 6 servings",
        "9" * 50,
        "24 cookies (1 serving = 2 cookies)",
        "24 cookies, 1 serving is 2",
        "12 muffins (1 serving each)",
        "1 serving size 2 cups",
        "2 loaves, 8 servings each",
        "24 cookies (2 cookies = 1 serving)",
        "24 cookies (2 cookies is 1 serving)",
        "24 cookies, 2 = 1 serving",
        "24 cookies, 1 serving per cookie",
        "24 cookies, 1 serving equals 2",
        "1 serving equals 2 cookies",
    ],
)
def test_any_other_wording_gives_no_servings(text: str) -> None:
    assert servings_in(text) is None
