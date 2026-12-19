"""MkDocs hook: a relative link that leaves docs/ becomes a link to the file on GitHub.

Pages link code the way GitHub renders them, with plain relative links such as
`[the API](../../backend/src/recipes/api.py)`. GitHub follows those as they are; on the site they
would point outside it, so this rewrites each one to the file's GitHub URL on `main`, and warns
(which fails `mkdocs build --strict`) when the file isn't there. Links inside docs/ stay as they
are, so MkDocs still checks them. Links in code (fenced, indented or inline) are examples, not
links, so they stay as they are too.
"""

from __future__ import annotations

import logging
import re
from pathlib import Path
from typing import TYPE_CHECKING, Any

if TYPE_CHECKING:
    from mkdocs.config.defaults import MkDocsConfig
    from mkdocs.structure.pages import Page

GITHUB = "https://github.com/TaylorZowtuk/recipes"

log = logging.getLogger("mkdocs.plugins.repo_links")

# `](target)` or `](target "title")`, as in a link or an image.
LINK = re.compile(r"(\]\()([^)\s]+)((?:\s+\"[^\"]*\")?\))")
FENCE = re.compile(r"^\s*(```|~~~)")
CODE_SPAN = re.compile(r"(`+).+?\1")
# A line that opens a container whose content is indented: an admonition or a list item.
OPENER = re.compile(r"^(\s*)(?:(?:!!!|\?\?\?\+?)\s|(?:[-*+]|\d+\.)\s+)")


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

    def outside_code_spans(line: str) -> str:
        parts, end = [], 0
        for span in CODE_SPAN.finditer(line):
            parts += [LINK.sub(rewrite, line[end : span.start()]), span[0]]
            end = span.end()
        return "".join([*parts, LINK.sub(rewrite, line[end:])])

    # `content` is the indent of the current container's text; a block indented 4 more after a
    # blank line is indented code.
    lines, fenced, content, code, blank = [], None, 0, None, True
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
            if opener := OPENER.match(line.expandtabs(4)):
                admonition = line.lstrip().startswith(("!!!", "???"))
                content = indent + 4 if admonition else len(opener[0])
            line = outside_code_spans(line)  # noqa: PLW2901
        blank = False
        lines.append(line)
    return "".join(lines)
