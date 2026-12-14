"""The bulk import CLI ingests each website Source, and each blend in each spreadsheet Source, in a
sources file through the API as the bulk import. A website a plain fetch can't read is left queued
for the fallback, and a Source already in the Collection is skipped, so a re-run is safe.
"""

import io
import sys
from pathlib import Path
from typing import TYPE_CHECKING, Any

import pytest
import requests
from conftest import EDITOR, SERVICE_TOKEN
from fake_web import FakeWeb, Served, page, photo
from test_enrich import BASE_URL, api, through

from recipes import bulk_import
from recipes.bulk_import import main, run
from recipes.client import SERVICE_TOKEN_ENV, SameOriginSession

if TYPE_CHECKING:
    from collections.abc import Callable

    from fastapi.testclient import TestClient

    from recipes.client import Send
    from recipes.ingest import Fetcher

SITE = "https://plateful.test"
PHOTO = f"{SITE}/photos/miso-soup.jpg"
WIDE_PHOTO = f"{SITE}/photos/miso-soup-wide.jpg"
# main's base URL must be a local dev host's, and the in-process API answers any host.
LOCAL_URL = "http://localhost"
RECIPE = f"{SITE}/miso-soup"
BLOCKED = f"{SITE}/blocked-stew"
MISSING = f"{SITE}/missing-pie"
REFUSED = requests.ConnectionError("connection refused")
# A synthetic sources file: one Source of each outcome, and a kind the bulk import doesn't ingest.
SOURCES = f"""kind,location,notes
website,{RECIPE},a weeknight soup
website,{BLOCKED},
print,Family recipes binder,"the tab with the cakes, mostly"
website,{MISSING},
"""
# A synthetic spreadsheet Source, as the household pastes its link, and the export it's read from.
SHEET = "https://docs.google.com/spreadsheets/d/synthetic-sheet-1/edit?usp=sharing#gid=7"
EXPORT = "https://docs.google.com/spreadsheets/d/synthetic-sheet-1/export?format=csv&gid=7"
SHEET_CSV = (Path(__file__).parent / "fixtures" / "spice-sheet.csv").read_text(encoding="utf-8")
BLENDS = [
    "Harbour Fish Rub",
    "Backyard Grill Dust",
    "Orchard Baking Spice",
    "Midnight Chili Blend",
    "Sesame Finishing Salt",
]


@pytest.fixture
def web() -> FakeWeb:
    """The web the API fetches from: a recipe with its two photos, a site that blocks Plateful, and
    404 for the missing page.
    """
    return FakeWeb(
        {
            RECIPE: (200, page("json-ld-recipe.html")),
            PHOTO: Served(200, photo(), content_type="image/png"),
            WIDE_PHOTO: Served(200, photo(colour="teal"), content_type="image/png"),
            BLOCKED: (403, "Forbidden"),
        }
    )


@pytest.fixture
def fetcher(web: FakeWeb) -> Callable[[], Fetcher]:
    return web.fetcher


@pytest.fixture
def send(editor_client: TestClient) -> Send:
    return through(api(editor_client))


def recipes(client: TestClient) -> list[dict[str, Any]]:
    cards = client.get("/api/collection", follow_redirects=True).json()["cards"]
    return [
        client.get(f"/api/recipes/{card['id']}", follow_redirects=True).json() for card in cards
    ]


def queued_urls(client: TestClient) -> list[str]:
    listed = client.get("/api/queued-ingests", headers=EDITOR).json()
    return [queued["source"]["url"] for queued in listed]


def test_a_website_source_is_saved_as_the_bulk_import_with_its_photos(
    editor_client: TestClient, send: Send
) -> None:
    failed = run(BASE_URL, send, io.StringIO(f"kind,location,notes\nwebsite,{RECIPE},\n"))

    assert failed == 0
    [recipe] = recipes(editor_client)
    assert recipe["ingest_channel"] == "bulk_import"
    assert recipe["status"] == "pending"
    assert recipe["source"]["url"] == RECIPE
    assert recipe["original"]["extractor"] == "recipe-scrapers"
    assert [image["origin"] for image in recipe["images"]] == [PHOTO, WIDE_PHOTO]
    assert recipe["preview"] == {
        "image_id": recipe["images"][0]["id"],
        "focal_x": 0.5,
        "focal_y": 0.5,
    }


