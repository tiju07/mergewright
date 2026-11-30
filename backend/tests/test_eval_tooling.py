import json
from pathlib import Path

import pytest

from evals import report
from evals.swebench import summarize
from evals.swebench.make_predictions import image_name, strip_test_changes

PATCH = (
    "diff --git a/django/forms.py b/django/forms.py\n--- a/django/forms.py\n+++ b/django/forms.py\n"
    "@@ -1 +1 @@\n-a\n+b\n"
    "diff --git a/tests/auth_tests/test_forms.py b/tests/auth_tests/test_forms.py\n--- a/x\n+++ b/x\n"
    "@@ -1 +1 @@\n-c\n+d\n"
)


def test_strip_test_changes_and_image_names() -> None:
    out = strip_test_changes(PATCH)
    assert "django/forms.py" in out
    assert "test_forms.py" not in out
    assert out.startswith("diff --git a/django/forms.py")
    assert strip_test_changes("") == ""
    assert (
        image_name("django__django-11790")
        == "docker.io/swebench/sweb.eval.x86_64.django_1776_django-11790:latest"
    )


@pytest.fixture
def raw(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    monkeypatch.chdir(tmp_path)
    vdir = tmp_path / "raw" / "mergewright"
    (vdir / "harness").mkdir(parents=True)
    (vdir / "harness" / "mergewright-mergewright.mergewright.json").write_text(
        json.dumps(
            {
                "resolved_ids": ["a"],
                "error_ids": ["e"],
                "empty_patch_ids": ["b"],
                "unresolved_ids": ["c", "r"],
            }
        )
    )
    rows = [
        {
            "instance_id": "a",
            "status": "succeeded",
            "steps": 10,
            "cost_usd": 0.5,
            "cost_usd_without_cache": 1.5,
            "wall_s": 100,
            "reproduced": True,
        },
        {
            "instance_id": "b",
            "status": "budget_exceeded",
            "steps": 75,
            "cost_usd": 2.0,
            "cost_usd_without_cache": 6.0,
            "wall_s": 900,
            "reproduced": True,
        },
        {
            "instance_id": "c",
            "status": "succeeded",
            "steps": 20,
            "cost_usd": 0.7,
            "cost_usd_without_cache": 2.0,
            "wall_s": 200,
            "reproduced": False,
        },
        {
            "instance_id": "r",
            "status": "succeeded",
            "steps": 30,
            "cost_usd": 0.9,
            "cost_usd_without_cache": 2.5,
            "wall_s": 300,
            "reproduced": True,
        },
        {
            "instance_id": "e",
            "status": "succeeded",
            "steps": 15,
            "cost_usd": 0.3,
            "cost_usd_without_cache": 1.0,
            "wall_s": 50,
            "reproduced": True,
        },
    ]
    (vdir / "metrics.jsonl").write_text("\n".join(json.dumps(r) for r in rows))
    log = tmp_path / "logs" / "run_evaluation" / "mergewright" / "mergewright-mergewright" / "r"
    log.mkdir(parents=True)
    (log / "report.json").write_text(
        json.dumps(
            {
                "r": {
                    "tests_status": {
                        "FAIL_TO_PASS": {"success": ["t1"], "failure": []},
                        "PASS_TO_PASS": {"success": [], "failure": ["t2"]},
                    }
                }
            }
        )
    )
    monkeypatch.setattr(summarize, "RAW", tmp_path / "raw")
    return tmp_path


def test_summarize_categorises_failures(raw: Path) -> None:
    res = summarize.summarize("mergewright", "Mergewright", "claude-sonnet-5-5", "mergewright")
    assert (res["tasks"], res["resolved"], res["resolve_rate"]) == (5, 1, 0.2)
    assert res["failure_categories"] == {
        "budget": 1,
        "couldn't reproduce": 1,
        "regression": 1,
        "environment": 1,
    }
    assert res["cost_per_task_usd"] == pytest.approx(0.88)
    assert res["cost_per_task_no_cache_usd"] == pytest.approx(2.6)
    assert res["median_steps"] == 20


def test_report_only_includes_measured_results(tmp_path: Path) -> None:
    empty = report.collect(tmp_path)
    assert empty["available"] is False
    assert "SWE-bench Verified Mini has not been run yet." in empty["notes"]
    (tmp_path / "swebench").mkdir()
    variant = {
        "id": "mergewright",
        "label": "Mergewright",
        "model": "m",
        "tasks": 2,
        "resolved": 1,
        "resolve_rate": 0.5,
        "cost_per_task_usd": 0.4,
        "cost_per_task_no_cache_usd": 1.2,
        "mean_steps": 12.0,
        "median_steps": 12,
        "steps": [10, 14],
        "mean_wall_s": 60.0,
        "median_wall_s": 60.0,
        "failure_categories": {"wrong fix": 1},
    }
    (tmp_path / "swebench" / "mergewright.json").write_text(json.dumps(variant))
    s = report.collect(tmp_path)
    assert s["available"] is True
    md = report.render_markdown(s)
    assert "| Mergewright | `m` | 1/2 (50.0%) | $0.400 | $1.200 |" in md
    assert "wrong fix: 1" in md
    assert "Seeded bugs" in md
    assert "Not run with a live model yet" in md
