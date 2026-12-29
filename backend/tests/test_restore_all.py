"""`restore all`: a prod Backup Snapshot loaded over staging's table, paced, inside the Updating
window, at versions nothing has served, with no item's content in the output."""

import json
import logging
import signal
import time
from typing import TYPE_CHECKING, Any

import boto3
import pytest
from botocore.exceptions import ClientError
from conftest import BACKUP_BUCKET, EDITOR, IMAGES_BUCKET
from test_backup import NOV_13, take
from test_restore import (
    EXTRA,
    MONDAY,
    OTHER_ID,
    PRIVATE,
    SOUP,
    TICK,
    edited,
    plan_week,
    rewrite,
)

from recipes import migrate, restore
from recipes.models import SCHEMA_VERSION, QueuedIngest, SourceGuard, card_for
from recipes.seed import FAVORITE_SITES, GARLIC, GARLIC_WORDING, RECIPES
from recipes.store import (
    COLLECTION_KEY,
    FAVORITE_SITES_KEY,
    KITCHEN_KEY,
    SCHEMA_KEY,
    UPDATING_KEY,
    Store,
    canonical_key,
    card_key,
    create_table,
    recipe_key,
    source_key,
    week_key,
    wording_key,
)

if TYPE_CHECKING:
    from collections.abc import Callable

    from fastapi.testclient import TestClient
    from types_boto3_s3 import S3Client

    from recipes.backup import BackupBucket
    from recipes.images import ImageStore
    from recipes.models import Recipe, WeekPlan
    from recipes.store import Item

STAGING = "plateful-staging"
NOODLES, EXTRA_RECIPE = RECIPES[1], RECIPES[2]
WEEK_ONLY_ON_STAGING = "2026-11-16"
QUEUED = QueuedIngest(
    schema_version=SCHEMA_VERSION,
    id=OTHER_ID,
    source=EXTRA_RECIPE.source,
    dedupe_key=EXTRA_RECIPE.dedupe_key,
    state="waiting",
    reason="blocked",
    queued_at=NOV_13,
)
SECRET = [
    *PRIVATE,
    NOODLES.original.title,
    NOODLES.dedupe_key,
    EXTRA_RECIPE.original.title,
    EXTRA_RECIPE.dedupe_key,
    GARLIC_WORDING.wording,
    FAVORITE_SITES[0].address,
    BACKUP_BUCKET,
    IMAGES_BUCKET,
]


@pytest.fixture
def prod(store: Store, backups: BackupBucket, images: ImageStore) -> Store:
    """The stack the snapshot is of: two recipes, a wording and its ingredient, Favorite Sites, a
    Queued Ingest and a planned week."""
    soup = store.add_recipe(SOUP)
    store.enrich_recipe(soup, [GARLIC], [GARLIC_WORDING])
    store.add_recipe(NOODLES)
    store.save_favorite_sites(store.favorite_sites().model_copy(update={"sites": FAVORITE_SITES}))
    store.queue_ingest(QUEUED)
    plan_week(store)
    return store


@pytest.fixture
def staging(table: str) -> Store:
    """Staging's bootstrapped table."""
    create_table(boto3.client("dynamodb"), STAGING)
    store = Store(STAGING)
    store.bootstrap()
    return store


class Aws:
    """What the CLI asked DynamoDB, with each write's item or key and whether the table was
    Updating before it. `on_write` is called with each write's number and its item or key before
    it's made, and each write that asks for its capacity is answered as costing `units`."""

    def __init__(self) -> None:
        self.writes: list[tuple[str, Item]] = []
        self.updating: list[bool] = []
        self.units = 1.0
        self.on_write: Callable[[int, Item], object] = lambda _, __: None

    def counters(self) -> list[tuple[int, int]]:
        """Where in the writes the collection's counter was written, and to what."""
        return [
            (n, int(item["collection_version"]["N"]))
            for n, (_, item) in enumerate(self.writes)
            if item["PK"] == COLLECTION_KEY["PK"]
        ]


