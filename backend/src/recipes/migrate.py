"""Schema migrations: take the table from the schema version in `META#schema` to this code's
SCHEMA_VERSION, through the upgrade chain, while the table is Updating.

The deploy runs it around the apply, with the stack's deploy role:

uv run python -m recipes.migrate run --table <table>   (before the new API deploys)
uv run python -m recipes.migrate end --table <table>   (after it has)
"""

import argparse
import copy
import sys
import time
from decimal import Decimal
from typing import TYPE_CHECKING, Any, cast

import boto3
from boto3.dynamodb.types import TypeDeserializer, TypeSerializer
from botocore.exceptions import ClientError

from recipes.backup import retry_throttled, scan_pages
from recipes.models import SCHEMA_VERSION
from recipes.servings import servings_in
from recipes.store import SCHEMA_KEY, SchemaMismatch, Store

if TYPE_CHECKING:
    from collections.abc import Callable, Mapping

    from types_boto3_dynamodb import DynamoDBClient
    from types_boto3_dynamodb.type_defs import (
        DeleteItemOutputTypeDef,
        PutItemInputTypeDef,
        PutItemOutputTypeDef,
    )

    from recipes.store import Item

type Upgrade = Callable[[dict[str, Any]], dict[str, Any]]


def _fill_servings(item: dict[str, Any]) -> dict[str, Any]:
    """Give a recipe whose Original's yield has text but no servings those its text gives."""
    if not str(item.get("PK")).startswith("RECIPE#"):
        return item
    original = cast("dict[str, Any]", item.get("original") or {})
    recipe_yield = cast("dict[str, Any]", original.get("yield") or {})
    if recipe_yield and recipe_yield.get("servings") is None:
        servings = servings_in(recipe_yield["text"])
        if servings is not None:
            # DynamoDB takes numbers as Decimal, never float.
            recipe_yield["servings"] = Decimal(str(servings))
    return item


# The upgrade chain: UPGRADES[n] takes one item, as a plain deserialized dict, from version n to
# n + 1. To change the schema, bump SCHEMA_VERSION and add UPGRADES[SCHEMA_VERSION - 1]. Never
# remove a step: restoring an old Backup Snapshot upgrades its items through the whole chain.
UPGRADES: dict[int, Upgrade] = {
    # 1 to 2: a Week Plan entry's amount may be a Batch Size. Nothing stored changes, but a client
    # at 1 reads every entry as a scale, so the bump makes it reload.
    1: lambda item: item,
    # 2 to 3: ingest reads servings from a yield's text, so recipes already stored gain theirs.
    2: _fill_servings,
}

# The API Lambda's timeout (infra/modules/api's `timeout`): no write the API started before the
# Updating window opened can land later than this. The drain waits it out, plus a margin.
API_TIMEOUT_SECONDS = 30
DRAIN_SECONDS = API_TIMEOUT_SECONDS + 15
# Paced against the smallest stack's table (5 read and 5 write units today): the API still serves
# reads during the window, so the Scan takes under half the reads; nothing else writes while
# Updating. The nightly Backup Snapshot (10:00 UTC, which may use all of staging's read units) can
# overlap a migration; that only slows both, as each backs off when throttled.
READ_UNITS = 2.0
WRITE_UNITS = 4.0

_serializer = TypeSerializer()
_deserializer = TypeDeserializer()


def upgrade(
    item: Mapping[str, Any], to: int = SCHEMA_VERSION, chain: Mapping[int, Upgrade] = UPGRADES
) -> dict[str, Any]:
    """A copy of `item` taken step by step through `chain` to version `to`; an item already at
    `to` comes back unchanged.
    """
    upgraded = copy.deepcopy(dict(item))
    version = int(upgraded["schema_version"])
    if version > to:
        msg = f"The item is at schema version {version}, newer than {to}"
        raise ValueError(msg)
    while version < to:
        upgraded = chain[version](upgraded)
        version += 1
        upgraded["schema_version"] = version
    return upgraded


