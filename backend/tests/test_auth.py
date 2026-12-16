"""Editor sign-in: Sign in with Google into a session cookie, and the service token for CLIs."""

import base64
import hashlib
from dataclasses import dataclass, replace
from datetime import UTC, datetime, timedelta
from typing import TYPE_CHECKING

import pytest
from fastapi.routing import APIRoute
from fastapi.testclient import TestClient

from recipes.api import create_app
from recipes.api import router as api_router
from recipes.auth import (
    SERVICE_TOKEN_HEADER,
    SESSION_COOKIE,
    Auth,
    AuthSettings,
    Claims,
    CurrentEditor,
    Editor,
    EditorDep,
    InvalidIdToken,
    current_editor,
    require_editor,
)
from recipes.auth import router as auth_router
from recipes.models import SCHEMA_VERSION
from recipes.seed import RECIPES
from recipes.store import Store

if TYPE_CHECKING:
    from collections.abc import Iterator

    from fastapi import FastAPI
    from fastapi.dependencies.models import Dependant
    from httpx2 import Response

    from recipes.backup import BackupBucket
    from recipes.images import ImageStore

CLIENT_ID = "test-client.apps.googleusercontent.com"
SERVICE_TOKEN = "synthetic-service-token"
EDITOR = "editor@example.com"
T0 = datetime(2026, 10, 1, 12, tzinfo=UTC)
ONE_YEAR = 365 * 24 * 60 * 60
MONDAY = "2026-11-02"


@dataclass
class Clock:
    now: datetime = T0

    def __call__(self) -> datetime:
        return self.now

    def advance(self, **delta: float) -> None:
        self.now += timedelta(**delta)


def fake_verifier(token: str, audience: str) -> Claims:
    """Accepts `valid:<email>` and `unverified:<email>`, for this stack's client ID only."""
    kind, _, email = token.partition(":")
    if audience != CLIENT_ID or kind not in {"valid", "unverified"}:
        raise InvalidIdToken(token)
    return Claims(email=email, email_verified=kind == "valid")


@dataclass
class Settings:
    """The stack's settings, which a test can change as if a new value were written to SSM."""

    value: AuthSettings

    def __call__(self) -> AuthSettings:
        return self.value


@pytest.fixture
def clock() -> Clock:
    return Clock()


@pytest.fixture
def settings() -> Settings:
    return Settings(
        AuthSettings.parse(
            {
                "editor-allowlist": " Editor@Example.com ,partner@example.com",
                "session-hmac-key": base64.b64encode(b"synthetic-session-key-for-tests!!").decode(),
                "service-token-hash": hashlib.sha256(SERVICE_TOKEN.encode()).hexdigest(),
                "google-client-id": CLIENT_ID,
            }
        )
    )


@pytest.fixture
def app(
    table: str, images: ImageStore, backups: BackupBucket, settings: Settings, clock: Clock
) -> FastAPI:
    auth = Auth(settings=settings, verifier=fake_verifier, clock=clock)
    app = create_app(
        store=lambda: Store(table),
        auth=lambda: auth,
        images=lambda: images,
        backups=lambda: backups,
    )

    @app.get("/api/test-editors-only")
    def editors_only(editor: EditorDep) -> Editor:  # pyright: ignore[reportUnusedFunction]
        return editor

    return app


@pytest.fixture
def client(app: FastAPI) -> Iterator[TestClient]:
    with TestClient(app, follow_redirects=False) as client:
        yield client


def set_cookie(response: Response) -> dict[str, str] | None:
    """The session cookie the response sets: its value under "", then its attributes."""
    for header in response.headers.get_list("set-cookie"):
        name_value, *attributes = header.split("; ")
        name, _, value = name_value.partition("=")
        if name == SESSION_COOKIE:
            parsed: dict[str, str] = {"": value}
            for attribute in attributes:
                key, _, val = attribute.partition("=")
                parsed[key.lower()] = val
            return parsed
    return None


def sign_in(client: TestClient, credential: str = f"valid:{EDITOR}") -> Response:
    return client.post("/api/session", json={"credential": credential})


def cookie_value(response: Response) -> str:
    cookie = set_cookie(response)
    assert cookie is not None, "expected the response to set the session cookie"
    return cookie[""]


def with_cookie(value: str) -> dict[str, str]:
    return {"Cookie": f"{SESSION_COOKIE}={value}"}


def session(client: TestClient, value: str) -> Response:
    return client.get("/api/session", headers=with_cookie(value))


# Signing in