@pytest.fixture
def aws(monkeypatch: pytest.MonkeyPatch) -> Aws:
    made: Any = boto3.client
    aws = Aws()

    def client(service: str) -> Any:
        real = made(service)
        if service != "dynamodb":
            return real

        def watch(name: str) -> None:
            method = getattr(real, name)

            def call(**kwargs: Any) -> Any:
                written = kwargs.get("Item") or kwargs["Key"]
                aws.on_write(len(aws.writes), written)
                found = real.get_item(TableName=STAGING, Key=UPDATING_KEY)
                aws.updating.append("Item" in found)
                aws.writes.append((name, written))
                answer = method(**kwargs)
                if kwargs.get("ReturnConsumedCapacity") == "TOTAL":
                    return {**answer, "ConsumedCapacity": {"CapacityUnits": aws.units}}
                return answer

            setattr(real, name, call)

        watch("put_item")
        watch("delete_item")
        return real

    monkeypatch.setattr(boto3, "client", client)
    return aws


@pytest.fixture
def sleeps(monkeypatch: pytest.MonkeyPatch) -> list[float]:
    slept: list[float] = []
    monkeypatch.setattr(time, "sleep", slept.append)
    return slept


@pytest.fixture
def api_store(staging: Store) -> Store:
    """`editor_client` serves staging."""
    return staging


@pytest.fixture
def cli(
    capsys: pytest.CaptureFixture[str],
    prod: Store,
    staging: Store,
    aws: Aws,
    sleeps: list[float],
) -> Callable[..., tuple[bool, str]]:
    """Runs `restore all`, giving whether it worked and all it printed, which is never private."""

    def run(key: str, table: str = STAGING) -> tuple[bool, str]:
        capsys.readouterr()
        argv = ["all", "--table", table, "--bucket", BACKUP_BUCKET]
        error = ""
        try:
            restore.main([*argv, "--images-bucket", IMAGES_BUCKET, "--snapshot", key])
        except SystemExit as exit_:
            error = str(exit_.code)
        printed = capsys.readouterr()
        output = printed.out + printed.err + error
        assert output
        assert [secret for secret in SECRET if secret in output] == []
        return not error, output

    return run


def snapshot(prod: Store) -> str:
    return take(prod.table, "nightly", NOV_13)["backup_snapshot"]


def table_items(store: Store) -> dict[tuple[str, str], Item]:
    items = store.client.scan(TableName=store.table, ConsistentRead=True)["Items"]
    return {(item["PK"].get("S", ""), item["SK"].get("S", "")): item for item in items}


def dump(store: Store) -> str:
    return json.dumps(sorted(table_items(store).items()), sort_keys=True, default=sorted)


def get(store: Store, key: Item) -> Item:
    return table_items(store)[key["PK"]["S"], key["SK"]["S"]]


def unversioned(item: Item) -> Item:
    return {k: v for k, v in item.items() if k not in {"version", "grocery_version"}}


def content(recipe: Recipe) -> dict[str, Any]:
    return recipe.model_dump(exclude={"version"})


def assert_holds_prod(staging: Store, prod: Store) -> None:
    """Staging has exactly prod's items, apart from versions and the emptied weeks prod lacks, and
    isn't Updating."""
    now, was = table_items(staging), table_items(prod)
    assert was.keys() <= now.keys()
    for pk, _ in now.keys() - was.keys():
        assert pk.startswith("WEEK#")
        assert_empty(staging.week_plan(pk.removeprefix("WEEK#")))
    assert not staging.updating()
    assert [content(r) for r in staging.recipes()] == [content(r) for r in prod.recipes()]
    assert staging.cards() == [card_for(recipe) for recipe in staging.recipes()]
    for pk, sk in was:
        if not pk.startswith(("RECIPE#", "CARD", "META#")):
            assert unversioned(now[pk, sk]) == unversioned(was[pk, sk])


def assert_empty(week: WeekPlan) -> None:
    assert (week.days, week.grocery_ticks, week.grocery_extras) == ([[]] * 7, [], {})


