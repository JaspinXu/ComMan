from __future__ import annotations

import json
from datetime import datetime, timezone
from typing import Any, Callable

from ...core.limits import SHARED
from .calculator import calculate

ToolHandler = Callable[[dict[str, Any]], str]


class ToolRegistry:
    """Safe local tool boundary. MCP transports can register handlers here later."""

    def __init__(self) -> None:
        self._handlers: dict[str, ToolHandler] = {}
        self._descriptions: dict[str, str] = {}
        handlers = {
            "current_time": self._current_time,
            "calculator": self._calculator,
            "memory": lambda _: "持久化记忆由运行记录提供。",
        }
        for manifest in json.loads((SHARED / "tools.json").read_text(encoding="utf-8")):
            self.register(manifest["id"], manifest["description"], handlers[manifest["id"]])

    def register(self, name: str, description: str, handler: ToolHandler) -> None:
        if not name.replace("_", "").isalnum():
            raise ValueError("Tool names may only contain letters, digits, and underscores")
        self._handlers[name] = handler
        self._descriptions[name] = description

    def manifests(self) -> list[dict[str, Any]]:
        return [
            {
                "id": name,
                "label": name.replace("_", " ").title(),
                "description": self._descriptions[name],
                "uri": f"mcp://local/{name}",
            }
            for name in self._handlers
        ]

    def describe(self, names: list[str]) -> str:
        available = [f"- {name}: {self._descriptions[name]}" for name in names if name in self._handlers]
        return "\n".join(available) if available else "- 无本地工具授权"

    def execute(self, name: str, arguments: dict[str, Any]) -> str:
        handler = self._handlers.get(name)
        if not handler:
            raise KeyError(f"Unknown tool: {name}")
        return handler(arguments)

    @staticmethod
    def _current_time(_: dict[str, Any]) -> str:
        return datetime.now(timezone.utc).isoformat()

    _calculator = staticmethod(calculate)