def test_an_allowlisted_verified_email_signs_in_and_gets_the_session_cookie(
    client: TestClient,
) -> None:
    response = sign_in(client)

    assert response.status_code == 200
    assert response.json() == {"editor": True, "email": EDITOR, "google_client_id": CLIENT_ID}
    assert response.headers["Cache-Control"] == "no-store"
    cookie = set_cookie(response)
    assert cookie is not None
    assert cookie[""]
    assert {k: v for k, v in cookie.items() if k} == {
        "httponly": "",
        "secure": "",
        "samesite": "strict",
        "path": "/api",
        "max-age": str(ONE_YEAR),
    }


def test_the_allowlist_ignores_case_and_surrounding_spaces(client: TestClient) -> None:
    response = sign_in(client, "valid:PARTNER@example.COM")
    assert response.status_code == 200
    assert response.json()["email"] == "partner@example.com"


def test_an_unverified_email_is_refused(client: TestClient) -> None:
    response = sign_in(client, f"unverified:{EDITOR}")
    assert response.status_code == 403
    assert set_cookie(response) is None


def test_an_email_not_on_the_allowlist_is_refused(client: TestClient) -> None:
    response = sign_in(client, "valid:stranger@example.com")
    assert response.status_code == 403
    assert set_cookie(response) is None


def test_an_invalid_id_token_is_refused(client: TestClient) -> None:
    response = sign_in(client, "forged")
    assert response.status_code == 401
    assert set_cookie(response) is None


def test_sign_in_says_it_isnt_configured_without_a_client_id(
    client: TestClient, settings: Settings
) -> None:
    settings.value = replace(settings.value, google_client_id=None)

    response = sign_in(client)

    assert response.status_code == 503
    assert response.json() == {"detail": "Sign-in isn't configured"}
    assert client.get("/api/session").json()["google_client_id"] is None


def test_sign_in_says_it_isnt_configured_without_a_signing_key(
    client: TestClient, settings: Settings
) -> None:
    settings.value = replace(settings.value, session_key=None)
    assert sign_in(client).status_code == 503


# The session


def test_a_visitor_has_no_session(client: TestClient) -> None:
    response = client.get("/api/session")
    assert response.status_code == 200
    assert response.json() == {"editor": False, "email": None, "google_client_id": CLIENT_ID}
    assert response.headers["Cache-Control"] == "no-store"
    assert set_cookie(response) is None


def test_the_session_cookie_makes_an_editor(client: TestClient) -> None:
    value = cookie_value(sign_in(client))
    response = session(client, value)
    assert response.json() == {"editor": True, "email": EDITOR, "google_client_id": CLIENT_ID}


def test_a_tampered_cookie_is_a_visitor(client: TestClient) -> None:
    value = cookie_value(sign_in(client))
    payload, _, signature = value.partition(".")
    tampered = [
        payload[:-1] + ("A" if payload[-1] != "A" else "B") + "." + signature,
        payload + "." + signature[:-1] + ("A" if signature[-1] != "A" else "B"),
        payload,
        "",
        "not.base64!.at-all",
    ]
    for bad in tampered:
        assert session(client, bad).json()["editor"] is False, bad


def test_a_cookie_signed_with_another_key_is_a_visitor(
    client: TestClient, settings: Settings
) -> None:
    value = cookie_value(sign_in(client))
    settings.value = replace(settings.value, session_key=b"another-synthetic-key-32-bytes!!")
    assert session(client, value).json()["editor"] is False


def test_a_cookie_is_good_for_a_year_after_it_was_issued(client: TestClient, clock: Clock) -> None:
    value = cookie_value(sign_in(client))

    clock.advance(days=365)
    assert session(client, value).json()["editor"] is True

    clock.advance(seconds=1)
    assert session(client, value).json()["editor"] is False


def test_a_cookie_less_than_a_day_old_is_not_reissued(client: TestClient, clock: Clock) -> None:
    value = cookie_value(sign_in(client))
    clock.advance(hours=23, minutes=59)
    response = session(client, value)
    assert response.json()["editor"] is True
    assert set_cookie(response) is None


def test_a_cookie_more_than_a_day_old_is_reissued_for_another_year(
    client: TestClient, clock: Clock
) -> None:
    first = cookie_value(sign_in(client))
    clock.advance(hours=24, minutes=1)

    response = session(client, first)

    assert response.json()["editor"] is True
    second = cookie_value(response)
    assert second != first
    assert set_cookie(response) == set_cookie(sign_in(client)), "same attributes as at sign-in"

    clock.advance(days=364)
    assert session(client, first).json()["editor"] is False
    assert session(client, second).json()["editor"] is True


