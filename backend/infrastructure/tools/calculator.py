"""Bounded arithmetic: all operand limits are checked before expensive operations."""

import ast
import math
import operator
from typing import Any

from ...core.errors import InvalidInputError

OPERATIONS = {
    ast.Add: operator.add,
    ast.Sub: operator.sub,
    ast.Mult: operator.mul,
    ast.Div: operator.truediv,
    ast.FloorDiv: operator.floordiv,
    ast.Mod: operator.mod,
}


def calculate(arguments: dict[str, Any]) -> str:
    expression = str(arguments.get("expression", ""))
    if len(expression) > 200:
        raise InvalidInputError("Expression is too long")

    def bounded(value: int | float) -> int | float:
        if type(value) not in (int, float) or not math.isfinite(value) or abs(value) > 10**100:
            raise InvalidInputError("Arithmetic result is out of bounds")
        return value

    def evaluate(node: ast.AST) -> int | float:
        if isinstance(node, ast.Expression):
            return evaluate(node.body)
        if isinstance(node, ast.Constant) and type(node.value) in (int, float):
            return bounded(node.value)
        if isinstance(node, ast.UnaryOp) and isinstance(node.op, (ast.UAdd, ast.USub)):
            value = evaluate(node.operand)
            return bounded(-value if isinstance(node.op, ast.USub) else value)
        if isinstance(node, ast.BinOp):
            left, right = evaluate(node.left), evaluate(node.right)
            if isinstance(node.op, ast.Pow):
                if abs(right) > 64 or abs(left) > 1e6:
                    raise InvalidInputError("Power operands are out of bounds")
                if left < 0 and not float(right).is_integer():
                    raise InvalidInputError("Only real numeric arithmetic is allowed")
                return bounded(left**right)
            operation = OPERATIONS.get(type(node.op))
            if operation:
                return bounded(operation(left, right))
        raise InvalidInputError("Only numeric arithmetic is allowed")

    try:
        tree = ast.parse(expression, mode="eval")
        if sum(1 for _ in ast.walk(tree)) > 64:
            raise InvalidInputError("Expression has too many nodes")
        return str(evaluate(tree))
    except (SyntaxError, RecursionError) as exc:
        raise InvalidInputError("Invalid arithmetic expression") from exc
    except ArithmeticError as exc:
        raise InvalidInputError(str(exc)) from exc
