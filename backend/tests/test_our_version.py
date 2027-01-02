"""An editor saves or removes a recipe's Our Version in the batched Edit. Its edited and added
lines carry the editor's own facts, Confirmed, in its own facts map; its steps wait for enrich
under the Our Version Status. The Original's facts change only when a line's pick fixes a wording.
"""

import json
from datetime import UTC, datetime
from pathlib import Path
from typing import TYPE_CHECKING, Any

import pytest
from conftest import EDITOR
from pydantic import ValidationError
from test_enrichment_review import (
    BEEF,
    CONFIRMED,
    FACTS,
    LLM,
    STEW,
    SWAP,
    awaiting,
    card,
    issue,
    parse,
    stored,
    uses,
)
from test_review_edits import (
    COMMENTS,
    PORK,
    REMARK,
    beef_line,
    edit,
    line_edit,
    numbers,
    other,
)

from recipes import api, our_version
from recipes.edits import EDITOR_KEPT
from recipes.models import (
    AddedLine,
    EnrichmentIssue,
    EnrichmentStatus,
    IngredientFacts,
    OurLines,
    OurVersion,
    Quantity,
    Recipe,
    RecipeFacts,
    StepFacts,
    SubstitutionsFact,
    effective,
)
from recipes.our_version import Refused, kitchen_number, line_text
from recipes.seed import CHICKEN_ID, GARLIC, load
from recipes.store import ENRICH_FIXED_ITEMS

if TYPE_CHECKING:
    from fastapi.testclient import TestClient
    from httpx2 import Response

    from recipes.images import ImageStore
    from recipes.store import Store

NEW_TOMATOES = {
    "kind": "new",
    "name": "Diced Tomatoes",
    "family": "tomato",
    "store_category_id": "aisles",
}


def save(
    client: TestClient, recipe: Recipe, our_version: dict[str, Any], version: int | None = None
) -> Response:
    operation = {"op": "set_our_version", "our_version": our_version}
    body = {"version": recipe.version if version is None else version, "operations": [operation]}
    return client.patch(f"/api/recipes/{recipe.id}", json=body, headers=EDITOR)


def remove(client: TestClient, recipe: Recipe) -> Response:
    body = {"version": recipe.version, "operations": [{"op": "remove_our_version"}]}
    return client.patch(f"/api/recipes/{recipe.id}", json=body, headers=EDITOR)


def line(**fields: Any) -> dict[str, Any]:
    """The stew's beef line in Our Version: less of it, the same food."""
    return {
        "quantity": {"low": 450, "high": 450},
        "unit": "g",
        "name": "stewing beef",
        "preparation": None,
        "fdc_id": 1001,
        "portion_id": None,
        **fields,
    }


def tomatoes(**fields: Any) -> dict[str, Any]:
    """An added line with a new wording, and so a Canonical Ingredient and an FDC food."""
    return line(
        **{
            "quantity": {"low": 2, "high": 2},
            "unit": "can",
            "name": "diced tomatoes",
            "preparation": "drained",
            "canonical": NEW_TOMATOES,
            "fdc_id": 1002,
            "portion_id": 503,
            "after": "i1",
            **fields,
        }
    )


def drained_tomatoes() -> RecipeFacts:
    """Another recipe's line with the added line's wording and preparation."""
    facts = beef_line("diced tomatoes")
    line = facts.ingredients["i1"]
    line.parse = parse("diced tomatoes").model_copy(update={"preparation": "drained"})
    return facts


def lines(
    edit: dict[str, Any] | None = None,
    remove: list[str] | None = None,
    add: list[dict[str, Any]] | None = None,
    substitutions: dict[str, list[dict[str, Any]]] | None = None,
) -> dict[str, Any]:
    drafted = {"edit": edit or {}, "remove": remove or [], "add": add or []}
    return drafted | ({"substitutions": substitutions} if substitutions is not None else {})


def ready(store: Store, facts: RecipeFacts = FACTS) -> Recipe:
    """The stew Ready, with nothing in Our Version."""
    return awaiting(store, facts=facts, issues=[], status="ready")


def editors(fact: dict[str, Any]) -> bool:
    return (
        fact["provenance"] == "editor"
        and fact["confirmed"]
        and fact["confirmed_by"] == "editor"
        and fact["confidence"] == 1
        and fact["confirm_batch"] is None
    )


# Saving


def test_saving_our_version_stores_the_editors_lines_and_steps(
    editor_client: TestClient, api_store: Store
) -> None:
    recipe = ready(api_store)

    response = save(
        editor_client,
        recipe,
        {
            "ingredients": lines(edit={"i1": line()}, remove=["i9"], add=[tomatoes()]),
            "steps": lines(edit={"s2": {"text": "Brown the beef in two batches."}}),
            "note": "Less beef, more tomato.",
        },
    )

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["version"] == recipe.version + 1
    ours = body["our_version"]
    assert ours["ingredients"]["edit"]["i1"] == {"text": "450 g stewing beef", "component": None}
    beef = ours["facts"]["ingredients"]["i1"]
    assert beef["parse"]["quantity"] == {"low": 450, "high": 450}
    assert all(editors(beef[kind]) for kind in ("parse", "match", "conversion"))
    assert beef["match"]["canonical_id"] == BEEF.id
    assert ours["ingredients"]["remove"] == ["i9"]
    assert ours["ingredients"]["add"] == [
        {"id": "i10", "after": "i1", "text": "2 can diced tomatoes, drained", "component": None}
    ]
    added = ours["facts"]["ingredients"]["i10"]
    assert all(editors(added[kind]) for kind in ("parse", "match", "conversion"))
    assert added["conversion"]["fdc_id"] == 1002
    assert ours["steps"]["edit"] == {
        "s2": {"text": "Brown the beef in two batches.", "component": None}
    }
    assert ours["note"] == "Less beef, more tomato."
    assert ours["edited_at"]
    assert body["our_version_status"] == "pending"
    assert body["status"] == "ready"
    assert stored(api_store, recipe.id).model_dump(mode="json") == body


def test_our_version_leaves_the_originals_facts_as_they_were(
    editor_client: TestClient, api_store: Store
) -> None:
    facts = FACTS.model_copy(deep=True)
    facts.ingredients["i9"] = IngredientFacts(parse=parse("parsley", **CONFIRMED))
    recipe = ready(api_store, facts)

    response = save(
        editor_client,
        recipe,
        {"ingredients": lines(edit={"i1": line(), "i9": line(name="parsley", fdc_id=None)})},
    )

    assert response.status_code == 200, response.text
    saved = stored(api_store, recipe.id)
    assert saved.facts.model_dump_json() == recipe.facts.model_dump_json()
    assert saved.original == recipe.original
    assert saved.our_version is not None
    parsley = saved.our_version.facts.ingredients["i9"].parse
    assert parsley is not None
    assert parsley.name == "parsley"


def test_a_stale_version_is_a_conflict_that_changes_nothing(
    editor_client: TestClient, api_store: Store
) -> None:
    recipe = ready(api_store)

    response = save(
        editor_client, recipe, {"ingredients": lines(edit={"i1": line()})}, recipe.version - 1
    )

    assert response.status_code == 409
    assert stored(api_store, recipe.id) == recipe


def test_a_pending_recipe_has_no_our_version_yet(
    editor_client: TestClient, api_store: Store
) -> None:
    recipe = api_store.add_recipe(STEW)

    response = save(editor_client, recipe, {"steps": lines(edit={"s1": {"text": "Brown it."}})})

    assert response.status_code == 409
    assert response.json()["detail"] == "A Pending recipe has no Our Version until it's enriched"
    assert stored(api_store, recipe.id) == recipe


# A line's wording


