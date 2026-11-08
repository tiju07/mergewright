from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from opentelemetry.instrumentation.fastapi import FastAPIInstrumentor

from app.api import evals, health, me, repos, runs
from app.config import get_settings
from app.deps import get_engine, get_redis
from app.github import oauth, webhooks
from app.telemetry import configure_logging, configure_tracing


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    yield
    await get_redis().aclose()
    await get_engine().dispose()


def create_app() -> FastAPI:
    settings = get_settings()
    configure_logging(settings)
    configure_tracing(settings, "api")
    app = FastAPI(title=f"{settings.product_name} API", version="0.1.0", lifespan=lifespan)
    for module in (health, webhooks, oauth, me, runs, repos, evals):
        app.include_router(module.router)
    FastAPIInstrumentor.instrument_app(app, excluded_urls="health,ready,metrics")
    return app


app = create_app()
