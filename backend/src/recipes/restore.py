"""Restores from a Backup Snapshot in the stack's backup bucket.

`item` puts one recipe or one Week Plan back as the snapshot has it, upgraded to this code's
schema version, at versions above any the stack has served:

uv run python -m recipes.restore item --table <table> --bucket <backup bucket> \
    --snapshot <snapshot key> (--recipe <recipe id> | --week <Monday>)

`all` makes staging's table hold what a prod snapshot does, and copies the images its bucket lacks.
A Week Plan the snapshot lacks is emptied, not deleted, so its versions never go back. The table is
Updating meanwhile, and stays so if the restore fails: a rerun starts it again. Paced to the table's
capacity, so it can take over an hour:

uv run python -m recipes.restore all --table plateful-staging --bucket <prod's backup bucket> \
    --snapshot <snapshot key> --images-bucket <staging's images bucket>

Its output may be public, so it shows only ids, Mondays, versions, error kinds and snapshot keys:
never an item's content, nor another error's message, which can quote it.
"""

import argparse
import gzip
import json
import logging
import signal
import sys
import time
import zlib
from typing import TYPE_CHECKING, Any, NamedTuple

import boto3
from botocore.exceptions import ClientError
from pydantic import ValidationError

from recipes.backup import FORMAT, VERSION, copy_new_images, scan_pages
from recipes.migrate import READ_UNITS, WRITE_UNITS, open_window, paced_write, upgraded_item
from recipes.models import SCHEMA_VERSION, CollectionMeta, QueuedIngest, Recipe, SourceGuard
from recipes.store import (
    COLLECTION_KEY,
    FAVORITE_SITES_KEY,
    KITCHEN_KEY,
    SCHEMA_KEY,
    UPDATING_KEY,
    SchemaMismatch,
    SourceHeld,
    Store,
    TableUpdating,
    VersionConflict,
    empty_week,
    is_wording_key,
    parsed,
    recipe_items,
    recipe_key,
    restored_recipe,
    source_guard_item,
    stored_number,
    week_item,
    week_key,
)

if TYPE_CHECKING:
    from collections.abc import Callable

    from types_boto3_dynamodb import DynamoDBClient
    from types_boto3_s3 import S3Client

    from recipes.store import Item

type Key = tuple[str, str]

# The only table `all` writes: it deletes or empties whatever the snapshot lacks.
STAGING_TABLE = "plateful-staging"
PROGRESS_ITEMS = 25
# The Scan that verifies a load is eventually consistent, so the last writes are given time to show.
SETTLE_SECONDS = 5


class Refused(Exception):
    """The restore can't go on. Its message holds no item content."""


def snapshot_items(s3: S3Client, bucket: str, key: str) -> list[Item]:
    """The snapshot's items as DynamoDB had them, once the whole file is read and its checksum
    matches. Raises Refused if there's no such snapshot, it isn't one, or it's newer than this code.
    """
    try:
        body = s3.get_object(Bucket=bucket, Key=key)["Body"].read()
    except ClientError as error:
        if _code(error) != "NoSuchKey":
            raise
        msg = f"There is no snapshot {key}"
        raise Refused(msg) from None
    header: dict[str, Any]
    items: list[Item]
    try:
        header, *items = map(json.loads, gzip.decompress(body).splitlines())
        known = (header["format"], header["version"]) == (FORMAT, VERSION)
        version = int(header["schema_version"] or 0)
        for item in items:
            # The one item with no schema version, in a snapshot of a table that was Updating.
            if item != UPDATING_KEY:
                int(item["schema_version"]["N"])
    except OSError, EOFError, zlib.error, ValueError, KeyError, TypeError:
        raise _not_a_snapshot(key) from None
    if not known:
        raise _not_a_snapshot(key)
    _refuse_newer(key, version)
    return items


def _not_a_snapshot(key: str) -> Refused:
    return Refused(f"{key} isn't a Backup Snapshot this code can read")


def _refuse_newer(what: str, version: int) -> None:
    if version > SCHEMA_VERSION:
        msg = f"{what} is at schema version {version}, newer than this code's {SCHEMA_VERSION}"
        raise Refused(msg)


