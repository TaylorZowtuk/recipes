"""MkDocs hook: a relative link that leaves docs/ becomes a link to the file on GitHub.

Pages link code the way GitHub renders them, with plain relative links such as
`[the API](../../backend/src/recipes/api.py)`. GitHub follows those as they are; on the site they
would point outside it, so this rewrites each one to the file's GitHub URL on `main`. Links inside
docs/ stay as they are, so MkDocs still checks them.
"""

from __future__ import annotations

import re
from pathlib import Path
from typing import TYPE_CHECKING, Any

if TYPE_CHECKING:
    from mkdocs.config.defaults import MkDocsConfig
    from mkdocs.structure.pages import Page

GITHUB = "https://github.com/TaylorZowtuk/recipes"

# `](target)` or `](target "title")`, as in a link or an image.
LINK = re.compile(r"(\]\()([^)\s]+)((?:\s+\"[^\"]*\")?\))")
FENCE = re.compile(r"^\s*(```|~~~)")


def on_page_markdown(markdown: str, page: Page, config: MkDocsConfig, **_: Any) -> str:  # noqa: ANN401
    docs = Path(config.docs_dir).resolve()
    repo = Path(config.config_file_path).parent.resolve()
    here = (docs / page.file.src_uri).parent

    def rewrite(match: re.Match[str]) -> str:
        target = match[2]
        if target.startswith(("#", "/")) or re.match(r"^[a-z][a-z0-9+.-]*:", target):
            return match[0]
        path, hash_, fragment = target.partition("#")
        resolved = (here / path).resolve()
        if resolved.is_relative_to(docs) or not resolved.is_relative_to(repo):
            return match[0]
        kind = "tree" if resolved.is_dir() else "blob"
        url = f"{GITHUB}/{kind}/main/{resolved.relative_to(repo).as_posix()}{hash_}{fragment}"
        return f"{match[1]}{url}{match[3]}"

    # Leave fenced code alone: a link there is an example, not a link.
    lines, fenced = [], None
    for line in markdown.splitlines(keepends=True):
        fence = FENCE.match(line)
        if fence and fenced is None:
            fenced = fence[1]
        elif fence and fence[1] == fenced:
            fenced = None
        elif fenced is None:
            line = LINK.sub(rewrite, line)  # noqa: PLW2901
        lines.append(line)
    return "".join(lines)
