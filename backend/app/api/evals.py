"""Eval results, read from the committed results/ directory (written by evals/report.py)."""

import json
import re
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from app.config import Settings, get_settings

router = APIRouter(prefix="/api/evals", tags=["evals"])
SAFE = re.compile(r"^[a-z0-9_-]{1,64}$")


class EvalSummary(BaseModel):
    available: bool
    generated_at: str | None = None
    suites: dict[str, Any] = {}
    notes: list[str] = []


@router.get("/summary")
async def summary(settings: Annotated[Settings, Depends(get_settings)]) -> EvalSummary:
    path = settings.results_dir / "summary.json"
    if not path.exists():
        return EvalSummary(available=False)
    data = json.loads(path.read_text())
    return EvalSummary(available=True, **data)


@router.get("/{suite}/{variant}/items")
async def items(
    suite: str, variant: str, settings: Annotated[Settings, Depends(get_settings)]
) -> list[dict[str, Any]]:
    if not SAFE.match(suite) or not SAFE.match(variant):
        raise HTTPException(400, "invalid suite or variant")
    path = settings.results_dir / suite / f"{variant}.json"
    if not path.exists():
        raise HTTPException(404, "no results for that suite/variant")
    data: dict[str, Any] = json.loads(path.read_text())
    return list(data.get("items", []))