def current_item(item: Item) -> Item:
    """A snapshot's item upgraded to this code's schema version. Raises Refused if it's newer,
    without naming it, as a Source guard's key holds a URL.
    """
    _refuse_newer("An item in the snapshot", int(item["schema_version"]["N"]))
    return upgraded_item(item)


def _find(s3: S3Client, bucket: str, snapshot: str, key: Item, name: str) -> Item:
    for item in snapshot_items(s3, bucket, snapshot):
        if key.items() <= item.items():
            return current_item(item)
    msg = f"{snapshot} has no {name}"
    raise Refused(msg)


def _restore_item(args: argparse.Namespace) -> str:
    """Restore the item `args` names, and say what is now at which versions."""
    store = Store(args.table)
    s3 = boto3.client("s3")
    if args.recipe is not None:
        name = f"recipe {args.recipe}"
        item = _find(s3, args.bucket, args.snapshot, recipe_key(args.recipe), name)
        recipe = store.restore_recipe(item)
        at = f"version {recipe.version}, and the collection to the same version"
    else:
        name = f"Week Plan {args.week}"
        item = _find(s3, args.bucket, args.snapshot, week_key(args.week), name)
        week = store.restore_week_plan(item)
        at = f"version {week.version} and grocery version {week.grocery_version}"
    return f"Restored {name} from {args.snapshot} to {at}"


class _Snapshot(NamedTuple):
    """What a snapshot puts in the table, upgraded and valid: its recipes, and every other item
    but its cards, META items and the wordings no longer used. Its Source guards are rebuilt."""

    collection_version: int
    recipes: list[Recipe]
    others: list[Item]


def _whole_snapshot(s3: S3Client, bucket: str, key: str) -> _Snapshot:
    """The snapshot, once every item in it is known to be good. Raises Refused if it lacks an item
    the API can't serve without."""
    collection_version = 0
    recipes: list[Recipe] = []
    queued: list[QueuedIngest] = []
    others: list[Item] = []
    missing = {_key(needed) for needed in (COLLECTION_KEY, KITCHEN_KEY, FAVORITE_SITES_KEY)}
    for item in snapshot_items(s3, bucket, key):
        if _key(item)[0] == "CARD" or _key(item) in {_key(SCHEMA_KEY), _key(UPDATING_KEY)}:
            continue
        if _key(item)[0] == "WORDING" and not is_wording_key(_key(item)[1]):
            continue
        missing.discard(_key(item))
        current = current_item(item)
        match parsed(current):
            case CollectionMeta() as meta:
                collection_version = meta.collection_version
            case Recipe() as recipe:
                recipes.append(recipe)
            case SourceGuard():
                pass
            case QueuedIngest() as ingest:
                queued.append(ingest)
                others.append(current)
            case None:
                msg = f"{key} has an item of a kind this code doesn't know"
                raise Refused(msg)
            case _:
                others.append(current)
    if missing:
        msg = f"{key} has no {', '.join(sorted(pk for pk, _ in missing))}"
        raise Refused(msg)
    # A Scan isn't one moment, so two can claim one Source: the last here wins, which is a recipe
    # over a Queued Ingest, then the newest, as ids sort by when they were made.
    holders = [*sorted(queued, key=lambda q: q.id), *sorted(recipes, key=lambda r: r.id)]
    guards = {holder.dedupe_key: source_guard_item(holder) for holder in holders}
    return _Snapshot(collection_version, recipes, [*others, *guards.values()])


def _key(item: Item) -> Key:
    return item["PK"]["S"], item["SK"]["S"]


def _read_table(
    client: DynamoDBClient, table: str, sleep: Callable[[float], None]
) -> dict[Key, Item]:
    items: dict[Key, Item] = {}
    said = 0
    for page in scan_pages(client, table, READ_UNITS, sleep=sleep):
        items.update({_key(item): item for item in page})
        if len(items) >= said + PROGRESS_ITEMS:
            said = len(items)
            _say(f"read {said} items")
    return items