@pytest.mark.parametrize("choice", ["new", "existing"])
def test_a_canonical_ingredient_chosen_in_our_version_fixes_the_wording_for_the_collection(
    editor_client: TestClient, api_store: Store, choice: str
) -> None:
    recipe = awaiting(api_store, issues=[], status="ready", canonicals=(BEEF, PORK))
    sharing = other(api_store, 2, drained_tomatoes())
    canonical = NEW_TOMATOES if choice == "new" else {"kind": "existing", "id": PORK.id}

    response = save(
        editor_client, recipe, {"ingredients": lines(add=[tomatoes(canonical=canonical)])}
    )

    assert response.status_code == 200, response.text
    added = response.json()["our_version"]["facts"]["ingredients"]["i10"]
    canonical_id = added["match"]["canonical_id"]
    if choice == "existing":
        assert canonical_id == PORK.id
    wording = api_store.wording("diced tomatoes")
    assert wording is not None
    assert (wording.canonical_id, wording.confirmed) == (canonical_id, True)
    shared = stored(api_store, sharing.id).facts.ingredients["i1"]
    assert shared.match is not None
    assert (shared.match.canonical_id, shared.match.fdc_id) == (canonical_id, 1002)


def test_a_canonical_ingredient_chosen_in_our_version_also_matches_the_recipes_own_original(
    editor_client: TestClient, api_store: Store
) -> None:
    facts = FACTS.model_copy(deep=True)
    facts.ingredients["i9"] = drained_tomatoes().ingredients["i1"]
    recipe = ready(api_store, facts)

    response = save(editor_client, recipe, {"ingredients": lines(add=[tomatoes()])})

    assert response.status_code == 200, response.text
    added = response.json()["our_version"]["facts"]["ingredients"]["i10"]["match"]
    saved = stored(api_store, recipe.id).facts
    original = saved.ingredients["i9"].match
    assert original is not None
    assert (original.canonical_id, original.fdc_id) == (added["canonical_id"], 1002)
    assert saved.ingredients["i1"] == recipe.facts.ingredients["i1"]


BRAISING = {"kind": "new", "name": "Braising Beef", "family": "beef", "store_category_id": "meat"}


def with_ours(  # noqa: PLR0913 - each is a way the tests vary the stew
    store: Store,
    n: int,
    *,
    preparation: str | None = None,
    status: EnrichmentStatus = "ready",
    unit: str | None = None,
    original: RecipeFacts | None = None,
    issues: tuple[EnrichmentIssue, ...] = (),
) -> Recipe:
    """Another stew, Ready, whose Our Version adds a "stewing beef" line (i10) matched as the
    Original's beef line is, with the `original` facts and `issues`.
    """
    facts = beef_line().ingredients["i1"].model_copy(deep=True)
    assert facts.parse is not None
    facts.parse.preparation, facts.parse.unit = preparation, unit
    # An Our Version line's facts are the editor's, Confirmed.
    for fact in (facts.parse, facts.match, facts.conversion):
        assert fact is not None
        fact.confirmed, fact.confirmed_by = True, "editor"
    ours = OurVersion(
        ingredients=OurLines(add=[AddedLine(id="i10", after="i1", text="1 stewing beef")]),
        facts=RecipeFacts(ingredients={"i10": facts}),
        edited_at=datetime(2026, 11, 1, tzinfo=UTC),
    )
    return other(
        store,
        n,
        original or RecipeFacts(),
        issues,
        status="ready",
        our_version=ours,
        our_version_status=status,
        our_version_last_line=10,
    )


def our_line(store: Store, recipe_id: str) -> IngredientFacts:
    ours = stored(store, recipe_id).our_version
    assert ours is not None
    return ours.facts.ingredients["i10"]


def braised(client: TestClient, recipe: Recipe, how: str, **fields: Any) -> Response:
    """Fix "stewing beef" as Braising Beef, FDC food 1002, by a Review line edit or Our Version."""
    pick: dict[str, Any] = {"canonical": BRAISING, "fdc_id": 1002, "portion_id": 503, **fields}
    if how == "review":
        return edit(client, recipe, **line_edit(**pick))
    return save(client, recipe, {"ingredients": lines(edit={"i1": line(**pick)})})


@pytest.mark.parametrize("how", ["review", "our_version"])
def test_a_wording_fix_reaches_another_recipes_our_version_lines(
    editor_client: TestClient, api_store: Store, how: str
) -> None:
    recipe = awaiting(api_store, issues=[], status="ready")
    sharing = with_ours(api_store, 2)

    response = braised(editor_client, recipe, how)

    assert response.status_code == 200, response.text
    braising = next(c for c in api_store.canonical_ingredients() if c.name == "Braising Beef")
    matched = our_line(api_store, sharing.id).match
    assert matched is not None
    assert (matched.canonical_id, matched.fdc_id, matched.confirmed) == (braising.id, 1002, True)
    assert stored(api_store, sharing.id).our_version_status == "ready"


def test_a_wording_fix_in_a_review_edit_reaches_the_recipes_own_our_version_lines(
    editor_client: TestClient, api_store: Store
) -> None:
    recipe = with_ours(api_store, 2)

    response = braised(editor_client, recipe, "review")

    assert response.status_code == 200, response.text
    matched = our_line(api_store, recipe.id).match
    assert matched is not None
    assert matched.fdc_id == 1002


def test_the_our_version_line_the_editor_picked_on_keeps_their_pick(
    editor_client: TestClient, api_store: Store
) -> None:
    recipe = awaiting(api_store, issues=[], status="ready")

    response = braised(editor_client, recipe, "our_version", keep_weight=True)

    assert response.status_code == 200, response.text
    ours = stored(api_store, recipe.id).our_version
    assert ours is not None
    conversion = ours.facts.ingredients["i1"].conversion
    assert conversion is not None
    assert conversion.refused == EDITOR_KEPT


@pytest.mark.parametrize(
    ("before", "after"), [("ready", "awaiting_review"), ("pending", "pending")]
)
def test_an_our_version_line_prepared_another_way_is_asked_for_its_food(
    editor_client: TestClient,
    api_store: Store,
    before: EnrichmentStatus,
    after: EnrichmentStatus,
) -> None:
    recipe = awaiting(api_store, issues=[], status="ready")
    sharing = with_ours(api_store, 2, preparation="cubed", status=before)
    needs = card(api_store, sharing.id)["needs_review"]

    response = braised(editor_client, recipe, "our_version")

    assert response.status_code == 200, response.text
    braising = next(c for c in api_store.canonical_ingredients() if c.name == "Braising Beef")
    changed = stored(api_store, sharing.id)
    matched = our_line(api_store, sharing.id).match
    assert matched is not None
    assert (matched.canonical_id, matched.fdc_id, matched.confirmed) == (braising.id, 1001, False)
    [issue] = changed.issues
    assert (issue.fact_id, issue.status) == ("our_version.i10.match", "open")
    assert (changed.status, changed.our_version_status) == ("ready", after)
    # The ask is an Our Version Review Item, beside the Original's.
    assert card(api_store, sharing.id)["needs_review"] == {
        "open_issues": needs["open_issues"] + 1,
        "unconfirmed": needs["unconfirmed"] + 1,
        "flagged": needs["flagged"] + 1,
    }


def test_a_review_pick_on_an_original_line_reaches_the_our_version_line_with_its_id(
    editor_client: TestClient, api_store: Store
) -> None:
    recipe = ready(api_store)
    edited = save(editor_client, recipe, {"ingredients": lines(edit={"i1": line()})})
    assert edited.status_code == 200

    response = braised(editor_client, stored(api_store, recipe.id), "review")

    assert response.status_code == 200, response.text
    ours = stored(api_store, recipe.id).our_version
    assert ours is not None
    matched = ours.facts.ingredients["i1"].match
    assert matched is not None
    assert matched.fdc_id == 1002


