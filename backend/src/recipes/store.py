"""The single DynamoDB table: recipes, their cards, Source guards, Queued Ingests, Canonical
Ingredients, the Wording Cache, Kitchen settings, Favorite Sites, Week Plans and meta items.

The API is the table's only writer, bar Schema Migrations and restores. Every write to shared
collection data bumps `META#collection` in the same transaction, and versioned items are written
only if their version hasn't changed, except a Store Category delete's moves, which are conditional
on the ingredient's category.
Week Plans are private to the household, so they aren't shared collection data.
"""

import json
import os
import random
import time
from decimal import Decimal
from itertools import batched
from typing import TYPE_CHECKING, Any, cast

import boto3
from boto3.dynamodb.types import TypeDeserializer, TypeSerializer
from botocore.exceptions import ClientError

from recipes.models import (
    MAX_EXTRAS,
    SCHEMA_VERSION,
    CanonicalIngredient,
    Card,
    CollectionMeta,
    FavoriteSites,
    GroceryExtra,
    KitchenSettings,
    QueuedIngest,
    QueuedIngestReason,
    Recipe,
    SchemaMeta,
    SourceGuard,
    StoreCategory,
    WeekPlan,
    WeekVersions,
    Wording,
    card_for,
    normalize_wording,
)

if TYPE_CHECKING:
    from collections.abc import Callable, Iterable, Mapping, Sequence

    from pydantic import BaseModel
    from types_boto3_dynamodb import DynamoDBClient
    from types_boto3_dynamodb.type_defs import (
        KeysAndAttributesUnionTypeDef,
        QueryInputTypeDef,
        TransactWriteItemTypeDef,
    )

# An item in DynamoDB's attribute-value form, e.g. {"PK": {"S": "CARD"}}.
type Item = dict[str, Any]

COLLECTION_KEY: Item = {"PK": {"S": "META#collection"}, "SK": {"S": "META"}}
SCHEMA_KEY: Item = {"PK": {"S": "META#schema"}, "SK": {"S": "META"}}
# Present only while Updating: a migration is running and the API refuses every write.
UPDATING_KEY: Item = {"PK": {"S": "META#updating"}, "SK": {"S": "META"}}
KITCHEN_KEY: Item = {"PK": {"S": "SETTINGS#kitchen"}, "SK": {"S": "SETTINGS"}}
FAVORITE_SITES_KEY: Item = {"PK": {"S": "SETTINGS#favorite-sites"}, "SK": {"S": "SETTINGS"}}

# The Store Categories a new stack starts with, in Grocery List order.
STORE_CATEGORIES = ["Household", "Produce", "Meat", "Aisles", "Spices", "Dairy", "Frozen", "Bakery"]

# A transaction holds at most 100 items. Store.enrich_recipe and Store.review_recipe write these
# three, and one more for each Canonical Ingredient and wording they write.
MAX_TRANSACTION_ITEMS = 100
ENRICH_FIXED_ITEMS = ("the recipe", "its card", "META#collection")
MAX_LEARNED = MAX_TRANSACTION_ITEMS - len(ENRICH_FIXED_ITEMS)

# Store.save_store_categories moves Canonical Ingredients in transactions that also hold these.
MOVE_FIXED_ITEMS = ("the Kitchen settings, or a check on them", "META#collection")
MAX_MOVES = MAX_TRANSACTION_ITEMS - len(MOVE_FIXED_ITEMS)

# The most keys one BatchGetItem reads.
BATCH_GET_KEYS = 100

# How many times a transaction or a read is tried before giving up, and the first backoff.
ATTEMPTS = 4
BACKOFF_SECONDS = 0.05


class VersionConflict(Exception):
    """The item changed since it was read: reload and show the newer state."""


class ExtrasFull(Exception):
    """The week already has MAX_EXTRAS Extras (the argument), and this one's id isn't among them."""


class DuplicateSource(Exception):
    """A recipe from this Source is in the Collection, or a Queued Ingest has reserved it."""


class SourceHeld(Exception):
    """A restored recipe's Source has been claimed by another recipe or a Queued Ingest, which the
    message names by its id alone."""


class TableUpdating(Exception):
    """The table is Updating, so nothing may be restored into it."""


class CanonicalExists(Exception):
    """A Canonical Ingredient with this id is already in the table."""


class WordingConfirmed(Exception):
    """An editor confirmed this wording's Canonical Ingredient, so enrichment can't replace it."""


class SchemaMismatch(RuntimeError):
    """The table holds another schema version than this code handles."""


class SchemaMissing(RuntimeError):
    """`META#schema` is still missing after bootstrapping, so the table's version is unknown."""


def recipe_key(recipe_id: str) -> Item:
    return {"PK": {"S": f"RECIPE#{recipe_id}"}, "SK": {"S": "RECIPE"}}


def card_key(recipe_id: str) -> Item:
    return {"PK": {"S": "CARD"}, "SK": {"S": recipe_id}}


def source_key(dedupe_key: str) -> Item:
    return {"PK": {"S": f"SOURCE#{dedupe_key}"}, "SK": {"S": "SOURCE"}}


def queued_ingest_key(ingest_id: str) -> Item:
    # One partition, like the cards, so listing them is a query. ULIDs sort in queue order.
    return {"PK": {"S": "INGEST"}, "SK": {"S": ingest_id}}


def canonical_key(canonical_id: str) -> Item:
    return {"PK": {"S": "CANON"}, "SK": {"S": canonical_id}}


def wording_key(wording: str) -> Item:
    return {"PK": {"S": "WORDING"}, "SK": {"S": wording}}


def week_key(monday: str) -> Item:
    return {"PK": {"S": f"WEEK#{monday}"}, "SK": {"S": "WEEK"}}


# Each kind of item's model, by its partition key, or by the key's prefix where the rest names the
# item.
MODELS: dict[str, type[BaseModel]] = {
    "META#collection": CollectionMeta,
    "META#schema": SchemaMeta,
    "SETTINGS#kitchen": KitchenSettings,
    "SETTINGS#favorite-sites": FavoriteSites,
    "RECIPE#": Recipe,
    "CARD": Card,
    "SOURCE#": SourceGuard,
    "INGEST": QueuedIngest,
    "CANON": CanonicalIngredient,
    "WORDING": Wording,
    "WEEK#": WeekPlan,
}

_serializer = TypeSerializer()
_deserializer = TypeDeserializer()


def _to_item(model: BaseModel, key: Item) -> Item:
    stored = getattr(model, "schema_version", None)
    if stored != SCHEMA_VERSION:
        msg = f"{key['PK']['S']} is at schema version {stored}, not {SCHEMA_VERSION}"
        raise ValueError(msg)
    # DynamoDB takes numbers as Decimal, never float.
    document = json.loads(model.model_dump_json(), parse_float=Decimal)
    return {**key, **{name: _serializer.serialize(value) for name, value in document.items()}}


