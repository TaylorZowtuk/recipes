"""The restore CLI: one recipe or one Week Plan put back from a Backup Snapshot, at versions
nothing has served, with nothing about its content in the output."""

import gzip
import json
from typing import TYPE_CHECKING, Any

import boto3
import pytest
from botocore.exceptions import ClientError
from conftest import BACKUP_BUCKET
from test_backup import NOV_13, read_lines, take

from recipes import migrate, restore
from recipes.models import (
    SCHEMA_VERSION,
    GroceryExtra,
    QueuedIngest,
    ScaleAmount,
    WeekPlan,
    WeekPlanEntry,
    card_for,
)
from recipes.seed import RECIPES
from recipes.store import Store, card_key, recipe_key, week_key

if TYPE_CHECKING:
    from collections.abc import Callable

    from recipes.backup import BackupBucket
    from recipes.images import ImageStore
    from recipes.models import Recipe
    from recipes.store import Item

MONDAY = "2026-11-09"
SOUP = RECIPES[0]
OTHER_ID = "01K7Q0000000000000000000D1"
EXTRA = GroceryExtra(text="synthetic paper towels", canonical_id=None, store_category_id="aisles")
TICK = "synthetic-tick"
HEADER = b'{"format":"plateful-backup","version":1,"schema_version":1}\n'
# What the recipe and the week hold that no output may show.
PRIVATE = [
    SOUP.original.title,
    SOUP.dedupe_key,
    SOUP.source.url,
    *(line.text for line in SOUP.original.ingredients),
    *(step.text for step in SOUP.original.steps),
    EXTRA.text,
    TICK,
]


@pytest.fixture
def cli(
    capsys: pytest.CaptureFixture[str], store: Store, backups: BackupBucket, images: ImageStore
) -> Callable[..., tuple[bool, str]]:
    """On a bootstrapped table and empty buckets, runs `restore item`, giving whether it
    worked and all it printed, which is never private."""

    def run(key: str, *which: str) -> tuple[bool, str]:
        error = ""
        try:
            restore.main(
                [
                    "item",
                    "--table",
                    store.table,
                    "--bucket",
                    BACKUP_BUCKET,
                    "--snapshot",
                    key,
                    *which,
                ]
            )
        except SystemExit as exit_:
            error = str(exit_.code)
        printed = capsys.readouterr()
        output = printed.out + printed.err + error
        assert output
        assert [private for private in PRIVATE if private in output] == []
        return not error, output

    return run


def snapshot(table: str) -> str:
    return take(table, "nightly", NOV_13)["backup_snapshot"]


def rewrite(key: str, change: Callable[[Item], object], at: Item | None = None) -> None:
    """Change the snapshot's item at `at`, or its header."""
    s3 = boto3.client("s3")
    lines = read_lines(s3, key)
    index = 0
    if at is not None:
        index = next(n for n, line in enumerate(lines) if at.items() <= line.items())
    change(lines[index])
    body = gzip.compress("".join(json.dumps(line) + "\n" for line in lines).encode())
    s3.put_object(Bucket=BACKUP_BUCKET, Key=key, Body=body)


def dump(store: Store) -> list[str]:
    items = store.client.scan(TableName=store.table)["Items"]
    return sorted(json.dumps(item, sort_keys=True) for item in items)


def edited(store: Store, recipe: Recipe, times: int = 1) -> Recipe:
    for n in range(times):
        recipe = store.update_recipe(recipe.model_copy(update={"tags": [f"edit-{n}"]}))
    return recipe


def content(recipe: Recipe) -> dict[str, Any]:
    return recipe.model_dump(exclude={"version"})


def assert_restored(store: Store, was: Recipe, version: int) -> None:
    """The recipe has its old content, with it, its card and the counter all at `version`."""
    now = store.get_recipe(was.id)
    assert now is not None
    assert content(now) == content(was)
    assert now.version == version
    assert store.cards() == [card_for(now)]
    assert store.cards()[0].recipe_version == version
    assert store.collection_version() == version
    guard = store.source_guard(was.dedupe_key)
    assert guard is not None
    assert guard.recipe_id == was.id


# Recipes


def test_an_edited_recipe_gets_its_old_content_above_every_current_version(
    store: Store, cli: Callable[..., tuple[bool, str]]
) -> None:
    was = store.add_recipe(SOUP)
    key = snapshot(store.table)
    edited(store, was, times=3)
    counter = store.collection_version()

    worked, output = cli(key, "--recipe", was.id)

    assert worked
    assert was.id in output
    assert str(counter + 1) in output
    assert_restored(store, was, counter + 1)