def test_only_reading_the_session_reissues_the_cookie(
    client: TestClient, clock: Clock, table: str
) -> None:
    recipe = Store(table).add_recipe(RECIPES[0])
    value = cookie_value(sign_in(client))
    clock.advance(hours=24, minutes=1)
    headers = with_cookie(value)
    place = {"op": "place", "day": 0, "recipe_id": recipe.id}

    for response in (
        client.get("/api/sync", headers=headers),
        client.get(f"/api/weeks/{MONDAY}", headers=headers),
        client.patch(
            f"/api/weeks/{MONDAY}", json={"version": 0, "operations": [place]}, headers=headers
        ),
    ):
        assert response.status_code == 200, response.url
        assert "set-cookie" not in response.headers, response.url
    assert set_cookie(session(client, value)) is not None, "old enough to be re-issued"


def test_a_cookie_issued_more_than_five_minutes_ahead_of_the_clock_is_a_visitor(
    client: TestClient, clock: Clock
) -> None:
    value = cookie_value(sign_in(client))

    clock.advance(minutes=-4)
    assert session(client, value).json()["editor"] is True

    clock.advance(minutes=-2)
    assert session(client, value).json()["editor"] is False


def test_a_cookie_for_an_email_taken_off_the_allowlist_is_a_visitor(
    client: TestClient, settings: Settings
) -> None:
    value = cookie_value(sign_in(client))
    settings.value = replace(settings.value, editors=frozenset({"partner@example.com"}))
    response = session(client, value)
    assert response.json()["editor"] is False
    assert set_cookie(response) is None


def test_signing_out_clears_the_cookie(client: TestClient) -> None:
    response = client.delete("/api/session")
    assert response.status_code == 204
    cookie = set_cookie(response)
    assert cookie is not None
    assert cookie[""] in {"", '""'}
    assert cookie["max-age"] == "0"
    assert cookie["path"] == "/api"


# The service token


def test_the_service_token_makes_an_editor(client: TestClient) -> None:
    response = client.get("/api/session", headers={SERVICE_TOKEN_HEADER: SERVICE_TOKEN})
    assert response.json() == {"editor": True, "email": None, "google_client_id": CLIENT_ID}
    assert set_cookie(response) is None
    assert client.get(
        "/api/test-editors-only", headers={SERVICE_TOKEN_HEADER: SERVICE_TOKEN}
    ).json() == {"name": "service-token", "email": None}


def test_a_wrong_service_token_is_a_visitor(client: TestClient) -> None:
    for wrong in ("synthetic-service-tokem", "", SERVICE_TOKEN.upper()):
        headers = {SERVICE_TOKEN_HEADER: wrong}
        assert client.get("/api/session", headers=headers).json()["editor"] is False


def test_no_service_token_matches_an_unset_hash(client: TestClient, settings: Settings) -> None:
    settings.value = replace(settings.value, service_token_hash=None)
    headers = {SERVICE_TOKEN_HEADER: SERVICE_TOKEN}
    assert client.get("/api/session", headers=headers).json()["editor"] is False


def test_only_the_service_token_saves_a_recipe_as_the_bulk_import(client: TestClient) -> None:
    recipe = next(r for r in RECIPES if r.source.kind == "website")
    body = {
        "source": recipe.source.model_dump(mode="json"),
        "original": recipe.original.model_dump(mode="json"),
    }
    by_cookie = with_cookie(cookie_value(sign_in(client)))

    refused = client.post(
        "/api/recipes", json={**body, "ingest_channel": "bulk_import"}, headers=by_cookie
    )
    saved = client.post("/api/recipes", json=body, headers=by_cookie)

    assert refused.status_code == 403
    assert saved.status_code == 201
    assert saved.json()["ingest_channel"] == "add_a_recipe"


def test_only_the_service_token_may_save_a_spreadsheet_source(client: TestClient) -> None:
    """A spreadsheet Source's link can be any page, so an editor could otherwise save a website
    under a sheet's key, past the website Source Guard.
    """
    recipe = next(r for r in RECIPES if r.source.kind == "spreadsheet")
    body = {
        "source": recipe.source.model_dump(mode="json"),
        "original": recipe.original.model_dump(mode="json"),
    }

    by_cookie = with_cookie(cookie_value(sign_in(client)))

    refused = client.post("/api/recipes", json=body, headers=by_cookie)
    saved = client.post("/api/recipes", json=body, headers={SERVICE_TOKEN_HEADER: SERVICE_TOKEN})

    assert refused.status_code == 403
    assert refused.json()["detail"] == "Only the bulk import CLI can save a spreadsheet Source"
    assert saved.status_code == 201


