import logging

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

from ..core.errors import ComManError, public_message

logger = logging.getLogger(__name__)


def install_exception_handlers(app: FastAPI) -> None:
    @app.exception_handler(ComManError)
    async def domain_error(request: Request, error: ComManError) -> JSONResponse:
        if error.status_code >= 500:
            logger.warning("Service request failed", exc_info=error, extra={"request_id": request.state.request_id})
        return JSONResponse({"detail": public_message(error)}, status_code=error.status_code)

    @app.exception_handler(Exception)
    async def unexpected_error(request: Request, error: Exception) -> JSONResponse:
        request_id = getattr(request.state, "request_id", "")
        logger.error("Unhandled request failure", exc_info=error, extra={"request_id": request_id})
        return JSONResponse(
            {"detail": "Internal server error", "request_id": request_id},
            status_code=500,
            headers={"X-Request-ID": request_id},
        )
