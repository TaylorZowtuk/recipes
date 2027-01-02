"""Schema migrations: the upgrade chain, and `run` taking the table to this code's schema version
inside the Updating window."""

from typing import TYPE_CHECKING, Any

import boto3
import pytest
from boto3.dynamodb.types import TypeDeserializer
from botocore.exceptions import ClientError

from recipes import migrate
from recipes.store import SCHEMA_KEY, UPDATING_KEY, SchemaMismatch

if TYPE_CHECKING:
    from collections.abc import Callable

    from types_boto3_dynamodb import DynamoDBClient

    from recipes.store import Item


def _v1_to_v2(item: dict[str, Any]) -> dict[str, Any]:
    item["title"] = item.pop("name")
    return item


def _v2_to_v3(item: dict[str, Any]) -> dict[str, Any]:
    # Reads the field the first step wrote, so it only works when the steps run in order.
    item["title"] = f"{item['title']} (v3)"
    return item


CHAIN: dict[int, Callable[[dict[str, Any]], dict[str, Any]]] = {1: _v1_to_v2, 2: _v2_to_v3}
PUT_UNITS = 30.0
WRITES = {"put_item", "update_item", "delete_item", "transact_write_items", "batch_write_item"}


class Recorder:
    """The moto client, counting writes, failing the write after `fail_after` of them, and
    calling `before_put` with each item just before it is put, and throttling the first put of an
    item when `throttle_first_put`. A put that asks for its capacity is answered as costing
    `PUT_UNITS`."""

    def __init__(
        self,
        client: DynamoDBClient,
        fail_after: int | None = None,
        before_put: Callable[[Item], None] | None = None,
        *,
        throttle_first_put: bool = False,
    ) -> None:
        self.client = client
        self.fail_after = fail_after
        self.before_put = before_put
        self.throttle_first_put = throttle_first_put
        self.calls: list[str] = []
        self.updating_at_first_scan: bool | None = None

    def __getattr__(self, name: str) -> Any:
        method = getattr(self.client, name)

        def call(**kwargs: Any) -> Any:
            if name == "scan" and self.updating_at_first_scan is None:
                found = self.client.get_item(TableName=kwargs["TableName"], Key=UPDATING_KEY)
                self.updating_at_first_scan = "Item" in found
            if name == "put_item" and self.fail_after is not None and self.puts == self.fail_after:
                msg = "synthetic failure partway through"
                raise RuntimeError(msg)
            if name == "put_item" and self.before_put is not None:
                self.before_put(kwargs["Item"])
            if self.throttle_first_put and kwargs.get("Item", {}).get("PK", {}).get(
                "S", ""
            ).startswith("TEST#"):
                self.throttle_first_put = False
                self.calls.append("throttled")
                raise ClientError(
                    {"Error": {"Code": "ProvisionedThroughputExceededException", "Message": ""}},
                    "PutItem",
                )
            self.calls.append(name)
            answer = method(**kwargs)
            if name == "put_item" and kwargs.get("ReturnConsumedCapacity") == "TOTAL":
                return {**answer, "ConsumedCapacity": {"CapacityUnits": PUT_UNITS}}
            return answer

        return call

    @property
    def puts(self) -> int:
        return self.calls.count("put_item")

    @property
    def writes(self) -> list[str]:
        return [name for name in self.calls if name in WRITES]


def seed(table: str, *, stored: int = 1, items: int = 5) -> DynamoDBClient:
    """META#schema at `stored`, `items` synthetic items at v1, one already at v3 and the Updating
    window's own kind of item: one without a schema version."""
    client = boto3.client("dynamodb")
    client.put_item(TableName=table, Item={**SCHEMA_KEY, "schema_version": {"N": str(stored)}})
    for n in range(items):
        client.put_item(
            TableName=table,
            Item={
                "PK": {"S": f"TEST#{n}"},
                "SK": {"S": "TEST"},
                "schema_version": {"N": "1"},
                "name": {"S": f"Synthetic soup {n}"},
                "tags": {"SS": ["synthetic-a", "synthetic-b"]},
                "portions": {"N": "2.5"},
            },
        )
    client.put_item(
        TableName=table,
        Item={
            "PK": {"S": "TEST#current"},
            "SK": {"S": "TEST"},
            "schema_version": {"N": "3"},
            "title": {"S": "Already current"},
        },
    )
    client.put_item(TableName=table, Item={"PK": {"S": "TEST#plain"}, "SK": {"S": "TEST"}})
    return client


def plain(client: DynamoDBClient, table: str) -> dict[str, dict[str, Any]]:
    scanned = client.scan(TableName=table, ConsistentRead=True)["Items"]
    out: dict[str, dict[str, Any]] = {}
    for item in scanned:
        out[item["PK"].get("S", "")] = {
            k: TypeDeserializer().deserialize(v) for k, v in item.items()
        }
    return out


