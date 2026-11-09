from collections.abc import Sequence
from decimal import Decimal
from typing import Any

from agent.config import RepoConfig
from agent.llm import LLMSession, LLMTurn, ReplaySession, ToolSpec
from agent.loop import Agent, AgentOptions, Budget, Issue, StepEvent
from agent.pricing import Usage
from agent.sandbox import ExecResult
from tests.fakes import FakeSandbox, ok

FILES = {
    "calc.py": "def add(a, b):\n    return a - b\n",
    "tests/test_calc.py": "def test_x():\n    pass\n",
}


def handler(cmd: str) -> ExecResult | None:
    if "pytest" in cmd:
        return ok("1 passed in 0.01s")
    return None


def agent_for(
    turns: list[dict[str, Any]],
    *,
    budget: Budget | None = None,
    opts: AgentOptions | None = None,
    session: LLMSession | None = None,
    **kw: Any,
) -> tuple[Agent, ReplaySession | LLMSession, FakeSandbox]:
    fake = FakeSandbox(FILES, handler)
    sess: LLMSession = session or ReplaySession(turns=turns, model="replay")

    def factory(cached: str, first: str, tools: Sequence[ToolSpec]) -> LLMSession:
        assert '<issue trust="untrusted">' in cached
        assert "reproduce first" in first
        return sess

    agent = Agent(
        sandbox=fake.as_sandbox(),
        config=RepoConfig(),
        issue=Issue("Bug", "add subtracts"),
        session_factory=factory,
        budget=budget or Budget(),
        options=opts,
        **kw,
    )
    return agent, sess, fake


async def test_step_budget() -> None:
    turns = [{"tool": "view", "input": {"path": "calc.py", "start": i + 1}} for i in range(10)]
    agent, _, _ = agent_for(turns, budget=Budget(max_steps=3))
    out = await agent.run()
    assert out.status == "budget_exceeded"
    assert "step budget" in (out.failure_reason or "")
    assert out.steps == 3


async def test_cost_budget_uses_real_prices() -> None:
    big = {"input_tokens": 0, "output_tokens": 300_000}
    turns = [
        {"tool": "view", "input": {"path": "calc.py"}, "usage": big, "model": "claude-sonnet-5-5"}
    ] * 5
    agent, _, _ = agent_for(turns, budget=Budget(max_cost_usd=Decimal("2.00")))
    out = await agent.run()
    assert out.status == "budget_exceeded"
    assert out.steps == 1
    assert out.cost_usd == Decimal(3)


async def test_wall_budget() -> None:
    agent, _, _ = agent_for(
        [{"tool": "view", "input": {"path": "calc.py"}}], budget=Budget(max_wall_s=0)
    )
    assert (await agent.run()).status == "budget_exceeded"


async def test_loop_detection_on_repeated_failing_call() -> None:
    bad = {"tool": "edit", "input": {"path": "calc.py", "old_str": "nope", "new_str": "x"}}
    agent, _, _ = agent_for([bad, {"tool": "view", "input": {"path": "calc.py"}}, bad, bad, bad])
    out = await agent.run()
    assert out.status == "failed"
    assert "loop detected" in (out.failure_reason or "")
    assert out.steps == 4


async def test_cancel_flag() -> None:
    checks = 0

    async def cancelled() -> bool:
        nonlocal checks
        checks += 1
        return checks > 2

    agent, _, _ = agent_for(
        [{"tool": "view", "input": {"path": "calc.py"}}] * 5, is_cancelled=cancelled
    )
    out = await agent.run()
    assert out.status == "cancelled"
    assert out.steps == 2


async def test_model_that_stops_calling_tools() -> None:
    agent, sess, _ = agent_for([{"text": "I think it's fine."}] * 3)
    out = await agent.run()
    assert out.status == "failed"
    assert "stopped calling tools" in (out.failure_reason or "")
    assert isinstance(sess, ReplaySession)
    assert sum("Call exactly one tool" in str(t) for t in sess.transcript) == 2


class RefusingSession:
    model = "claude-sonnet-5-5"

    async def next_turn(self) -> LLMTurn:
        return LLMTurn(None, "", Usage(10, 0), self.model, "refusal", refusal_category="cyber")

    def add_tool_result(self, *a: Any, **k: Any) -> None: ...
    def add_user_text(self, text: str) -> None: ...
    async def summarize(self, instruction: str) -> tuple[str, Usage]:
        return "", Usage()

    def restart(self, first_user_message: str) -> None: ...


async def test_refusal_stops_run() -> None:
    agent, _, _ = agent_for([], session=RefusingSession())
    out = await agent.run()
    assert out.status == "failed"
    assert "declined" in (out.failure_reason or "")


async def test_compaction_restarts_from_summary() -> None:
    heavy = {"input_tokens": 200_000}
    turns = [
        {"tool": "view", "input": {"path": "calc.py", "notes": "add() uses minus"}, "usage": heavy},
        {"tool": "view", "input": {"path": "tests/test_calc.py"}},
    ]
    sess = ReplaySession(turns=turns, model="replay", _summaries=["SUMMARY: root cause in add()"])
    events: list[StepEvent] = []

    async def on_step(ev: StepEvent) -> None:
        events.append(ev)

    agent, _, _ = agent_for([], session=sess, budget=Budget(max_steps=2), on_step=on_step)
    out = await agent.run()
    assert out.compactions == 1
    restart = next(t["restart"] for t in sess.transcript if "restart" in t)
    assert "Fix the issue" in restart
    assert any(e.kind == "system" and "compacted" in e.output_preview for e in events)
    assert [e.idx for e in events] == list(range(len(events)))


async def test_compaction_disabled_for_ablation() -> None:
    turns = [{"tool": "view", "input": {"path": "calc.py"}, "usage": {"input_tokens": 500_000}}] * 2
    agent, _, _ = agent_for(turns, budget=Budget(max_steps=2), opts=AgentOptions(compaction=False))
    assert (await agent.run()).compactions == 0


async def test_setup_failure() -> None:
    agent, _, fake = agent_for([])
    agent.config = RepoConfig(setup=["pip install -e ."])
    fake.handler = lambda c: ok("ERROR: boom", 1) if c.startswith("pip") else handler(c)
    out = await agent.run()
    assert out.status == "failed"
    assert "setup command failed" in (out.failure_reason or "")


async def test_suite_check_off_skips_baseline_and_suite() -> None:
    commands: list[str] = []

    def handler2(cmd: str) -> ExecResult | None:
        commands.append(cmd)
        return ok("1 passed in 0.01s") if "pytest" in cmd else None

    agent, _, fake = agent_for(
        [{"tool": "view", "input": {"path": "calc.py"}}],
        budget=Budget(max_steps=1),
        opts=AgentOptions(suite_check=False),
    )
    fake.handler = handler2
    out = await agent.run()
    assert not any("pytest" in c for c in commands)
    assert out.suite_summary == {"baseline": None} or out.suite_summary is None