def test_a_snapshot_with_higher_numbers_than_the_table_still_goes_above_them(
    store: Store, cli: Callable[..., tuple[bool, str]]
) -> None:
    was = store.add_recipe(SOUP)
    key = snapshot(store.table)
    rewrite(key, lambda i: i.update(version={"N": "50"}), recipe_key(was.id))

    assert cli(key, "--recipe", was.id)[0]

    assert_restored(store, was, 51)


def test_a_deleted_recipe_comes_back_above_any_version_it_was_served_at(
    store: Store, cli: Callable[..., tuple[bool, str]]
) -> None:
    was = store.add_recipe(SOUP)
    key = snapshot(store.table)
    last = edited(store, was, times=5)
    store.delete_recipe(last)
    counter = store.collection_version()

    assert cli(key, "--recipe", was.id)[0]

    assert counter + 1 > last.version
    assert_restored(store, was, counter + 1)


@pytest.mark.parametrize(("in_snapshot", "in_table"), [(3, 8), (8, 3)])
def test_our_versions_last_ids_end_at_the_higher_of_the_tables_and_the_snapshots(
    store: Store,
    cli: Callable[..., tuple[bool, str]],
    in_snapshot: int,
    in_table: int,
) -> None:
    def last(line: int, step: int) -> dict[str, int]:
        return {"our_version_last_line": line, "our_version_last_step": step}

    was = store.add_recipe(SOUP.model_copy(update=last(in_snapshot, in_table)))
    key = snapshot(store.table)
    store.update_recipe(was.model_copy(update=last(in_table, in_snapshot)))

    assert cli(key, "--recipe", was.id)[0]

    now = store.get_recipe(was.id)
    assert now is not None
    assert (now.our_version_last_line, now.our_version_last_step) == (8, 8)


def test_a_card_that_disagrees_in_the_snapshot_is_rebuilt_from_the_recipe(
    store: Store, cli: Callable[..., tuple[bool, str]]
) -> None:
    was = store.add_recipe(SOUP)
    key = snapshot(store.table)
    rewrite(key, lambda i: i.update(title={"S": "Stale"}), card_key(was.id))

    assert cli(key, "--recipe", was.id)[0]

    assert_restored(store, was, store.collection_version())


def hold_by_recipe(store: Store) -> str:
    return store.add_recipe(SOUP.model_copy(update={"id": OTHER_ID})).id


def hold_by_queued_ingest(store: Store) -> str:
    queued = QueuedIngest(
        schema_version=SCHEMA_VERSION,
        id=OTHER_ID,
        source=SOUP.source,
        dedupe_key=SOUP.dedupe_key,
        state="waiting",
        reason="blocked",
        queued_at=NOV_13,
    )
    store.queue_ingest(queued)
    return queued.id


@pytest.mark.parametrize(
    ("hold", "kind"), [(hold_by_recipe, "recipe"), (hold_by_queued_ingest, "Queued Ingest")]
)
def test_a_source_held_by_something_else_refuses_the_restore(
    store: Store,
    cli: Callable[..., tuple[bool, str]],
    hold: Callable[[Store], str],
    kind: str,
) -> None:
    was = store.add_recipe(SOUP)
    key = snapshot(store.table)
    store.delete_recipe(was)
    holder = hold(store)
    before = dump(store)

    worked, output = cli(key, "--recipe", was.id)

    assert not worked
    assert f"{kind} {holder}" in output
    assert dump(store) == before


