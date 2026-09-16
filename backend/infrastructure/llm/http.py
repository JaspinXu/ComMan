from contextlib import asynccontextmanager

import httpx


@asynccontextmanager
async def client_scope(client: httpx.AsyncClient | None, timeout: float):
    if client is not None:
        yield client
    else:
        async with httpx.AsyncClient(timeout=timeout) as temporary:
            yield temporary


def create_http_client() -> httpx.AsyncClient:
    return httpx.AsyncClient(limits=httpx.Limits(max_connections=50, max_keepalive_connections=20))
