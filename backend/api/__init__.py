"""API package preserves the original backend.api import."""

from fastapi import APIRouter, Depends, Request


def create_router(runtime=None) -> APIRouter:
    from .routers import agents, chat, images, meta, models, runs, settings, tools

    dependencies = []
    if runtime is not None:

        def bind_runtime(request: Request):
            request.state.runtime = runtime

        dependencies.append(Depends(bind_runtime))
    router = APIRouter(dependencies=dependencies)
    for resource in (meta, agents, settings, images, chat, models, tools, runs):
        router.include_router(resource.router)
    return router