def test_an_our_version_line_no_portion_fits_is_asked_for_one_on_its_own_path(
    editor_client: TestClient, api_store: Store
) -> None:
    recipe = awaiting(api_store, issues=[], status="ready")
    sharing = with_ours(api_store, 2, unit="can")

    response = braised(editor_client, recipe, "our_version")

    assert response.status_code == 200, response.text
    changed = stored(api_store, sharing.id)
    assert [(i.fact_id, i.status) for i in changed.issues] == [
        ("our_version.i10.conversion", "open")
    ]
    assert changed.our_version_status == "awaiting_review"


def test_an_ask_on_an_original_line_leaves_our_version_ready(
    editor_client: TestClient, api_store: Store
) -> None:
    recipe = awaiting(api_store, issues=[], status="ready")
    cubed = beef_line()
    cubed_line = cubed.ingredients["i1"]
    assert cubed_line.parse is not None
    cubed_line.parse.preparation = "cubed"
    sharing = with_ours(api_store, 2, original=cubed)

    response = braised(editor_client, recipe, "our_version")

    assert response.status_code == 200, response.text
    changed = stored(api_store, sharing.id)
    assert [(i.fact_id, i.status) for i in changed.issues] == [("i1.match", "open")]
    assert changed.our_version_status == "ready"


def test_an_open_original_issue_doesnt_keep_our_version_from_ready(
    editor_client: TestClient, api_store: Store
) -> None:
    asked = issue(1, "our_version.i10.match", status="open")
    recipe = with_ours(
        api_store, 2, status="awaiting_review", issues=(issue(2, status="open"), asked)
    )

    response = save(editor_client, recipe, {"ingredients": lines(remove=["i9"])})

    assert response.status_code == 200, response.text
    assert response.json()["our_version_status"] == "ready"


def test_an_edited_our_version_line_leaves_the_originals_substitutions_behind(
    editor_client: TestClient, api_store: Store
) -> None:
    swaps = SubstitutionsFact.model_validate({**LLM, "estimated": True, "items": [SWAP]})
    beef = FACTS.ingredients["i1"].model_copy(update={"substitutions": swaps})
    facts = FACTS.model_copy(update={"ingredients": {**FACTS.ingredients, "i1": beef}})
    recipe = ready(api_store, facts)

    response = save(editor_client, recipe, {"ingredients": lines(edit={"i1": line()})})

    assert response.status_code == 200, response.text
    assert response.json()["our_version"]["facts"]["ingredients"]["i1"]["substitutions"] is None


def test_saving_our_version_settles_the_issues_of_the_lines_it_changes_or_drops(
    editor_client: TestClient, api_store: Store
) -> None:
    recipe = awaiting(api_store, issues=[], status="ready")
    sharing = with_ours(api_store, 2, preparation="cubed")
    braised(editor_client, recipe, "our_version")

    response = save(editor_client, stored(api_store, sharing.id), {"note": "No beef"})

    assert response.status_code == 200, response.text
    [issue] = stored(api_store, sharing.id).issues
    assert (issue.fact_id, issue.status) == ("our_version.i10.match", "resolved")


def test_saving_our_version_keeps_the_issues_of_the_lines_and_steps_it_keeps(
    editor_client: TestClient, api_store: Store
) -> None:
    recipe = ready(api_store)
    steps = {"s2": {"text": "Brown the beef."}, "s3": {"text": "Simmer."}}
    draft = {"ingredients": lines(edit={"i1": line()}), "steps": lines(edit=steps)}
    assert save(editor_client, recipe, draft).status_code == 200
    paths = ["i1.match", "i1.substitutions", "i5.substitutions", "s2.segments", "s3.segments"]
    asked = [issue(n, f"our_version.{path}", status="open") for n, path in enumerate(paths)]
    api_store.update_recipe(stored(api_store, recipe.id).model_copy(update={"issues": asked}))
    kept = {**draft, "steps": lines(edit={"s2": steps["s2"]}), "note": "More pepper"}

    response = save(editor_client, stored(api_store, recipe.id), kept)

    assert response.status_code == 200, response.text
    found = {i.fact_id: i.status for i in stored(api_store, recipe.id).issues}
    assert found == {
        "our_version.i1.match": "open",
        "our_version.i1.substitutions": "open",
        "our_version.i5.substitutions": "open",
        "our_version.s2.segments": "open",
        "our_version.s3.segments": "resolved",
    }


def test_an_our_version_whose_last_issue_a_save_settles_is_ready(
    editor_client: TestClient, api_store: Store
) -> None:
    recipe = awaiting(api_store, issues=[], status="ready")
    sharing = with_ours(api_store, 2, preparation="cubed")
    braised(editor_client, recipe, "our_version")
    asked = stored(api_store, sharing.id)
    assert asked.our_version_status == "awaiting_review"
    matched = our_line(api_store, sharing.id).match
    assert matched is not None
    beef = line(preparation="cubed", fdc_id=matched.fdc_id, portion_id=matched.portion_id)

    response = save(
        editor_client, asked, {"ingredients": lines(add=[{**beef, "id": "i10", "after": "i1"}])}
    )

    assert response.status_code == 200, response.text
    [issue] = stored(api_store, sharing.id).issues
    assert issue.status == "resolved"
    assert response.json()["our_version_status"] == "ready"


def test_an_our_version_whose_last_issue_a_wording_fix_settles_is_ready(
    editor_client: TestClient, api_store: Store
) -> None:
    recipe = awaiting(api_store, issues=[], status="ready")
    sharing = with_ours(api_store, 2, preparation="cubed")
    braised(editor_client, recipe, "our_version")
    assert stored(api_store, sharing.id).our_version_status == "awaiting_review"
    braising = next(c for c in api_store.canonical_ingredients() if c.name == "Braising Beef")
    cubed = other(api_store, 3, beef_line())

    # The food picked for "stewing beef, cubed" on a third recipe reaches the asked line.
    response = braised(
        editor_client,
        cubed,
        "review",
        canonical={"kind": "existing", "id": braising.id},
        preparation="cubed",
    )

    assert response.status_code == 200, response.text
    changed = stored(api_store, sharing.id)
    [asked] = changed.issues
    assert (asked.fact_id, asked.status) == ("our_version.i10.match", "resolved")
    assert changed.our_version_status == "ready"


# A Review edit of an Our Version line


def test_a_review_edit_of_an_our_version_line_settles_its_ask_and_makes_it_ready(
    editor_client: TestClient, api_store: Store
) -> None:
    recipe = awaiting(api_store, issues=[], status="ready")
    sharing = with_ours(api_store, 2, unit="can", original=beef_line("carrots"))
    braised(editor_client, recipe, "our_version")
    asked = stored(api_store, sharing.id)
    assert [i.fact_id for i in asked.issues] == ["our_version.i10.conversion"]
    assert asked.our_version_status == "awaiting_review"

    # The editor picks a portion for it, by counting the beef in eggs' "each".
    response = edit(
        editor_client,
        asked,
        **line_edit(
            "our_version.i10",
            quantity={"low": 2, "high": 2},
            unit="each",
            fdc_id=1002,
            portion_id=503,
        ),
    )

    assert response.status_code == 200, response.text
    changed = stored(api_store, sharing.id)
    assert [i.status for i in changed.issues if i.id == asked.issues[0].id] == ["resolved"]
    assert [i for i in changed.issues if i.status == "open"] == []
    assert changed.our_version_status == "ready"
    assert response.json()["recipe"]["our_version_status"] == "ready"
    picked = our_line(api_store, sharing.id)
    assert picked.parse is not None
    assert picked.match is not None
    assert (picked.parse.unit, picked.match.fdc_id, picked.match.portion_id) == ("each", 1002, 503)
    assert editors(picked.match.model_dump())
    ours = changed.our_version
    assert ours is not None
    assert ours.ingredients.add[0].text == "2 each stewing beef"
    # The Original's facts are its own: the edit writes only Our Version's.
    assert changed.facts == asked.facts


