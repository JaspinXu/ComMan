import logging
import re
from contextlib import asynccontextmanager
from uuid import uuid4

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from ..core.logging import configure_logging, request_id
from ..core.security import TokenBucket, authorized
from ..runtime import Runtime, build_runtime
from . import create_router
from .exception_handlers import install_exception_handlers

logger = logging.getLogger(__name__)


def create_app(runtime: Runtime | None = None) -> FastAPI:
    configure_logging()
    resolved = runtime or build_runtime()
    settings = resolved.settings

    @asynccontextmanager
    async def lifespan(_: FastAPI):
        try:
            await resolved.start()
            yield
        finally:
            await resolved.close()

    application = FastAPI(title="ComMan API", version="0.3.0", lifespan=lifespan)
    application.state.runtime = resolved
    install_exception_handlers(application)
    bucket = TokenBucket(settings.rate_limit_per_minute) if settings.rate_limit_per_minute else None
    if settings.cors_origin_regex and not settings.api_token:
        logger.warning("CORS regex is enabled without an API token; configure explicit origins for public deployment")

    @application.middleware("http")
    async def request_boundary(request: Request, call_next):
        supplied = request.headers.get("X-Request-ID", "")
        correlation = supplied if re.fullmatch(r"[A-Za-z0-9._-]{1,100}", supplied) else uuid4().hex
        request.state.request_id = correlation
        context = request_id.set(correlation)
        try:
            if (
                settings.api_token
                and request.method not in ("GET", "HEAD", "OPTIONS")
                and not authorized(request.headers.get("Authorization", ""), settings.api_token)
            ):
                response = JSONResponse({"detail": "Unauthorized"}, status_code=401)
            elif (
                bucket
                and request.method == "POST"
                and (request.url.path == "/api/runs" or request.url.path.endswith("/portrait"))
                and not bucket.allow()
            ):
                response = JSONResponse(
                    {"detail": "Rate limit exceeded"}, status_code=429, headers={"Retry-After": "60"}
                )
            else:
                try:
                    response = await call_next(request)
                except Exception:
                    # The app-level Exception handler runs outside CORSMiddleware, so a
                    # browser would only see "Failed to fetch". Answer here instead.
                    logger.exception("Unhandled request failure", extra={"request_id": correlation})
                    response = JSONResponse(
                        {"detail": "Internal server error", "request_id": correlation}, status_code=500
                    )
            response.headers["X-Request-ID"] = correlation
            return response
        finally:
            request_id.reset(context)

    application.add_middleware(
        CORSMiddleware,
        allow_origins=list(settings.cors_origins),
        allow_origin_regex=settings.cors_origin_regex,
        allow_credentials=False,
        allow_methods=["GET", "PUT", "POST", "DELETE"],
        allow_headers=["Content-Type", "Authorization", "X-Request-ID"],
        expose_headers=["X-Request-ID"],
    )
    application.include_router(create_router())
    return application
