"""An editor plans a week: places recipes on its days, re-amounts and removes the entries."""

from typing import TYPE_CHECKING, Any, Never

import pytest
from boto3.dynamodb.types import TypeSerializer
from conftest import EDITOR

from recipes.models import SCHEMA_VERSION, BatchSize, CanonicalIngredient, GroceryExtra
from recipes.seed import RECIPES
from recipes.store import Store, VersionConflict, canonical_key, week_key

if TYPE_CHECKING:
    from collections.abc import Callable

    from botocore.exceptions import ClientError
    from fastapi.testclient import TestClient
    from httpx2 import Response

    from recipes.models import Recipe, WeekPlan

MONDAY = "2026-11-02"
MISSING_ID = "01K7ZZZZZZZZZZZZZZZZZZZZZZ"
ROAST, NOODLES = RECIPES[0], RECIPES[1]
# A Ratio Recipe by volume with no default batch.
TACO = next(recipe for recipe in RECIPES if recipe.original.amounts == "ratio")


def place(recipe: Recipe, day: int = 0, **fields: object) -> dict[str, Any]:
    return {"op": "place", "day": day, "recipe_id": recipe.id, **fields}


def remove(entry_id: str) -> dict[str, Any]:
    return {"op": "remove", "entry_id": entry_id}


def scale(factor: object) -> dict[str, Any]:
    return {"kind": "scale", "factor": factor}


def batch(quantity: object, unit: object) -> dict[str, Any]:
    return {"kind": "batch", "quantity": quantity, "unit": unit}


def set_amount(entry_id: str, factor: object) -> dict[str, Any]:
    return {"op": "set_amount", "entry_id": entry_id, "amount": scale(factor)}


def set_to(entry_id: str, amount: dict[str, Any]) -> dict[str, Any]:
    return {"op": "set_amount", "entry_id": entry_id, "amount": amount}


def ratio(**original: object) -> Recipe:
    """The Ratio Recipe with its Original changed, e.g. to weigh it or give it a default batch."""
    return TACO.model_copy(update={"original": TACO.original.model_copy(update=original)})


def patch(
    editor_client: TestClient,
    *operations: dict[str, Any],
    version: object = 0,
    monday: str = MONDAY,
    headers: dict[str, str] = EDITOR,
) -> Response:
    body = {"version": version, "operations": operations}
    return editor_client.patch(f"/api/weeks/{monday}", json=body, headers=headers)


def planned(editor_client: TestClient, *operations: dict[str, Any]) -> dict[str, Any]:
    """The plan after placing `operations` in a week with no plan yet."""
    response = patch(editor_client, *operations)
    assert response.status_code == 200
    return response.json()


def stored_item(store: Store, monday: str = MONDAY) -> dict[str, Any] | None:
    response = store.client.get_item(
        TableName=store.table, Key=week_key(monday), ConsistentRead=True
    )
    return response.get("Item")


def read_as(plan: WeekPlan) -> Callable[[str], WeekPlan]:
    """A read that happened before another write won the race."""

    def week_plan(_monday: str) -> WeekPlan:
        return plan

    return week_plan


def fail(*_args: object, **_kwargs: object) -> Never:
    msg = "Nothing should write"
    raise AssertionError(msg)


# Reading


def test_a_week_with_no_plan_reads_as_empty_at_version_0_and_stays_unwritten(
    editor_client: TestClient, store: Store
) -> None:
    response = editor_client.get(f"/api/weeks/{MONDAY}", headers=EDITOR)

    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    assert response.json() == {
        "schema_version": SCHEMA_VERSION,
        "week_start": MONDAY,
        "days": [[], [], [], [], [], [], []],
        "grocery_ticks": [],
        "grocery_extras": {},
        "grocery_version": 0,
        "version": 0,
    }
    assert stored_item(store) is None


@pytest.mark.parametrize(
    "not_a_monday",
    [
        "2026-11-03",  # a Tuesday
        "2026-11-08",  # a Sunday
        "2026-02-30",  # no such day
        "20261102",  # a Monday, in another spelling
        "2026-W45-1",
        "2026-11-02T00:00:00",
        "1793577600",
        "monday",
    ],
)
def test_a_path_that_isnt_a_real_monday_is_refused(
    editor_client: TestClient, not_a_monday: str
) -> None:
    read = editor_client.get(f"/api/weeks/{not_a_monday}", headers=EDITOR)
    write = patch(editor_client, place(ROAST), monday=not_a_monday)

    assert read.status_code == 422
    assert read.headers["cache-control"] == "no-store"
    assert write.status_code == 422


# Placing


def test_the_first_placement_creates_the_plan(editor_client: TestClient, store: Store) -> None:
    roast = store.add_recipe(ROAST)

    response = patch(editor_client, place(roast, 2))

    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    plan = response.json()
    assert plan["version"] == 1
    assert plan["week_start"] == MONDAY
    assert plan["grocery_ticks"] == []
    assert [len(day) for day in plan["days"]] == [0, 0, 1, 0, 0, 0, 0]
    (entry,) = plan["days"][2]
    assert entry["recipe_id"] == roast.id
    assert entry["recipe_title"] == roast.original.title
    assert entry["amount"] == scale(1)
    assert editor_client.get(f"/api/weeks/{MONDAY}", headers=EDITOR).json() == plan


