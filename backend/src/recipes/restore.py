"""Restores from a Backup Snapshot in the stack's backup bucket.

`item` puts one recipe or one Week Plan back as the snapshot has it, upgraded to this code's
schema version, at versions above any the stack has served:

uv run python -m recipes.restore item --table <table> --bucket <backup bucket> \
    --snapshot <snapshot key> (--recipe <recipe id> | --week <Monday>)

Its output may be public, so it shows only ids, Mondays, versions, error kinds and snapshot keys:
never an item's content, nor another error's message, which can quote it.
"""

import argparse
import gzip
import io
import json
import sys
import zlib
from typing import TYPE_CHECKING

import boto3
from botocore.exceptions import ClientError
from pydantic import ValidationError

from recipes.backup import FORMAT, VERSION
from recipes.migrate import upgraded_item
from recipes.models import SCHEMA_VERSION
from recipes.store import (
    SchemaMismatch,
    SourceHeld,
    Store,
    TableUpdating,
    VersionConflict,
    recipe_key,
    week_key,
)

if TYPE_CHECKING:
    from collections.abc import Iterator

    from types_boto3_s3 import S3Client

    from recipes.store import Item


class Refused(Exception):
    """The snapshot can't be used. Its message holds no item content."""


def snapshot_items(s3: S3Client, bucket: str, key: str) -> Iterator[Item]:
    """The snapshot's items as DynamoDB had them, once its header is checked. Raises Refused if
    there's no such snapshot, it isn't one, or it's newer than this code.
    """
    try:
        body = s3.get_object(Bucket=bucket, Key=key)["Body"].read()
    except ClientError as error:
        if _code(error) != "NoSuchKey":
            raise
        msg = f"There is no snapshot {key}"
        raise Refused(msg) from None
    lines = _lines(key, body)
    empty: Item = {}
    header = next(lines, empty)
    if header.get("format") != FORMAT or header.get("version") != VERSION:
        raise _not_a_snapshot(key)
    _refuse_newer(key, header.get("schema_version") or 0)
    return lines


def _lines(key: str, body: bytes) -> Iterator[Item]:
    try:
        with gzip.open(io.BytesIO(body)) as file:
            for line in file:
                yield json.loads(line)
    except OSError, EOFError, zlib.error, ValueError:
        raise _not_a_snapshot(key) from None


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


def _code(error: ClientError) -> str:
    return error.response.get("Error", {}).get("Code", "")


def _reason(error: Exception) -> str:
    """Why the restore failed, in words that can't hold any item's content."""
    match error:
        case Refused() | SourceHeld() | SchemaMismatch():
            return str(error)
        case TableUpdating():
            return "The table is Updating: rerun once its Schema Migration has ended"
        case VersionConflict():
            return "Something changed during the restore: rerun it"
        case ValidationError():
            # Only the model's own field names: deeper locations can hold a map's keys.
            fields = sorted({str(e["loc"][0]) for e in error.errors() if e["loc"]})
            return f"The item isn't valid: {', '.join(fields) or 'as a whole'}"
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
    args = parser.parse_args(argv)
    try:
        print(_restore_item(args))
    except Exception as error:  # a traceback could quote an item, so none is ever shown
        sys.exit(f"Restore failed: {_reason(error)}")


if __name__ == "__main__":
    main()