def versions(store: Store) -> dict[str, int]:
    """Every version of the items both stacks have, and of the week only staging has."""
    week, garlic = store.week_plan(MONDAY), store.canonical_ingredient(GARLIC.id)
    recipe, staging_week = store.get_recipe(SOUP.id), store.week_plan(WEEK_ONLY_ON_STAGING)
    return {
        "collection": store.collection_version(),
        "recipe": recipe.version if recipe else 0,
        "kitchen": store.kitchen_settings().version,
        "sites": store.favorite_sites().version,
        "canonical": garlic.version if garlic else 0,
        "week": week.version,
        "grocery": week.grocery_version,
        "staging's week": staging_week.version,
        "staging's week's grocery": staging_week.grocery_version,
    }


def age(store: Store, times: int) -> None:
    """Edit every kind of versioned item `times` times."""
    recipe, garlic = store.get_recipe(SOUP.id), store.canonical_ingredient(GARLIC.id)
    assert recipe is not None
    assert garlic is not None
    edited(store, recipe, times)
    for n in range(times):
        garlic = store.save_canonical_ingredient(garlic)
        store.save_kitchen_settings(store.kitchen_settings())
        store.save_favorite_sites(store.favorite_sites())
        store.save_week_plan(store.week_plan(MONDAY))
        store.set_grocery_tick(MONDAY, f"aged-{n}", ticked=True)


def fill(staging: Store) -> None:
    """Older copies of what prod has, and a recipe, its Source guard and a week prod lacks."""
    soup = staging.add_recipe(SOUP)
    staging.enrich_recipe(soup, [GARLIC], [GARLIC_WORDING])
    staging.add_recipe(EXTRA_RECIPE)
    plan_week(staging)
    empty = staging.week_plan(WEEK_ONLY_ON_STAGING)
    staging.save_week_plan(empty)


# What ends up in the table


def test_staging_holds_the_snapshot(
    prod: Store, staging: Store, cli: Callable[..., tuple[bool, str]]
) -> None:
    fill(staging)

    worked, output = cli(snapshot(prod))

    assert worked, output
    assert staging.get_recipe(EXTRA_RECIPE.id) is None
    guard = staging.source_guard(EXTRA_RECIPE.dedupe_key)
    assert guard is not None
    assert guard.queued_ingest_id == QUEUED.id
    assert_holds_prod(staging, prod)


def test_a_week_the_snapshot_lacks_is_emptied_above_the_versions_phones_hold(
    prod: Store,
    staging: Store,
    cli: Callable[..., tuple[bool, str]],
    editor_client: TestClient,
) -> None:
    plan_week(staging)
    prod.client.delete_item(TableName=prod.table, Key=week_key(MONDAY))
    held = editor_client.get(f"/api/weeks/{MONDAY}", headers=EDITOR).json()

    worked, output = cli(snapshot(prod))

    assert worked, output
    now = editor_client.get(f"/api/weeks/{MONDAY}", headers=EDITOR).json()
    assert now["version"] > held["version"]
    assert now["grocery_version"] > held["grocery_version"]
    assert_empty(staging.week_plan(MONDAY))
    # It takes edits, ticks and Extras again: a stored empty list of ticks would refuse the tick.
    staging.save_week_plan(staging.week_plan(MONDAY))
    assert staging.set_grocery_tick(MONDAY, TICK, ticked=True) is not None
    assert staging.set_grocery_extra(MONDAY, "extra-1", EXTRA) is not None


def put_guard(prod: Store, dedupe_key: str, recipe_id: str) -> None:
    guard = {"schema_version": {"N": str(SCHEMA_VERSION)}, "recipe_id": {"S": recipe_id}}
    prod.client.put_item(TableName=prod.table, Item={**source_key(dedupe_key), **guard})