def test_a_review_edit_renaming_an_our_version_line_flags_the_steps_that_mention_it(
    editor_client: TestClient, api_store: Store
) -> None:
    browning = StepFacts(uses=uses(uses=[{"ref": "i1", "portion": 1}]))
    recipe = ready(api_store, FACTS.model_copy(update={"steps": {"s1": browning}}))
    saved = save(editor_client, recipe, {"ingredients": lines(edit={"i1": line()})})
    assert saved.status_code == 200, saved.text
    before = stored(api_store, recipe.id)

    response = edit(
        editor_client,
        before,
        **line_edit("our_version.i1", name="chuck roast", canonical=BRAISING),
    )

    assert response.status_code == 200, response.text
    changed = stored(api_store, recipe.id)
    [flagged] = changed.issues
    assert (flagged.fact_id, flagged.status, flagged.settles_on_confirm) == (
        "our_version.s1.uses",
        "open",
        True,
    )
    assert flagged.reason == "Mentions stewing beef, which Our Version changed"
    assert changed.our_version_status == "awaiting_review"
    ours = changed.our_version
    assert ours is not None
    renamed = ours.facts.ingredients["i1"].parse
    assert renamed is not None
    assert renamed.name == "chuck roast"
    assert ours.ingredients.edit["i1"].text == "900 g chuck roast"
    assert changed.facts == before.facts


@pytest.mark.parametrize(
    "body",
    [
        line_edit("our_version.i9"),
        line_edit("our_version.i2"),
        {"kind": "step", "step_id": "our_version.s1", "portions": [1], "durations": []},
    ],
    ids=["a line Our Version removed", "a line Our Version leaves", "an Our Version step"],
)
def test_a_review_edit_of_no_our_version_line_is_refused(
    editor_client: TestClient, api_store: Store, body: dict[str, Any]
) -> None:
    recipe = ready(api_store)
    draft = {"ingredients": lines(edit={"i1": line()}, remove=["i9"])}
    assert save(editor_client, recipe, draft).status_code == 200
    before = stored(api_store, recipe.id)

    response = edit(editor_client, before, **body)

    assert response.status_code == 422, response.text
    assert stored(api_store, recipe.id) == before


def test_a_save_reads_the_collection_once(
    editor_client: TestClient, api_store: Store, monkeypatch: pytest.MonkeyPatch
) -> None:
    recipe = ready(api_store)
    reads: list[None] = []
    read = api_store.recipes
    monkeypatch.setattr(api_store, "recipes", lambda: reads.append(None) or read())
    onions = tomatoes(name="onions", canonical=NEW_TOMATOES | {"name": "Onion"}, after="i10")

    response = save(editor_client, recipe, {"ingredients": lines(add=[tomatoes(), onions])})

    assert response.status_code == 200, response.text
    assert len(reads) == 1


def test_a_draft_too_big_to_store_is_refused_before_its_lines_are_read(
    editor_client: TestClient, api_store: Store, monkeypatch: pytest.MonkeyPatch
) -> None:
    recipe = ready(api_store)
    monkeypatch.setattr(our_version, "MAX_RECIPE_BYTES", 100)
    monkeypatch.setattr(api_store, "recipes", pytest.fail)

    response = save(editor_client, recipe, {"ingredients": lines(add=[tomatoes()])})

    assert response.status_code == 422
    assert response.json()["detail"] == "An edited recipe is at most 100 bytes as JSON"


def test_resaving_an_unchanged_line_keeps_its_facts_and_reaches_no_other_recipe(
    editor_client: TestClient, api_store: Store
) -> None:
    recipe = ready(api_store)
    first = save(editor_client, recipe, {"ingredients": lines(add=[tomatoes()])}).json()
    added = first["our_version"]["facts"]["ingredients"]["i10"]
    sharing = other(api_store, 2, drained_tomatoes())
    again = tomatoes(id="i10", canonical={"kind": "existing", "id": added["match"]["canonical_id"]})

    response = save(
        editor_client,
        stored(api_store, recipe.id),
        {"ingredients": lines(add=[again]), "note": "Again"},
    )

    assert response.status_code == 200, response.text
    ours = response.json()["our_version"]
    assert ours["facts"]["ingredients"]["i10"] == added
    assert ours["ingredients"] == first["our_version"]["ingredients"]
    assert stored(api_store, sharing.id) == sharing


def remarked(store: Store) -> Recipe:
    """The stew, Ready, with REMARK as its beef line's comment and a step using that line."""
    facts = FACTS.model_copy(deep=True)
    facts.ingredients["i1"].parse = parse("stewing beef", comment=REMARK)
    facts.steps["s1"] = StepFacts(uses=uses(uses=[{"ref": "i1", "portion": 1}]))
    return ready(store, facts)


def remarked_ours(client: TestClient, store: Store) -> Recipe:
    """That stew with Our Version editing the beef line (i1) and adding tomatoes (i10), each with
    REMARK as its comment.
    """
    draft = lines(edit={"i1": line()}, add=[tomatoes(comment=REMARK)])
    return saved_ok(client, store, remarked(store).id, {"ingredients": draft})


def resaved(
    client: TestClient, store: Store, recipe: Recipe, line_id: str, **fields: Any
) -> Recipe:
    """Our Version of `remarked_ours` saved again, with the fields changed on one of its lines."""
    changed = {line_id: fields}
    draft = lines(
        edit={"i1": line(**changed.get("i1", {}))},
        add=[tomatoes(id="i10", canonical=None, **changed.get("i10", {}))],
    )
    return saved_ok(client, store, recipe.id, {"ingredients": draft})


def ours_line(recipe: Recipe, line_id: str) -> tuple[str, dict[str, Any]]:
    """The text and facts of a line Our Version edits or adds."""
    ours = recipe.our_version
    assert ours is not None
    texts = {i: edited.text for i, edited in ours.ingredients.edit.items()}
    texts |= {added.id: added.text for added in ours.ingredients.add}
    return texts[line_id], ours.facts.ingredients[line_id].model_dump(mode="json")


def remark(comment: str | None) -> str:
    """The comment as a line's text ends with it."""
    return f", {comment}" if comment else ""


@pytest.mark.parametrize(("sent", "comment"), COMMENTS)
def test_editing_an_original_line_in_our_version_keeps_clears_or_replaces_its_comment(
    editor_client: TestClient, api_store: Store, sent: dict[str, Any], comment: str | None
) -> None:
    recipe = remarked(api_store)

    draft = {"ingredients": lines(edit={"i1": line(**sent)})}
    saved = saved_ok(editor_client, api_store, recipe.id, draft)

    text, facts = ours_line(saved, "i1")
    assert facts["parse"]["comment"] == comment
    assert editors(facts["parse"])
    assert text == f"450 g stewing beef{remark(comment)}"
    assert (facts["match"]["canonical_id"], facts["match"]["fdc_id"]) == (BEEF.id, 1001)
    assert saved.issues == []
    assert saved.facts == recipe.facts


@pytest.mark.parametrize(
    ("line_id", "written"),
    [("i1", "450 g stewing beef"), ("i10", "2 can diced tomatoes, drained")],
    ids=["edited", "added"],
)
@pytest.mark.parametrize("how", ["save", "review"])
@pytest.mark.parametrize(("sent", "comment"), COMMENTS)
def test_a_comment_only_edit_of_an_our_version_line_is_saved(  # noqa: PLR0913 - its cases
    editor_client: TestClient,
    api_store: Store,
    *,
    line_id: str,
    written: str,
    how: str,
    sent: dict[str, Any],
    comment: str | None,
) -> None:
    before = remarked_ours(editor_client, api_store)
    text, facts = ours_line(before, line_id)
    assert (text, facts["parse"]["comment"]) == (f"{written}, {REMARK}", REMARK)

    if how == "save":
        after = resaved(editor_client, api_store, before, line_id, **sent)
    else:
        same = line() if line_id == "i1" else tomatoes(canonical=None)
        body = line_edit(f"our_version.{line_id}", **same, **sent)
        response = edit(editor_client, before, **body)
        assert response.status_code == 200, response.text
        after = stored(api_store, before.id)

    text, changed = ours_line(after, line_id)
    assert changed["parse"]["comment"] == comment
    assert editors(changed["parse"])
    assert text == f"{written}{remark(comment)}"
    assert (changed["match"], changed["conversion"]) == (facts["match"], facts["conversion"])
    assert after.issues == []
    other_id = "i10" if line_id == "i1" else "i1"
    assert ours_line(after, other_id) == ours_line(before, other_id)
    if how == "save" and not sent:
        assert changed == facts