def _raised(item: Item, stored: Item | None) -> Item:
    """The snapshot's item with each version it has above both its own and the stored item's."""
    names = [name for name in ("version",) if name in item]
    if item["PK"]["S"].startswith("WEEK#"):
        names.append("grocery_version")
    versions = {
        name: {"N": str(max(stored_number(item, name), stored_number(stored, name)) + 1)}
        for name in names
    }
    return {**item, **versions}


def _load(
    client: DynamoDBClient, table: str, snapshot: _Snapshot, sleep: Callable[[float], None]
) -> str:
    """Make the table hold the snapshot's items, its rebuilt cards, and an empty plan for each
    stored week it lacks, and say what it holds.

    CloudFront keeps every versioned read for good, and reads stay open. So the counter first moves
    to a number nothing was served at, which every recipe takes too, and moves once more at the
    end, as the Collection may have been read, and kept, half loaded.
    """
    stored = _read_table(client, table, sleep)
    # A deleted recipe leaves no version behind, but the counter was never below one.
    served = 1 + max(
        snapshot.collection_version,
        *(recipe.version for recipe in snapshot.recipes),
        *(stored_number(item, "version") for item in stored.values()),
        stored_number(stored[_key(COLLECTION_KEY)], "collection_version"),
    )
    items = [
        item
        for recipe in snapshot.recipes
        for item in recipe_items(
            restored_recipe(recipe, stored.get(_key(recipe_key(recipe.id))), served)
        )
    ]
    # A phone keeps the plan with the higher version, so a week never goes back to 0.
    others = {_key(item) for item in snapshot.others}
    emptied = [
        week_item(empty_week(pk.removeprefix("WEEK#")))
        for pk, sk in sorted(stored)
        if pk.startswith("WEEK#") and (pk, sk) not in others
    ]
    items += [_raised(item, stored.get(_key(item))) for item in [*snapshot.others, *emptied]]
    metas = {_key(COLLECTION_KEY), _key(SCHEMA_KEY), _key(UPDATING_KEY)}
    expected = {_key(item) for item in items} | metas
    # Cards first, so none is ever left without its recipe.
    extra = sorted(stored.keys() - expected, key=lambda key: key[0] != "CARD")
    deletes: list[Item] = [{"PK": {"S": pk}, "SK": {"S": sk}} for pk, sk in extra]

    def put(item: Item) -> None:
        paced_write(
            lambda: client.put_item(TableName=table, Item=item, ReturnConsumedCapacity="TOTAL"),
            WRITE_UNITS,
            sleep,
        )

    def delete(key: Item) -> None:
        paced_write(
            lambda: client.delete_item(TableName=table, ReturnConsumedCapacity="TOTAL", Key=key),
            WRITE_UNITS,
            sleep,
        )

    def put_counter(version: int) -> None:
        put({**stored[_key(COLLECTION_KEY)], "collection_version": {"N": str(version)}})

    put_counter(served)
    _say(f"the collection is at version {served}")
    for done, item in enumerate(items, 1):
        put(item)
        if done % PROGRESS_ITEMS == 0 or done == len(items):
            _say(f"wrote {done} of {len(items)} items")
    for done, key in enumerate(deletes, 1):
        delete(key)
        if done % PROGRESS_ITEMS == 0 or done == len(deletes):
            _say(f"deleted {done} of {len(deletes)} items the snapshot lacks")
    put_counter(served + 1)

    _say("reading the table back")
    sleep(SETTLE_SECONDS)
    found = _read_table(client, table, sleep).keys()
    if found != expected:
        msg = (
            f"The table read back with {len(expected - found)} missing and "
            f"{len(found - expected)} extra items"
        )
        raise Refused(msg)
    return (
        f"{len(snapshot.recipes)} recipes at version {served}, {len(snapshot.others)} other items "
        f"and {len(emptied)} emptied Week Plans, with the collection at version {served + 1}"
    )