def test_a_new_plan_is_stored_without_grocery_ticks(
    editor_client: TestClient, store: Store
) -> None:
    roast = store.add_recipe(ROAST)

    patch(editor_client, place(roast))

    item = stored_item(store)
    assert item is not None
    assert item["PK"] == {"S": f"WEEK#{MONDAY}"}
    assert item["schema_version"] == {"N": str(SCHEMA_VERSION)}
    assert item["version"] == {"N": "1"}
    assert "grocery_ticks" not in item
    assert "grocery_extras" not in item
    assert "grocery_version" not in item


def test_a_placement_can_give_its_amount(editor_client: TestClient, store: Store) -> None:
    roast = store.add_recipe(ROAST)

    plan = planned(editor_client, place(roast, amount=scale(1.5)))

    assert plan["days"][0][0]["amount"] == scale(1.5)


def test_the_title_comes_from_the_recipe_whatever_the_body_sends(
    editor_client: TestClient, store: Store
) -> None:
    roast = store.add_recipe(ROAST)

    plan = planned(editor_client, place(roast, recipe_title="Something else", entry_id=MISSING_ID))

    (entry,) = plan["days"][0]
    assert entry["recipe_title"] == roast.original.title
    assert entry["entry_id"] != MISSING_ID


def test_the_title_outlives_the_recipe(editor_client: TestClient, store: Store) -> None:
    roast = store.add_recipe(ROAST)
    planned(editor_client, place(roast))

    store.delete_recipe(roast)

    plan = editor_client.get(f"/api/weeks/{MONDAY}", headers=EDITOR).json()
    assert plan["days"][0][0]["recipe_title"] == roast.original.title


def test_entries_keep_their_order_and_a_recipe_can_appear_twice(
    editor_client: TestClient, store: Store
) -> None:
    roast, noodles = store.add_recipe(ROAST), store.add_recipe(NOODLES)

    first = planned(editor_client, place(roast, 1), place(noodles, 1))
    response = patch(editor_client, place(roast, 1), version=first["version"])

    day = response.json()["days"][1]
    assert [entry["recipe_id"] for entry in day] == [roast.id, noodles.id, roast.id]
    assert [entry["entry_id"] for entry in day[:2]] == [e["entry_id"] for e in first["days"][1]]
    assert len({entry["entry_id"] for entry in day}) == 3


def test_placing_a_recipe_that_doesnt_exist_writes_nothing(
    editor_client: TestClient, store: Store
) -> None:
    response = patch(editor_client, {"op": "place", "day": 0, "recipe_id": MISSING_ID})

    assert response.status_code == 404
    assert response.headers["cache-control"] == "no-store"
    assert stored_item(store) is None


# Removing and re-amounting


def test_removing_an_entry_keeps_the_others(editor_client: TestClient, store: Store) -> None:
    roast, noodles = store.add_recipe(ROAST), store.add_recipe(NOODLES)
    plan = planned(editor_client, place(roast, 3), place(noodles, 3))
    first, second = plan["days"][3]

    response = patch(editor_client, remove(first["entry_id"]), version=1)

    assert response.status_code == 200
    assert response.json()["days"][3] == [second]
    assert response.json()["version"] == 2


def test_removing_the_last_entry_keeps_the_plan_and_its_version(
    editor_client: TestClient, store: Store
) -> None:
    roast = store.add_recipe(ROAST)
    plan = planned(editor_client, place(roast))

    response = patch(editor_client, remove(plan["days"][0][0]["entry_id"]), version=1)

    assert response.json()["days"] == [[], [], [], [], [], [], []]
    assert response.json()["version"] == 2
    item = stored_item(store)
    assert item is not None
    assert item["version"] == {"N": "2"}
    assert editor_client.get(f"/api/weeks/{MONDAY}", headers=EDITOR).json()["version"] == 2


@pytest.mark.parametrize("factor", [0.5, 1, 1.5, 2, 3])
def test_an_entry_can_be_re_amounted_to_each_step(
    editor_client: TestClient, store: Store, factor: float
) -> None:
    roast = store.add_recipe(ROAST)
    (entry,) = planned(editor_client, place(roast))["days"][0]

    response = patch(editor_client, set_amount(entry["entry_id"], factor), version=1)

    assert response.status_code == 200
    assert response.json()["days"][0] == [{**entry, "amount": scale(factor)}]
    read = editor_client.get(f"/api/weeks/{MONDAY}", headers=EDITOR).json()
    assert read["days"][0][0]["amount"] == scale(factor)


def test_a_batch_of_operations_is_one_write(editor_client: TestClient, store: Store) -> None:
    roast, noodles = store.add_recipe(ROAST), store.add_recipe(NOODLES)
    plan = planned(editor_client, place(roast, 0), place(roast, 1))
    gone, kept = plan["days"][0][0]["entry_id"], plan["days"][1][0]["entry_id"]

    response = patch(editor_client, remove(gone), set_amount(kept, 2), place(noodles, 1), version=1)

    assert response.json()["version"] == 2
    assert response.json()["days"][0] == []
    assert [e["amount"]["factor"] for e in response.json()["days"][1]] == [2, 1]


@pytest.mark.parametrize("operation", [remove(MISSING_ID), set_amount(MISSING_ID, 2)])
def test_an_unknown_entry_is_404(
    editor_client: TestClient, store: Store, operation: dict[str, Any]
) -> None:
    roast = store.add_recipe(ROAST)
    planned(editor_client, place(roast))

    response = patch(editor_client, operation, version=1)

    assert response.status_code == 404
    assert response.headers["cache-control"] == "no-store"
    item = stored_item(store)
    assert item is not None
    assert item["version"] == {"N": "1"}