def test_an_old_recipe_goes_through_the_upgrade_chain(
    store: Store,
    cli: Callable[..., tuple[bool, str]],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def rename(item: dict[str, Any]) -> dict[str, Any]:
        item["tags"] = item.pop("labels")
        return item

    def age(item: Item) -> None:
        item["labels"] = item.pop("tags")
        item["schema_version"] = {"N": "1"}

    monkeypatch.setitem(migrate.UPGRADES, 1, rename)
    was = store.add_recipe(SOUP)
    key = snapshot(store.table)
    rewrite(key, lambda header: header.update(schema_version=1))
    rewrite(key, age, recipe_key(was.id))
    edited(store, was)

    assert cli(key, "--recipe", was.id)[0]

    assert_restored(store, was, store.collection_version())


# Week Plans


def plan_week(store: Store) -> WeekPlan:
    """A week with one recipe on Monday, a tick and an Extra."""
    entry = WeekPlanEntry(
        entry_id=OTHER_ID,
        recipe_id=SOUP.id,
        recipe_title=SOUP.original.title,
        amount=ScaleAmount(kind="scale", factor=1.5),
    )
    empty = store.week_plan(MONDAY)
    store.save_week_plan(empty.model_copy(update={"days": [[entry], *empty.days[1:]]}))
    store.set_grocery_tick(MONDAY, TICK, ticked=True)
    store.set_grocery_extra(MONDAY, "extra-1", EXTRA)
    return store.week_plan(MONDAY)


def clear_week(store: Store) -> WeekPlan:
    plan = store.week_plan(MONDAY)
    store.save_week_plan(plan.model_copy(update={"days": [[] for _ in range(7)]}))
    store.set_grocery_tick(MONDAY, TICK, ticked=False)
    store.remove_grocery_extra(MONDAY, "extra-1")
    return store.week_plan(MONDAY)


def test_a_week_comes_back_with_both_versions_raised_and_the_collection_left_alone(
    store: Store, cli: Callable[..., tuple[bool, str]]
) -> None:
    was = plan_week(store)
    key = snapshot(store.table)
    current = clear_week(store)
    counter = store.collection_version()

    worked, output = cli(key, "--week", MONDAY)

    assert worked
    assert MONDAY in output
    raised = {
        "version": current.version + 1,
        "grocery_version": current.grocery_version + 1,
    }
    assert store.week_plan(MONDAY) == was.model_copy(update=raised)
    assert store.collection_version() == counter
    ticked = store.set_grocery_tick(MONDAY, "another", ticked=True)
    assert ticked is not None
    assert set(ticked.grocery_ticks) == {TICK, "another"}, "the ticks are still a set"


def test_a_week_in_a_snapshot_with_higher_numbers_goes_above_them(
    store: Store, cli: Callable[..., tuple[bool, str]]
) -> None:
    plan_week(store)
    key = snapshot(store.table)
    higher = {"version": {"N": "40"}, "grocery_version": {"N": "60"}}
    rewrite(key, lambda item: item.update(higher), week_key(MONDAY))

    assert cli(key, "--week", MONDAY)[0]

    week = store.week_plan(MONDAY)
    assert (week.version, week.grocery_version) == (41, 61)


def test_a_week_without_ticks_or_extras_comes_back_ready_for_both(
    store: Store, cli: Callable[..., tuple[bool, str]]
) -> None:
    store.save_week_plan(store.week_plan(MONDAY))
    key = snapshot(store.table)

    assert cli(key, "--week", MONDAY)[0]

    week = store.week_plan(MONDAY)
    assert (week.version, week.grocery_version) == (2, 1)
    assert store.set_grocery_tick(MONDAY, TICK, ticked=True) is not None
    assert store.set_grocery_extra(MONDAY, "extra-1", EXTRA) is not None


def test_a_week_the_table_lacks_is_restored_above_the_snapshots_versions(
    store: Store, cli: Callable[..., tuple[bool, str]]
) -> None:
    was = plan_week(store)
    key = snapshot(store.table)
    store.client.delete_item(TableName=store.table, Key=week_key(MONDAY))

    assert cli(key, "--week", MONDAY)[0]

    raised = {"version": was.version + 1, "grocery_version": was.grocery_version + 1}
    assert store.week_plan(MONDAY) == was.model_copy(update=raised)


# Refusals: each says why, and writes nothing


def newer_item(item: Item) -> None:
    item["schema_version"] = {"N": str(SCHEMA_VERSION + 1)}


def invalid_item(item: Item) -> None:
    item["tags"] = {"S": SOUP.original.title}


def newer_snapshot(header: Item) -> None:
    header["schema_version"] = SCHEMA_VERSION + 1


def unversioned_item(item: Item) -> None:
    del item["schema_version"]


def other_format(header: Item) -> None:
    header["format"] = SOUP.original.title


@pytest.mark.parametrize(
    ("change", "at", "why"),
    [
        (newer_snapshot, None, "newer"),
        (other_format, None, "isn't a Backup Snapshot"),
        (newer_item, recipe_key(SOUP.id), "newer"),
        (invalid_item, recipe_key(SOUP.id), "isn't valid: tags"),
        (unversioned_item, recipe_key(SOUP.id), "isn't a Backup Snapshot"),
    ],
    ids=["newer snapshot", "wrong format", "newer item", "invalid item", "unversioned item"],
)
def test_a_snapshot_that_cant_be_used_is_refused(
    store: Store,
    cli: Callable[..., tuple[bool, str]],
    change: Callable[[Item], object],
    at: Item | None,
    why: str,
) -> None:
    was = store.add_recipe(SOUP)
    key = snapshot(store.table)
    rewrite(key, change, at)
    before = dump(store)

    worked, output = cli(key, "--recipe", was.id)

    assert not worked
    assert why in output
    assert dump(store) == before


@pytest.mark.parametrize(
    "body",
    [
        SOUP.original.title.encode(),
        gzip.compress(SOUP.original.title.encode()),
        gzip.compress(b""),
        gzip.compress(b'{"format":"plateful-backup"}\n')[:-12],
        gzip.compress(b"[]\n"),
        gzip.compress(HEADER + b"[]\n"),
    ],
    ids=[
        "not gzip",
        "not JSON",
        "empty",
        "cut short",
        "header not an object",
        "item not an object",
    ],
)
def test_a_file_that_isnt_a_snapshot_is_refused(
    store: Store, cli: Callable[..., tuple[bool, str]], body: bytes
) -> None:
    boto3.client("s3").put_object(
        Bucket=BACKUP_BUCKET, Key="snapshots/nightly/bad.jsonl.gz", Body=body
    )

    worked, output = cli("snapshots/nightly/bad.jsonl.gz", "--recipe", SOUP.id)

    assert not worked
    assert "isn't a Backup Snapshot" in output


def without_checksum(body: bytes, _: str) -> bytes:
    return body[:-8] + bytes(8)


def with_a_bit_flipped(body: bytes, text: str) -> bytes:
    """Stored rather than deflated, so the flip changes a letter of `text` and the item parses."""
    changed = bytearray(gzip.compress(gzip.decompress(body), compresslevel=0))
    changed[changed.index(text.encode())] ^= 1
    return bytes(changed)


@pytest.mark.parametrize("corrupt", [without_checksum, with_a_bit_flipped])
@pytest.mark.parametrize(
    ("which", "text"),
    [(("--recipe", SOUP.id), SOUP.original.ingredients[0].text), (("--week", MONDAY), EXTRA.text)],
    ids=["recipe", "week"],
)
def test_a_corrupt_snapshot_is_refused_even_if_its_item_can_be_read(
    store: Store,
    cli: Callable[..., tuple[bool, str]],
    corrupt: Callable[[bytes, str], bytes],
    which: tuple[str, str],
    text: str,
) -> None:
    store.add_recipe(SOUP)
    plan_week(store)
    key = snapshot(store.table)
    s3 = boto3.client("s3")
    body = s3.get_object(Bucket=BACKUP_BUCKET, Key=key)["Body"].read()
    s3.put_object(Bucket=BACKUP_BUCKET, Key=key, Body=corrupt(body, text))
    before = dump(store)

    worked, output = cli(key, *which)

    assert not worked
    assert "isn't a Backup Snapshot" in output
    assert dump(store) == before


def test_an_unknown_snapshot_and_an_item_it_lacks_are_refused(
    store: Store, cli: Callable[..., tuple[bool, str]]
) -> None:
    key = snapshot(store.table)
    before = dump(store)

    assert (
        "There is no snapshot snapshots/nightly/gone"
        in cli("snapshots/nightly/gone", "--week", MONDAY)[1]
    )
    assert f"{key} has no recipe {SOUP.id}" in cli(key, "--recipe", SOUP.id)[1]
    assert f"{key} has no Week Plan {MONDAY}" in cli(key, "--week", MONDAY)[1]
    assert dump(store) == before


def open_window(store: Store) -> None:
    store.begin_updating()


def move_schema(store: Store) -> None:
    store.set_schema_version(SCHEMA_VERSION, SCHEMA_VERSION + 1)


@pytest.mark.parametrize("which", ["--recipe", "--week"])
@pytest.mark.parametrize(
    ("change", "why"), [(open_window, "rerun the Backup Drill"), (move_schema, "schema version")]
)
def test_a_table_that_is_updating_or_at_another_schema_is_refused(
    store: Store,
    cli: Callable[..., tuple[bool, str]],
    change: Callable[[Store], None],
    why: str,
    which: str,
) -> None:
    was = store.add_recipe(SOUP)
    plan_week(store)
    key = snapshot(store.table)
    change(store)
    before = dump(store)

    worked, output = cli(key, which, was.id if which == "--recipe" else MONDAY)

    assert not worked
    assert why in output
    assert dump(store) == before


def on_transact(monkeypatch: pytest.MonkeyPatch, before: Callable[[], object]) -> None:
    """Call `before` just before the CLI's transaction reaches DynamoDB."""
    make: Any = boto3.client

    def client(service: str) -> Any:
        made = make(service)
        if service == "dynamodb":
            transact = made.transact_write_items

            def racing(**kwargs: Any) -> Any:
                before()
                return transact(**kwargs)

            made.transact_write_items = racing
        return made

    monkeypatch.setattr(boto3, "client", client)


def edit_recipe(store: Store) -> None:
    recipe = store.get_recipe(SOUP.id)
    assert recipe is not None
    edited(store, recipe)


def add_another(store: Store) -> None:
    store.add_recipe(RECIPES[1])


def delete_it(store: Store) -> None:
    recipe = store.get_recipe(SOUP.id)
    assert recipe is not None
    store.delete_recipe(recipe)


def save_plan(store: Store) -> None:
    store.save_week_plan(store.week_plan(MONDAY))


def tick(store: Store) -> None:
    store.set_grocery_tick(MONDAY, "raced", ticked=True)


@pytest.mark.parametrize(
    ("which", "race"),
    [
        ("--recipe", edit_recipe),
        ("--recipe", add_another),
        ("--recipe", delete_it),
        ("--week", save_plan),
        ("--week", tick),
    ],
    ids=["the recipe", "the collection", "a delete", "the plan", "a tick"],
)
def test_a_lost_race_writes_nothing_and_says_to_rerun(
    store: Store,
    cli: Callable[..., tuple[bool, str]],
    monkeypatch: pytest.MonkeyPatch,
    which: str,
    race: Callable[[Store], object],
) -> None:
    was = store.add_recipe(SOUP)
    plan_week(store)
    key = snapshot(store.table)
    after_race: list[str] = []

    def lose() -> None:
        race(store)
        after_race.extend(dump(store))

    on_transact(monkeypatch, lose)

    worked, output = cli(key, which, was.id if which == "--recipe" else MONDAY)

    assert not worked
    assert "rerun" in output
    assert dump(store) == after_race


def test_a_week_first_planned_during_its_restore_is_kept(
    store: Store, cli: Callable[..., tuple[bool, str]], monkeypatch: pytest.MonkeyPatch
) -> None:
    plan_week(store)
    key = snapshot(store.table)
    store.client.delete_item(TableName=store.table, Key=week_key(MONDAY))
    on_transact(monkeypatch, lambda: save_plan(store))

    worked, output = cli(key, "--week", MONDAY)

    assert not worked
    assert "rerun" in output
    assert store.week_plan(MONDAY).version == 1
    assert store.week_plan(MONDAY).grocery_ticks == []


def test_an_unexpected_error_shows_only_its_kind(
    store: Store, cli: Callable[..., tuple[bool, str]], monkeypatch: pytest.MonkeyPatch
) -> None:
    was = store.add_recipe(SOUP)
    key = snapshot(store.table)

    def fail() -> None:
        raise RuntimeError(SOUP.original.title)

    on_transact(monkeypatch, fail)

    assert cli(key, "--recipe", was.id) == (
        False,
        "Restore failed: Unexpected RuntimeError",
    )


def test_an_unexpected_aws_error_shows_only_its_code(
    store: Store,
    cli: Callable[..., tuple[bool, str]],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    was = store.add_recipe(SOUP)
    key = snapshot(store.table)

    def refuse() -> None:
        error: Any = {"Error": {"Code": "ValidationException", "Message": SOUP.original.title}}
        raise ClientError(error, "TransactWriteItems")

    on_transact(monkeypatch, refuse)

    worked, output = cli(key, "--recipe", was.id)

    assert not worked
    assert "ValidationException" in output


def test_an_interrupted_restore_shows_no_traceback(
    store: Store,
    cli: Callable[..., tuple[bool, str]],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    was = store.add_recipe(SOUP)
    key = snapshot(store.table)

    def interrupt() -> None:
        raise KeyboardInterrupt

    on_transact(monkeypatch, interrupt)

    worked, output = cli(key, "--recipe", was.id)

    assert not worked
    assert output == "Restore failed: Interrupted"


def test_exactly_one_item_is_named(cli: Callable[..., tuple[bool, str]]) -> None:
    neither = cli("snapshots/nightly/any")
    both = cli("snapshots/nightly/any", "--recipe", SOUP.id, "--week", MONDAY)

    assert "one of the arguments --recipe --week is required" in neither[1]
    assert "not allowed with argument" in both[1]