@pytest.mark.parametrize(
    ("line_id", "text"),
    [
        ("i1", "3 g stewing beef, or to taste"),
        ("i10", "3 can diced tomatoes, drained, or to taste"),
    ],
    ids=["edited", "added"],
)
def test_changing_another_field_of_an_our_version_line_keeps_an_omitted_comment(
    editor_client: TestClient, api_store: Store, line_id: str, text: str
) -> None:
    before = remarked_ours(editor_client, api_store)

    quantity = {"low": 3, "high": 3}
    after = resaved(editor_client, api_store, before, line_id, quantity=quantity)

    shown, facts = ours_line(after, line_id)
    assert (shown, facts["parse"]["comment"]) == (text, REMARK)


@pytest.mark.parametrize(
    ("sent", "comment"),
    [({}, None), ({"comment": " "}, None), ({"comment": " for topping "}, "for topping")],
    ids=["omitted", "blank", "given"],
)
def test_a_line_our_version_adds_takes_its_comment(
    editor_client: TestClient, api_store: Store, sent: dict[str, Any], comment: str | None
) -> None:
    recipe = ready(api_store)

    draft = {"ingredients": lines(add=[tomatoes(**sent)])}
    text, facts = ours_line(saved_ok(editor_client, api_store, recipe.id, draft), "i10")

    assert facts["parse"]["comment"] == comment
    assert editors(facts["parse"])
    assert text == f"2 can diced tomatoes, drained{remark(comment)}"


def refused(part: str, item_id: str, msg: str) -> list[dict[str, str]]:
    return [{"msg": msg, "part": part, "id": item_id}]


@pytest.mark.parametrize(
    ("our_version", "detail"),
    [
        (
            {"ingredients": lines(edit={"i99": line()})},
            refused("ingredients", "i99", "The recipe has no line i99"),
        ),
        (
            {"ingredients": lines(remove=["i99"])},
            refused("ingredients", "i99", "The recipe has no line i99"),
        ),
        (
            {"steps": lines(edit={"s99": {"text": "Stir."}})},
            refused("steps", "s99", "The recipe has no step s99"),
        ),
        (
            {"ingredients": lines(edit={"i1": line()}, remove=["i1"])},
            refused("ingredients", "i1", "Line i1 is both edited and removed"),
        ),
        (
            {"ingredients": lines(remove=["i9", "i9"])},
            refused("ingredients", "i9", "Lines are removed once each"),
        ),
        (
            {"ingredients": lines(remove=["i1"], add=[tomatoes(id="new-1")])},
            refused("ingredients", "new-1", "Line new-1 follows i1, which isn't in Our Version"),
        ),
        (
            {"steps": lines(add=[{"text": "Rest.", "after": "s9"}])},
            refused("steps", "s5", "Step s5 follows s9, which isn't in Our Version"),
        ),
        (
            {"ingredients": lines(add=[tomatoes(id="x"), tomatoes(id="x", after="x")])},
            refused("ingredients", "x", "Line x is added twice"),
        ),
        (
            {"ingredients": lines(add=[tomatoes(id="i2")])},
            refused("ingredients", "i2", "Line i2 is the Original's, so it can't be added"),
        ),
        (
            {"ingredients": lines(edit={"i1": line(name="beef chuck")})},
            refused(
                "ingredients", "i1", "Changing the wording needs a Canonical Ingredient choice"
            ),
        ),
        (
            {"ingredients": lines(add=[tomatoes(id="new-1", canonical=None)])},
            refused("ingredients", "new-1", "Line new-1 needs a Canonical Ingredient choice"),
        ),
        (
            {"ingredients": lines(add=[tomatoes(id="new-1", fdc_id=None)])},
            refused(
                "ingredients", "new-1", "Line new-1 needs an FDC food: the closest if none fits"
            ),
        ),
    ],
    ids=[
        "edit unknown line",
        "remove unknown line",
        "edit unknown step",
        "edit and remove",
        "remove twice",
        "after removed",
        "after unknown",
        "duplicate id",
        "original id",
        "renamed without canonical",
        "added without canonical",
        "added without food",
    ],
)
def test_an_our_version_it_cant_take_is_refused_naming_the_drafts_line(
    editor_client: TestClient, api_store: Store, our_version: dict[str, Any], detail: Any
) -> None:
    recipe = ready(api_store)

    response = save(editor_client, recipe, our_version)

    assert response.status_code == 422
    assert response.json()["detail"] == detail
    assert Refused.model_validate(response.json()).model_dump()["detail"] == detail
    assert stored(api_store, recipe.id) == recipe


def test_an_our_version_that_writes_more_than_one_transaction_holds_is_refused(
    editor_client: TestClient, api_store: Store, monkeypatch: pytest.MonkeyPatch
) -> None:
    recipe = ready(api_store)
    # Each new Canonical Ingredient is created and fixes its wording: four items for two lines.
    monkeypatch.setattr(api, "MAX_LEARNED", 3)
    onions = tomatoes(name="onions", canonical=NEW_TOMATOES | {"name": "Onion"}, after="i10")

    response = save(editor_client, recipe, {"ingredients": lines(add=[tomatoes(), onions])})

    assert response.status_code == 422
    assert response.json()["detail"] == "Save fewer changed lines at once"
    assert stored(api_store, recipe.id) == recipe
    assert api_store.wording("diced tomatoes") is None


@pytest.mark.parametrize(("limit", "status"), [(4, 200), (3, 422)])
def test_one_write_holds_every_canonical_ingredient_and_wording_a_save_writes(
    editor_client: TestClient,
    api_store: Store,
    monkeypatch: pytest.MonkeyPatch,
    limit: int,
    status: int,
) -> None:
    recipe = ready(api_store)
    # Four items besides the recipe's own: a new Canonical Ingredient and the wording it fixes,
    # and the unconfirmed stewing beef Canonical Ingredient and wording the beef line confirms.
    beef = line(canonical={"kind": "existing", "id": BEEF.id})
    draft = {"ingredients": lines(edit={"i1": beef}, add=[tomatoes()])}
    monkeypatch.setattr(api, "MAX_LEARNED", limit)
    writes: list[int] = []
    transact = api_store.client.transact_write_items

    def counted(**request: Any) -> Any:
        writes.append(len(request["TransactItems"]))
        return transact(**request)

    monkeypatch.setattr(api_store.client, "transact_write_items", counted)

    response = save(editor_client, recipe, draft)

    assert response.status_code == status, response.text
    if status == 200:
        assert writes[0] == limit + len(ENRICH_FIXED_ITEMS)


def test_an_edit_too_big_to_store_is_refused(
    editor_client: TestClient, api_store: Store, monkeypatch: pytest.MonkeyPatch
) -> None:
    recipe = ready(api_store)
    monkeypatch.setattr(api, "MAX_RECIPE_BYTES", len(recipe.model_dump_json().encode()))

    response = save(editor_client, recipe, {"note": "A little more"})

    assert response.status_code == 422
    assert response.json()["detail"].startswith("An edited recipe is at most")
    assert stored(api_store, recipe.id) == recipe


def test_an_edit_saves_our_version_or_removes_it_not_both(
    editor_client: TestClient, api_store: Store
) -> None:
    recipe = ready(api_store)
    operations: list[dict[str, Any]] = [
        {"op": "set_our_version", "our_version": {}},
        {"op": "remove_our_version"},
    ]

    response = editor_client.patch(
        f"/api/recipes/{recipe.id}",
        json={"version": recipe.version, "operations": operations},
        headers=EDITOR,
    )

    assert response.status_code == 422
    assert "not both" in response.json()["detail"][0]["msg"]
    assert stored(api_store, recipe.id) == recipe