def test_each_source_is_ingested_queued_skipped_or_failed_and_summarised(
    editor_client: TestClient, send: Send, capsys: pytest.CaptureFixture[str]
) -> None:
    failed = run(BASE_URL, send, io.StringIO(SOURCES))

    assert failed == 1
    assert [recipe["source"]["url"] for recipe in recipes(editor_client)] == [RECIPE]
    assert queued_urls(editor_client) == [BLOCKED]
    printed = capsys.readouterr()
    assert printed.err.splitlines() == [
        f"{RECIPE} → ingested",
        f"{BLOCKED} → queued for the fallback (blocked)",
        "Family recipes binder → skipped (not a website or spreadsheet Source)",
        f"{MISSING} → failed: 404 That page isn't on the website",
    ]
    assert printed.out.splitlines() == [
        "Ingested 1, skipped 1, queued 1, failed 1",
        "Failed:",
        f"  {MISSING}: 404 That page isn't on the website",
        (
            "Run the fallback to finish the queued Sources: "
            f"make fallback ARGS='run {BASE_URL}', or the enrich-pending skill"
        ),
    ]


def test_a_rerun_skips_every_source_already_ingested_or_queued(
    editor_client: TestClient, send: Send, capsys: pytest.CaptureFixture[str]
) -> None:
    run(BASE_URL, send, io.StringIO(SOURCES))
    capsys.readouterr()

    failed = run(BASE_URL, send, io.StringIO(SOURCES))

    assert failed == 1
    assert len(recipes(editor_client)) == 1
    assert queued_urls(editor_client) == [BLOCKED]
    printed = capsys.readouterr()
    assert f"{RECIPE} → skipped (Already in the Collection)" in printed.err
    assert f"{BLOCKED} → skipped (Already waiting to be ingested)" in printed.err
    assert printed.out.splitlines()[0] == "Ingested 0, skipped 3, queued 0, failed 1"
    assert "fallback" not in printed.out


def test_a_failure_on_one_source_never_stops_the_others(
    editor_client: TestClient, send: Send, capsys: pytest.CaptureFixture[str]
) -> None:
    def unreachable_for_the_blocked_site(method: str, url: str, body: bytes | None) -> Any:
        if body and BLOCKED.encode() in body:
            raise REFUSED
        return send(method, url, body)

    failed = run(BASE_URL, unreachable_for_the_blocked_site, io.StringIO(SOURCES))

    assert failed == 2
    assert [recipe["source"]["url"] for recipe in recipes(editor_client)] == [RECIPE]
    assert f"  {BLOCKED}: connection refused" in capsys.readouterr().out


def test_a_recipe_the_api_refuses_to_save_fails_that_source(
    editor_client: TestClient, send: Send, capsys: pytest.CaptureFixture[str]
) -> None:
    def refusing_saves(method: str, url: str, body: bytes | None) -> Any:
        if url == f"{BASE_URL}/api/recipes":
            return 500, {"detail": "Internal Server Error"}
        return send(method, url, body)

    failed = run(BASE_URL, refusing_saves, io.StringIO(f"kind,location,notes\nwebsite,{RECIPE},\n"))

    assert failed == 1
    assert recipes(editor_client) == []
    assert f"  {RECIPE}: 500 Internal Server Error" in capsys.readouterr().out


def test_a_409_on_saving_the_recipe_is_skipped_not_failed(
    editor_client: TestClient, send: Send, capsys: pytest.CaptureFixture[str]
) -> None:
    def already_saved(method: str, url: str, body: bytes | None) -> Any:
        if url == f"{BASE_URL}/api/recipes":
            return 409, {"detail": "Already in the Collection"}
        return send(method, url, body)

    failed = run(BASE_URL, already_saved, io.StringIO(f"kind,location,notes\nwebsite,{RECIPE},\n"))

    captured = capsys.readouterr()
    assert failed == 0
    assert f"{RECIPE} → skipped (Already in the Collection)" in captured.err
    assert "Ingested 0, skipped 1, queued 0, failed 0" in captured.out


def through_the_api(monkeypatch: pytest.MonkeyPatch, client: TestClient) -> None:
    """Points `main`'s session at the in-process API, signed in with the service token."""

    def session() -> SameOriginSession:
        session = SameOriginSession()
        session.mount("http://", api(client))
        return session

    monkeypatch.setattr(bulk_import, "SameOriginSession", session)
    monkeypatch.setenv(SERVICE_TOKEN_ENV, SERVICE_TOKEN)