def test_source_guards_are_rebuilt_and_never_copied(
    prod: Store, staging: Store, cli: Callable[..., tuple[bool, str]]
) -> None:
    """A Scan isn't one moment, so a snapshot's guards can disagree with its recipes."""
    put_guard(prod, "https://example.com/synthetic-orphan", OTHER_ID)
    put_guard(prod, SOUP.dedupe_key, OTHER_ID)
    for claimed in (NOODLES, QUEUED):
        prod.client.delete_item(TableName=prod.table, Key=source_key(claimed.dedupe_key))

    assert cli(snapshot(prod))[0]

    guards = {pk for pk, _ in table_items(staging) if pk.startswith("SOURCE#")}
    assert guards == {f"SOURCE#{key.dedupe_key}" for key in (SOUP, NOODLES, QUEUED)}
    for recipe in (SOUP, NOODLES):
        assert staging.source_guard(recipe.dedupe_key) == SourceGuard(
            schema_version=SCHEMA_VERSION, recipe_id=recipe.id
        )
    assert staging.source_guard(QUEUED.dedupe_key) == SourceGuard(
        schema_version=SCHEMA_VERSION, queued_ingest_id=QUEUED.id
    )


def test_a_source_claimed_twice_goes_to_the_newest_recipe(
    prod: Store, staging: Store, cli: Callable[..., tuple[bool, str]]
) -> None:
    prod.client.delete_item(TableName=prod.table, Key=source_key(QUEUED.dedupe_key))
    # ULIDs sort by when they were made. The Queued Ingest's id is the newest of the three.
    ids = ["01K7P0000000000000000000A2", "01K7P0000000000000000000A1"]
    for recipe_id in ids:
        prod.add_recipe(EXTRA_RECIPE.model_copy(update={"id": recipe_id}))
        prod.client.delete_item(TableName=prod.table, Key=source_key(EXTRA_RECIPE.dedupe_key))

    assert cli(snapshot(prod))[0]

    guard = staging.source_guard(EXTRA_RECIPE.dedupe_key)
    assert guard is not None
    assert guard.recipe_id == max(ids)


@pytest.mark.parametrize("stale", [f"▢ {GARLIC_WORDING.wording}", "—"])
def test_a_wording_whose_key_isnt_normalized_is_left_out(
    prod: Store, staging: Store, cli: Callable[..., tuple[bool, str]], stale: str
) -> None:
    item = get(prod, wording_key(GARLIC_WORDING.wording))
    prod.client.put_item(
        TableName=prod.table, Item={**item, **wording_key(stale), "wording": {"S": stale}}
    )

    worked, output = cli(snapshot(prod))

    assert worked, output
    assert [sk for pk, sk in table_items(staging) if pk == "WORDING"] == [GARLIC_WORDING.wording]


def test_a_recipe_only_staging_has_goes_with_its_card_guard_and_wording(
    prod: Store, staging: Store, cli: Callable[..., tuple[bool, str]]
) -> None:
    extra = staging.add_recipe(RECIPES[3])
    wording = GARLIC_WORDING.model_copy(update={"wording": "synthetic wording"})
    staging.enrich_recipe(extra, [], [wording])

    assert cli(snapshot(prod))[0]

    left = table_items(staging)
    gone = (
        recipe_key(extra.id),
        card_key(extra.id),
        source_key(extra.dedupe_key),
        wording_key(wording.wording),
    )
    assert [key for key in gone if (key["PK"]["S"], key["SK"]["S"]) in left] == []
    assert_holds_prod(staging, prod)


@pytest.mark.parametrize("newer", ["staging", "prod"])
def test_every_version_ends_above_the_tables_and_the_snapshots(
    prod: Store, staging: Store, cli: Callable[..., tuple[bool, str]], newer: str
) -> None:
    fill(staging)
    age({"staging": staging, "prod": prod}[newer], times=5)
    before, snapshots = versions(staging), versions(prod)
    key = snapshot(prod)

    assert cli(key)[0]

    after = versions(staging)
    for name, version in after.items():
        assert version > max(before[name], snapshots[name]), name
    served = max(before["collection"], snapshots["collection"]) + 1
    assert {recipe.version for recipe in staging.recipes()} == {served}
    assert {card.recipe_version for card in staging.cards()} == {served}
    assert after["collection"] == served + 1


