from typing import Any

from githubkit import GitHub
from githubkit.exception import RequestFailed

TRIGGER_LABEL_COLOR = "5319E7"


async def ensure_trigger_label(
    gh: GitHub[Any], owner: str, repo: str, name: str, product: str
) -> None:
    try:
        await gh.rest.issues.async_create_label(
            owner,
            repo,
            data={
                "name": name,
                "color": TRIGGER_LABEL_COLOR,
                "description": f"Ask {product} to attempt a fix",
            },
        )
    except RequestFailed as exc:
        if exc.response.status_code != 422:  # 422: label already exists
            raise
