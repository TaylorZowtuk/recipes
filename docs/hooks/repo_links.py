"""MkDocs hook: a relative link that leaves docs/ becomes a link to the file on GitHub.

Pages link code the way GitHub renders them, with plain relative links such as
`[the API](../../backend/src/recipes/api.py)`. GitHub follows those as they are; on the site they
would point outside it, so this rewrites each one to the file's GitHub URL on `main`, and warns
(which fails `mkdocs build --strict`) when the file isn't there. Links inside docs/ stay as they
are, so MkDocs still checks them. Links in code (fenced, indented or inline) are examples, not
links, so they stay as they are too.
"""

# MkDocs loads a hook by its path, not as part of a package.
# ruff: noqa: INP001

from __future__ import annotations

import logging
import re
from pathlib import Path
from typing import TYPE_CHECKING, Any

if TYPE_CHECKING:
    from collections.abc import Callable

    from mkdocs.config.defaults import MkDocsConfig
    from mkdocs.structure.pages import Page

GITHUB = "https://github.com/TaylorZowtuk/recipes"

log = logging.getLogger("mkdocs.plugins.repo_links")

# `](target)` or `](target "title")`, as in a link or an image.
LINK = re.compile(r"(\]\()([^)\s]+)((?:\s+\"[^\"]*\")?\))")
FENCE = re.compile(r"^\s*(```|~~~)")
CODE_SPAN = re.compile(r"(`+).+?\1")
# A line that opens a container whose content is indented 4 more than the line: an admonition, a
# content tab or a list item (Python-Markdown indents a list item's content 4, whatever the marker).
OPENER = re.compile(r"^\s*(?:(?:!!!|\?\?\?\+?|===[+!]?)\s|(?:[-*+]|\d+\.)\s+)")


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
        if not resolved.exists():
            log.warning("%s links to %s, which isn't in the repo", page.file.src_uri, target)
        kind = "tree" if resolved.is_dir() else "blob"
        url = f"{GITHUB}/{kind}/main/{resolved.relative_to(repo).as_posix()}{hash_}{fragment}"
        return f"{match[1]}{url}{match[3]}"

    return outside_code(markdown, lambda text: LINK.sub(rewrite, text))


def outside_code(markdown: str, sub: Callable[[str], str]) -> str:
    """Applies `sub` to the markdown's text outside fenced, indented and inline code."""
    # `content` is the indent of the current container's text; a block indented 4 more after a
    # blank line is indented code.
    lines: list[str] = []
    fenced, content, code, blank = None, 0, None, True
    for line in markdown.splitlines(keepends=True):
        indent = len(line.expandtabs(4)) - len(line.expandtabs(4).lstrip(" "))
        if not line.strip():
            blank = True
            lines.append(line)
            continue
        fence = FENCE.match(line)
        if fenced is not None:
            fenced = None if fence and fence[1] == fenced else fenced
        elif code is not None and indent >= code:
            pass
        elif blank and indent >= content + 4:
            code = content + 4
        elif fence:
            code, fenced = None, fence[1]
        else:
            code = None
            if blank and indent < content:
                content = indent
            if OPENER.match(line):
                content = indent + 4
            line = outside_code_spans(line, sub)  # noqa: PLW2901
        blank = False
        lines.append(line)
    return "".join(lines)


def outside_code_spans(line: str, sub: Callable[[str], str]) -> str:
    parts: list[str] = []
    end = 0
    for span in CODE_SPAN.finditer(line):
        parts += [sub(line[end : span.start()]), span[0]]
        end = span.end()
    return "".join([*parts, sub(line[end:])])
