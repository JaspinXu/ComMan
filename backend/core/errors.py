"""Public errors carry deliberately authored messages, never raw upstream bodies."""


class ComManError(Exception):
    status_code = 500
    public = False


class NotFoundError(ComManError):
    status_code = 404
    public = True


class ConflictError(ComManError, ValueError):
    status_code = 409
    public = True


class InvalidInputError(ComManError, ValueError):
    status_code = 400
    public = True


class ForbiddenError(ComManError):
    status_code = 403
    public = True


class UnauthorizedError(ComManError):
    status_code = 401
    public = True


class UpstreamError(ComManError, RuntimeError):
    status_code = 502
    public = True


class ServiceUnavailableError(ComManError, RuntimeError):
    status_code = 503
    public = True


def public_message(error: Exception) -> str:
    return str(error) if isinstance(error, ComManError) and error.public else "Internal server error"