def _plain(value: object) -> object:
    # DynamoDB returns every number as Decimal: whole ones become ints, the rest floats.
    if isinstance(value, Decimal):
        return int(value) if value == value.to_integral_value() else float(value)
    if isinstance(value, dict):
        return {k: _plain(v) for k, v in cast("dict[str, object]", value).items()}
    if isinstance(value, list):
        return [_plain(v) for v in cast("list[object]", value)]
    return value


def _from_item[M: BaseModel](model: type[M], item: Item) -> M:
    document = {
        name: _deserializer.deserialize(value)
        for name, value in item.items()
        if name not in {"PK", "SK"}
    }
    return model.model_validate(_plain(document))


def parsed(item: Item) -> BaseModel | None:
    """`item` as its kind's model, or None if there is no such kind."""
    pk = item["PK"]["S"]
    model = MODELS.get(pk) or MODELS.get(pk.partition("#")[0] + "#")
    return None if model is None else _from_item(model, item)


def recipe_items(recipe: Recipe) -> tuple[Item, Item]:
    """The recipe's item and its card's."""
    return (
        _to_item(recipe, recipe_key(recipe.id)),
        _to_item(card_for(recipe), card_key(recipe.id)),
    )


def source_guard_item(holder: Recipe | QueuedIngest) -> Item:
    """The Source guard that claims `holder`'s Source for it."""
    if isinstance(holder, Recipe):
        guard = SourceGuard(schema_version=holder.schema_version, recipe_id=holder.id)
    else:
        guard = SourceGuard(schema_version=holder.schema_version, queued_ingest_id=holder.id)
    return _to_item(guard, source_key(holder.dedupe_key))


def is_wording_key(key: str) -> bool:
    """Whether the Wording Cache still uses the entry stored at `key`. One stored before wordings
    shed their symbols ("▢ sea salt") can't stand in for the wording it now normalizes to.
    """
    return key == normalize_wording(key)


def empty_week(monday: str) -> WeekPlan:
    return WeekPlan(
        schema_version=SCHEMA_VERSION, week_start=monday, days=[[] for _ in range(7)], version=0
    )


def week_item(plan: WeekPlan) -> Item:
    """The whole week's item. Its ticks are a set, and DynamoDB has no empty one."""
    item = _to_item(plan, week_key(plan.week_start))
    del item["grocery_ticks"]
    if plan.grocery_ticks:
        item["grocery_ticks"] = {"SS": plan.grocery_ticks}
    return item


def stored_number(item: Item | None, name: str) -> int:
    """The whole number `item` has at `name`, or 0 without the item or the attribute."""
    return 0 if item is None or name not in item else int(item[name]["N"])


def restored_recipe(recipe: Recipe, stored: Item | None, version: int) -> Recipe:
    """A Backup Snapshot's recipe as it goes back over the `stored` one, at `version`. Our
    Version's last ids end at the higher of the two, so an id given since is never given again.
    """
    last_ids = {
        name: max(last, stored_number(stored, name))
        for name, last in (
            ("our_version_last_line", recipe.our_version_last_line),
            ("our_version_last_step", recipe.our_version_last_step),
        )
    }
    return recipe.model_copy(update={"version": version, **last_ids})


def create_table(client: DynamoDBClient, name: str) -> None:
    """Create the table on fake AWS. Terraform creates the real stacks' tables."""
    client.create_table(
        TableName=name,
        KeySchema=[
            {"AttributeName": "PK", "KeyType": "HASH"},
            {"AttributeName": "SK", "KeyType": "RANGE"},
        ],
        AttributeDefinitions=[
            {"AttributeName": "PK", "AttributeType": "S"},
            {"AttributeName": "SK", "AttributeType": "S"},
        ],
        BillingMode="PAY_PER_REQUEST",
    )


def _backoff(attempt: int) -> float:
    """A random delay up to twice the last, so racing writers spread out."""
    return random.SystemRandom().uniform(0, BACKOFF_SECONDS * 2**attempt)


