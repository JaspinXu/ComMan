from fastapi import Request

from ..runtime import Runtime


def get_runtime(request: Request) -> Runtime:
    if hasattr(request.state, "runtime"):
        return request.state.runtime
    return request.app.state.runtime