# Household substitutions

# The substitute the recipe itself states for the beef, as enrichment recorded it.
STATED = {**SWAP, "wording": "pork shoulder", "canonical_id": PORK.id}


def pork(**fields: Any) -> dict[str, Any]:
    """A household substitute for the stew's beef: pork shoulder, by its Canonical Ingredient."""
    return {
        "canonical": {"kind": "existing", "id": PORK.id},
        "wording": None,
        "ratio": 1,
        "note": "braise it a little longer",
        "fdc_id": 1002,
        "portion_id": 503,
        **fields,
    }


def stated(store: Store) -> Recipe:
    """The stew Ready, its beef line with the substitute the recipe states, and nothing in Our
    Version.
    """
    quoted = SubstitutionsFact.model_validate({**LLM, "estimated": True, "items": [STATED]})
    beef = FACTS.ingredients["i1"].model_copy(update={"substitutions": quoted})
    facts = FACTS.model_copy(update={"ingredients": {**FACTS.ingredients, "i1": beef}})
    return awaiting(store, facts=facts, issues=[], status="ready", canonicals=(BEEF, PORK))


def held(store: Store, recipe_id: str) -> dict[str, Any]:
    """Our Version's facts map for its lines, as JSON."""
    ours = stored(store, recipe_id).our_version
    assert ours is not None
    return ours.facts.model_dump(mode="json")["ingredients"]


def saved_ok(client: TestClient, store: Store, recipe_id: str, draft: dict[str, Any]) -> Recipe:
    response = save(client, stored(store, recipe_id), draft)
    assert response.status_code == 200, response.text
    return stored(store, recipe_id)


def test_household_substitutions_on_an_unchanged_line_replace_the_originals_there(
    editor_client: TestClient, api_store: Store
) -> None:
    recipe = stated(api_store)
    subs = {
        "i1": [pork(), pork(wording="pork butt", ratio=1.5, note="", fdc_id=1001, portion_id=None)]
    }

    saved = saved_ok(
        editor_client, api_store, recipe.id, {"ingredients": lines(substitutions=subs)}
    )

    entry = held(api_store, recipe.id)["i1"]
    assert (entry["parse"], entry["match"], entry["conversion"]) == (None, None, None)
    household = entry["substitutions"]
    assert editors(household)
    assert household["estimated"] is False
    first, second = household["items"]
    assert (first["wording"], first["canonical_id"], first["ratio"]) == (
        "pork shoulder",
        PORK.id,
        1,
    )
    assert first["note"] == "braise it a little longer"
    assert (first["fdc_id"], first["portion_id"]) == (1002, 503)
    assert first["fdc"] == {k: v for k, v in numbers(1002, 503).items() if k != "fdc_id"}
    assert (second["wording"], second["ratio"], second["fdc_id"]) == ("pork butt", 1.5, 1001)
    assert saved.facts == recipe.facts
    assert saved.our_version is not None
    assert saved.our_version.ingredients == OurLines()
    shown = effective(saved)
    beef = next(ln for ln in shown.ingredients if ln.id == "i1")
    assert (beef.change, beef.text) == (None, "900 g stewing beef, cubed")
    facts = shown.facts.ingredients["i1"]
    original = recipe.facts.ingredients["i1"]
    assert (facts.parse, facts.match, facts.conversion) == (
        original.parse,
        original.match,
        original.conversion,
    )
    assert facts.substitutions == saved.our_version.facts.ingredients["i1"].substitutions


def test_removing_every_household_substitute_shows_none_not_the_originals(
    editor_client: TestClient, api_store: Store
) -> None:
    recipe = stated(api_store)

    saved = saved_ok(
        editor_client, api_store, recipe.id, {"ingredients": lines(substitutions={"i1": []})}
    )

    household = held(api_store, recipe.id)["i1"]["substitutions"]
    assert (household["items"], editors(household)) == ([], True)
    shown = effective(saved).facts.ingredients["i1"].substitutions
    assert shown is not None
    assert shown.items == []
    assert saved.facts == recipe.facts


def test_household_substitutions_change_and_go_with_each_save(
    editor_client: TestClient, api_store: Store
) -> None:
    recipe = stated(api_store)
    saved_ok(
        editor_client, api_store, recipe.id, {"ingredients": lines(substitutions={"i1": [pork()]})}
    )
    first = held(api_store, recipe.id)["i1"]["substitutions"]

    changed = {"i1": [pork(note="sear it first")]}
    saved_ok(editor_client, api_store, recipe.id, {"ingredients": lines(substitutions=changed)})

    household = held(api_store, recipe.id)["i1"]["substitutions"]
    assert household["items"][0]["note"] == "sear it first"
    assert editors(household)
    assert household["confirmed_at"] != first["confirmed_at"]

    saved = saved_ok(editor_client, api_store, recipe.id, {"ingredients": lines()})

    assert held(api_store, recipe.id) == {}
    assert effective(saved).facts.ingredients["i1"] == recipe.facts.ingredients["i1"]


def test_household_substitutions_leave_the_our_version_status_as_it_was(
    editor_client: TestClient, api_store: Store
) -> None:
    recipe = stated(api_store)
    steps = lines(edit={"s2": {"text": "Brown the beef."}})
    pending = saved_ok(editor_client, api_store, recipe.id, {"steps": steps})
    assert pending.our_version_status == "pending"

    saved = saved_ok(
        editor_client,
        api_store,
        recipe.id,
        {"ingredients": lines(substitutions={"i1": [pork()]}), "steps": steps},
    )

    assert saved.our_version_status == "pending"
    assert card(api_store, recipe.id)["our_version_status"] == "pending"


def test_a_save_keeps_a_lines_unchanged_substitutions_as_stored_and_their_issues_open(
    editor_client: TestClient, api_store: Store
) -> None:
    recipe = stated(api_store)
    subs = {"i1": [pork()], "i9": [pork(note="for a meatier finish")]}
    saved_ok(editor_client, api_store, recipe.id, {"ingredients": lines(substitutions=subs)})
    before = held(api_store, recipe.id)
    asked = [
        issue(n, f"our_version.{line_id}.substitutions", status="open")
        for n, line_id in enumerate(["i1", "i9"])
    ]
    api_store.update_recipe(stored(api_store, recipe.id).model_copy(update={"issues": asked}))
    parsley = line(name="parsley", quantity=None, unit=None, fdc_id=None)

    draft = {"ingredients": lines(edit={"i9": parsley}, substitutions={**subs, "i9": [pork()]})}
    saved_ok(editor_client, api_store, recipe.id, draft)

    after = held(api_store, recipe.id)
    assert after["i1"] == before["i1"]
    assert after["i9"]["parse"]["name"] == "parsley"
    assert after["i9"]["substitutions"]["items"][0]["note"] == "braise it a little longer"
    found = {i.fact_id: i.status for i in stored(api_store, recipe.id).issues}
    assert found == {
        "our_version.i1.substitutions": "open",
        "our_version.i9.substitutions": "resolved",
    }


def test_changing_only_an_unchanged_lines_substitutions_settles_their_issue(
    editor_client: TestClient, api_store: Store
) -> None:
    recipe = stated(api_store)
    saved_ok(
        editor_client, api_store, recipe.id, {"ingredients": lines(substitutions={"i1": [pork()]})}
    )
    asked = [issue(0, "our_version.i1.substitutions", status="open")]
    api_store.update_recipe(stored(api_store, recipe.id).model_copy(update={"issues": asked}))

    changed = {"i1": [pork(note="sear it first")]}
    saved_ok(editor_client, api_store, recipe.id, {"ingredients": lines(substitutions=changed)})

    assert [i.status for i in stored(api_store, recipe.id).issues] == ["resolved"]