def run(client: Any, table: str, sleeps: list[float]) -> int:
    return migrate.run(
        client, table, to=3, chain=CHAIN, drain_seconds=45, page_items=2, sleep=sleeps.append
    )


# The upgrade chain


def test_upgrade_applies_each_step_in_order_and_sets_the_version() -> None:
    item = {"PK": "TEST#1", "SK": "TEST", "schema_version": 1, "name": "Synthetic soup"}

    upgraded = migrate.upgrade(item, to=3, chain=CHAIN)

    assert upgraded == {
        "PK": "TEST#1",
        "SK": "TEST",
        "schema_version": 3,
        "title": "Synthetic soup (v3)",
    }
    assert item["name"] == "Synthetic soup", "the item passed in is left as it was"


def test_upgrade_from_a_middle_version_runs_only_the_later_steps() -> None:
    item = {"schema_version": 2, "title": "Synthetic stew"}

    assert migrate.upgrade(item, to=3, chain=CHAIN) == {
        "schema_version": 3,
        "title": "Synthetic stew (v3)",
    }


def test_upgrade_leaves_an_item_at_the_target_untouched() -> None:
    item = {"schema_version": 3, "title": "Already current"}

    assert migrate.upgrade(item, to=3, chain=CHAIN) == item


def test_upgrade_refuses_an_item_newer_than_the_target() -> None:
    with pytest.raises(ValueError, match="newer"):
        migrate.upgrade({"schema_version": 4}, to=3, chain=CHAIN)


def test_the_chain_reaches_this_codes_schema_version() -> None:
    assert set(migrate.UPGRADES) == set(range(1, migrate.SCHEMA_VERSION))


# 2 to 3: the servings in a stored yield's text


def v2_recipe(text: str, servings: str | None = None) -> Item:
    """A synthetic recipe item at v2, as DynamoDB holds it."""
    stored: Any = {"NULL": True} if servings is None else {"N": servings}
    return {
        "PK": {"S": "RECIPE#1"},
        "SK": {"S": "RECIPE"},
        "schema_version": {"N": "2"},
        "version": {"N": "7"},
        "original": {"M": {"yield": {"M": {"text": {"S": text}, "servings": stored}}}},
    }


@pytest.mark.parametrize(
    ("text", "before", "after"),
    [
        ("Serves 4", None, "4"),
        ("4-5 servings", None, "4.5"),
        ("24 cookies", None, None),
        ("24 cookies", "24", "24"),
        ("Serves 4", "6", "6"),
        ("Serves 4", "0", "0"),
    ],
)
def test_a_recipe_without_servings_gains_those_its_yield_gives(
    text: str, before: str | None, after: str | None
) -> None:
    upgraded = migrate.upgraded_item(v2_recipe(text, before), to=3)

    assert upgraded == {**v2_recipe(text, after), "schema_version": {"N": "3"}}


def test_a_schema_1_recipe_gains_its_servings_through_the_chain() -> None:
    old: Item = {**v2_recipe("Serves 4"), "schema_version": {"N": "1"}}

    assert migrate.upgraded_item(old, to=3) == {
        **v2_recipe("Serves 4", "4"),
        "schema_version": {"N": "3"},
    }


@pytest.mark.parametrize(
    "item",
    [
        {**v2_recipe("Serves 4"), "PK": {"S": "CARD"}},
        {"PK": {"S": "RECIPE#1"}, "schema_version": {"N": "2"}},
        {
            "PK": {"S": "RECIPE#1"},
            "schema_version": {"N": "2"},
            "original": {"M": {"yield": {"NULL": True}}},
        },
    ],
    ids=["not a recipe", "no Original", "no yield"],
)
def test_any_other_item_only_changes_its_schema_version(item: Item) -> None:
    assert migrate.upgraded_item(item, to=3) == {**item, "schema_version": {"N": "3"}}


# run


def test_run_upgrades_every_older_item_then_bumps_the_schema_last(table: str) -> None:
    client = Recorder(seed(table))
    sleeps: list[float] = []

    assert run(client, table, sleeps) == 5

    items = plain(client.client, table)
    for n in range(5):
        assert items[f"TEST#{n}"]["schema_version"] == 3
        assert items[f"TEST#{n}"]["title"] == f"Synthetic soup {n} (v3)"
        assert "name" not in items[f"TEST#{n}"]
        assert items[f"TEST#{n}"]["tags"] == {"synthetic-a", "synthetic-b"}
    assert items["TEST#current"]["title"] == "Already current"
    assert "schema_version" not in items["TEST#plain"]
    assert items["META#schema"]["schema_version"] == 3
    assert client.writes == ["put_item"] * 6 + ["update_item"], "the window, 5 items, the schema"
    assert client.updating_at_first_scan, "the window is on before the Scan starts"
    assert "META#updating" in items, "the window stays on until `end`"

    migrate.end(client.client, table)

    assert "META#updating" not in plain(client.client, table)