@pytest.mark.parametrize("operation", [remove(MISSING_ID), set_amount(MISSING_ID, 2)])
def test_only_a_placement_creates_a_plan(
    editor_client: TestClient, store: Store, operation: dict[str, Any]
) -> None:
    response = patch(editor_client, operation)

    assert response.status_code == 404
    assert stored_item(store) is None


# Versions


@pytest.mark.parametrize("stale", [0, 1, 3])
def test_a_stale_version_is_409(editor_client: TestClient, store: Store, stale: int) -> None:
    roast = store.add_recipe(ROAST)
    plan = planned(editor_client, place(roast))
    assert patch(editor_client, place(roast), version=1).json()["version"] == 2

    response = patch(editor_client, remove(plan["days"][0][0]["entry_id"]), version=stale)

    assert response.status_code == 409
    assert response.json() == {"detail": "Version conflict: reload and try again"}
    assert response.headers["cache-control"] == "no-store"
    item = stored_item(store)
    assert item is not None
    assert item["version"] == {"N": "2"}


def test_a_version_past_0_on_a_week_with_no_plan_is_409(
    editor_client: TestClient, store: Store
) -> None:
    roast = store.add_recipe(ROAST)

    response = patch(editor_client, place(roast), version=1)

    assert response.status_code == 409
    assert stored_item(store) is None


def test_a_racing_create_is_409(
    editor_client: TestClient, api_store: Store, monkeypatch: pytest.MonkeyPatch
) -> None:
    roast = api_store.add_recipe(ROAST)
    before = api_store.week_plan(MONDAY)
    winner = planned(editor_client, place(roast))
    monkeypatch.setattr(api_store, "week_plan", read_as(before))

    response = patch(editor_client, place(roast))

    assert response.status_code == 409
    monkeypatch.undo()
    assert api_store.week_plan(MONDAY).model_dump(mode="json") == winner


def test_a_racing_write_is_409(
    editor_client: TestClient, api_store: Store, monkeypatch: pytest.MonkeyPatch
) -> None:
    roast = api_store.add_recipe(ROAST)
    planned(editor_client, place(roast))
    before = api_store.week_plan(MONDAY)
    winner = patch(editor_client, place(roast), version=1).json()
    monkeypatch.setattr(api_store, "week_plan", read_as(before))

    response = patch(editor_client, place(roast), version=1)

    assert response.status_code == 409
    monkeypatch.undo()
    assert api_store.week_plan(MONDAY).model_dump(mode="json") == winner


def test_a_write_that_keeps_conflicting_is_a_version_conflict(
    store: Store, monkeypatch: pytest.MonkeyPatch, cancellation: Callable[..., ClientError]
) -> None:
    conflict = cancellation("TransactionConflict")

    def conflicting(**_kwargs: object) -> Never:
        raise conflict

    def no_wait(_seconds: float) -> None:
        pass

    monkeypatch.setattr(store.client, "transact_write_items", conflicting)
    monkeypatch.setattr(store, "sleep", no_wait)

    with pytest.raises(VersionConflict):
        store.save_week_plan(store.week_plan(MONDAY))


# What a plan write leaves alone


def test_a_plan_write_keeps_grocery_ticks_and_extras(
    editor_client: TestClient, store: Store
) -> None:
    roast = store.add_recipe(ROAST)
    plan = planned(editor_client, place(roast))
    store.client.update_item(
        TableName=store.table,
        Key=week_key(MONDAY),
        UpdateExpression="ADD grocery_ticks :ticks SET grocery_extras = :extras",
        ExpressionAttributeValues={
            ":ticks": {"SS": ["c:synthetic|1", "o:synthetic|2"]},
            ":extras": {
                "M": {
                    "extra": {
                        "M": {
                            "text": {"S": "Paper towels"},
                            "canonical_id": {"NULL": True},
                            "store_category_id": {"S": "household"},
                        }
                    }
                }
            },
        },
    )

    placed = patch(editor_client, place(roast), version=1).json()
    amended = patch(editor_client, set_amount(plan["days"][0][0]["entry_id"], 2), version=2).json()
    removed = patch(editor_client, remove(plan["days"][0][0]["entry_id"]), version=3)

    assert sorted(placed["grocery_ticks"]) == ["c:synthetic|1", "o:synthetic|2"]
    assert sorted(amended["grocery_ticks"]) == ["c:synthetic|1", "o:synthetic|2"]
    assert sorted(removed.json()["grocery_ticks"]) == ["c:synthetic|1", "o:synthetic|2"]
    read = editor_client.get(f"/api/weeks/{MONDAY}", headers=EDITOR).json()
    assert sorted(read["grocery_ticks"]) == ["c:synthetic|1", "o:synthetic|2"]
    assert read["grocery_extras"] == {"extra": PAPER_TOWELS}
    item = stored_item(store)
    assert item is not None
    assert set(item["grocery_ticks"]["SS"]) == {"c:synthetic|1", "o:synthetic|2"}
    assert item["grocery_extras"]["M"]["extra"]["M"]["text"] == {"S": "Paper towels"}


def test_plan_writes_never_bump_the_collection(editor_client: TestClient, store: Store) -> None:
    roast = store.add_recipe(ROAST)
    before = store.collection_version()

    plan = planned(editor_client, place(roast))
    entry_id = plan["days"][0][0]["entry_id"]
    patch(editor_client, set_amount(entry_id, 2), version=1)
    patch(editor_client, remove(entry_id), version=2)

    assert store.collection_version() == before


# What the API refuses


