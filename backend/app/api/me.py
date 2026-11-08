from typing import Annotated

from fastapi import APIRouter, Depends

from app.auth import Session, optional_session
from app.config import Settings, get_settings
from app.schemas import MeOut, UserOut

router = APIRouter(prefix="/api", tags=["me"])


def install_url(settings: Settings) -> str | None:
    slug = settings.github_app_slug
    return f"{settings.github_web_url}/apps/{slug}/installations/new" if slug else None


@router.get("/me")
async def me(
    sess: Annotated[Session | None, Depends(optional_session)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> MeOut:
    user = UserOut(id=sess.user_id, login=sess.login, avatar_url=sess.avatar_url) if sess else None
    return MeOut(user=user, install_url=install_url(settings))