def test_run_waits_out_writes_in_flight_before_scanning_and_paces(table: str) -> None:
    client = Recorder(seed(table))
    sleeps: list[float] = []

    run(client, table, sleeps)

    assert sleeps[0] == 45, "the drain wait comes first, through the injected sleep"
    assert len(sleeps) > 1 + 5, "every page is paced"
    assert sleeps.count(PUT_UNITS / migrate.WRITE_UNITS) == 5, "every write is paced by its cost"


def test_the_window_is_open_while_writes_in_flight_are_waited_out(table: str) -> None:
    client = seed(table)
    updating: list[bool] = []

    def sleep(_: float) -> None:
        updating.append("Item" in client.get_item(TableName=table, Key=UPDATING_KEY))

    migrate.run(client, table, to=3, chain=CHAIN, sleep=sleep)

    assert updating[0], "a write the API starts during the wait is already refused"


def test_the_default_drain_outlasts_the_apis_timeout() -> None:
    assert migrate.DRAIN_SECONDS > migrate.API_TIMEOUT_SECONDS


def test_a_run_that_fails_partway_resumes_where_it_stopped(table: str) -> None:
    failing = Recorder(seed(table), fail_after=1 + 2)  # the window, then two items

    with pytest.raises(RuntimeError, match="partway"):
        run(failing, table, [])

    items = plain(failing.client, table)
    assert items["META#schema"]["schema_version"] == 1, "unbumped until every item is upgraded"
    assert sum(items[f"TEST#{n}"]["schema_version"] == 3 for n in range(5)) == 2
    assert "META#updating" in items

    again = Recorder(failing.client)
    assert run(again, table, []) == 3
    items = plain(again.client, table)
    assert all(items[f"TEST#{n}"]["title"] == f"Synthetic soup {n} (v3)" for n in range(5))
    assert items["META#schema"]["schema_version"] == 3


def test_an_item_upgraded_by_another_run_since_the_scan_is_not_overwritten(table: str) -> None:
    client = seed(table, items=1)
    raced: list[str] = []

    def another_run_upgrades_it_first(item: Item) -> None:
        if item["PK"] != {"S": "TEST#0"} or raced:
            return
        raced.append("TEST#0")
        client.put_item(
            TableName=table,
            Item={
                "PK": {"S": "TEST#0"},
                "SK": {"S": "TEST"},
                "schema_version": {"N": "3"},
                "title": {"S": "Written by another run"},
            },
        )

    assert run(Recorder(client, before_put=another_run_upgrades_it_first), table, []) == 0

    assert raced == ["TEST#0"], "the Scan saw TEST#0 at v1, and the put raced the other run"
    items = plain(client, table)
    assert items["TEST#0"]["title"] == "Written by another run"
    assert items["META#schema"]["schema_version"] == 3


def test_a_throttled_put_backs_off_and_is_retried(table: str) -> None:
    client: Any = Recorder(seed(table, items=1), throttle_first_put=True)

    def sleep(seconds: float) -> None:
        client.calls.append("sleep")

    assert (
        migrate.run(client, table, to=3, chain=CHAIN, drain_seconds=45, page_items=2, sleep=sleep)
        == 1
    )

    calls = client.calls
    at = calls.index("throttled")
    assert calls[at : at + 3] == ["throttled", "sleep", "put_item"], "it backed off, then retried"
    assert plain(client.client, table)["TEST#0"]["schema_version"] == 3


def test_nothing_to_migrate_opens_no_window(table: str) -> None:
    client = Recorder(seed(table, stored=3))

    assert run(client, table, []) == 0

    assert client.writes == []
    assert "META#updating" not in plain(client.client, table)


def test_a_fresh_table_without_a_schema_has_nothing_to_migrate(table: str) -> None:
    client = Recorder(boto3.client("dynamodb"))

    assert run(client, table, []) == 0

    assert client.writes == []


def test_a_table_newer_than_the_code_is_refused(table: str) -> None:
    client = Recorder(seed(table, stored=4))

    with pytest.raises(SchemaMismatch, match="newer"):
        run(client, table, [])

    assert client.writes == []


def test_end_with_no_window_open_is_fine(table: str) -> None:
    migrate.end(boto3.client("dynamodb"), table)

    assert plain(boto3.client("dynamodb"), table) == {}


def test_main_runs_and_ends_against_the_named_table(
    table: str, capsys: pytest.CaptureFixture[str]
) -> None:
    seed(table, stored=migrate.SCHEMA_VERSION)
    boto3.client("dynamodb").put_item(TableName=table, Item=UPDATING_KEY)

    migrate.main(["run", "--table", table])
    assert "nothing to migrate" in capsys.readouterr().err

    migrate.main(["end", "--table", table])
    assert "META#updating" not in plain(boto3.client("dynamodb"), table)


def test_main_exits_with_the_reason_when_the_table_is_newer(table: str) -> None:
    seed(table, stored=migrate.SCHEMA_VERSION + 1)

    with pytest.raises(SystemExit, match="newer"):
        migrate.main(["run", "--table", table])
