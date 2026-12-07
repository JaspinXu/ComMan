from __future__ import annotations

import json
from datetime import datetime, timezone
from typing import Any, Callable

from ...core.errors import InvalidInputError
from ...core.limits import SHARED
from .calculator import calculate

ToolHandler = Callable[[dict[str, Any]], str]
RecallSearch = Callable[[str, int], list[dict[str, Any]]]

WEEKDAYS = "一二三四五六日"

# JSON Schemas for the arguments a model passes when it calls each tool.
PARAMETERS: dict[str, dict[str, Any]] = {
    "current_time": {"type": "object", "properties": {}, "additionalProperties": False},
    "calculator": {
        "type": "object",
        "properties": {
            "expression": {
                "type": "string",
                "description": "只含数字、+ - * / // % ** 和括号的算术表达式，例如 18/(1-0.7)",
            }
        },
        "required": ["expression"],
        "additionalProperties": False,
    },
    "memory": {
        "type": "object",
        "properties": {"query": {"type": "string", "description": "要回忆的关键词，例如 留存率"}},
        "required": ["query"],
        "additionalProperties": False,
    },
}


class ToolRegistry:
    """Safe local tool boundary. MCP transports can register handlers here later."""

    def __init__(self, recall: RecallSearch | None = None) -> None:
        self._handlers: dict[str, ToolHandler] = {}
        self._descriptions: dict[str, str] = {}
        self._labels: dict[str, str] = {}
        self._recall = recall
        handlers = {
            "current_time": self._current_time,
            "calculator": self._calculator,
            "memory": self._memory,
        }
        for manifest in json.loads((SHARED / "tools.json").read_text(encoding="utf-8")):
            self.register(manifest["id"], manifest["description"], handlers[manifest["id"]], manifest["label"])

    def register(self, name: str, description: str, handler: ToolHandler, label: str = "") -> None:
        if not name.replace("_", "").isalnum():
            raise ValueError("Tool names may only contain letters, digits, and underscores")
        self._handlers[name] = handler
        self._descriptions[name] = description
        self._labels[name] = label or name.replace("_", " ").title()

    def manifests(self) -> list[dict[str, Any]]:
        return [
            {
                "id": name,
                "label": self._labels[name],
                "description": self._descriptions[name],
                "uri": f"mcp://local/{name}",
            }
            for name in self._handlers
        ]

    def label(self, name: str) -> str:
        return self._labels.get(name, name)

    def describe(self, names: list[str]) -> str:
        available = [f"- {name}: {self._descriptions[name]}" for name in names if name in self._handlers]
        return "\n".join(available) if available else "- 无本地工具授权"

    def function_specs(self, names: list[str]) -> list[dict[str, Any]]:
        return [
            {
                "type": "function",
                "function": {
                    "name": name,
                    "description": self._descriptions[name],
                    "parameters": PARAMETERS.get(name, {"type": "object", "properties": {}}),
                },
            }
            for name in names
            if name in self._handlers
        ]

    def execute(self, name: str, arguments: dict[str, Any]) -> str:
        handler = self._handlers.get(name)
        if not handler:
            raise KeyError(f"Unknown tool: {name}")
        return handler(arguments)

    @staticmethod
    def _current_time(_: dict[str, Any]) -> str:
        now = datetime.now(timezone.utc)
        return f"{now.isoformat(timespec='seconds')}（UTC，星期{WEEKDAYS[now.weekday()]}）"

    _calculator = staticmethod(calculate)

    def _memory(self, arguments: dict[str, Any]) -> str:
        query = str(arguments.get("query", "")).strip()
        if not query:
            raise InvalidInputError("Memory query is required")
        if len(query) > 100:
            raise InvalidInputError("Memory query is too long")
        hits = self._recall(query, 5) if self._recall else []
        if not hits:
            return f"过去的讨论里没有找到与「{query}」相关的发言。"
        lines = [
            f"- {hit['created_at'][:10]} {hit['agent_name']}（问题：{hit['prompt'][:40]}）：{hit['content'][:160]}"
            for hit in hits
        ]
        return f"找到 {len(hits)} 条相关的过去发言：\n" + "\n".join(lines)