def _restore_all(args: argparse.Namespace, sleep: Callable[[float], None]) -> str:
    """Restore the whole snapshot `args` names into staging, and say what it now holds."""
    if args.table != STAGING_TABLE:
        msg = f"A whole snapshot goes only into {STAGING_TABLE}"
        raise Refused(msg)
    client = boto3.client("dynamodb")
    s3 = boto3.client("s3")
    store = Store(args.table, client, sleep=sleep)
    if store.schema_version() != SCHEMA_VERSION:
        msg = f"The table isn't at this code's schema version, {SCHEMA_VERSION}"
        raise Refused(msg)
    snapshot = _whole_snapshot(s3, args.bucket, args.snapshot)
    _say(f"{args.snapshot} has {len(snapshot.recipes)} recipes, and every item in it is valid")
    # A stored image never changes, so copying them needs no window and does no harm on its own.
    _say("copying the images staging lacks")
    _say(f"copied {copy_new_images(s3, args.bucket, args.images_bucket)} images")
    try:
        open_window(store, sleep)
        holds = _load(client, args.table, snapshot, sleep)
        store.end_updating()
    except (Exception, KeyboardInterrupt) as error:
        msg = f"{_reason(error)}. {args.table} is still Updating: rerun the restore to finish it"
        raise Refused(msg) from None
    return f"Restored {args.snapshot} into {args.table}: {holds}"


def _say(message: str) -> None:
    print(f"restore: {message}", file=sys.stderr, flush=True)


def _code(error: ClientError) -> str:
    return error.response.get("Error", {}).get("Code", "")


def _reason(error: BaseException) -> str:
    """Why the restore failed, in words that can't hold any item's content."""
    match error:
        case Refused() | SourceHeld() | SchemaMismatch():
            return str(error)
        case TableUpdating():
            return (
                "The table is Updating: rerun once its Schema Migration has ended or, if a Backup "
                "Drill failed on staging, rerun the Backup Drill first"
            )
        case VersionConflict():
            return "Something changed during the restore: rerun it"
        case ValidationError():
            # Only the model's own field names: deeper locations can hold a map's keys.
            fields = sorted({str(e["loc"][0]) for e in error.errors() if e["loc"]})
            return f"The {error.title} isn't valid: {', '.join(fields) or 'as a whole'}"
        case ClientError():
            return f"AWS refused {error.operation_name}: {_code(error)}"
        case _:
            return f"Unexpected {type(error).__name__}"


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(prog="python -m recipes.restore", description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    item_command = commands.add_parser("item", help="restore one recipe or one Week Plan")
    item_command.add_argument("--table", required=True, help="the stack's DynamoDB table")
    item_command.add_argument("--bucket", required=True, help="the stack's backup bucket")
    item_command.add_argument("--snapshot", required=True, help="the snapshot's key in the bucket")
    which = item_command.add_mutually_exclusive_group(required=True)
    which.add_argument("--recipe", help="the recipe's id")
    which.add_argument("--week", help="the Week Plan's Monday, as YYYY-MM-DD")
    all_command = commands.add_parser("all", help="load a whole prod snapshot into staging")
    all_command.add_argument("--table", required=True, help=f"always {STAGING_TABLE}")
    all_command.add_argument("--bucket", required=True, help="prod's backup bucket")
    all_command.add_argument("--snapshot", required=True, help="the snapshot's key in the bucket")
    all_command.add_argument("--images-bucket", required=True, help="staging's images bucket")
    args = parser.parse_args(argv)
    # A library's log line could name a bucket or quote an item, and warnings go to stderr.
    logging.disable()
    # scripts/restore.sh passes Ctrl-C and `docker stop` on as SIGTERM, so it stops a restore too.
    signal.signal(signal.SIGTERM, signal.default_int_handler)
    try:
        print(_restore_all(args, time.sleep) if args.command == "all" else _restore_item(args))
    # A traceback could quote an item, so none is ever shown.
    except KeyboardInterrupt:
        sys.exit("Restore failed: Interrupted")
    except Exception as error:
        sys.exit(f"Restore failed: {_reason(error)}")
    finally:
        logging.disable(logging.NOTSET)


if __name__ == "__main__":
    main()