def test_main_reads_the_sources_from_stdin_and_exits_1_when_any_failed(
    editor_client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    through_the_api(monkeypatch, editor_client)
    monkeypatch.setattr(sys, "stdin", io.StringIO(SOURCES))

    with pytest.raises(SystemExit) as exited:
        main([LOCAL_URL, "-"])

    assert exited.value.code == 1
    assert len(recipes(editor_client)) == 1


def test_main_reads_a_sources_file_and_exits_0_when_none_failed(
    editor_client: TestClient, monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    through_the_api(monkeypatch, editor_client)
    sources = tmp_path / "sources.csv"
    sources.write_text(f"kind,location,notes\nwebsite,{RECIPE},\nwebsite,{BLOCKED},\n")

    with pytest.raises(SystemExit) as exited:
        main([LOCAL_URL, str(sources)])

    assert exited.value.code == 0
    assert queued_urls(editor_client) == [BLOCKED]


def test_main_needs_the_service_token(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv(SERVICE_TOKEN_ENV, raising=False)

    with pytest.raises(SystemExit, match=SERVICE_TOKEN_ENV):
        main([LOCAL_URL, "-"])


def test_main_ignores_a_byte_order_mark_and_padding_in_the_sources_file(
    editor_client: TestClient, monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    through_the_api(monkeypatch, editor_client)
    sources = tmp_path / "sources.csv"
    sources.write_text(f"\ufeffkind,location,notes\nwebsite ,  {RECIPE} ,\n", encoding="utf-8")

    with pytest.raises(SystemExit) as exited:
        main([LOCAL_URL, str(sources)])

    assert exited.value.code == 0
    assert [recipe["source"]["url"] for recipe in recipes(editor_client)] == [RECIPE]


def test_main_ignores_a_byte_order_mark_on_stdin(
    editor_client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    through_the_api(monkeypatch, editor_client)
    monkeypatch.setattr(
        sys, "stdin", io.StringIO(f"\ufeffkind,location,notes\nwebsite,{RECIPE},\n")
    )

    with pytest.raises(SystemExit) as exited:
        main([LOCAL_URL, "-"])

    assert exited.value.code == 0
    assert len(recipes(editor_client)) == 1


def sheets(served: dict[str, tuple[int, str, str]]) -> bulk_import.Get:
    """Answers each export URL in `served` with its status, content type and body, and 404."""

    def get(url: str) -> tuple[int, str, str]:
        return served.get(url, (404, "text/html", "Not Found"))

    return get


SHARED = sheets({EXPORT: (200, "text/csv", "\ufeff" + SHEET_CSV)})


def test_each_blend_in_a_spreadsheet_source_is_saved_as_a_ratio_recipe(
    editor_client: TestClient, send: Send, capsys: pytest.CaptureFixture[str]
) -> None:
    failed = run(
        BASE_URL, send, io.StringIO(f"kind,location,notes\nspreadsheet,{SHEET},\n"), SHARED
    )

    assert failed == 0
    saved = {recipe["original"]["title"]: recipe for recipe in recipes(editor_client)}
    assert sorted(saved) == sorted(BLENDS)
    dust = saved["Backyard Grill Dust"]
    assert dust["ingest_channel"] == "bulk_import"
    assert dust["source"]["kind"] == "spreadsheet"
    assert dust["source"]["url"] == SHEET
    assert dust["source"]["sheet_id"] == "synthetic-sheet-1"
    assert dust["source"]["entry_name"] == "Backyard Grill Dust"
    assert dust["dedupe_key"] == "synthetic-sheet-1/Backyard Grill Dust"
    assert dust["original"]["amounts"] == "ratio"
    assert dust["original"]["default_batch"] == {"quantity": 9.25, "unit": "tsp"}
    printed = capsys.readouterr()
    assert printed.err.splitlines() == [
        *(f"{SHEET} [{name}] → ingested" for name in BLENDS),
        f"{SHEET} → 3 blocks that aren't blends left out",
    ]
    assert printed.out.splitlines() == ["Ingested 5, skipped 0, queued 0, failed 0"]


def test_a_rerun_skips_every_blend_already_ingested(
    editor_client: TestClient, send: Send, capsys: pytest.CaptureFixture[str]
) -> None:
    sources = f"kind,location,notes\nspreadsheet,{SHEET},\n"
    run(BASE_URL, send, io.StringIO(sources), SHARED)
    capsys.readouterr()

    failed = run(BASE_URL, send, io.StringIO(sources), SHARED)

    assert failed == 0
    assert len(recipes(editor_client)) == len(BLENDS)
    printed = capsys.readouterr()
    assert f"{SHEET} [Harbour Fish Rub] → skipped (Already in the Collection)" in printed.err
    assert printed.out.splitlines() == ["Ingested 0, skipped 5, queued 0, failed 0"]


def test_the_sheet_export_is_fetched_for_the_tab_the_link_names(send: Send) -> None:
    asked: list[str] = []

    def get(url: str) -> tuple[int, str, str]:
        asked.append(url)
        return 200, "text/csv", ""

    for link in (
        "https://docs.google.com/spreadsheets/d/synthetic-sheet-1/edit?usp=sharing",
        "https://docs.google.com/spreadsheets/d/synthetic-sheet-1/edit?gid=7#gid=7",
    ):
        run(BASE_URL, send, io.StringIO(f"kind,location,notes\nspreadsheet,{link},\n"), get)

    assert asked == [
        "https://docs.google.com/spreadsheets/d/synthetic-sheet-1/export?format=csv",
        EXPORT,
    ]


@pytest.mark.parametrize(
    "answer",
    [
        pytest.param((401, "text/html", "Unauthorized"), id="401"),
        pytest.param((403, "text/html", "Forbidden"), id="403"),
        pytest.param((200, "text/html; charset=utf-8", "<html>Sign in</html>"), id="sign-in page"),
    ],
)
def test_a_sheet_that_isnt_link_shared_fails_with_why(
    editor_client: TestClient,
    send: Send,
    capsys: pytest.CaptureFixture[str],
    answer: tuple[int, str, str],
) -> None:
    sources = f"kind,location,notes\nspreadsheet,{SHEET},\nwebsite,{RECIPE},\n"

    failed = run(BASE_URL, send, io.StringIO(sources), sheets({EXPORT: answer}))

    assert failed == 1
    assert [recipe["source"]["url"] for recipe in recipes(editor_client)] == [RECIPE]
    reason = "the sheet isn't shared as anyone with the link can view"
    assert f"  {SHEET}: {reason}" in capsys.readouterr().out


def test_a_sheet_export_that_fails_says_what_it_answered(
    send: Send, capsys: pytest.CaptureFixture[str]
) -> None:
    served = sheets({EXPORT: (500, "text/html", "Internal Server Error")})

    failed = run(
        BASE_URL, send, io.StringIO(f"kind,location,notes\nspreadsheet,{SHEET},\n"), served
    )

    assert failed == 1
    assert f"  {SHEET}: the sheet's export answered 500" in capsys.readouterr().out


def test_a_location_that_isnt_a_google_sheet_fails(
    send: Send, capsys: pytest.CaptureFixture[str]
) -> None:
    failed = run(
        BASE_URL,
        send,
        io.StringIO("kind,location,notes\nspreadsheet,Family recipes sheet,\n"),
        SHARED,
    )

    assert failed == 1
    assert "  Family recipes sheet: that isn't a Google Sheets link" in capsys.readouterr().out


def test_a_second_blend_of_the_same_name_fails_and_never_replaces_the_first(
    editor_client: TestClient, send: Send, capsys: pytest.CaptureFixture[str]
) -> None:
    served = sheets({EXPORT: (200, "text/csv", "Test Blend,Test Blend\n1 part a,2 parts b\n")})

    failed = run(
        BASE_URL, send, io.StringIO(f"kind,location,notes\nspreadsheet,{SHEET},\n"), served
    )

    assert failed == 1
    [recipe] = recipes(editor_client)
    assert recipe["original"]["ingredients"][0]["text"] == "1 part a"
    printed = capsys.readouterr().out
    assert f"  {SHEET} [Test Blend]: another blend in the sheet has this name" in printed


def test_a_blend_that_cant_be_read_fails_alone_and_the_rest_are_saved(
    editor_client: TestClient, send: Send, capsys: pytest.CaptureFixture[str]
) -> None:
    served = sheets({EXPORT: (200, "text/csv", "Bad Blend,Good Blend\n1/0 tsp a,1 part b\n")})

    failed = run(
        BASE_URL, send, io.StringIO(f"kind,location,notes\nspreadsheet,{SHEET},\n"), served
    )

    assert failed == 1  # so main exits 1
    assert [recipe["original"]["title"] for recipe in recipes(editor_client)] == ["Good Blend"]
    printed = capsys.readouterr().out
    assert f"  {SHEET} [Bad Blend]: a line's amount divides by zero" in printed
    assert "Ingested 1, skipped 0, queued 0, failed 1" in printed