@pytest.mark.parametrize("factor", [0, 0.25, 0.75, 1.25, 2.5, 4, -1, "1", True, None])
def test_a_factor_off_the_steps_is_refused(
    editor_client: TestClient, store: Store, factor: object
) -> None:
    roast = store.add_recipe(ROAST)

    placing = patch(editor_client, place(roast, amount=scale(factor)))
    assert placing.status_code == 422
    assert stored_item(store) is None

    (entry,) = planned(editor_client, place(roast))["days"][0]
    assert patch(editor_client, set_amount(entry["entry_id"], factor), version=1).status_code == 422


# Batch Sizes


def test_a_ratio_recipe_placed_with_no_amount_starts_at_its_default_batch(
    editor_client: TestClient, store: Store
) -> None:
    taco = store.add_recipe(ratio(default_batch=BatchSize(quantity=9.25, unit="tsp")))

    plan = planned(editor_client, place(taco))

    assert plan["days"][0][0]["amount"] == batch(9.25, "tsp")
    read = editor_client.get(f"/api/weeks/{MONDAY}", headers=EDITOR).json()
    assert read["days"][0][0]["amount"] == batch(9.25, "tsp")


def test_a_default_batch_in_an_unlisted_unit_starts_in_a_listed_one(
    editor_client: TestClient, store: Store
) -> None:
    taco = store.add_recipe(ratio(default_batch=BatchSize(quantity=2, unit="teaspoons")))

    plan = planned(editor_client, place(taco))

    assert plan["days"][0][0]["amount"] == batch(2, "tsp")


def test_a_ratio_recipe_without_a_default_batch_is_placed_at_scale_1(
    editor_client: TestClient, store: Store
) -> None:
    taco = store.add_recipe(TACO)

    plan = planned(editor_client, place(taco))

    assert plan["days"][0][0]["amount"] == scale(1)


@pytest.mark.parametrize(
    ("basis", "amount"),
    [
        ("volume", batch(3, "tbsp")),
        ("volume", batch(0.5, "cup")),
        ("mass", batch(100, "g")),
        ("mass", batch(2, "oz")),
        ("volume", scale(2)),
    ],
)
def test_a_ratio_recipe_is_placed_at_a_batch_of_its_basis_or_a_scale(
    editor_client: TestClient, store: Store, basis: str, amount: dict[str, Any]
) -> None:
    taco = store.add_recipe(ratio(ratio_basis=basis))

    plan = planned(editor_client, place(taco, amount=amount))

    assert plan["days"][0][0]["amount"] == amount
    read = editor_client.get(f"/api/weeks/{MONDAY}", headers=EDITOR).json()
    assert read["days"][0][0]["amount"] == amount


@pytest.mark.parametrize(
    ("basis", "amount"),
    [
        ("volume", batch(100, "g")),
        ("mass", batch(1, "cup")),
        ("volume", batch(1, "pinch")),
        ("volume", batch(1, "teaspoons")),
        ("volume", batch(0, "tsp")),
        ("volume", batch(-1, "tsp")),
        ("volume", batch("1", "tsp")),
    ],
)
def test_a_batch_off_the_recipes_basis_or_units_is_refused(
    editor_client: TestClient, store: Store, basis: str, amount: dict[str, Any]
) -> None:
    taco = store.add_recipe(ratio(ratio_basis=basis))

    placing = patch(editor_client, place(taco, amount=amount))
    assert placing.status_code == 422
    assert placing.headers["cache-control"] == "no-store"
    assert stored_item(store) is None

    (entry,) = planned(editor_client, place(taco))["days"][0]
    response = patch(editor_client, set_to(entry["entry_id"], amount), version=1)
    assert response.status_code == 422
    item = stored_item(store)
    assert item is not None
    assert item["version"] == {"N": "1"}


def test_an_absolute_recipe_takes_no_batch(editor_client: TestClient, store: Store) -> None:
    roast = store.add_recipe(ROAST)

    placing = patch(editor_client, place(roast, amount=batch(1, "cup")))
    assert placing.status_code == 422
    assert placing.headers["cache-control"] == "no-store"
    assert stored_item(store) is None

    (entry,) = planned(editor_client, place(roast))["days"][0]
    response = patch(editor_client, set_to(entry["entry_id"], batch(1, "cup")), version=1)
    assert response.status_code == 422


@pytest.mark.parametrize("amount", [batch(2, "tbsp"), batch(1, "l"), scale(0.5)])
def test_a_ratio_entry_can_be_re_amounted_to_a_batch_or_a_scale(
    editor_client: TestClient, store: Store, amount: dict[str, Any]
) -> None:
    taco = store.add_recipe(ratio(default_batch=BatchSize(quantity=7, unit="tsp")))
    (entry,) = planned(editor_client, place(taco))["days"][0]

    response = patch(editor_client, set_to(entry["entry_id"], amount), version=1)

    assert response.status_code == 200
    assert response.json()["days"][0] == [{**entry, "amount": amount}]
    read = editor_client.get(f"/api/weeks/{MONDAY}", headers=EDITOR).json()
    assert read["days"][0][0]["amount"] == amount


def test_an_entry_whose_recipe_is_gone_can_still_be_re_scaled_but_not_batched(
    editor_client: TestClient, store: Store
) -> None:
    taco = store.add_recipe(TACO)
    (entry,) = planned(editor_client, place(taco))["days"][0]
    store.delete_recipe(taco)

    assert patch(editor_client, set_amount(entry["entry_id"], 2), version=1).status_code == 200
    batched = patch(editor_client, set_to(entry["entry_id"], batch(1, "tsp")), version=2)
    assert batched.status_code == 422


