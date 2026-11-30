"""Asks Groq which Store Category an Extra belongs in: the app's only runtime LLM call.

The answer is constrained to the household's Store Category ids by strict structured output, and
the API checks it against the current ones again. Any failure is no answer, so the editor picks
from the dropdown as before.
"""

import json
import logging
from typing import TYPE_CHECKING, Protocol

import requests

if TYPE_CHECKING:
    from collections.abc import Sequence

    from recipes.models import StoreCategory

GROQ_URL = "https://api.groq.com/openai/v1/chat/completions"
# A Groq model that supports strict structured output.
GROQ_MODEL = "openai/gpt-oss-120b"
# Seconds to connect, then between bytes of the answer: the editor is typing, so it's soon or never.
GROQ_TIMEOUT = (2, 3)

logger = logging.getLogger(__name__)


class StoreCategoryChooser(Protocol):
    def __call__(self, key: str, text: str, categories: Sequence[StoreCategory]) -> str | None:
        """The id of the Store Category the Extra's `text` belongs in, or None for no answer."""
        ...


class Groq:
    """Asks Groq's chat completions with `key`, once and with no retry."""

    def __init__(self, session: requests.Session | None = None) -> None:
        self.session = session or requests.Session()

    def __call__(self, key: str, text: str, categories: Sequence[StoreCategory]) -> str | None:
        try:
            response = self.session.post(
                GROQ_URL,
                headers={"Authorization": f"Bearer {key}"},
                json=_request(text, categories),
                timeout=GROQ_TIMEOUT,
            )
        except requests.RequestException as e:
            logger.warning("Groq wasn't reached for a Store Category: %s", type(e).__name__)
            return None
        if response.status_code != requests.codes.ok:
            logger.warning("Groq answered %s for a Store Category", response.status_code)
            return None
        try:
            content = response.json()["choices"][0]["message"]["content"]
            chosen = json.loads(content)["store_category_id"]
        except (ValueError, LookupError, TypeError) as e:
            logger.warning("Groq's Store Category answer was malformed: %s", type(e).__name__)
            return None
        return chosen if isinstance(chosen, str) else None


def _request(text: str, categories: Sequence[StoreCategory]) -> dict[str, object]:
    """The chat completion request: only the Extra's text and each category's id and name."""
    listed = "\n".join(f"- {category.id}: {category.name}" for category in categories)
    return {
        "model": GROQ_MODEL,
        "reasoning_effort": "low",
        "messages": [
            {
                "role": "system",
                "content": "You sort a grocery list item into the store category it is bought "
                "in. Answer with the id of exactly one of the categories given.",
            },
            {"role": "user", "content": f"Categories (id: name):\n{listed}\n\nItem: {text}"},
        ],
        "response_format": {
            "type": "json_schema",
            "json_schema": {
                "name": "store_category",
                "strict": True,
                "schema": {
                    "type": "object",
                    "properties": {
                        "store_category_id": {
                            "type": "string",
                            "enum": [category.id for category in categories],
                        }
                    },
                    "required": ["store_category_id"],
                    "additionalProperties": False,
                },
            },
        },
    }