def test_undoing_a_lines_edit_drops_its_facts_and_settles_its_issues_but_keeps_its_substitutions(
    editor_client: TestClient, api_store: Store
) -> None:
    recipe = stated(api_store)
    subs = {"i1": [pork()]}
    draft = {"ingredients": lines(edit={"i1": line()}, substitutions=subs)}
    saved_ok(editor_client, api_store, recipe.id, draft)
    before = held(api_store, recipe.id)["i1"]
    asked = [issue(1, "our_version.i1.match", status="open")]
    api_store.update_recipe(stored(api_store, recipe.id).model_copy(update={"issues": asked}))

    saved = saved_ok(
        editor_client, api_store, recipe.id, {"ingredients": lines(substitutions=subs)}
    )

    entry = held(api_store, recipe.id)["i1"]
    assert (entry["parse"], entry["match"], entry["conversion"]) == (None, None, None)
    assert entry["substitutions"] == before["substitutions"]
    assert saved.our_version is not None
    assert saved.our_version.ingredients.edit == {}
    [settled] = saved.issues
    assert (settled.fact_id, settled.status) == ("our_version.i1.match", "resolved")


def test_editing_a_line_that_holds_only_substitutions_keeps_them(
    editor_client: TestClient, api_store: Store
) -> None:
    recipe = stated(api_store)
    subs = {"i1": [pork()]}
    saved_ok(editor_client, api_store, recipe.id, {"ingredients": lines(substitutions=subs)})
    before = held(api_store, recipe.id)["i1"]["substitutions"]

    draft = {"ingredients": lines(edit={"i1": line()}, substitutions=subs)}
    saved = saved_ok(editor_client, api_store, recipe.id, draft)

    entry = held(api_store, recipe.id)["i1"]
    assert entry["substitutions"] == before
    assert all(editors(entry[kind]) for kind in ("parse", "match", "conversion"))
    assert entry["match"]["canonical_id"] == BEEF.id
    assert saved.our_version is not None
    assert saved.our_version.ingredients.edit["i1"].text == "450 g stewing beef"


def test_household_substitutions_on_edited_and_added_lines(
    editor_client: TestClient, api_store: Store
) -> None:
    recipe = stated(api_store)
    subs = {"i1": [pork()], "new-1": [pork(note="instead of tomatoes")]}
    draft = {
        "ingredients": lines(edit={"i1": line()}, add=[tomatoes(id="new-1")], substitutions=subs)
    }

    saved = saved_ok(editor_client, api_store, recipe.id, draft)

    found = held(api_store, recipe.id)
    assert found["i1"]["substitutions"]["items"][0]["wording"] == "pork shoulder"
    assert found["i10"]["substitutions"]["items"][0]["note"] == "instead of tomatoes"
    assert editors(found["i10"]["substitutions"])
    assert saved.our_version is not None
    ours = saved.our_version.facts.ingredients
    assert effective(saved).facts.ingredients["i10"].substitutions == ours["i10"].substitutions

    again = {
        "ingredients": lines(
            edit={"i1": line()},
            add=[
                tomatoes(
                    id="i10",
                    canonical={"kind": "existing", "id": found["i10"]["match"]["canonical_id"]},
                )
            ],
            substitutions={"i10": []},
        )
    }
    saved_ok(editor_client, api_store, recipe.id, again)

    after = held(api_store, recipe.id)
    assert after["i1"]["substitutions"] is None
    assert after["i1"]["parse"] == found["i1"]["parse"]
    assert after["i10"]["substitutions"]["items"] == []


def test_removing_a_line_drops_its_substitutions(
    editor_client: TestClient, api_store: Store
) -> None:
    recipe = stated(api_store)
    saved_ok(
        editor_client, api_store, recipe.id, {"ingredients": lines(substitutions={"i1": [pork()]})}
    )

    saved_ok(editor_client, api_store, recipe.id, {"ingredients": lines(remove=["i1"])})

    assert held(api_store, recipe.id) == {}


def test_a_household_substitute_can_be_a_new_canonical_ingredient(
    editor_client: TestClient, api_store: Store
) -> None:
    recipe = stated(api_store)
    substitute = pork(canonical=NEW_TOMATOES | {"name": "Jackfruit", "family": "jackfruit"})

    saved_ok(
        editor_client,
        api_store,
        recipe.id,
        {"ingredients": lines(substitutions={"i1": [substitute]})},
    )

    [item] = held(api_store, recipe.id)["i1"]["substitutions"]["items"]
    created = next(c for c in api_store.canonical_ingredients() if c.id == item["canonical_id"])
    assert (created.name, created.confirmed) == ("Jackfruit", True)
    assert item["wording"] == "Jackfruit"


@pytest.mark.parametrize(
    ("substitutions", "detail"),
    [
        (
            {"i1": [pork(fdc_id=9999)]},
            refused(
                "ingredients",
                "i1",
                "Line i1's substitute pork shoulder: FDC food 9999 isn't in the FDC Snapshot",
            ),
        ),
        (
            {"i1": [pork(canonical={"kind": "existing", "id": BEEF.id})]},
            refused("ingredients", "i1", "A substitute isn't its line's own Canonical Ingredient"),
        ),
        (
            {"i99": [pork()]},
            refused("ingredients", "i99", "The recipe has no line i99"),
        ),
        (
            {"i9": [pork()]},
            refused("ingredients", "i9", "Line i9 is removed, so it holds no substitutions"),
        ),
    ],
    ids=["food not in the snapshot", "the line's own", "unknown line", "removed line"],
)
def test_household_substitutions_it_cant_take_are_refused_naming_the_line(
    editor_client: TestClient,
    api_store: Store,
    substitutions: dict[str, Any],
    detail: Any,
) -> None:
    recipe = stated(api_store)

    response = save(
        editor_client, recipe, {"ingredients": lines(remove=["i9"], substitutions=substitutions)}
    )

    assert response.status_code == 422, response.text
    assert response.json()["detail"] == detail
    assert stored(api_store, recipe.id) == recipe


def test_a_review_edit_of_a_line_holding_only_substitutions_is_refused(
    editor_client: TestClient, api_store: Store
) -> None:
    recipe = stated(api_store)
    saved_ok(
        editor_client, api_store, recipe.id, {"ingredients": lines(substitutions={"i1": [pork()]})}
    )
    before = stored(api_store, recipe.id)

    response = edit(editor_client, before, **line_edit("our_version.i1"))

    assert response.status_code == 422, response.text
    assert stored(api_store, recipe.id) == before


# Ids


def test_added_lines_and_steps_continue_the_ids_and_keep_them_across_saves(
    editor_client: TestClient, api_store: Store
) -> None:
    recipe = ready(api_store)
    beef = line(canonical={"kind": "existing", "id": BEEF.id})

    first = save(
        editor_client,
        recipe,
        {
            "ingredients": lines(add=[tomatoes(id="new"), beef | {"after": "new"}]),
            "steps": lines(add=[{"text": "Rest.", "after": None}]),
        },
    )

    assert first.status_code == 200, first.text
    added = first.json()["our_version"]["ingredients"]["add"]
    assert [(a["id"], a["after"]) for a in added] == [("i10", "i1"), ("i11", "i10")]
    assert first.json()["our_version"]["steps"]["add"][0]["id"] == "s5"

    second = save(
        editor_client,
        stored(api_store, recipe.id),
        {"ingredients": lines(add=[line(id="i11", after="i1"), beef | {"after": "i11"}])},
    )

    assert second.status_code == 200, second.text
    again = second.json()["our_version"]["ingredients"]["add"]
    assert [(a["id"], a["after"]) for a in again] == [("i11", "i1"), ("i12", "i11")]