def test_a_recipe_version_above_its_collections_is_still_passed(
    prod: Store, staging: Store, cli: Callable[..., tuple[bool, str]]
) -> None:
    key = snapshot(prod)
    # A Scan isn't one moment: it can read the counter before an edit and the recipe after it.
    rewrite(key, lambda item: item.update(version={"N": "70"}), recipe_key(SOUP.id))

    assert cli(key)[0]

    assert versions(staging)["recipe"] == 71


def test_our_versions_last_ids_never_go_back(
    prod: Store, staging: Store, cli: Callable[..., tuple[bool, str]]
) -> None:
    last = {"our_version_last_line": 9, "our_version_last_step": 4}
    staging.add_recipe(SOUP.model_copy(update=last))

    assert cli(snapshot(prod))[0]

    now = staging.get_recipe(SOUP.id)
    assert now is not None
    assert (now.our_version_last_line, now.our_version_last_step) == (9, 4)


def test_the_snapshots_meta_items_are_never_copied(
    prod: Store, staging: Store, cli: Callable[..., tuple[bool, str]]
) -> None:
    prod.begin_updating()
    key = snapshot(prod)
    rewrite(key, lambda item: item.update(schema_version={"N": "1"}), SCHEMA_KEY)
    rewrite(key, lambda item: item.update(stray={"S": "from prod"}), COLLECTION_KEY)

    assert cli(key)[0]

    assert not staging.updating()
    assert staging.schema_version() == SCHEMA_VERSION
    assert "stray" not in get(staging, COLLECTION_KEY)


def test_cards_are_rebuilt_from_the_recipes_and_never_copied(
    prod: Store, staging: Store, cli: Callable[..., tuple[bool, str]]
) -> None:
    prod.client.put_item(
        TableName=prod.table, Item={**get(prod, card_key(NOODLES.id)), **card_key(OTHER_ID)}
    )
    key = snapshot(prod)
    rewrite(key, lambda item: item.update(title={"S": "Stale"}), card_key(SOUP.id))

    assert cli(key)[0]

    assert [card.id for card in staging.cards()] == sorted([SOUP.id, NOODLES.id])
    assert staging.cards() == [card_for(recipe) for recipe in staging.recipes()]


def test_a_weeks_ticks_are_still_a_set(
    prod: Store, staging: Store, cli: Callable[..., tuple[bool, str]]
) -> None:
    assert cli(snapshot(prod))[0]

    assert get(staging, week_key(MONDAY))["grocery_ticks"] == {"SS": [TICK]}
    assert staging.week_plan(MONDAY).grocery_extras == {"extra-1": EXTRA}
    ticked = staging.set_grocery_tick(MONDAY, "another", ticked=True)
    assert ticked is not None
    assert set(ticked.grocery_ticks) == {TICK, "another"}