@pytest.mark.parametrize(
    "body",
    [
        {"version": 0, "operations": []},
        {"operations": [{"op": "remove", "entry_id": MISSING_ID}]},
        {"version": -1, "operations": [{"op": "remove", "entry_id": MISSING_ID}]},
        {"version": 2**53 + 1, "operations": [{"op": "remove", "entry_id": MISSING_ID}]},
        {"version": 0, "operations": [{"op": "rename", "entry_id": MISSING_ID}]},
        {"version": 0, "operations": [{"op": "remove", "entry_id": "not-a-ulid"}]},
        {"version": 0, "operations": [{"op": "place", "day": 7, "recipe_id": MISSING_ID}]},
        {"version": 0, "operations": [{"op": "place", "day": -1, "recipe_id": MISSING_ID}]},
        {"version": 0, "operations": [{"op": "place", "recipe_id": MISSING_ID}]},
        {"version": 0, "operations": [{"op": "place", "day": 0, "recipe_id": "not-a-ulid"}]},
        {
            "version": 0,
            "operations": [
                {"op": "place", "day": 0, "recipe_id": MISSING_ID, "amount": {"factor": 1}}
            ],
        },
        {
            "version": 0,
            "operations": [
                {
                    "op": "place",
                    "day": 0,
                    "recipe_id": MISSING_ID,
                    "amount": {"kind": "batch", "quantity": 0, "unit": "cup"},
                }
            ],
        },
        {"version": 0, "operations": [{"op": "remove", "entry_id": MISSING_ID}] * 101},
    ],
)
def test_a_malformed_edit_is_refused(editor_client: TestClient, body: dict[str, Any]) -> None:
    response = editor_client.patch(f"/api/weeks/{MONDAY}", json=body, headers=EDITOR)

    assert response.status_code == 422
    assert response.headers["cache-control"] == "no-store"


@pytest.mark.parametrize("monday", [MONDAY, "2026-11-03"])
def test_visitors_are_refused_whatever_they_ask_for(
    editor_client: TestClient,
    api_store: Store,
    monkeypatch: pytest.MonkeyPatch,
    monday: str,
) -> None:
    monkeypatch.setattr(api_store.client, "transact_write_items", fail)

    read = editor_client.get(f"/api/weeks/{monday}")
    write = patch(editor_client, {"op": "nonsense"}, monday=monday, headers={})

    assert read.status_code == 403
    assert read.headers["cache-control"] == "no-store"
    assert write.status_code == 403
    assert write.headers["cache-control"] == "no-store"


# Grocery ticks

TICK = "c:01K7AAAAAAAAAAAAAAAAAAAAAA|count:2"
OTHER_TICK = "o:01K7BBBBBBBBBBBBBBBBBBBBBB:01K7CCCCCCCCCCCCCCCCCCCCCC|"


def tick(
    editor_client: TestClient,
    value: object = TICK,
    op: str = "tick",
    monday: str = MONDAY,
    headers: dict[str, str] = EDITOR,
) -> Response:
    body = {"op": op, "tick": value}
    return editor_client.post(f"/api/weeks/{monday}/ticks", json=body, headers=headers)


def ticked(editor_client: TestClient, value: str = TICK, op: str = "tick") -> dict[str, Any]:
    response = tick(editor_client, value, op)
    assert response.status_code == 200
    return response.json()


def read_week(editor_client: TestClient) -> dict[str, Any]:
    return editor_client.get(f"/api/weeks/{MONDAY}", headers=EDITOR).json()


def test_a_tick_is_added_to_the_plan_without_moving_its_version(
    editor_client: TestClient, store: Store
) -> None:
    roast = store.add_recipe(ROAST)
    plan = planned(editor_client, place(roast))

    response = tick(editor_client)

    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    assert response.json() == {**plan, "grocery_ticks": [TICK], "grocery_version": 1}
    assert read_week(editor_client) == response.json()


def test_an_untick_removes_it_and_the_last_one_leaves_no_attribute(
    editor_client: TestClient, store: Store
) -> None:
    roast = store.add_recipe(ROAST)
    planned(editor_client, place(roast))
    ticked(editor_client, TICK)
    ticked(editor_client, OTHER_TICK)

    assert ticked(editor_client, TICK, "untick")["grocery_ticks"] == [OTHER_TICK]
    last = ticked(editor_client, OTHER_TICK, "untick")

    assert last["grocery_ticks"] == []
    assert last["version"] == 1
    assert read_week(editor_client)["grocery_ticks"] == []
    item = stored_item(store)
    assert item is not None
    assert "grocery_ticks" not in item


def test_ticking_twice_or_unticking_what_isnt_ticked_changes_only_the_grocery_version(
    editor_client: TestClient, store: Store
) -> None:
    roast = store.add_recipe(ROAST)
    plan = planned(editor_client, place(roast))

    assert ticked(editor_client, TICK, "untick") == {**plan, "grocery_version": 1}
    ticked(editor_client, TICK)
    assert ticked(editor_client, TICK)["grocery_ticks"] == [TICK]
    assert ticked(editor_client, OTHER_TICK, "untick")["grocery_ticks"] == [TICK]


def race(store: Store, monkeypatch: pytest.MonkeyPatch, other: Callable[[], object]) -> None:
    """Runs `other` against the table just before the store's first write lands, whatever the
    write is and however it read first, so only a write that doesn't depend on a read survives.
    """
    client, pending = store.client, [other]

    def before(name: str) -> Callable[..., Any]:
        write = getattr(client, name)

        def wrapped(**kwargs: Any) -> Any:
            while pending:
                pending.pop()()
            return write(**kwargs)

        return wrapped

    for name in ("update_item", "put_item", "transact_write_items"):
        monkeypatch.setattr(client, name, before(name))


