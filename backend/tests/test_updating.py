"""Updating: while the table's Updating item is there, the API refuses every write and says so."""

from typing import TYPE_CHECKING, Any

import boto3
import pytest
from conftest import EDITOR
from fake_web import page
from fastapi.routing import _IncludedRouter

from recipes.api import create_app, refuse_while_updating
from recipes.ingest import parse
from recipes.models import SCHEMA_VERSION, QueuedIngest
from recipes.seed import RECIPES

if TYPE_CHECKING:
    from collections.abc import Iterable, Iterator

    from fastapi.testclient import TestClient

    from recipes.store import Store

MONDAY = "2026-11-02"
INGEST_ID = "01K7Q000000000000000000001"
URL = "https://plateful.test/updating-soup"
SOURCE = {
    "kind": "website",
    "url": URL,
    "site_name": "Plateful Test Kitchen",
    "captured_at": "2026-10-01T12:00:00Z",
}
TICK = "c:01K7AAAAAAAAAAAAAAAAAAAAAA|count:2"
PAPER_TOWELS = {"text": "Paper towels", "canonical_id": None, "store_category_id": "household"}


def items(table: str) -> list[dict[str, Any]]:
    """Every item in the table but the Updating item itself, in key order."""
    scanned = boto3.client("dynamodb").scan(TableName=table, ConsistentRead=True)["Items"]
    kept = [item for item in scanned if item["PK"]["S"] != "META#updating"]
    return sorted(kept, key=lambda item: (item["PK"]["S"], item["SK"]["S"]))


@pytest.fixture
def planned(editor_client: TestClient, api_store: Store) -> str:
    """A week with a recipe on its plan and a waiting Queued Ingest; returns the recipe's id."""
    recipe = api_store.add_recipe(RECIPES[0])
    body = {"version": 0, "operations": [{"op": "place", "day": 0, "recipe_id": recipe.id}]}
    assert editor_client.patch(f"/api/weeks/{MONDAY}", json=body, headers=EDITOR).is_success
    api_store.queue_ingest(
        QueuedIngest.model_validate(
            {
                "schema_version": SCHEMA_VERSION,
                "id": INGEST_ID,
                "source": {**SOURCE, "url": "https://plateful.test/queued-soup"},
                "dedupe_key": "https://plateful.test/queued-soup",
                "state": "waiting",
                "reason": "blocked",
                "queued_at": "2026-10-01T12:00:00Z",
            }
        )
    )
    return recipe.id


def new_recipe() -> dict[str, Any]:
    original = parse(page("json-ld-recipe.html"), URL).original
    return {"source": SOURCE, "original": original.model_dump(mode="json")}


WRITES: list[tuple[str, str, Any]] = [
    ("POST", f"/api/weeks/{MONDAY}/ticks", {"op": "tick", "tick": TICK}),
    ("PUT", f"/api/weeks/{MONDAY}/extras/extra-1", PAPER_TOWELS),
    ("PATCH", f"/api/weeks/{MONDAY}", "place on Tuesday"),
    ("POST", "/api/recipes", "new recipe"),
    ("PATCH", "/api/kitchen-settings", "rename Household"),
    ("DELETE", f"/api/queued-ingests/{INGEST_ID}", None),
]


def body_for(api_store: Store, recipe_id: str, body: Any) -> Any:
    if body == "place on Tuesday":
        operation = {"op": "place", "day": 1, "recipe_id": recipe_id}
        return {"version": api_store.week_plan(MONDAY).version, "operations": [operation]}
    if body == "new recipe":
        return new_recipe()
    if body == "rename Household":
        operation = {"op": "rename", "id": "household", "name": "Home"}
        return {"version": api_store.kitchen_settings().version, "operations": [operation]}
    return body


@pytest.mark.parametrize("write", WRITES, ids=[f"{method} {path}" for method, path, _ in WRITES])
def test_a_write_is_refused_while_updating_and_taken_once_it_ends(
    editor_client: TestClient,
    api_store: Store,
    table: str,
    planned: str,
    write: tuple[str, str, Any],
) -> None:
    method, path, body = write
    sent = body_for(api_store, planned, body)
    api_store.begin_updating()
    before = items(table)

    refused = editor_client.request(method, path, json=sent, headers=EDITOR)

    assert refused.status_code == 503
    assert refused.json() == {"detail": "updating"}
    assert refused.headers["retry-after"] == "60"
    assert refused.headers["cache-control"] == "no-store"
    assert items(table) == before

    api_store.end_updating()
    taken = editor_client.request(method, path, json=sent, headers=EDITOR)

    assert taken.is_success, taken.text


def test_a_visitors_write_while_updating_is_still_refused_for_want_of_an_editor(
    editor_client: TestClient, api_store: Store
) -> None:
    api_store.begin_updating()

    response = editor_client.post(f"/api/weeks/{MONDAY}/ticks", json={"op": "tick", "tick": TICK})

    assert response.status_code == 403


@pytest.mark.parametrize(
    "path",
    ["/api/sync", "/api/collection", f"/api/weeks/{MONDAY}", "/api/queued-ingests"],
)
def test_reads_stay_open_while_updating(
    editor_client: TestClient, api_store: Store, planned: str, path: str
) -> None:
    del planned
    api_store.begin_updating()

    response = editor_client.get(path, headers=EDITOR)

    assert response.status_code in {200, 307}, response.text


def _endpoints(routes: Iterable[Any]) -> Iterator[Any]:
    """Every endpoint under `routes`, as served: an included router's routes carry its prefix
    and the dependencies it was included with."""
    for route in routes:
        if isinstance(route, _IncludedRouter):
            yield from _endpoints(route.effective_candidates())
        elif getattr(route, "dependant", None) is not None:
            yield route


def test_every_write_route_but_signing_in_and_out_is_refused_while_updating() -> None:
    app = create_app()
    writes = [r for r in _endpoints(app.routes) if (r.methods or set()) - {"GET", "HEAD"}]

    assert len(writes) > 20
    for route in writes:
        guarded = any(d.call is refuse_while_updating for d in route.dependant.dependencies)
        assert guarded == (route.path != "/api/session"), (route.methods, route.path)
