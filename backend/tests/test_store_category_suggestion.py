"""An editor types an Extra no wording matches, and Groq suggests one of the Store Categories."""

import hashlib
import json
from contextlib import contextmanager
from dataclasses import dataclass, field
from typing import TYPE_CHECKING, Any, Never

import pytest
import requests
from conftest import EDITOR, SERVICE_TOKEN, SNAPSHOT, no_sign_in
from fake_web import FakeWeb, Served
from fastapi.testclient import TestClient

from recipes.api import create_app
from recipes.auth import SESSION_COOKIE, Auth, AuthSettings
from recipes.groq import GROQ_MODEL, GROQ_URL, Groq
from recipes.models import SCHEMA_VERSION, KitchenSettings, StoreCategory

if TYPE_CHECKING:
    from collections.abc import Callable, Generator, Sequence

    from httpx2 import Response

    from recipes.backup import BackupBucket
    from recipes.images import ImageStore
    from recipes.store import Store

PATH = "/api/extras/store-category"
KEY = "gsk_synthetic-groq-key"
# The seed's Store Categories, in the order the Grocery List shows them.
SEED_IDS = ["household", "produce", "meat", "aisles", "spices", "dairy", "frozen", "bakery"]


@dataclass
class StubGroq:
    """Answers every question with `answer`, recording what it was asked."""

    answer: str | None
    asked: list[tuple[str, str, list[StoreCategory]]] = field(
        default_factory=list[tuple[str, str, list[StoreCategory]]]
    )

    def __call__(self, key: str, text: str, categories: Sequence[StoreCategory]) -> str | None:
        self.asked.append((key, text, list(categories)))
        return self.answer


def settings(key: str | None) -> AuthSettings:
    values = {"service-token-hash": hashlib.sha256(SERVICE_TOKEN.encode()).hexdigest()}
    if key is not None:
        values["groq-api-key"] = key
    return AuthSettings.parse(values)


@pytest.fixture
def suggesting(api_store: Store, images: ImageStore, backups: BackupBucket) -> Callable[..., Any]:
    """The API over HTTP on `api_store`, asking `groq` with the stack's Groq key `key`."""

    @contextmanager
    def start(groq: Callable[..., str | None], key: str | None = KEY) -> Generator[TestClient]:
        auth = Auth(settings=lambda: settings(key), verifier=no_sign_in)
        app = create_app(
            store=lambda: api_store,
            auth=lambda: auth,
            images=lambda: images,
            backups=lambda: backups,
            snapshot=lambda: SNAPSHOT,
            groq=lambda: groq,
        )
        with TestClient(app, follow_redirects=False) as client:
            yield client

    return start


def ask(
    client: TestClient, text: object = "dish soap", headers: dict[str, str] = EDITOR
) -> Response:
    return client.post(PATH, json={"text": text}, headers=headers)


def test_an_answer_that_is_a_store_category_is_suggested(suggesting: Callable[..., Any]) -> None:
    groq = StubGroq("household")
    with suggesting(groq) as client:
        response = ask(client, "  dish soap ")

    assert response.status_code == 200
    assert response.json() == {"store_category_id": "household"}
    assert response.headers["cache-control"] == "no-store"
    [(key, text, categories)] = groq.asked
    assert key == KEY
    assert text == "dish soap"
    assert [category.id for category in categories] == SEED_IDS


def test_an_answer_that_isnt_a_store_category_is_refused(suggesting: Callable[..., Any]) -> None:
    with suggesting(StubGroq("garden")) as client:
        response = ask(client)

    assert response.status_code == 200
    assert response.json() == {"store_category_id": None}


def test_the_answer_is_checked_against_the_current_store_categories(
    suggesting: Callable[..., Any], api_store: Store, monkeypatch: pytest.MonkeyPatch
) -> None:
    """A category deleted while Groq was answering is no longer one to suggest."""
    with suggesting(StubGroq("household")) as client:
        current = api_store.kitchen_settings()
        reads = iter(
            [
                current,
                current.model_copy(update={"store_categories": current.store_categories[1:]}),
            ]
        )
        monkeypatch.setattr(api_store, "kitchen_settings", lambda: next(reads))
        response = ask(client)

    assert response.json() == {"store_category_id": None}


@pytest.mark.parametrize("key", [None, "", "placeholder-set-by-hand"])
def test_without_a_key_groq_isnt_asked(suggesting: Callable[..., Any], key: str | None) -> None:
    groq = StubGroq("household")
    with suggesting(groq, key=key) as client:
        response = ask(client)

    assert response.status_code == 200
    assert response.json() == {"store_category_id": None}
    assert groq.asked == []


def test_with_no_store_categories_groq_isnt_asked(
    suggesting: Callable[..., Any], api_store: Store, monkeypatch: pytest.MonkeyPatch
) -> None:
    groq = StubGroq("household")
    empty = KitchenSettings(schema_version=SCHEMA_VERSION, version=1, store_categories=[])
    with suggesting(groq) as client:
        monkeypatch.setattr(api_store, "kitchen_settings", lambda: empty)
        response = ask(client)

    assert response.json() == {"store_category_id": None}
    assert groq.asked == []


@pytest.mark.parametrize("text", ["", "   ", "x" * 201, None])
def test_the_text_must_be_an_extras(suggesting: Callable[..., Any], text: object) -> None:
    groq = StubGroq("household")
    with suggesting(groq) as client:
        response = ask(client, text)

    assert response.status_code == 422
    assert groq.asked == []


