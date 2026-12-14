"""The bulk import CLI: ingests each website Source in a sources file through the API, saving what
a plain fetch captures as the bulk import, so enrichment takes it straight to Ready. A Source the
fetch can't read is left as a Queued Ingest for the fallback, which finishes it as Add a recipe.
Each blend in a spreadsheet Source is saved as a Ratio Recipe, from the sheet's CSV export, which
needs the sheet shared as anyone with the link can view.

PLATEFUL_SERVICE_TOKEN=… uv run python -m recipes.bulk_import <API base URL> <sources.csv | ->

The sources file is CSV with the header `kind,location,notes`. `website` and `spreadsheet` rows
are ingested, a spreadsheet's location being its Google Sheets link, and `notes` is ignored. A
Source already in the Collection or queued is skipped, so a re-run is safe.
"""

import argparse
import csv
import io
import json
import os
import re
import sys
from datetime import UTC, datetime
from http import HTTPStatus
from pathlib import Path
from typing import TYPE_CHECKING, Any, Literal
from urllib.parse import parse_qs, urlsplit

import requests

from recipes.client import (
    SERVICE_TOKEN_ENV,
    SameOriginSession,
    Send,
    checked_base_url,
    send_with,
)
from recipes.fallback import new_recipe, stored_photos
from recipes.ingest import USER_AGENT
from recipes.models import Original, SpreadsheetSource, WebsiteSource
from recipes.sheet import read_sheet

if TYPE_CHECKING:
    from collections.abc import Callable, Iterable, Iterator


type Outcome = Literal["ingested", "skipped", "queued"]
# Fetches a sheet's CSV export (a URL): its status, Content-Type and body.
type Get = Callable[[str], tuple[int, str, str]]

# A Google Sheets link's spreadsheet id.
_SHEET_PATH = re.compile(r"^/spreadsheets/d/([A-Za-z0-9_-]+)(?:/|$)")
NOT_SHARED = "the sheet isn't shared as anyone with the link can view"


class Refused(Exception):
    """The API didn't do what was asked: its status and the detail it gave."""

    def __init__(self, status: int, answer: object) -> None:
        super().__init__(f"{status} {_detail(answer)}")


def _say(message: str) -> None:
    print(message, file=sys.stderr)


def _post(send: Send, url: str, body: dict[str, Any]) -> tuple[int, Any]:
    return send("POST", url, json.dumps(body).encode())


def _detail(answer: object) -> str:
    return str(answer.get("detail", answer)) if isinstance(answer, dict) else str(answer)  # pyright: ignore[reportUnknownMemberType, reportUnknownArgumentType]


def _import(base_url: str, send: Send, url: str) -> tuple[Outcome, str]:
    """Ingest one website Source: its outcome (ingested, skipped or queued) and how to say it."""
    status, answer = _post(send, f"{base_url}/api/ingest", {"url": url})
    if status == HTTPStatus.CONFLICT:
        return "skipped", f"skipped ({_detail(answer)})"
    if status == HTTPStatus.ACCEPTED:
        return "queued", f"queued for the fallback ({answer['reason']})"
    if status != HTTPStatus.OK:
        raise Refused(status, answer)
    source = WebsiteSource.model_validate(answer["source"])
    original = Original.model_validate(answer["original"])
    images = stored_photos(base_url, send, answer["candidate_photos"])
    recipe = {**new_recipe(source, original, images=images), "ingest_channel": "bulk_import"}
    status, answer = _post(send, f"{base_url}/api/recipes", recipe)
    if status == HTTPStatus.CONFLICT:
        return "skipped", f"skipped ({_detail(answer)})"
    if status != HTTPStatus.CREATED:
        raise Refused(status, answer)
    return "ingested", "ingested"


def _save(
    base_url: str, send: Send, source: SpreadsheetSource, original: Original
) -> tuple[Outcome, str]:
    """Save one spreadsheet entry as the bulk import: its outcome and how to say it."""
    recipe = {
        "source": source.model_dump(mode="json"),
        "original": original.model_dump(mode="json"),
        "ingest_channel": "bulk_import",
    }
    status, answer = _post(send, f"{base_url}/api/recipes", recipe)
    if status == HTTPStatus.CONFLICT:
        return "skipped", f"skipped ({_detail(answer)})"
    if status != HTTPStatus.CREATED:
        raise Refused(status, answer)
    return "ingested", "ingested"


def _import_sheet(
    base_url: str, send: Send, get: Get, location: str
) -> Iterator[tuple[str, tuple[Outcome, str] | Exception]]:
    """Ingest each blend in one spreadsheet Source: where (the Source, or one of its blends), and
    its outcome or why it failed. A blend whose name an earlier blend has fails, as does one that
    can't be read, alone.
    """
    try:
        sheet_id, export = _sheet_export(location)
        sheet = read_sheet(_sheet_csv(get, export))
    except Exception as error:
        yield location, error
        return
    captured_at = datetime.now(UTC)
    for original in sheet.blends:
        try:
            source = SpreadsheetSource(
                url=location, sheet_id=sheet_id, entry_name=original.title, captured_at=captured_at
            )
            yield f"{location} [{original.title}]", _save(base_url, send, source, original)
        except Exception as error:
            yield f"{location} [{original.title}]", error
    for name in sheet.duplicates:
        yield f"{location} [{name}]", ValueError("another blend in the sheet has this name")
    for name, reason in sheet.failed:
        yield f"{location} [{name}]", ValueError(reason)
    if sheet.ignored:
        _say(f"{location} → {sheet.ignored} blocks that aren't blends left out")


