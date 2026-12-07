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
        raise InvalidInputError("表达式太长（最多 200 个字符）")

    def bounded(value: int | float) -> int | float:
        if type(value) not in (int, float) or not math.isfinite(value) or abs(value) > 10**100:
            raise InvalidInputError("计算结果超出范围")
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
                    raise InvalidInputError("乘方的底数或指数太大")
                if left < 0 and not float(right).is_integer():
                    raise InvalidInputError("只支持实数运算")
                return bounded(left**right)
            operation = OPERATIONS.get(type(node.op))
            if operation:
                return bounded(operation(left, right))
        raise InvalidInputError("只支持由数字、+ - * / // % ** 和括号组成的表达式，不能含变量或函数")

    try:
        tree = ast.parse(expression, mode="eval")
        if sum(1 for _ in ast.walk(tree)) > 64:
            raise InvalidInputError("表达式太复杂，请拆成几步计算")
        value = evaluate(tree)
        # 12 significant digits hide binary-float noise such as 59.99999999999999.
        return str(value) if isinstance(value, int) else format(value, ".12g")
    except (SyntaxError, RecursionError) as exc:
        raise InvalidInputError("算术表达式语法有误") from exc
    except ArithmeticError as exc:
        raise InvalidInputError(str(exc)) from exc
