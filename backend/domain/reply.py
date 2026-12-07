"""Pieces of one agent reply as a provider streams it."""

from __future__ import annotations

from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from typing import Any


@dataclass(frozen=True)
class ReplyDelta:
    """A fragment of visible reply text, in order."""

    text: str


@dataclass(frozen=True)
class ToolUse:
    """A tool the model called while composing the reply, with what it returned."""

    name: str
    arguments: dict[str, Any] = field(default_factory=dict)
    result: str = ""
    ok: bool = True
    label: str = ""


ReplyChunk = ReplyDelta | ToolUse


async def collect_text(chunks: AsyncIterator[ReplyChunk]) -> str:
    """Drain a reply stream and return its visible text."""
    return "".join([chunk.text async for chunk in chunks if isinstance(chunk, ReplyDelta)]).strip()