def _sheet_export(location: str) -> tuple[str, str]:
    """A Google Sheets link's spreadsheet id, and the URL of its CSV export, of the tab (`gid`)
    the link names, or the first.
    """
    parts = urlsplit(location)
    path = _SHEET_PATH.match(parts.path)
    if parts.scheme != "https" or parts.hostname != "docs.google.com" or not path:
        msg = "that isn't a Google Sheets link"
        raise ValueError(msg)
    sheet_id = path[1]
    gids = parse_qs(parts.fragment).get("gid") or parse_qs(parts.query).get("gid")
    tab = f"&gid={gids[0]}" if gids else ""
    return sheet_id, f"https://docs.google.com/spreadsheets/d/{sheet_id}/export?format=csv{tab}"


def _sheet_csv(get: Get, url: str) -> str:
    """The sheet's CSV export. Google answers a sheet that isn't link-shared with a 401 or 403,
    or a sign-in page.
    """
    status, content_type, body = get(url)
    if status in {HTTPStatus.UNAUTHORIZED, HTTPStatus.FORBIDDEN} or (
        status == HTTPStatus.OK and content_type.startswith("text/html")
    ):
        raise ValueError(NOT_SHARED)
    if status != HTTPStatus.OK:
        msg = f"the sheet's export answered {status}"
        raise ValueError(msg)
    return body


def get_sheet(url: str) -> tuple[int, str, str]:
    """A plain GET, naming Plateful as ingest does."""
    response = requests.get(url, headers={"User-Agent": USER_AGENT}, timeout=60)
    return response.status_code, response.headers.get("content-type", ""), response.text


def _import_row(
    base_url: str, send: Send, get: Get, kind: str, location: str
) -> Iterator[tuple[str, tuple[Outcome, str] | Exception]]:
    """Ingest one row's Source: where, and its outcome or why it failed, for the Source or for
    each of a spreadsheet's blends.
    """
    if kind == "spreadsheet":
        yield from _import_sheet(base_url, send, get, location)
    elif kind != "website":
        yield location, ("skipped", "skipped (not a website or spreadsheet Source)")
    else:
        try:
            yield location, _import(base_url, send, location)
        except Exception as error:
            yield location, error


def run(base_url: str, send: Send, sources: Iterable[str], get: Get = get_sheet) -> int:
    """Ingest each website Source, and each blend in each spreadsheet Source (its export fetched
    with `get`), in `sources`, printing each outcome as it goes and then a summary. Returns how
    many failed: a failure is that Source's or that blend's alone, and the others go on.
    """
    counts: dict[Outcome, int] = {"ingested": 0, "skipped": 0, "queued": 0}
    failures: list[tuple[str, str]] = []
    for row in csv.DictReader(sources):
        location = row["location"].strip()
        for where, outcome in _import_row(base_url, send, get, row["kind"].strip(), location):
            if isinstance(outcome, Exception):
                failures.append((where, str(outcome)))
                _say(f"{where} → failed: {outcome}")
            else:
                counts[outcome[0]] += 1
                _say(f"{where} → {outcome[1]}")
    print(
        f"Ingested {counts['ingested']}, skipped {counts['skipped']}, "
        f"queued {counts['queued']}, failed {len(failures)}"
    )
    if failures:
        print("Failed:")
        for location, reason in failures:
            print(f"  {location}: {reason}")
    if counts["queued"]:
        print(
            "Run the fallback to finish the queued Sources: "
            f"make fallback ARGS='run {base_url}', or the enrich-pending skill"
        )
    return len(failures)


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(prog="python -m recipes.bulk_import", description=__doc__)
    parser.add_argument("base_url", help="the API's base URL, e.g. http://localhost:5173")
    parser.add_argument("sources", help="the sources file, or - for stdin")
    args = parser.parse_args(argv)
    base_url = checked_base_url(args.base_url)
    token = os.environ.get(SERVICE_TOKEN_ENV)
    if not token:
        sys.exit(f"Set {SERVICE_TOKEN_ENV} to the stack's service token")
    if args.sources == "-":
        text = sys.stdin.read()
    else:
        text = Path(args.sources).read_text(encoding="utf-8")
    text = text.removeprefix("\ufeff")  # a spreadsheet's "CSV UTF-8" export starts with a BOM
    with SameOriginSession() as session:
        failed = run(base_url, send_with(session, token), io.StringIO(text, newline=""))
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
