import uuid

from redis.asyncio import Redis


def _key(run_id: uuid.UUID | str) -> str:
    return f"cancel:{run_id}"


async def request_cancel(redis: Redis, run_id: uuid.UUID | str) -> None:
    await redis.set(_key(run_id), "1", ex=24 * 3600)


async def is_cancel_requested(redis: Redis, run_id: uuid.UUID | str) -> bool:
    return bool(await redis.exists(_key(run_id)))