def test_an_added_id_is_never_given_again_after_its_line_is_dropped(
    editor_client: TestClient, api_store: Store
) -> None:
    recipe = ready(api_store)
    step = {"text": "Rest.", "after": None}
    first = {"ingredients": lines(add=[tomatoes()]), "steps": lines(add=[step])}
    assert save(editor_client, recipe, first).status_code == 200
    assert save(editor_client, stored(api_store, recipe.id), {"note": "None"}).status_code == 200

    response = save(editor_client, stored(api_store, recipe.id), first)

    assert response.status_code == 200, response.text
    ours = response.json()["our_version"]
    assert [a["id"] for a in ours["ingredients"]["add"]] == ["i11"]
    assert [a["id"] for a in ours["steps"]["add"]] == ["s6"]


def test_an_added_id_is_never_given_again_after_our_version_is_removed(
    editor_client: TestClient, api_store: Store
) -> None:
    recipe = ready(api_store)
    step = {"text": "Rest.", "after": None}
    draft = {"ingredients": lines(add=[tomatoes()]), "steps": lines(add=[step])}
    assert save(editor_client, recipe, draft).status_code == 200
    assert remove(editor_client, stored(api_store, recipe.id)).status_code == 200

    response = save(editor_client, stored(api_store, recipe.id), draft)

    assert response.status_code == 200, response.text
    ours = response.json()["our_version"]
    assert [a["id"] for a in ours["ingredients"]["add"]] == ["i11"]
    assert [a["id"] for a in ours["steps"]["add"]] == ["s6"]


# Our Version Status


def test_our_version_status_follows_its_step_edits(
    editor_client: TestClient, api_store: Store
) -> None:
    recipe = ready(api_store)
    step = {"s2": {"text": "Brown the beef."}}

    def saved(our_version: dict[str, Any]) -> dict[str, Any]:
        response = save(editor_client, stored(api_store, recipe.id), our_version)
        assert response.status_code == 200, response.text
        return response.json()

    assert saved({"ingredients": lines(edit={"i1": line()})})["our_version_status"] == "ready"
    assert saved({"steps": lines(edit=step)})["our_version_status"] == "pending"
    api_store.update_recipe(
        stored(api_store, recipe.id).model_copy(update={"our_version_status": "ready"})
    )
    changed_line = {"ingredients": lines(edit={"i1": line(unit="kg")}), "steps": lines(edit=step)}
    assert saved(changed_line)["our_version_status"] == "ready"
    added = {"steps": lines(edit=step, add=[{"text": "Rest.", "after": "s4"}])}
    after = saved(added)
    assert after["our_version_status"] == "pending"
    assert after["status"] == "ready"
    assert card(api_store, recipe.id)["our_version_status"] == "pending"


@pytest.mark.parametrize("status", ["pending", "awaiting_review"])
def test_a_lines_only_save_leaves_the_our_version_status_as_it_was(
    editor_client: TestClient, api_store: Store, status: EnrichmentStatus
) -> None:
    recipe = ready(api_store)
    steps = {"steps": lines(edit={"s2": {"text": "Brown the beef."}})}
    beef = lines(edit={"i1": line()})
    saved = save(editor_client, recipe, {"ingredients": beef, **steps})
    assert saved.json()["our_version_status"] == "pending"
    # Awaiting Review on an issue of a line the next save leaves as it is.
    asked = [issue(1, "our_version.i1.match", status="open")]
    api_store.update_recipe(
        stored(api_store, recipe.id).model_copy(
            update={"our_version_status": status, "issues": asked}
        )
    )

    response = save(
        editor_client,
        stored(api_store, recipe.id),
        {"ingredients": {**beef, "remove": ["i9"]}, **steps},
    )

    assert response.status_code == 200, response.text
    assert response.json()["our_version_status"] == status


def test_removing_our_version_clears_it_and_its_status(
    editor_client: TestClient, api_store: Store
) -> None:
    recipe = ready(api_store)
    save(editor_client, recipe, {"steps": lines(edit={"s2": {"text": "Brown the beef."}})})

    response = remove(editor_client, stored(api_store, recipe.id))

    assert response.status_code == 200, response.text
    assert (response.json()["our_version"], response.json()["our_version_status"]) == (None, None)
    assert card(api_store, recipe.id)["our_version_status"] is None
    assert stored(api_store, recipe.id).facts == recipe.facts


def test_removing_our_version_settles_its_open_issues(
    editor_client: TestClient, api_store: Store
) -> None:
    recipe = with_ours(api_store, 2, preparation="cubed")
    braised(editor_client, awaiting(api_store, issues=[], status="ready"), "our_version")

    response = remove(editor_client, stored(api_store, recipe.id))

    assert response.status_code == 200, response.text
    [asked] = stored(api_store, recipe.id).issues
    assert (asked.fact_id, asked.status) == ("our_version.i10.match", "resolved")


@pytest.mark.parametrize(
    "fields",
    [
        {"our_version": OurVersion(edited_at=datetime(2026, 11, 1, tzinfo=UTC))},
        {"our_version_status": "ready"},
    ],
)
def test_a_recipe_has_our_version_and_its_status_together(fields: dict[str, Any]) -> None:
    with pytest.raises(ValidationError, match="Our Version and its status"):
        Recipe.model_validate(STEW.model_dump() | fields)


def test_a_card_without_our_version_has_no_our_version_status(
    editor_client: TestClient, api_store: Store
) -> None:
    recipe = ready(api_store)

    assert card(api_store, recipe.id)["our_version_status"] is None


# A line's text


@pytest.mark.parametrize(
    ("value", "shown"),
    [
        (2, "2"),
        (0.75, "¾"),
        (1.5, "1½"),
        (0.333, "⅓"),
        (2.125, "2⅛"),
        (1.1, "1.1"),
        (0.05, "0.05"),
        (2.996, "3"),
        (450, "450"),
    ],
)
def test_a_quantity_reads_as_the_pwa_shows_it(value: float, shown: str) -> None:
    assert kitchen_number(value) == shown


LINE_TEXT = json.loads((Path(__file__).parent / "fixtures" / "line_text.json").read_text())


@pytest.mark.parametrize(
    "case", LINE_TEXT["cases"], ids=[case["name"] for case in LINE_TEXT["cases"]]
)
def test_a_lines_text_is_built_from_its_parse(case: dict[str, Any]) -> None:
    fields = case["parse"]
    quantity = Quantity.model_validate(fields["quantity"]) if fields["quantity"] else None
    built = parse(fields["name"]).model_copy(
        update={
            "quantity": quantity,
            **{key: fields[key] for key in ("unit", "preparation", "comment")},
        }
    )

    assert line_text(built) == case["text"]


def test_another_recipes_line_is_matched_with_the_snapshots_numbers(
    editor_client: TestClient, api_store: Store
) -> None:
    recipe = ready(api_store)
    sharing = other(api_store, 2, drained_tomatoes())

    assert save(editor_client, recipe, {"ingredients": lines(add=[tomatoes()])}).status_code == 200

    conversion = stored(api_store, sharing.id).facts.ingredients["i1"].conversion
    assert conversion is not None
    found = conversion.model_dump(mode="json")
    assert {key: found[key] for key in numbers(1002, 503)} == numbers(1002, 503)


def test_the_seeds_roast_chicken_has_an_our_version_waiting_for_enrich(
    store: Store, images: ImageStore
) -> None:
    load(store, images)

    chicken = stored(store, CHICKEN_ID)
    assert chicken.our_version is not None
    assert (chicken.status, chicken.our_version_status) == ("ready", "pending")
    assert card(store, CHICKEN_ID)["our_version_status"] == "pending"
    ours = chicken.our_version
    written = {**ours.ingredients.edit, **{line.id: line for line in ours.ingredients.add}}
    assert written.keys() == ours.facts.ingredients.keys()
    for line_id, line in written.items():
        parse = ours.facts.ingredients[line_id].parse
        assert parse is not None
        assert line.text == line_text(parse)
    wording = store.wording("garlic cloves")
    assert wording is not None
    assert (wording.canonical_id, wording.confirmed) == (GARLIC.id, True)