def test_two_phones_ticking_at_once_both_keep_their_tick(
    editor_client: TestClient, api_store: Store, table: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    roast = api_store.add_recipe(ROAST)
    planned(editor_client, place(roast))
    other_phone = Store(table)
    race(
        api_store,
        monkeypatch,
        lambda: other_phone.set_grocery_tick(MONDAY, OTHER_TICK, ticked=True),
    )

    ticked(editor_client, TICK)

    monkeypatch.undo()
    assert sorted(read_week(editor_client)["grocery_ticks"]) == sorted([TICK, OTHER_TICK])
    assert read_week(editor_client)["grocery_version"] == 2


def test_a_tick_keeps_a_placement_that_lands_as_it_is_written(
    editor_client: TestClient, api_store: Store, table: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    roast = api_store.add_recipe(ROAST)
    planned(editor_client, place(roast))
    other_phone = Store(table)
    placed = other_phone.week_plan(MONDAY).model_copy(deep=True)
    placed.days[1] = [placed.days[0][0].model_copy(update={"entry_id": MISSING_ID})]
    race(api_store, monkeypatch, lambda: other_phone.save_week_plan(placed))

    response = tick(editor_client)

    monkeypatch.undo()
    stored = read_week(editor_client)
    assert response.status_code == 200
    assert stored["grocery_ticks"] == [TICK]
    assert stored["version"] == 2
    assert [entry["entry_id"] for entry in stored["days"][1]] == [MISSING_ID]


def test_a_placement_from_a_read_before_a_tick_keeps_the_tick(
    editor_client: TestClient, api_store: Store, monkeypatch: pytest.MonkeyPatch
) -> None:
    roast = api_store.add_recipe(ROAST)
    planned(editor_client, place(roast))
    before = api_store.week_plan(MONDAY)
    ticked(editor_client, TICK)
    monkeypatch.setattr(api_store, "week_plan", read_as(before))

    response = patch(editor_client, place(roast), version=1)

    monkeypatch.undo()
    assert response.status_code == 200
    assert read_week(editor_client)["grocery_ticks"] == [TICK]
    assert read_week(editor_client)["version"] == 2
    assert read_week(editor_client)["grocery_version"] == 1


@pytest.mark.parametrize("op", ["tick", "untick"])
def test_a_week_with_no_plan_cant_be_ticked(
    editor_client: TestClient, store: Store, op: str
) -> None:
    response = tick(editor_client, op=op)

    assert response.status_code == 404
    assert response.headers["cache-control"] == "no-store"
    assert stored_item(store) is None


@pytest.mark.parametrize(
    "body",
    [
        {"op": "tick", "tick": ""},
        {"op": "tick", "tick": "c:01K7AAAAAAAAAAAAAAAAAAAAAA"},  # no amount fingerprint
        {"op": "tick", "tick": "z:01K7AAAAAAAAAAAAAAAAAAAAAA|count:2"},
        {"op": "tick", "tick": " c:01K7AAAAAAAAAAAAAAAAAAAAAA|count:2"},
        {"op": "tick", "tick": "c:|count:2"},
        {"op": "tick", "tick": "c:x|" + "g:1+" * 100},
        {"op": "tick", "tick": 1},
        {"op": "tick", "tick": ["c:x|"]},
        {"op": "tick"},
        {"tick": TICK},
        {"op": "toggle", "tick": TICK},
    ],
)
def test_a_malformed_tick_is_refused(
    editor_client: TestClient, store: Store, body: dict[str, Any]
) -> None:
    roast = store.add_recipe(ROAST)
    planned(editor_client, place(roast))

    response = editor_client.post(f"/api/weeks/{MONDAY}/ticks", json=body, headers=EDITOR)

    assert response.status_code == 422
    assert read_week(editor_client)["grocery_ticks"] == []


def test_a_tick_on_a_path_that_isnt_a_real_monday_is_refused(editor_client: TestClient) -> None:
    assert tick(editor_client, monday="2026-11-03").status_code == 422


@pytest.mark.parametrize("op", ["tick", "untick"])
def test_visitors_cant_tick(
    editor_client: TestClient, api_store: Store, monkeypatch: pytest.MonkeyPatch, op: str
) -> None:
    monkeypatch.setattr(api_store.client, "update_item", fail)

    response = tick(editor_client, op=op, headers={})

    assert response.status_code == 403
    assert response.headers["cache-control"] == "no-store"


# Extras

PAPER_TOWELS = {"text": "Paper towels", "canonical_id": None, "store_category_id": "household"}
OLIVE_OIL = {"text": "2 L olive oil", "canonical_id": None, "store_category_id": "aisles"}
SYNTHETIC_CANONICAL = CanonicalIngredient(
    id="01K7EXTRA00000000000000001",
    name="synthetic oil",
    family="oil",
    store_category_id="aisles",
    version=1,
    schema_version=SCHEMA_VERSION,
)


def put_extra(
    editor_client: TestClient,
    extra_id: str = "extra-1",
    body: object = PAPER_TOWELS,
    monday: str = MONDAY,
    headers: dict[str, str] = EDITOR,
) -> Response:
    path = f"/api/weeks/{monday}/extras/{extra_id}"
    return editor_client.put(path, json=body, headers=headers)


def delete_extra(
    editor_client: TestClient,
    extra_id: str = "extra-1",
    monday: str = MONDAY,
    headers: dict[str, str] = EDITOR,
) -> Response:
    return editor_client.delete(f"/api/weeks/{monday}/extras/{extra_id}", headers=headers)


def added(editor_client: TestClient, extra_id: str = "extra-1", body: object = PAPER_TOWELS) -> Any:
    response = put_extra(editor_client, extra_id, body)
    assert response.status_code == 200
    return response.json()


def test_an_extra_is_added_to_a_plan_without_moving_its_version(
    editor_client: TestClient, store: Store
) -> None:
    roast = store.add_recipe(ROAST)
    plan = planned(editor_client, place(roast))

    response = put_extra(editor_client)

    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    assert response.json() == {
        **plan,
        "grocery_extras": {"extra-1": PAPER_TOWELS},
        "grocery_version": 1,
    }
    assert read_week(editor_client) == response.json()


def test_a_second_extra_keeps_the_first(editor_client: TestClient, store: Store) -> None:
    roast = store.add_recipe(ROAST)
    planned(editor_client, place(roast))
    added(editor_client)

    plan = added(editor_client, "extra-2", OLIVE_OIL)

    assert plan["grocery_extras"] == {"extra-1": PAPER_TOWELS, "extra-2": OLIVE_OIL}
    assert plan["version"] == 1


def test_a_week_holds_at_most_max_extras_but_one_at_the_cap_can_be_replaced(
    editor_client: TestClient, store: Store, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr("recipes.store.MAX_EXTRAS", 2)
    roast = store.add_recipe(ROAST)
    planned(editor_client, place(roast))
    added(editor_client)
    full = added(editor_client, "extra-2", OLIVE_OIL)

    over = put_extra(editor_client, "extra-3")
    replaced = put_extra(editor_client, "extra-2", PAPER_TOWELS)

    assert over.status_code == 422
    assert "2 Extras" in over.json()["detail"]
    assert read_week(editor_client) == {
        **full,
        "grocery_extras": {"extra-1": PAPER_TOWELS, "extra-2": PAPER_TOWELS},
        "grocery_version": 3,  # the refused Extra moved nothing
    }
    assert replaced.status_code == 200


def test_putting_an_extra_again_replaces_it_so_it_moves_category(
    editor_client: TestClient, store: Store
) -> None:
    roast = store.add_recipe(ROAST)
    planned(editor_client, place(roast))
    added(editor_client)
    added(editor_client, "extra-2", OLIVE_OIL)
    moved = {**PAPER_TOWELS, "store_category_id": "aisles"}

    plan = added(editor_client, "extra-1", moved)

    assert plan["grocery_extras"] == {"extra-1": moved, "extra-2": OLIVE_OIL}
    assert plan["version"] == 1


def test_an_extra_can_name_its_canonical_ingredient(
    editor_client: TestClient, store: Store
) -> None:
    roast = store.add_recipe(ROAST)
    planned(editor_client, place(roast))
    attributes = SYNTHETIC_CANONICAL.model_dump().items()
    serialize = TypeSerializer().serialize
    item = {**canonical_key(SYNTHETIC_CANONICAL.id), **{k: serialize(v) for k, v in attributes}}
    store.client.put_item(TableName=store.table, Item=item)
    matched = {**OLIVE_OIL, "canonical_id": SYNTHETIC_CANONICAL.id}

    assert added(editor_client, "extra-2", matched)["grocery_extras"] == {"extra-2": matched}


def test_the_text_is_trimmed(editor_client: TestClient, store: Store) -> None:
    roast = store.add_recipe(ROAST)
    planned(editor_client, place(roast))

    plan = added(editor_client, body={**PAPER_TOWELS, "text": "  Paper towels \n"})

    assert plan["grocery_extras"]["extra-1"]["text"] == "Paper towels"


def test_removing_an_extra_keeps_the_others_and_the_version(
    editor_client: TestClient, store: Store
) -> None:
    roast = store.add_recipe(ROAST)
    planned(editor_client, place(roast))
    added(editor_client)
    added(editor_client, "extra-2", OLIVE_OIL)

    response = delete_extra(editor_client)

    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    assert response.json()["grocery_extras"] == {"extra-2": OLIVE_OIL}
    assert response.json()["version"] == 1
    last = delete_extra(editor_client, "extra-2").json()
    assert last["grocery_extras"] == {}
    assert read_week(editor_client) == last


@pytest.mark.parametrize("first", [False, True])
def test_removing_an_extra_that_isnt_there_changes_nothing_not_even_the_grocery_version(
    editor_client: TestClient, store: Store, *, first: bool
) -> None:
    roast = store.add_recipe(ROAST)
    plan = planned(editor_client, place(roast))
    if first:
        plan = added(editor_client)

    response = delete_extra(editor_client, "extra-9")

    assert response.status_code == 200
    assert response.json() == plan


def test_every_tick_and_extra_write_moves_the_grocery_version_and_never_the_version(
    editor_client: TestClient, store: Store
) -> None:
    roast = store.add_recipe(ROAST)
    assert planned(editor_client, place(roast))["grocery_version"] == 0
    writes = [
        lambda: tick(editor_client),
        lambda: tick(editor_client, op="untick"),
        lambda: put_extra(editor_client),
        lambda: put_extra(editor_client, body=OLIVE_OIL),
        lambda: delete_extra(editor_client),
    ]

    for grocery_version, write in enumerate(writes, start=1):
        response = write()
        assert response.status_code == 200
        assert response.json()["grocery_version"] == grocery_version
        assert response.json()["version"] == 1

    item = stored_item(store)
    assert item is not None
    assert item["grocery_version"] == {"N": "5"}
    assert item["version"] == {"N": "1"}


def test_a_plan_write_keeps_the_grocery_version(editor_client: TestClient, store: Store) -> None:
    roast = store.add_recipe(ROAST)
    planned(editor_client, place(roast))
    ticked(editor_client)

    response = patch(editor_client, place(roast, day=1), version=1)

    assert response.json()["version"] == 2
    assert read_week(editor_client)["grocery_version"] == 1


def test_a_plan_write_after_extras_keeps_them_at_the_same_version(
    editor_client: TestClient, store: Store
) -> None:
    roast = store.add_recipe(ROAST)
    planned(editor_client, place(roast))
    added(editor_client)
    added(editor_client, "extra-2", OLIVE_OIL)
    delete_extra(editor_client, "extra-2")

    response = patch(editor_client, place(roast, day=1), version=1)

    assert response.status_code == 200
    assert response.json()["version"] == 2
    assert response.json()["grocery_extras"] == {"extra-1": PAPER_TOWELS}
    assert read_week(editor_client)["grocery_extras"] == {"extra-1": PAPER_TOWELS}


def test_two_phones_adding_extras_at_once_both_keep_theirs(
    editor_client: TestClient, api_store: Store, table: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    roast = api_store.add_recipe(ROAST)
    planned(editor_client, place(roast))
    other_phone = Store(table)
    extra = GroceryExtra.model_validate(OLIVE_OIL)
    race(api_store, monkeypatch, lambda: other_phone.set_grocery_extra(MONDAY, "extra-2", extra))

    added(editor_client)

    monkeypatch.undo()
    assert read_week(editor_client)["grocery_extras"] == {
        "extra-1": PAPER_TOWELS,
        "extra-2": OLIVE_OIL,
    }


def test_an_extra_lands_in_the_map_another_phone_made_just_before_it(
    editor_client: TestClient, api_store: Store, table: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    roast = api_store.add_recipe(ROAST)
    planned(editor_client, place(roast))
    other_phone = Store(table)
    extra = GroceryExtra.model_validate(OLIVE_OIL)
    update_item, calls = api_store.client.update_item, list[str]()

    def second_write_races(**kwargs: Any) -> Any:
        calls.append(kwargs["UpdateExpression"])
        if len(calls) == 2:  # the first found no map, so this one makes it: another phone wins
            other_phone.set_grocery_extra(MONDAY, "extra-2", extra)
        return update_item(**kwargs)

    monkeypatch.setattr(api_store.client, "update_item", second_write_races)

    added(editor_client)

    monkeypatch.undo()
    assert len(calls) == 3
    assert read_week(editor_client)["grocery_extras"] == {
        "extra-1": PAPER_TOWELS,
        "extra-2": OLIVE_OIL,
    }


def test_a_week_with_no_plan_cant_take_an_extra(editor_client: TestClient, store: Store) -> None:
    put = put_extra(editor_client)
    removed = delete_extra(editor_client)

    assert put.status_code == 404
    assert put.headers["cache-control"] == "no-store"
    assert removed.status_code == 404
    assert stored_item(store) is None


@pytest.mark.parametrize(
    "body",
    [
        {**PAPER_TOWELS, "store_category_id": "garden"},
        {**PAPER_TOWELS, "canonical_id": MISSING_ID},
        {**PAPER_TOWELS, "canonical_id": "not-a-ulid"},
        {**PAPER_TOWELS, "text": ""},
        {**PAPER_TOWELS, "text": "   "},
        {**PAPER_TOWELS, "text": "x" * 201},
        {**PAPER_TOWELS, "text": 1},
        {"text": "Paper towels", "canonical_id": None},
        {"canonical_id": None, "store_category_id": "household"},
        {**PAPER_TOWELS, "store_category_id": ""},
    ],
)
def test_a_malformed_extra_is_refused(
    editor_client: TestClient, store: Store, body: dict[str, Any]
) -> None:
    roast = store.add_recipe(ROAST)
    planned(editor_client, place(roast))

    response = put_extra(editor_client, body=body)

    assert response.status_code == 422
    assert read_week(editor_client)["grocery_extras"] == {}


@pytest.mark.parametrize("extra_id", ["has space", "a.b", "x" * 65, "é"])
def test_an_extra_id_off_the_pattern_is_refused(
    editor_client: TestClient, store: Store, extra_id: str
) -> None:
    roast = store.add_recipe(ROAST)
    planned(editor_client, place(roast))

    assert put_extra(editor_client, extra_id).status_code == 422
    assert delete_extra(editor_client, extra_id).status_code == 422
    assert read_week(editor_client)["grocery_extras"] == {}


def test_an_extra_on_a_path_that_isnt_a_real_monday_is_refused(
    editor_client: TestClient,
) -> None:
    assert put_extra(editor_client, monday="2026-11-03").status_code == 422
    assert delete_extra(editor_client, monday="2026-11-03").status_code == 422


def test_visitors_cant_add_or_remove_extras(
    editor_client: TestClient, api_store: Store, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(api_store.client, "update_item", fail)

    put = put_extra(editor_client, headers={})
    removed = delete_extra(editor_client, headers={})

    assert put.status_code == 403
    assert put.headers["cache-control"] == "no-store"
    assert removed.status_code == 403
    assert removed.headers["cache-control"] == "no-store"