# Backup download links


def test_only_an_editor_gets_backup_download_links_and_they_are_never_cached(
    client: TestClient,
) -> None:
    links = "/api/backup/links"
    assert client.get(links).status_code == 403
    assert client.get(links, headers={SERVICE_TOKEN_HEADER: "synthetic-wrong"}).status_code == 403

    by_token = client.get(links, headers={SERVICE_TOKEN_HEADER: SERVICE_TOKEN})
    by_cookie = client.get(links, headers=with_cookie(cookie_value(sign_in(client))))

    for response in (by_token, by_cookie):
        assert response.status_code == 200
        assert response.headers["Cache-Control"] == "no-store"
        assert response.json() == {
            "backup_snapshot": None,
            "images": [],
            "next": None,
            "expires_in": 900,
        }


# CurrentEditor and EditorDep


def test_a_visitor_never_reads_the_settings(
    table: str, images: ImageStore, backups: BackupBucket, clock: Clock
) -> None:
    def unreachable() -> AuthSettings:
        msg = "a visitor's request read the settings"
        raise AssertionError(msg)

    auth = Auth(settings=unreachable, verifier=fake_verifier, clock=clock)
    app = create_app(
        store=lambda: Store(table),
        auth=lambda: auth,
        images=lambda: images,
        backups=lambda: backups,
    )

    @app.get("/api/test-who")
    def who(editor: CurrentEditor) -> bool:  # pyright: ignore[reportUnusedFunction]
        return editor is not None

    with TestClient(app) as client:
        response = client.get("/api/test-who")
    assert response.status_code == 200
    assert response.json() is False


def test_editor_only_routes_refuse_visitors(client: TestClient) -> None:
    response = client.get("/api/test-editors-only")
    assert response.status_code == 403
    assert response.headers["Cache-Control"] == "no-store"


def test_editor_only_routes_serve_a_signed_in_editor(client: TestClient) -> None:
    value = cookie_value(sign_in(client))
    response = client.get("/api/test-editors-only", headers=with_cookie(value))
    assert response.status_code == 200
    assert response.json() == {"name": EDITOR, "email": EDITOR}


# Versioned reads, which CloudFront caches whoever asked


def calls(dependant: Dependant) -> Iterator[object]:
    for dependency in dependant.dependencies:
        yield dependency.call
        yield from calls(dependency)


def test_no_versioned_read_checks_for_an_editor() -> None:
    # The app's own routes nest its routers, so this walks the routers create_app includes.
    routes = [r for r in [*api_router.routes, *auth_router.routes] if isinstance(r, APIRoute)]
    editor_checks = {current_editor, require_editor}
    versioned = [route for route in routes if route.path.startswith("/api/v/")]

    assert len(versioned) == 2
    for route in versioned:
        assert not set(calls(route.dependant)) & editor_checks, route.path
    session_route = next(r for r in routes if r.path == "/api/session" and r.methods == {"GET"})
    assert set(calls(session_route.dependant)) & editor_checks, "the walk finds an editor check"


def test_a_versioned_read_never_reissues_the_session_cookie(
    client: TestClient, clock: Clock, table: str
) -> None:
    recipe = Store(table).add_recipe(RECIPES[0])
    value = cookie_value(sign_in(client))
    clock.advance(hours=24, minutes=1)
    version = client.get("/api/sync").json()["collection_version"]

    for path in (
        f"/api/v/collection/{version}",
        f"/api/v/recipes/{recipe.id}/{recipe.version}/{SCHEMA_VERSION}",
    ):
        response = client.get(path, headers=with_cookie(value))

        assert response.status_code == 200, path
        assert "set-cookie" not in response.headers, path
    assert set_cookie(session(client, value)) is not None, "old enough to be re-issued"


def test_signing_in_and_out_stay_open_while_updating(client: TestClient, table: str) -> None:
    Store(table).begin_updating()

    signed_in = sign_in(client)
    write = client.post(
        f"/api/weeks/{MONDAY}/ticks",
        json={"op": "tick", "tick": "c:01K7AAAAAAAAAAAAAAAAAAAAAA|count:2"},
        headers=with_cookie(cookie_value(signed_in)),
    )
    signed_out = client.delete("/api/session")

    assert signed_in.status_code == 200
    assert write.status_code == 503
    assert signed_out.status_code == 204