def test_old_items_go_through_the_upgrade_chain(
    prod: Store,
    staging: Store,
    cli: Callable[..., tuple[bool, str]],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def rename(item: dict[str, Any]) -> dict[str, Any]:
        for old, new in (("labels", "tags"), ("aisle", "store_category_id")):
            if old in item:
                item[new] = item.pop(old)
        return item

    def older(old: str, new: str) -> Callable[[Item], None]:
        def change(item: Item) -> None:
            item[old] = item.pop(new)
            item["schema_version"] = {"N": "1"}

        return change

    monkeypatch.setitem(migrate.UPGRADES, 1, rename)
    key = snapshot(prod)
    rewrite(key, lambda header: header.update(schema_version=1))
    rewrite(key, older("labels", "tags"), recipe_key(SOUP.id))
    rewrite(key, older("aisle", "store_category_id"), canonical_key(GARLIC.id))

    assert cli(key)[0]

    assert_holds_prod(staging, prod)


# The order, the window and the pace


def test_the_counter_moves_first_and_last_inside_the_window(
    prod: Store, staging: Store, cli: Callable[..., tuple[bool, str]], aws: Aws
) -> None:
    fill(staging)
    served = max(staging.collection_version(), prod.collection_version()) + 1

    assert cli(snapshot(prod))[0]

    assert aws.writes[0] == ("put_item", UPDATING_KEY)
    assert aws.writes[-1] == ("delete_item", UPDATING_KEY)
    assert aws.counters() == [(1, served), (len(aws.writes) - 2, served + 1)]
    assert aws.updating == [False, *[True] * (len(aws.writes) - 1)]
    kinds = [name for name, _ in aws.writes[1:-1]]
    assert kinds.count("delete_item") == 2, "the recipe prod lacks and its card"


def test_no_card_is_ever_without_its_recipe(
    prod: Store, staging: Store, cli: Callable[..., tuple[bool, str]], aws: Aws
) -> None:
    fill(staging)

    def check(_: int, __: Item) -> None:
        keys = table_items(staging).keys()
        cards = {sk for pk, sk in keys if pk == "CARD"}
        assert cards <= {pk.removeprefix("RECIPE#") for pk, _ in keys}

    aws.on_write = check

    worked, output = cli(snapshot(prod))

    assert worked, output


def test_the_drain_comes_before_the_first_read_and_every_write_is_paced(
    prod: Store,
    staging: Store,
    cli: Callable[..., tuple[bool, str]],
    aws: Aws,
    sleeps: list[float],
) -> None:
    fill(staging)
    aws.units = 30.0

    assert cli(snapshot(prod))[0]

    assert sleeps[0] == migrate.DRAIN_SECONDS
    # 30 units at 4 a second, for all but the window's own put and delete.
    assert sleeps.count(7.5) == len(aws.writes) - 2
    last_write = max(n for n, seconds in enumerate(sleeps) if seconds == 7.5)
    assert sleeps[last_write + 1] == restore.SETTLE_SECONDS, "before the table is read back"


def test_reads_are_paced(
    prod: Store,
    staging: Store,
    cli: Callable[..., tuple[bool, str]],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    rates: list[float] = []
    scan = restore.scan_pages

    def recording(client: Any, table: str, read_units: float, **kwargs: Any) -> Any:
        rates.append(read_units)
        return scan(client, table, read_units, **kwargs)

    monkeypatch.setattr(restore, "scan_pages", recording)

    assert cli(snapshot(prod))[0]

    assert rates == [2.0, 2.0], "once for the versions, once to verify"


def client_error(code: str) -> ClientError:
    # AWS's message can quote an item, so it must never be shown.
    return ClientError({"Error": {"Code": code, "Message": SOUP.original.title}}, "PutItem")


def test_throttled_writes_are_retried(
    prod: Store, staging: Store, cli: Callable[..., tuple[bool, str]], aws: Aws
) -> None:
    fill(staging)
    throttled: set[int] = set()
    error = client_error("ProvisionedThroughputExceededException")

    def throttle(n: int, item: Item) -> None:
        # Every write is throttled once, bar the window's own, which botocore alone retries.
        if item != UPDATING_KEY and n not in throttled:
            throttled.add(n)
            raise error

    aws.on_write = throttle

    worked, output = cli(snapshot(prod))

    assert worked, output
    assert len(throttled) == len(aws.writes) - 2
    assert_holds_prod(staging, prod)


def test_progress_shows_through_the_load(
    prod: Store,
    cli: Callable[..., tuple[bool, str]],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(restore, "PROGRESS_ITEMS", 5)

    _, output = cli(snapshot(prod))

    assert "wrote 5 of " in output
    assert "wrote 10 of " in output


# Failures


@pytest.mark.parametrize("fail_at", [1, 2, 6, 12, 18])
def test_a_failure_leaves_the_window_open_and_a_rerun_finishes(
    prod: Store, staging: Store, cli: Callable[..., tuple[bool, str]], aws: Aws, fail_at: int
) -> None:
    fill(staging)
    key = snapshot(prod)
    before = versions(staging)
    error = client_error("ValidationException")

    def fail(n: int, _: Item) -> None:
        if n == fail_at:
            raise error

    aws.on_write = fail

    worked, output = cli(key)

    assert not worked
    assert "ValidationException" in output
    assert f"{STAGING} is still Updating" in output
    assert "rerun" in output
    assert staging.updating()
    partway = versions(staging)

    aws.on_write = lambda _, __: None
    aws.writes.clear()

    worked, output = cli(key)

    assert worked, output
    assert_holds_prod(staging, prod)
    after = versions(staging)
    assert all(after[name] > max(before[name], partway[name]) for name in after)


def test_an_interrupted_restore_says_staging_is_still_updating(
    prod: Store, staging: Store, cli: Callable[..., tuple[bool, str]], aws: Aws
) -> None:
    def interrupt(n: int, _: Item) -> None:
        if n == 5:
            raise KeyboardInterrupt

    aws.on_write = interrupt

    worked, output = cli(snapshot(prod))

    assert not worked
    assert f"{STAGING} is still Updating" in output
    assert staging.updating()


def test_an_interrupt_before_the_load_doesnt_say_staging_is_updating(
    prod: Store,
    staging: Store,
    cli: Callable[..., tuple[bool, str]],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def interrupt(*_: object) -> int:
        raise KeyboardInterrupt

    monkeypatch.setattr(restore, "copy_new_images", interrupt)

    worked, output = cli(snapshot(prod))

    assert not worked
    assert output.endswith("Restore failed: Interrupted")
    assert not staging.updating()


def test_a_table_that_doesnt_read_back_as_expected_stays_updating(
    prod: Store, staging: Store, cli: Callable[..., tuple[bool, str]], aws: Aws
) -> None:
    def meddle(n: int, _: Item) -> None:
        if n == 5:
            staging.client.put_item(TableName=STAGING, Item=card_key(OTHER_ID))

    aws.on_write = meddle

    worked, output = cli(snapshot(prod))

    assert not worked
    assert "0 missing and 1 extra" in output
    assert staging.updating()


def test_a_table_that_reads_back_without_an_item_stays_updating(
    prod: Store, staging: Store, cli: Callable[..., tuple[bool, str]], aws: Aws
) -> None:
    def meddle(_: int, item: Item) -> None:
        # The counter moves again once everything else is written.
        if item["PK"] == COLLECTION_KEY["PK"] and len(aws.counters()) == 1:
            staging.client.delete_item(TableName=STAGING, Key=recipe_key(SOUP.id))

    aws.on_write = meddle

    worked, output = cli(snapshot(prod))

    assert not worked
    assert "1 missing and 0 extra" in output
    assert staging.updating()


def test_a_sigterm_stops_the_load_as_an_interrupt_does(
    prod: Store, staging: Store, cli: Callable[..., tuple[bool, str]], aws: Aws
) -> None:
    def terminate(n: int, _: Item) -> None:
        if n == 5:
            signal.raise_signal(signal.SIGTERM)

    aws.on_write = terminate
    # So that without the CLI's own handler, the signal does nothing.
    before = signal.signal(signal.SIGTERM, signal.SIG_IGN)
    try:
        worked, output = cli(snapshot(prod))
    finally:
        signal.signal(signal.SIGTERM, before)

    assert not worked
    assert f"{STAGING} is still Updating" in output
    assert staging.updating()


def newer_snapshot(header: Item) -> None:
    header["schema_version"] = SCHEMA_VERSION + 1


def newer_item(item: Item) -> None:
    item["schema_version"] = {"N": str(SCHEMA_VERSION + 1)}


def unversioned_item(item: Item) -> None:
    del item["schema_version"]


def invalid_recipe(item: Item) -> None:
    item["tags"] = {"S": SOUP.original.title}


def invalid_settings(item: Item) -> None:
    item["store_categories"] = {"S": SOUP.original.title}


def unknown_kind(item: Item) -> None:
    item["PK"] = {"S": SOUP.original.title}


@pytest.mark.parametrize(
    "bad",
    [
        (newer_snapshot, None, "newer"),
        (newer_item, source_key(SOUP.dedupe_key), "newer"),
        (unversioned_item, source_key(SOUP.dedupe_key), "isn't a Backup Snapshot"),
        (invalid_recipe, recipe_key(SOUP.id), "Recipe isn't valid: tags"),
        (invalid_settings, KITCHEN_KEY, "KitchenSettings isn't valid: store_categories"),
        (unknown_kind, wording_key(GARLIC_WORDING.wording), "kind"),
        (unknown_kind, FAVORITE_SITES_KEY, "kind"),
    ],
)
def test_a_snapshot_that_cant_be_used_is_refused_before_any_write(
    prod: Store,
    staging: Store,
    cli: Callable[..., tuple[bool, str]],
    aws: Aws,
    bad: tuple[Callable[[Item], object], Item | None, str],
) -> None:
    change, at, why = bad
    fill(staging)
    key = snapshot(prod)
    rewrite(key, change, at)

    worked, output = cli(key)

    assert not worked
    assert why in output
    assert aws.writes == []


@pytest.mark.parametrize("needed", [COLLECTION_KEY, KITCHEN_KEY, FAVORITE_SITES_KEY])
def test_a_snapshot_without_an_item_the_api_needs_is_refused(
    prod: Store, staging: Store, cli: Callable[..., tuple[bool, str]], aws: Aws, needed: Item
) -> None:
    prod.client.delete_item(TableName=prod.table, Key=needed)

    worked, output = cli(snapshot(prod))

    assert not worked
    assert f"has no {needed['PK']['S']}" in output
    assert aws.writes == []


def test_any_other_table_is_refused(
    prod: Store, cli: Callable[..., tuple[bool, str]], aws: Aws
) -> None:
    before = dump(prod)

    for table in (prod.table, "plateful-prod", "plateful-staging-2"):
        worked, output = cli(snapshot(prod), table)
        assert not worked
        assert f"goes only into {STAGING}" in output

    assert aws.writes == []
    assert dump(prod) == before


def test_a_table_at_another_schema_is_refused(
    prod: Store, staging: Store, cli: Callable[..., tuple[bool, str]], aws: Aws
) -> None:
    staging.set_schema_version(SCHEMA_VERSION, SCHEMA_VERSION - 1)

    worked, output = cli(snapshot(prod))

    assert not worked
    assert "schema version" in output
    assert aws.writes == []


def test_a_librarys_logging_is_silenced(
    prod: Store,
    cli: Callable[..., tuple[bool, str]],
    aws: Aws,
) -> None:
    def warn(_: int, __: Item) -> None:
        # What a run outside pytest has: a warning with no handler goes to stderr.
        record = logging.getLogger("urllib3").makeRecord(
            "urllib3", logging.WARNING, "", 0, SOUP.original.title, (), None
        )
        if logging.getLogger("urllib3").isEnabledFor(logging.WARNING) and logging.lastResort:
            logging.lastResort.handle(record)

    aws.on_write = warn

    assert cli(snapshot(prod))[0]
    assert logging.getLogger("urllib3").isEnabledFor(logging.WARNING)


# Images


def test_only_missing_images_are_copied_and_the_backups_stay_as_they_were(
    prod: Store, cli: Callable[..., tuple[bool, str]], backups: BackupBucket
) -> None:
    s3 = backups.client
    key = snapshot(prod)
    for n in range(3):
        s3.put_object(Bucket=BACKUP_BUCKET, Key=f"images/{n}.webp", Body=b"backed up")
    s3.put_object(Bucket=IMAGES_BUCKET, Key="images/0.webp", Body=b"already here")
    s3.put_object(Bucket=IMAGES_BUCKET, Key="images/staging.webp", Body=b"only staging's")
    before = objects(s3, BACKUP_BUCKET)

    worked, output = cli(key)

    assert worked
    assert "copied 2 images" in output
    assert objects(s3, BACKUP_BUCKET) == before
    assert objects(s3, IMAGES_BUCKET) == {
        "images/0.webp": b"already here",
        "images/1.webp": b"backed up",
        "images/2.webp": b"backed up",
        "images/staging.webp": b"only staging's",
    }


def objects(s3: S3Client, bucket: str) -> dict[str, bytes]:
    listed = [o.get("Key", "") for o in s3.list_objects_v2(Bucket=bucket).get("Contents", [])]
    return {key: s3.get_object(Bucket=bucket, Key=key)["Body"].read() for key in listed}