class Store:
    def __init__(
        self,
        table_name: str,
        client: DynamoDBClient | None = None,
        *,
        sleep: Callable[[float], None] = time.sleep,
    ) -> None:
        self.table = table_name
        self.client: DynamoDBClient = client or boto3.client("dynamodb")
        self.sleep = sleep

    @classmethod
    def from_env(cls) -> Store:
        return cls(os.environ["TABLE_NAME"])

    # Bootstrap and schema

    def bootstrap(self) -> None:
        """Bootstrap a new stack, or check an existing one is at this code's schema version and
        give it any item it lacks.

        Raises SchemaMismatch if it isn't, so the API refuses to start.
        """
        stored = self.schema_version()
        if stored is None:
            self._create_stack()
            stored = self._await_schema_version()
        if stored != SCHEMA_VERSION:
            msg = f"The table is at schema version {stored}, but this API handles {SCHEMA_VERSION}"
            raise SchemaMismatch(msg)
        self._ensure_favorite_sites()

    def schema_version(self) -> int | None:
        item = self._get(SCHEMA_KEY, consistent=True)
        return None if item is None else _from_item(SchemaMeta, item).schema_version

    def collection_version(self) -> int:
        return _from_item(CollectionMeta, self._get_bootstrapped(COLLECTION_KEY)).collection_version

    def sync_meta(self) -> tuple[int, bool]:
        """The collection version and whether the table is Updating, in one BatchGet, each item
        read consistently."""
        wanted: dict[str, KeysAndAttributesUnionTypeDef] = {
            self.table: {"Keys": [COLLECTION_KEY, UPDATING_KEY], "ConsistentRead": True}
        }
        found: list[Item] = []
        for attempt in range(ATTEMPTS):
            response = self.client.batch_get_item(RequestItems=wanted)
            found += response.get("Responses", {}).get(self.table, [])
            wanted = dict(response.get("UnprocessedKeys", {}))
            if not wanted:
                break
            self.sleep(_backoff(attempt))
        else:
            msg = "DynamoDB kept leaving META unprocessed"
            raise RuntimeError(msg)
        by_pk = {item["PK"]["S"]: item for item in found}
        collection = by_pk.get(COLLECTION_KEY["PK"]["S"])
        if collection is None:
            msg = "META#collection is missing: the table hasn't been bootstrapped"
            raise LookupError(msg)
        updating = UPDATING_KEY["PK"]["S"] in by_pk
        return _from_item(CollectionMeta, collection).collection_version, updating

    def updating(self) -> bool:
        """Whether the table is Updating, read consistently so a write never slips in after."""
        return self._get(UPDATING_KEY, consistent=True) is not None

    def begin_updating(self) -> None:
        self.client.put_item(TableName=self.table, Item=UPDATING_KEY)

    def end_updating(self) -> None:
        self.client.delete_item(TableName=self.table, Key=UPDATING_KEY)

    def set_schema_version(self, from_: int, to: int) -> None:
        """Move `META#schema` from `from_` to `to`; DynamoDB's ConditionalCheckFailedException if
        it isn't at `from_`."""
        self.client.update_item(
            TableName=self.table,
            Key=SCHEMA_KEY,
            UpdateExpression="SET schema_version = :to",
            ConditionExpression="schema_version = :from",
            ExpressionAttributeValues={":to": {"N": str(to)}, ":from": {"N": str(from_)}},
        )

    def _create_stack(self) -> None:
        settings = KitchenSettings(
            schema_version=SCHEMA_VERSION,
            version=1,
            store_categories=[StoreCategory(id=n.lower(), name=n) for n in STORE_CATEGORIES],
        )
        # Creating the Kitchen settings is the collection's first write.
        collection = CollectionMeta(schema_version=SCHEMA_VERSION, collection_version=1)
        try:
            self._transact(
                [
                    self._create(SchemaMeta(schema_version=SCHEMA_VERSION), SCHEMA_KEY),
                    self._create(collection, COLLECTION_KEY),
                    self._create(settings, KITCHEN_KEY),
                    self._create_favorite_sites(),
                ]
            )
        except VersionConflict:
            pass  # another start kept winning the race, so it's bootstrapping the stack
        except _Cancelled as cancelled:
            # Another start bootstrapped the stack first, or is doing so now.
            if not cancelled.reasons <= {"ConditionalCheckFailed", "TransactionConflict"}:
                raise

    def _create_favorite_sites(self) -> TransactWriteItemTypeDef:
        sites = FavoriteSites(schema_version=SCHEMA_VERSION, version=1, sites=[])
        return self._create(sites, FAVORITE_SITES_KEY)

    def _ensure_favorite_sites(self) -> None:
        """Add the empty item to a stack bootstrapped before it, moving phones and CloudFront off
        the cached bundle without it. If another start added it first, nothing changes. Retries
        spent raise VersionConflict, so the API never starts with every bundle read failing.
        """
        if self._get(FAVORITE_SITES_KEY, consistent=True) is not None:
            return
        created = self._create_favorite_sites()
        try:
            self._transact([created, self._bump_collection()])
        except _Cancelled as cancelled:
            if not cancelled.failed(created):
                raise

    def _await_schema_version(self) -> int:
        """`META#schema` once some start's bootstrap has written it, which may take a moment."""
        for attempt in range(ATTEMPTS):
            stored = self.schema_version()
            if stored is not None:
                return stored
            if attempt < ATTEMPTS - 1:
                self.sleep(_backoff(attempt))
        msg = "META#schema is still missing after bootstrapping"
        raise SchemaMissing(msg)

    # Recipes and their cards

    def add_recipe(self, recipe: Recipe) -> Recipe:
        """Add a new recipe at version 1, with its card and its Source guard."""
        added = recipe.model_copy(update={"version": 1})
        guard = self._guard_source(added)
        try:
            self._transact(
                [
                    guard,
                    self._create(added, recipe_key(added.id)),
                    self._put_card(added),
                    self._bump_collection(),
                ]
            )
        except _Cancelled as cancelled:
            if cancelled.failed(guard):
                raise DuplicateSource(added.dedupe_key) from None
            raise
        return added

    def update_recipe(self, recipe: Recipe) -> Recipe:
        """Write the recipe and its card if the stored recipe is still at `recipe.version`.

        A changed `dedupe_key` would strand its Source guard, so it's refused as a VersionConflict.
        """
        return self._save_versioned(
            recipe,
            recipe_key(recipe.id),
            shared=True,
            also=lambda saved: [self._put_card(saved)],
            unchanged=("dedupe_key",),
        )

    def enrich_recipe(
        self,
        recipe: Recipe,
        canonical_ingredients: Iterable[CanonicalIngredient],
        wordings: Iterable[Wording],
    ) -> Recipe:
        """`update_recipe`, creating the new Canonical Ingredients at version 1 and learning the
        wordings in the same transaction: ENRICH_FIXED_ITEMS and these, at most MAX_LEARNED.

        Raises CanonicalExists or WordingConfirmed, and VersionConflict, writing nothing.
        """
        created = [
            self._create(canonical.model_copy(update={"version": 1}), canonical_key(canonical.id))
            for canonical in canonical_ingredients
        ]
        learned = [self._learn_wording(wording) for wording in wordings]
        try:
            return self._save_versioned(
                recipe,
                recipe_key(recipe.id),
                shared=True,
                also=lambda saved: [self._put_card(saved), *created, *learned],
                unchanged=("dedupe_key",),
            )
        except _Cancelled as cancelled:
            if any(cancelled.failed(item) for item in created):
                raise CanonicalExists from None
            if any(cancelled.failed(item) for item in learned):
                raise WordingConfirmed from None
            raise

    def review_recipe(
        self,
        recipe: Recipe,
        canonical_ingredients: Iterable[CanonicalIngredient],
        wordings: Iterable[Wording],
        *,
        created: Iterable[CanonicalIngredient] = (),
        overwrite_wordings: Iterable[Wording] = (),
    ) -> Recipe:
        """`update_recipe`, writing each changed Canonical Ingredient if it is still at its
        version, each wording unless an editor confirmed it meanwhile, each `created` Canonical
        Ingredient if its id is free, and each of `overwrite_wordings`, which an editor set, over
        any other, in the same transaction: ENRICH_FIXED_ITEMS and these, at most MAX_LEARNED.
        A wording is in `wordings` or `overwrite_wordings`, never both.

        Raises VersionConflict if any of them changed, writing nothing.
        """
        wordings, overwrite_wordings = list(wordings), list(overwrite_wordings)
        both = {w.wording for w in wordings} & {w.wording for w in overwrite_wordings}
        if both:
            msg = f"Wordings both learned and overwritten: {', '.join(sorted(both))}"
            raise ValueError(msg)
        replaced = [
            self._replace(
                canonical.model_copy(update={"version": canonical.version + 1}),
                canonical_key(canonical.id),
                canonical.version,
            )
            for canonical in canonical_ingredients
        ]
        replaced += [self._create(canonical, canonical_key(canonical.id)) for canonical in created]
        learned = [self._learn_wording(wording) for wording in wordings]
        overwritten: list[TransactWriteItemTypeDef] = [
            {"Put": {"TableName": self.table, "Item": _to_item(w, wording_key(w.wording))}}
            for w in overwrite_wordings
        ]
        try:
            return self._save_versioned(
                recipe,
                recipe_key(recipe.id),
                shared=True,
                also=lambda saved: [self._put_card(saved), *replaced, *learned, *overwritten],
                unchanged=("dedupe_key",),
            )
        except _Cancelled as cancelled:
            if any(cancelled.failed(item) for item in [*replaced, *learned]):
                raise VersionConflict(recipe.id) from None
            raise

    def delete_recipe(self, recipe: Recipe) -> None:
        """Delete the recipe, its card and its Source guard if the stored recipe is still at
        `recipe.version`, so its Source can be added again. Raises VersionConflict otherwise.
        """
        deleted: TransactWriteItemTypeDef = {
            "Delete": {
                "TableName": self.table,
                "Key": recipe_key(recipe.id),
                "ConditionExpression": "#version = :expected",
                "ExpressionAttributeNames": {"#version": "version"},
                "ExpressionAttributeValues": {":expected": {"N": str(recipe.version)}},
            }
        }
        guard: TransactWriteItemTypeDef = {
            "Delete": {
                "TableName": self.table,
                "Key": source_key(recipe.dedupe_key),
                "ConditionExpression": "recipe_id = :id",
                "ExpressionAttributeValues": {":id": {"S": recipe.id}},
            }
        }
        try:
            self._transact(
                [
                    deleted,
                    {"Delete": {"TableName": self.table, "Key": card_key(recipe.id)}},
                    guard,
                    self._bump_collection(),
                ]
            )
        except _Cancelled as cancelled:
            # A Source guard that is gone or names another recipe leaves the delete unsafe too.
            if cancelled.failed(deleted) or cancelled.failed(guard):
                raise VersionConflict(recipe.id) from None
            raise

    def get_recipe(self, recipe_id: str) -> Recipe | None:
        # Consistent, like the card that names the version a phone asks for.
        item = self._get(recipe_key(recipe_id), consistent=True)
        return None if item is None else _from_item(Recipe, item)

    def recipes(self) -> list[Recipe]:
        """Every recipe in the Collection, by its card, read consistently."""
        keys = [recipe_key(card.id) for card in self.cards()]
        found: list[Recipe] = []
        for chunk in batched(keys, BATCH_GET_KEYS, strict=False):
            wanted: dict[str, KeysAndAttributesUnionTypeDef] = {
                self.table: {"Keys": list(chunk), "ConsistentRead": True}
            }
            for attempt in range(ATTEMPTS):
                response = self.client.batch_get_item(RequestItems=wanted)
                items = response.get("Responses", {}).get(self.table, [])
                found += [_from_item(Recipe, item) for item in items]
                wanted = dict(response.get("UnprocessedKeys", {}))
                if not wanted:
                    break
                self.sleep(_backoff(attempt))
            else:
                msg = "DynamoDB kept leaving recipes unprocessed"
                raise RuntimeError(msg)
        return sorted(found, key=lambda recipe: recipe.id)

    def cards(self, page_size: int | None = None) -> list[Card]:
        """Every card, in id order, read consistently so none is older than the counter.

        `page_size` lets tests force several pages.
        """
        return self._partition(Card, "CARD", page_size)

    # Canonical Ingredients and the Wording Cache

    def canonical_ingredients(self, page_size: int | None = None) -> list[CanonicalIngredient]:
        """Every Canonical Ingredient, in id order. `page_size` lets tests force several pages."""
        return self._partition(CanonicalIngredient, "CANON", page_size)

    def canonical_ingredient(self, canonical_id: str) -> CanonicalIngredient | None:
        item = self._get(canonical_key(canonical_id), consistent=True)
        return None if item is None else _from_item(CanonicalIngredient, item)

    def save_canonical_ingredient(
        self, ingredient: CanonicalIngredient, *, kitchen_version: int | None = None
    ) -> CanonicalIngredient:
        """Write the Canonical Ingredient if the stored one is still at `ingredient.version` and,
        given `kitchen_version`, the Kitchen settings are still at it, so that it can't land in a
        Store Category being deleted. Raises VersionConflict otherwise.
        """
        checks = [] if kitchen_version is None else [self._kitchen_unchanged(kitchen_version)]
        try:
            return self._save_versioned(
                ingredient, canonical_key(ingredient.id), shared=True, also=lambda _: checks
            )
        except _Cancelled as cancelled:
            if any(cancelled.failed(check) for check in checks):
                raise VersionConflict(KITCHEN_KEY["PK"]["S"]) from None
            raise

    def wording(self, wording: str) -> Wording | None:
        """The Wording Cache's entry for a normalized wording, if it has one."""
        item = self._get(wording_key(wording), consistent=True)
        return None if item is None else _from_item(Wording, item)

    def wordings(self, page_size: int | None = None) -> list[Wording]:
        """The Wording Cache, in wording order, without the entries it no longer uses. `page_size`
        lets tests force several pages.
        """
        return self._partition(Wording, "WORDING", page_size, keep=is_wording_key)

    # Source guards and Queued Ingests

    def source_guard(self, dedupe_key: str) -> SourceGuard | None:
        """What has claimed the Source with this dedupe key, if anything has."""
        item = self._get(source_key(dedupe_key), consistent=True)
        return None if item is None else _from_item(SourceGuard, item)

    def queue_ingest(self, queued: QueuedIngest) -> None:
        """Add a Queued Ingest with the Source guard that reserves its Source. It isn't shared
        collection data, so `META#collection` stays as it is.
        """
        guard = self._guard_source(queued)
        try:
            self._transact([guard, self._create(queued, queued_ingest_key(queued.id))])
        except _Cancelled as cancelled:
            if cancelled.failed(guard):
                raise DuplicateSource(queued.dedupe_key) from None
            raise

    def queued_ingests(self, page_size: int | None = None) -> list[QueuedIngest]:
        """Every Queued Ingest, oldest first. `page_size` lets tests force several pages."""
        return self._partition(QueuedIngest, "INGEST", page_size)

    def queued_ingest(self, ingest_id: str) -> QueuedIngest | None:
        item = self._get(queued_ingest_key(ingest_id), consistent=True)
        return None if item is None else _from_item(QueuedIngest, item)

    def recipe_from_queued_ingest(self, recipe: Recipe, queued: QueuedIngest) -> Recipe:
        """Add a new recipe at version 1 with its card, delete the Queued Ingest and repoint its
        Source guard at the recipe, in one transaction, so of two saves only the first writes.

        Raises VersionConflict if the Queued Ingest has gone or no longer holds the guard.
        """
        added = recipe.model_copy(update={"version": 1})
        deleted: TransactWriteItemTypeDef = {
            "Delete": {
                "TableName": self.table,
                "Key": queued_ingest_key(queued.id),
                "ConditionExpression": "attribute_exists(PK)",
            }
        }
        guard: TransactWriteItemTypeDef = {
            "Put": {
                "TableName": self.table,
                "Item": _to_item(
                    SourceGuard(schema_version=added.schema_version, recipe_id=added.id),
                    source_key(queued.dedupe_key),
                ),
                "ConditionExpression": "queued_ingest_id = :id",
                "ExpressionAttributeValues": {":id": {"S": queued.id}},
            }
        }
        try:
            self._transact(
                [
                    deleted,
                    guard,
                    self._create(added, recipe_key(added.id)),
                    self._put_card(added),
                    self._bump_collection(),
                ]
            )
        except _Cancelled as cancelled:
            if cancelled.failed(deleted) or cancelled.failed(guard):
                raise VersionConflict(queued.id) from None
            raise
        return added

    def discard_queued_ingest(self, queued: QueuedIngest) -> bool:
        """Delete the Queued Ingest and the Source guard that reserves its Source, in one
        transaction, so the Source can be ingested again. `META#collection` stays as it is.

        False means the Queued Ingest has gone. Raises VersionConflict if it no longer holds the
        guard, so a guard that a recipe took over is never deleted.
        """
        deleted: TransactWriteItemTypeDef = {
            "Delete": {
                "TableName": self.table,
                "Key": queued_ingest_key(queued.id),
                "ConditionExpression": "attribute_exists(PK)",
            }
        }
        guard: TransactWriteItemTypeDef = {
            "Delete": {
                "TableName": self.table,
                "Key": source_key(queued.dedupe_key),
                "ConditionExpression": "queued_ingest_id = :id",
                "ExpressionAttributeValues": {":id": {"S": queued.id}},
            }
        }
        try:
            self._transact([deleted, guard])
        except _Cancelled as cancelled:
            if cancelled.failed(deleted):
                return False
            if cancelled.failed(guard):
                raise VersionConflict(queued.id) from None
            raise
        return True

    def mark_needs_page(self, ingest_id: str, reason: QueuedIngestReason) -> QueuedIngest | None:
        """Move a waiting Queued Ingest to `needs_page` for `reason`, and return it as it now is.
        One that already needs its page keeps its reason, and None means there's no such item.
        """
        marked: TransactWriteItemTypeDef = {
            "Update": {
                "TableName": self.table,
                "Key": queued_ingest_key(ingest_id),
                "UpdateExpression": "SET #state = :needs_page, #reason = :reason",
                "ConditionExpression": "#state = :waiting",
                "ExpressionAttributeNames": {"#state": "state", "#reason": "reason"},
                "ExpressionAttributeValues": {
                    ":needs_page": {"S": "needs_page"},
                    ":reason": {"S": reason},
                    ":waiting": {"S": "waiting"},
                },
            }
        }
        try:
            self._transact([marked])
        except _Cancelled as cancelled:
            if not cancelled.failed(marked):
                raise
        return self.queued_ingest(ingest_id)

    def record_failed_attempt(
        self, ingest_id: str, reason: QueuedIngestReason
    ) -> QueuedIngest | None:
        """Set a waiting Queued Ingest's reason to why its latest fallback failed, leaving it
        waiting, and return it as it now is. One that needs its page keeps its reason, and None
        means there's no such item.
        """
        recorded: TransactWriteItemTypeDef = {
            "Update": {
                "TableName": self.table,
                "Key": queued_ingest_key(ingest_id),
                "UpdateExpression": "SET #reason = :reason",
                "ConditionExpression": "#state = :waiting",
                "ExpressionAttributeNames": {"#state": "state", "#reason": "reason"},
                "ExpressionAttributeValues": {
                    ":reason": {"S": reason},
                    ":waiting": {"S": "waiting"},
                },
            }
        }
        try:
            self._transact([recorded])
        except _Cancelled as cancelled:
            if not cancelled.failed(recorded):
                raise
        return self.queued_ingest(ingest_id)

    # Kitchen settings

    def kitchen_settings(self) -> KitchenSettings:
        return _from_item(KitchenSettings, self._get_bootstrapped(KITCHEN_KEY))

    def save_kitchen_settings(self, settings: KitchenSettings) -> KitchenSettings:
        """Write the settings if the stored ones are still at `settings.version`."""
        return self._save_versioned(settings, KITCHEN_KEY, shared=True)

    def save_store_categories(
        self, settings: KitchenSettings, moves: Mapping[str, str]
    ) -> KitchenSettings:
        """`save_kitchen_settings`, moving the Canonical Ingredients of each Store Category in
        `moves` to the category it maps to, in the same transaction if MAX_MOVES of them fit.

        Otherwise they move in chunks and the settings are written last, so a failure part way
        leaves the deleted categories in place, and a retry moves the rest. Ingredients read
        again after the chunks move with the settings. Raises VersionConflict if anything changed.
        """
        waiting = self._in_categories(moves)
        while len(waiting) > MAX_MOVES:
            for chunk in batched(waiting, MAX_MOVES, strict=False):
                self._move_chunk(chunk, moves, settings.version)
            waiting = self._in_categories(moves)
        moved = [self._move(ingredient, moves) for ingredient in waiting]
        try:
            return self._save_versioned(settings, KITCHEN_KEY, shared=True, also=lambda _: moved)
        except _Cancelled as cancelled:
            if any(cancelled.failed(item) for item in moved):
                raise VersionConflict(KITCHEN_KEY["PK"]["S"]) from None
            raise

    def _in_categories(self, moves: Mapping[str, str]) -> list[CanonicalIngredient]:
        if not moves:
            return []
        return [c for c in self.canonical_ingredients() if c.store_category_id in moves]

    def _move_chunk(
        self,
        ingredients: Iterable[CanonicalIngredient],
        moves: Mapping[str, str],
        kitchen_version: int,
    ) -> None:
        check = self._kitchen_unchanged(kitchen_version)
        moved = [self._move(ingredient, moves) for ingredient in ingredients]
        try:
            self._transact([check, *moved, self._bump_collection()])
        except _Cancelled as cancelled:
            if any(cancelled.failed(item) for item in [check, *moved]):
                raise VersionConflict(KITCHEN_KEY["PK"]["S"]) from None
            raise

    def _move(
        self, ingredient: CanonicalIngredient, moves: Mapping[str, str]
    ) -> TransactWriteItemTypeDef:
        """Change only the Store Category and the version, on the condition that the category is
        as read, so a concurrent Pantry Staple change is kept rather than conflicting.
        """
        return {
            "Update": {
                "TableName": self.table,
                "Key": canonical_key(ingredient.id),
                "UpdateExpression": "SET store_category_id = :to ADD #version :one",
                "ConditionExpression": "store_category_id = :from",
                "ExpressionAttributeNames": {"#version": "version"},
                "ExpressionAttributeValues": {
                    ":to": {"S": moves[ingredient.store_category_id]},
                    ":from": {"S": ingredient.store_category_id},
                    ":one": {"N": "1"},
                },
            }
        }

    def _kitchen_unchanged(self, version: int) -> TransactWriteItemTypeDef:
        return {
            "ConditionCheck": {
                "TableName": self.table,
                "Key": KITCHEN_KEY,
                "ConditionExpression": "#version = :expected",
                "ExpressionAttributeNames": {"#version": "version"},
                "ExpressionAttributeValues": {":expected": {"N": str(version)}},
            }
        }

    # Favorite Sites

    def favorite_sites(self) -> FavoriteSites:
        return _from_item(FavoriteSites, self._get_bootstrapped(FAVORITE_SITES_KEY))

    def save_favorite_sites(self, sites: FavoriteSites) -> FavoriteSites:
        """Write the sites if the stored ones are still at `sites.version`."""
        return self._save_versioned(sites, FAVORITE_SITES_KEY, shared=True)

    # Week Plans

    def week_plan(self, monday: str) -> WeekPlan:
        """The week's plan, or an empty one at version 0 if nothing has been placed in it."""
        item = self._get(week_key(monday), consistent=True)
        return empty_week(monday) if item is None else _from_item(WeekPlan, item)

    def week_versions(self, mondays: Sequence[str]) -> dict[str, WeekVersions]:
        """Each week's plan and grocery versions, 0 for a week with no item, in one read of them
        all.
        """
        versions = dict.fromkeys(mondays, WeekVersions(version=0, grocery_version=0))
        if not versions:
            return versions
        wanted: dict[str, KeysAndAttributesUnionTypeDef] = {
            self.table: {
                "Keys": [week_key(monday) for monday in versions],
                "ProjectionExpression": "PK, #version, #grocery",
                "ExpressionAttributeNames": {"#version": "version", "#grocery": "grocery_version"},
                "ConsistentRead": True,
            }
        }
        for attempt in range(ATTEMPTS):
            response = self.client.batch_get_item(RequestItems=wanted)
            for item in response.get("Responses", {}).get(self.table, []):
                monday = str(_deserializer.deserialize(item["PK"])).removeprefix("WEEK#")
                grocery = item.get("grocery_version", {"N": "0"})
                versions[monday] = WeekVersions(
                    version=int(_deserializer.deserialize(item["version"])),
                    grocery_version=int(_deserializer.deserialize(grocery)),
                )
            wanted = dict(response.get("UnprocessedKeys", {}))
            if not wanted:
                return versions
            self.sleep(_backoff(attempt))
        msg = "DynamoDB kept leaving weeks unprocessed"
        raise RuntimeError(msg)

    def save_week_plan(self, plan: WeekPlan) -> WeekPlan:
        """Write the plan's days at its next version if the stored plan is still at `plan.version`,
        creating the item from version 0. Only the days and the version are written, because
        grocery ticks and Extras change on the same item, and its grocery version, without moving
        its version.

        Raises VersionConflict otherwise.
        """
        saved = plan.model_copy(update={"version": plan.version + 1})
        key = week_key(plan.week_start)
        item = _to_item(saved, key)
        write: TransactWriteItemTypeDef
        if plan.version == 0:
            # Leave these out: DynamoDB has no empty set, so the first tick's ADD makes the ticks,
            # the first Extra makes the extras map, and either's ADD makes the grocery version.
            created = {
                name: value
                for name, value in item.items()
                if name not in {"grocery_ticks", "grocery_extras", "grocery_version"}
            }
            write = {
                "Put": {
                    "TableName": self.table,
                    "Item": created,
                    "ConditionExpression": "attribute_not_exists(PK)",
                }
            }
        else:
            write = {
                "Update": {
                    "TableName": self.table,
                    "Key": key,
                    "UpdateExpression": "SET #days = :days, #version = :version",
                    "ConditionExpression": "#version = :expected",
                    "ExpressionAttributeNames": {"#days": "days", "#version": "version"},
                    "ExpressionAttributeValues": {
                        ":days": item["days"],
                        ":version": item["version"],
                        ":expected": {"N": str(plan.version)},
                    },
                }
            }
        try:
            self._transact([write])
        except _Cancelled as cancelled:
            if cancelled.failed(write):
                raise VersionConflict(key["PK"]["S"]) from None
            raise
        return saved

    def set_grocery_tick(self, monday: str, tick: str, *, ticked: bool) -> WeekPlan | None:
        """Add the tick to the week's set, or remove it, in place: no version check and no version
        bump, so ticks from two phones and a plan write all survive. It adds 1 to the grocery
        version, even when the tick was already there or wasn't. DynamoDB drops the attribute when
        its last tick goes. None if the week has no plan.
        """
        if ticked:
            update = "ADD #ticks :tick, #grocery :one"
        else:
            update = "DELETE #ticks :tick ADD #grocery :one"
        try:
            response = self.client.update_item(
                TableName=self.table,
                Key=week_key(monday),
                UpdateExpression=update,
                ConditionExpression="attribute_exists(PK)",
                ExpressionAttributeNames={"#ticks": "grocery_ticks", "#grocery": "grocery_version"},
                ExpressionAttributeValues={":tick": {"SS": [tick]}, ":one": {"N": "1"}},
                ReturnValues="ALL_NEW",
            )
        except ClientError as error:
            if error.response.get("Error", {}).get("Code") == "ConditionalCheckFailedException":
                return None
            raise
        return _from_item(WeekPlan, response["Attributes"])

    def set_grocery_extra(self, monday: str, extra_id: str, extra: GroceryExtra) -> WeekPlan | None:
        """Add the Extra to the week's map, or replace the one with its id, in place: no version
        check and no version bump, but a grocery version bump, like a tick. DynamoDB can't set a
        key in a map the item doesn't have, so the first Extra makes the map, and if another
        phone's made it first, the key is set in theirs. None if the week has no plan. Raises
        ExtrasFull when a new id would pass MAX_EXTRAS; replacing one at the cap works.
        """
        value = _serializer.serialize(json.loads(extra.model_dump_json()))
        grocery, one = {"#grocery": "grocery_version"}, {":one": {"N": "1"}}
        into_map = (
            "SET #extras.#id = :extra ADD #grocery :one",
            "attribute_exists(#extras) AND (attribute_exists(#extras.#id) OR size(#extras) < :max)",
            {"#extras": "grocery_extras", "#id": extra_id, **grocery},
            {":extra": value, ":max": {"N": str(MAX_EXTRAS)}, **one},
        )
        new_map = (
            "SET #extras = :extras ADD #grocery :one",
            "attribute_not_exists(#extras)",
            {"#extras": "grocery_extras", **grocery},
            {":extras": {"M": {extra_id: value}}, **one},
        )
        # The map is never removed, so a third try only fails when the week has no plan or is full.
        for update, condition, names, values in (into_map, new_map, into_map):
            try:
                response = self.client.update_item(
                    TableName=self.table,
                    Key=week_key(monday),
                    UpdateExpression=update,
                    ConditionExpression=f"attribute_exists(PK) AND {condition}",
                    ExpressionAttributeNames=names,
                    ExpressionAttributeValues=values,
                    ReturnValues="ALL_NEW",
                )
            except ClientError as error:
                if error.response.get("Error", {}).get("Code") == "ConditionalCheckFailedException":
                    continue
                raise
            return _from_item(WeekPlan, response["Attributes"])
        # Told apart after the fact: a plan can't go away, so this read is safe.
        item = self.client.get_item(
            TableName=self.table,
            Key=week_key(monday),
            ConsistentRead=True,
            ProjectionExpression="PK",
        ).get("Item")
        if item is None:
            return None
        raise ExtrasFull(MAX_EXTRAS)

    def remove_grocery_extra(self, monday: str, extra_id: str) -> WeekPlan | None:
        """Remove the Extra from the week's map in place, at no version, adding 1 to the grocery
        version. Removing one that isn't there changes nothing, not even that. None if the week
        has no plan.
        """
        key = week_key(monday)
        try:
            response = self.client.update_item(
                TableName=self.table,
                Key=key,
                UpdateExpression="REMOVE #extras.#id ADD #grocery :one",
                ConditionExpression="attribute_exists(PK) AND attribute_exists(#extras.#id)",
                ExpressionAttributeNames={
                    "#extras": "grocery_extras",
                    "#id": extra_id,
                    "#grocery": "grocery_version",
                },
                ExpressionAttributeValues={":one": {"N": "1"}},
                ReturnValues="ALL_NEW",
            )
        except ClientError as error:
            if error.response.get("Error", {}).get("Code") != "ConditionalCheckFailedException":
                raise
            # No plan, or no such Extra, so nothing to remove.
            item = self._get(key, consistent=True)
            return None if item is None else _from_item(WeekPlan, item)
        return _from_item(WeekPlan, response["Attributes"])

    # Restores

    def restore_recipe(self, item: Item) -> Recipe:
        """Put back a recipe's item from a Backup Snapshot, whether or not the recipe still
        exists, with its card and its Source guard. It and `META#collection` take one version,
        above theirs and the snapshot's, so above any the recipe was ever served at.

        Raises SourceHeld, VersionConflict if anything read here changed, and as `_restore`,
        writing nothing.
        """
        recipe = _from_item(Recipe, item)
        key = recipe_key(recipe.id)
        collection = self.collection_version()
        stored = self._get(key, consistent=True)
        current = stored_number(stored, "version")
        restored = restored_recipe(recipe, stored, max(collection, current, recipe.version) + 1)
        put = (
            self._create(restored, key) if stored is None else self._replace(restored, key, current)
        )
        guard: TransactWriteItemTypeDef = {
            "Put": {
                "TableName": self.table,
                "Item": source_guard_item(recipe),
                "ConditionExpression": "attribute_not_exists(PK) OR recipe_id = :id",
                "ExpressionAttributeValues": {":id": {"S": recipe.id}},
            }
        }
        counter: TransactWriteItemTypeDef = {
            "Update": {
                "TableName": self.table,
                "Key": COLLECTION_KEY,
                "UpdateExpression": "SET collection_version = :next",
                "ConditionExpression": "collection_version = :current",
                "ExpressionAttributeValues": {
                    ":next": {"N": str(restored.version)},
                    ":current": {"N": str(collection)},
                },
            }
        }
        try:
            self._restore([put, self._put_card(restored), guard, counter])
        except _Cancelled as cancelled:
            holder = self.source_guard(recipe.dedupe_key) if cancelled.failed(guard) else None
            if holder is not None and holder.recipe_id != recipe.id:
                held_by = (
                    f"Queued Ingest {holder.queued_ingest_id}"
                    if holder.recipe_id is None
                    else f"recipe {holder.recipe_id}"
                )
                msg = f"The Source of recipe {recipe.id} is held by {held_by}"
                raise SourceHeld(msg) from None
            if any(cancelled.failed(write) for write in (put, guard, counter)):
                raise VersionConflict(recipe.id) from None
            raise
        return restored

    def restore_week_plan(self, item: Item) -> WeekPlan:
        """Put back a Week Plan's item from a Backup Snapshot, its ticks and Extras too, with both
        its versions above the stored week's and the snapshot's.

        Raises VersionConflict if the week changed meanwhile, and as `_restore`, writing nothing.
        """
        plan = _from_item(WeekPlan, item)
        monday = plan.week_start
        current = self.week_versions([monday])[monday]
        restored = plan.model_copy(
            update={
                "version": max(current.version, plan.version) + 1,
                "grocery_version": max(current.grocery_version, plan.grocery_version) + 1,
            }
        )
        written = week_item(restored)
        put: TransactWriteItemTypeDef
        if current.version == 0:
            put = {
                "Put": {
                    "TableName": self.table,
                    "Item": written,
                    "ConditionExpression": "attribute_not_exists(PK)",
                }
            }
        else:
            put = {
                "Put": {
                    "TableName": self.table,
                    "Item": written,
                    "ConditionExpression": "#version = :version AND "
                    "(attribute_not_exists(#grocery) OR #grocery = :grocery)",
                    "ExpressionAttributeNames": {
                        "#version": "version",
                        "#grocery": "grocery_version",
                    },
                    "ExpressionAttributeValues": {
                        ":version": {"N": str(current.version)},
                        ":grocery": {"N": str(current.grocery_version)},
                    },
                }
            }
        try:
            self._restore([put])
        except _Cancelled as cancelled:
            if cancelled.failed(put):
                raise VersionConflict(monday) from None
            raise
        return restored

    def _restore(self, writes: list[TransactWriteItemTypeDef]) -> None:
        """Write `writes` in one transaction, unless the table is Updating (TableUpdating) or isn't
        at this code's schema version (SchemaMismatch).
        """
        not_updating: TransactWriteItemTypeDef = {
            "ConditionCheck": {
                "TableName": self.table,
                "Key": UPDATING_KEY,
                "ConditionExpression": "attribute_not_exists(PK)",
            }
        }
        same_schema: TransactWriteItemTypeDef = {
            "ConditionCheck": {
                "TableName": self.table,
                "Key": SCHEMA_KEY,
                "ConditionExpression": "schema_version = :version",
                "ExpressionAttributeValues": {":version": {"N": str(SCHEMA_VERSION)}},
            }
        }
        try:
            self._transact([*writes, not_updating, same_schema])
        except _Cancelled as cancelled:
            if cancelled.failed(not_updating):
                raise TableUpdating from None
            if cancelled.failed(same_schema):
                msg = f"The table isn't at this code's schema version, {SCHEMA_VERSION}"
                raise SchemaMismatch(msg) from None
            raise

    # Building blocks

    def _save_versioned[M: Recipe | CanonicalIngredient | KitchenSettings | FavoriteSites](
        self,
        model: M,
        key: Item,
        *,
        shared: bool,
        also: Callable[[M], Iterable[TransactWriteItemTypeDef]] = lambda _: (),
        unchanged: Iterable[str] = (),
    ) -> M:
        """Write `model` at its next version if the stored item is still at `model.version`, and
        hasn't changed its `unchanged` fields. `also` builds the writes that go with it, and
        `shared` bumps `META#collection`, as every write to shared collection data must.

        Raises VersionConflict otherwise.
        """
        saved = model.model_copy(update={"version": model.version + 1})
        versioned = self._replace(saved, key, model.version, unchanged)
        items = [versioned, *also(saved)]
        if shared:
            items.append(self._bump_collection())
        try:
            self._transact(items)
        except _Cancelled as cancelled:
            if cancelled.failed(versioned):
                raise VersionConflict(key["PK"]["S"]) from None
            raise
        return saved

    def _partition[M: BaseModel](
        self,
        model: type[M],
        pk: str,
        page_size: int | None,
        keep: Callable[[str], bool] = lambda _: True,
    ) -> list[M]:
        """Every item in partition `pk` whose sort key it should `keep`, in sort key order, read
        consistently.
        """
        query: QueryInputTypeDef = {
            "TableName": self.table,
            "KeyConditionExpression": "PK = :pk",
            "ExpressionAttributeValues": {":pk": {"S": pk}},
            "ConsistentRead": True,
        }
        if page_size:
            query["Limit"] = page_size
        items: list[M] = []
        while True:
            page = self.client.query(**query)
            items += [
                _from_item(model, item)
                for item in page.get("Items", [])
                if keep(item["SK"].get("S", ""))
            ]
            if "LastEvaluatedKey" not in page:
                return items
            query["ExclusiveStartKey"] = page["LastEvaluatedKey"]

    def _get(self, key: Item, *, consistent: bool = False) -> Item | None:
        response = self.client.get_item(TableName=self.table, Key=key, ConsistentRead=consistent)
        return response.get("Item")

    def _get_bootstrapped(self, key: Item) -> Item:
        item = self._get(key, consistent=True)
        if item is None:
            msg = f"{key['PK']['S']} is missing: the table hasn't been bootstrapped"
            raise LookupError(msg)
        return item

    def _create(self, model: BaseModel, key: Item) -> TransactWriteItemTypeDef:
        return {
            "Put": {
                "TableName": self.table,
                "Item": _to_item(model, key),
                "ConditionExpression": "attribute_not_exists(PK)",
            }
        }

    def _replace(
        self, model: BaseModel, key: Item, expected: int, unchanged: Iterable[str] = ()
    ) -> TransactWriteItemTypeDef:
        item = _to_item(model, key)
        # Placeholders, as a field name may be a DynamoDB reserved word such as `status`.
        fields = list(unchanged)
        names = {"#version": "version", **{f"#u{n}": name for n, name in enumerate(fields)}}
        conditions = ["#version = :expected", *(f"#u{n} = :u{n}" for n in range(len(fields)))]
        return {
            "Put": {
                "TableName": self.table,
                "Item": item,
                "ConditionExpression": " AND ".join(conditions),
                "ExpressionAttributeNames": names,
                "ExpressionAttributeValues": {
                    ":expected": {"N": str(expected)},
                    **{f":u{n}": item[name] for n, name in enumerate(fields)},
                },
            }
        }

    def _guard_source(self, holder: Recipe | QueuedIngest) -> TransactWriteItemTypeDef:
        """Claim the Source, so a second recipe or Queued Ingest from it is refused."""
        return {
            "Put": {
                "TableName": self.table,
                "Item": source_guard_item(holder),
                "ConditionExpression": "attribute_not_exists(PK)",
            }
        }

    def _learn_wording(self, wording: Wording) -> TransactWriteItemTypeDef:
        """Point the wording at its Canonical Ingredient, unless an editor confirmed it."""
        return {
            "Put": {
                "TableName": self.table,
                "Item": _to_item(wording, wording_key(wording.wording)),
                "ConditionExpression": "attribute_not_exists(PK) OR confirmed = :false",
                "ExpressionAttributeValues": {":false": {"BOOL": False}},
            }
        }

    def _put_card(self, recipe: Recipe) -> TransactWriteItemTypeDef:
        item = _to_item(card_for(recipe), card_key(recipe.id))
        return {"Put": {"TableName": self.table, "Item": item}}

    def _bump_collection(self) -> TransactWriteItemTypeDef:
        return {
            "Update": {
                "TableName": self.table,
                "Key": COLLECTION_KEY,
                "UpdateExpression": "ADD collection_version :one",
                "ConditionExpression": "attribute_exists(PK)",
                "ExpressionAttributeValues": {":one": {"N": "1"}},
            }
        }

    def _transact(self, items: list[TransactWriteItemTypeDef]) -> None:
        """Write `items` in one transaction, retrying while it only conflicts with another one.

        The conditions still guard a retry against staleness. Raises VersionConflict once the
        retries are spent, and _Cancelled for any other cancellation.
        """
        for attempt in range(ATTEMPTS):
            try:
                self.client.transact_write_items(TransactItems=items)
            except ClientError as error:
                if error.response.get("Error", {}).get("Code") != "TransactionCanceledException":
                    raise
                reasons = cast(
                    "list[dict[str, Any]]", error.response.get("CancellationReasons", [])
                )
                cancelled = _Cancelled(items, [reason.get("Code") for reason in reasons])
                if cancelled.reasons != {"TransactionConflict"}:
                    raise cancelled from error
                if attempt == ATTEMPTS - 1:
                    msg = "The transaction kept conflicting with another write"
                    raise VersionConflict(msg) from error
                self.sleep(_backoff(attempt))
            else:
                return


class _Cancelled(Exception):
    """A transaction DynamoDB cancelled, with each item's reason in order."""

    def __init__(self, items: list[TransactWriteItemTypeDef], codes: list[str | None]) -> None:
        super().__init__(codes)
        self.items = items
        self.codes = codes

    @property
    def reasons(self) -> set[str]:
        """The reasons of the items that failed. DynamoDB gives the others the code "None"."""
        return {code for code in self.codes if code is not None and code != "None"}

    def failed(self, item: TransactWriteItemTypeDef) -> bool:
        """Whether `item`'s condition failed."""
        index = next(n for n, each in enumerate(self.items) if each is item)
        return len(self.codes) > index and self.codes[index] == "ConditionalCheckFailed"