def run(
    client: DynamoDBClient,
    table: str,
    *,
    to: int = SCHEMA_VERSION,
    chain: Mapping[int, Upgrade] = UPGRADES,
    drain_seconds: float = DRAIN_SECONDS,
    read_units: float = READ_UNITS,
    write_units: float = WRITE_UNITS,
    sleep: Callable[[float], None] = time.sleep,
    page_items: int | None = None,
) -> int:
    """Upgrade every item below `to`, then bump `META#schema`; return how many were upgraded.

    A missing `META#schema` (a fresh stack, which the API bootstraps) or one at `to` needs
    nothing and opens no window. One newer than `to` raises SchemaMismatch, writing nothing.
    """
    store = Store(table, client, sleep=sleep)
    stored = store.schema_version()
    if stored is None or stored == to:
        at = "no schema version yet" if stored is None else f"schema version {stored}"
        _say(f"{table} is at {at}: nothing to migrate")
        return 0
    if stored > to:
        msg = f"{table} is at schema version {stored}, newer than this code's {to}"
        raise SchemaMismatch(msg)

    # The window stays on until `end`, after the new API has deployed. Once META#schema is
    # bumped the old API refuses to cold-start, and the new one isn't live yet, so neither must
    # be asked to write.
    open_window(store, sleep, drain_seconds)

    upgraded = scanned = 0
    for page in scan_pages(client, table, read_units, sleep=sleep, page_items=page_items):
        for item in page:
            scanned += 1
            if _is_schema(item) or "schema_version" not in item:
                continue
            old = int(item["schema_version"].get("N", ""))
            if old >= to:
                continue
            if _write(
                client,
                table,
                upgraded_item(item, to, chain),
                old,
                write_units=write_units,
                sleep=sleep,
            ):
                upgraded += 1
        _say(f"scanned {scanned} items, upgraded {upgraded}")

    store.set_schema_version(stored, to)
    _say(f"{table} is at schema version {to}: {upgraded} items upgraded from {stored}")
    return upgraded


def open_window(
    store: Store, sleep: Callable[[float], None], drain_seconds: float = DRAIN_SECONDS
) -> None:
    """Make the table Updating, if it isn't already, and wait until every write started before
    then has landed."""
    store.begin_updating()
    _say(f"{store.table} is Updating; waiting {drain_seconds:g} s for writes in flight")
    sleep(drain_seconds)


def _is_schema(item: Item) -> bool:
    return item["PK"] == SCHEMA_KEY["PK"] and item["SK"] == SCHEMA_KEY["SK"]


def upgraded_item(
    item: Item, to: int = SCHEMA_VERSION, chain: Mapping[int, Upgrade] = UPGRADES
) -> Item:
    """`upgrade` for an item in DynamoDB's attribute-value form."""
    plain = {name: _deserializer.deserialize(value) for name, value in item.items()}
    return {name: _serializer.serialize(value) for name, value in upgrade(plain, to, chain).items()}


def _write(
    client: DynamoDBClient,
    table: str,
    item: Item,
    old: int,
    *,
    write_units: float,
    sleep: Callable[[float], None],
) -> bool:
    """Put the upgraded item if it is still at `old`, paced to `write_units`. False when it
    was upgraded since the Scan, as by another run.
    """
    request: PutItemInputTypeDef = {
        "TableName": table,
        "Item": item,
        "ConditionExpression": "schema_version = :old",
        "ExpressionAttributeValues": {":old": {"N": str(old)}},
        "ReturnConsumedCapacity": "TOTAL",
    }
    try:
        paced_write(lambda: client.put_item(**request), write_units, sleep)
    except ClientError as error:
        if error.response.get("Error", {}).get("Code") == "ConditionalCheckFailedException":
            return False
        raise
    return True


def paced_write(
    call: Callable[[], PutItemOutputTypeDef | DeleteItemOutputTypeDef],
    write_units: float,
    sleep: Callable[[float], None],
) -> None:
    """Make one write, retried while throttled, then sleep to keep to `write_units` per second.
    The write must ask for its consumed capacity."""
    response = retry_throttled(call, sleep)
    sleep(response.get("ConsumedCapacity", {}).get("CapacityUnits", 1.0) / write_units)


def end(client: DynamoDBClient, table: str) -> None:
    """Close the Updating window, if one is open."""
    Store(table, client).end_updating()
    _say(f"{table} is no longer Updating")


def _say(message: str) -> None:
    print(f"migrate: {message}", file=sys.stderr, flush=True)


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(prog="python -m recipes.migrate", description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    run_command = commands.add_parser(
        "run", help="open the Updating window and upgrade the table to this code's version"
    )
    end_command = commands.add_parser("end", help="close the Updating window")
    for command in (run_command, end_command):
        command.add_argument("--table", required=True, help="the stack's DynamoDB table")
    run_command.add_argument("--drain-seconds", type=float, default=DRAIN_SECONDS)
    run_command.add_argument("--read-units", type=float, default=READ_UNITS)
    run_command.add_argument("--write-units", type=float, default=WRITE_UNITS)
    args = parser.parse_args(argv)
    client = boto3.client("dynamodb")
    if args.command == "end":
        end(client, args.table)
        return
    try:
        run(
            client,
            args.table,
            drain_seconds=args.drain_seconds,
            read_units=args.read_units,
            write_units=args.write_units,
        )
    except SchemaMismatch as mismatch:
        sys.exit(str(mismatch))


if __name__ == "__main__":
    main()