def fail(**_: Any) -> Never:
    msg = "a suggestion writes nothing"
    raise AssertionError(msg)


def test_a_suggestion_stores_nothing(
    suggesting: Callable[..., Any], api_store: Store, monkeypatch: pytest.MonkeyPatch
) -> None:
    with suggesting(StubGroq("household")) as client:
        for write in ("put_item", "update_item", "delete_item", "transact_write_items"):
            monkeypatch.setattr(api_store.client, write, fail)
        response = ask(client)

    assert response.json() == {"store_category_id": "household"}


def test_visitors_cant_ask_for_a_suggestion(
    suggesting: Callable[..., Any], client: TestClient
) -> None:
    groq = StubGroq("household")
    with suggesting(groq) as keyed:
        no_session = ask(keyed, headers={})
        keyed.cookies.set(SESSION_COOKIE, "forged")
        bad_cookie = ask(keyed, headers={})
    # A stack whose sign-in isn't configured has no editors, even with the token.
    unconfigured = ask(client)

    for response in (no_session, bad_cookie, unconfigured):
        assert response.status_code == 403
        assert response.json() == {"detail": "Only an editor can do that"}
        assert response.headers["cache-control"] == "no-store"
    assert groq.asked == []


# Groq itself, over a fake web.

CATEGORIES = [
    StoreCategory(id="household", name="Household"),
    StoreCategory(id="01K8CATEGORY0000000000000A", name="Produce"),
    StoreCategory(id="bakery", name="Bakery"),
]


def answer(content: object) -> Served:
    """A chat completion whose message is `content`, JSON-encoded unless it's already a string."""
    text = content if isinstance(content, str) else json.dumps(content)
    body = {"choices": [{"index": 0, "message": {"role": "assistant", "content": text}}]}
    return Served(200, json.dumps(body), content_type="application/json")


def groq_on(web: FakeWeb) -> Groq:
    session = requests.Session()
    session.mount("https://", web)
    return Groq(session)


def test_groq_is_asked_for_one_of_the_ids_with_a_strict_schema() -> None:
    web = FakeWeb({GROQ_URL: answer({"store_category_id": "household"})})

    assert groq_on(web)(KEY, "dish soap", CATEGORIES) == "household"

    [request] = web.requests
    assert request.method == "POST"
    assert request.headers["Authorization"] == f"Bearer {KEY}"
    assert request.body is not None
    sent = json.loads(request.body)
    assert sent["model"] == GROQ_MODEL
    assert sent["reasoning_effort"] == "low"
    response_format = sent["response_format"]
    assert response_format["type"] == "json_schema"
    assert response_format["json_schema"]["strict"] is True
    assert response_format["json_schema"]["schema"] == {
        "type": "object",
        "properties": {
            "store_category_id": {
                "type": "string",
                "enum": ["household", "01K8CATEGORY0000000000000A", "bakery"],
            }
        },
        "required": ["store_category_id"],
        "additionalProperties": False,
    }
    prompt = "\n".join(message["content"] for message in sent["messages"])
    assert "dish soap" in prompt
    for category in CATEGORIES:
        assert category.id in prompt
        assert category.name in prompt
    [timeout] = web.timeouts
    assert timeout is not None


@pytest.mark.parametrize(
    "served",
    [
        Served(429, '{"error": {"message": "Rate limit reached"}}', "application/json"),
        Served(500, "oops", "text/plain"),
        requests.Timeout("too slow"),
        requests.ConnectionError("unreachable"),
        Served(200, "not json", "application/json"),
        Served(200, '{"choices": []}', "application/json"),
        Served(200, '{"choices": [{"message": {}}]}', "application/json"),
        answer("not json"),
        answer({"category": "household"}),
        answer({"store_category_id": 7}),
        answer(["household"]),
    ],
    ids=[
        "429",
        "500",
        "timeout",
        "unreachable",
        "body-not-json",
        "no-choices",
        "no-content",
        "content-not-json",
        "wrong-field",
        "id-not-a-string",
        "content-not-an-object",
    ],
)
def test_a_failed_or_malformed_answer_is_none(served: Served | requests.RequestException) -> None:
    web = FakeWeb({GROQ_URL: served})

    assert groq_on(web)(KEY, "dish soap", CATEGORIES) is None


@pytest.mark.parametrize(
    "served",
    [
        Served(429, '{"error": {"message": "Rate limit reached"}}', "application/json"),
        requests.Timeout("too slow"),
        Served(200, "not json", "application/json"),
        answer({"store_category_id": "garden"}),
    ],
    ids=["429", "timeout", "malformed", "not-a-store-category"],
)
def test_the_api_answers_none_when_groq_fails(
    suggesting: Callable[..., Any], served: Served | requests.RequestException
) -> None:
    web = FakeWeb({GROQ_URL: served})
    with suggesting(groq_on(web)) as client:
        response = ask(client)

    assert response.status_code == 200
    assert response.json() == {"store_category_id": None}
    assert len(web.requests) == 1


def test_the_api_suggests_groqs_answer(suggesting: Callable[..., Any]) -> None:
    web = FakeWeb({GROQ_URL: answer({"store_category_id": "bakery"})})
    with suggesting(groq_on(web)) as client:
        response = ask(client, "sourdough loaf")

    assert response.json() == {"store_category_id": "bakery"}
    [request] = web.requests
    assert request.body is not None
    schema = json.loads(request.body)["response_format"]["json_schema"]["schema"]
    assert schema["properties"]["store_category_id"]["enum"] == SEED_IDS
