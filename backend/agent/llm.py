"""LLM sessions. Each session owns its provider-specific transcript; the loop only sees `LLMTurn`.

Transcripts are append-only: earlier turns are never edited, which keeps the prompt cache warm and
keeps thinking blocks valid (Claude 5.5 models reject replayed thinking after a history edit).
Compaction therefore restarts the transcript from a summary instead of trimming it in place.
"""

import asyncio
import json
from collections.abc import Sequence
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Literal, Protocol, cast

import anthropic
import openai
from anthropic import omit
from anthropic.types.beta import BetaMessage, BetaTextBlockParam, BetaToolParam

from agent.pricing import Usage


@dataclass(slots=True)
class ToolCall:
    id: str
    name: str
    input: dict[str, Any]


@dataclass(slots=True)
class LLMTurn:
    tool_call: ToolCall | None
    text: str
    usage: Usage
    model: str
    stop_reason: str
    refusal_category: str | None = None


@dataclass(frozen=True, slots=True)
class ToolSpec:
    name: str
    description: str
    input_schema: dict[str, Any]


class LLMSession(Protocol):
    model: str

    async def next_turn(self) -> LLMTurn: ...

    def add_tool_result(self, call: ToolCall, output: str, *, is_error: bool) -> None: ...

    def add_user_text(self, text: str) -> None: ...

    async def summarize(self, instruction: str) -> tuple[str, Usage]: ...

    def restart(self, first_user_message: str) -> None: ...


Effort = Literal["low", "medium", "high", "xhigh", "max"]


class AnthropicSession:
    def __init__(
        self,
        client: anthropic.AsyncAnthropic,
        *,
        model: str,
        system: str,
        tools: Sequence[ToolSpec],
        cached_context: str,
        first_user_message: str,
        effort: Effort = "medium",
        fallbacks: bool = True,
        max_tokens: int = 16000,
    ) -> None:
        self._client = client
        self.model = model
        self._system = system
        self._tools: list[BetaToolParam] = [
            {"name": t.name, "description": t.description, "input_schema": t.input_schema}
            for t in tools
        ]
        self._cached_context = cached_context
        self._effort: Effort = effort
        self._fallbacks = fallbacks
        self._max_tokens = max_tokens
        self._messages: list[dict[str, Any]] = []
        self.restart(first_user_message)

    def _first_message(self, text: str) -> dict[str, Any]:
        # Repo map + issue are stable for the whole run: cache breakpoint after them.
        return {
            "role": "user",
            "content": [
                {
                    "type": "text",
                    "text": self._cached_context,
                    "cache_control": {"type": "ephemeral"},
                },
                {"type": "text", "text": text},
            ],
        }

    def restart(self, first_user_message: str) -> None:
        self._messages = [self._first_message(first_user_message)]

    async def _create(self, messages: list[dict[str, Any]], *, tools_enabled: bool) -> BetaMessage:
        # Sonnet/Opus 5.5 reject forced tool_choice; "auto" + one-tool-per-turn prompt instead.
        tool_choice: dict[str, Any] = (
            {"type": "auto", "disable_parallel_tool_use": True}
            if tools_enabled
            else {"type": "none"}
        )
        return await self._client.beta.messages.create(
            model=self.model,
            max_tokens=self._max_tokens,
            system=[
                BetaTextBlockParam(
                    type="text", text=self._system, cache_control={"type": "ephemeral"}
                )
            ],
            tools=self._tools,
            # The transcript is plain JSON dicts (replayable, serialisable); the SDK accepts them.
            tool_choice=cast(Any, tool_choice),
            messages=cast(Any, messages),
            thinking={"type": "adaptive"},
            output_config={"effort": self._effort},
            # Automatic caching of the growing conversation tail.
            cache_control={"type": "ephemeral"},
            # Re-run a safety-classifier decline on Anthropic's recommended model, server-side.
            fallbacks="default" if self._fallbacks else omit,
            betas=["server-side-fallback-2026-07-01"] if self._fallbacks else omit,
        )

    async def next_turn(self) -> LLMTurn:
        resp = await self._create(self._messages, tools_enabled=True)
        self._messages.append(
            {
                "role": "assistant",
                # Replayed verbatim, thinking blocks included.
                "content": [b.model_dump(mode="json", exclude_none=True) for b in resp.content],
            }
        )
        usage = _anthropic_usage(resp)
        if resp.stop_reason == "refusal":
            category = resp.stop_details.category if resp.stop_details else None
            return LLMTurn(None, "", usage, resp.model, "refusal", refusal_category=category)
        call = next(
            (ToolCall(b.id, b.name, dict(b.input)) for b in resp.content if b.type == "tool_use"),
            None,
        )
        text = "\n".join(b.text for b in resp.content if b.type == "text")
        return LLMTurn(call, text, usage, resp.model, resp.stop_reason or "")

    def add_tool_result(self, call: ToolCall, output: str, *, is_error: bool) -> None:
        self._messages.append(
            {
                "role": "user",
                "content": [
                    {
                        "type": "tool_result",
                        "tool_use_id": call.id,
                        "content": output,
                        "is_error": is_error,
                    }
                ],
            }
        )

    def add_user_text(self, text: str) -> None:
        last = self._messages[-1]
        if last["role"] == "user":
            # Same turn as the tool result: append, never edit what is already there.
            last["content"].append({"type": "text", "text": text})
        else:
            self._messages.append({"role": "user", "content": [{"type": "text", "text": text}]})

    async def summarize(self, instruction: str) -> tuple[str, Usage]:
        # Same prefix + tools as the live transcript, so this call reads from the cache.
        last = self._messages[-1]
        probe = (
            [*self._messages[:-1], _merge_user(last, instruction)]
            if last["role"] == "user"
            else [
                *self._messages,
                {"role": "user", "content": [{"type": "text", "text": instruction}]},
            ]
        )
        resp = await self._create(probe, tools_enabled=False)
        text = "\n".join(b.text for b in resp.content if b.type == "text")
        return text, _anthropic_usage(resp)


def _merge_user(msg: dict[str, Any], text: str) -> dict[str, Any]:
    return {"role": "user", "content": [*msg["content"], {"type": "text", "text": text}]}


def _anthropic_usage(resp: BetaMessage) -> Usage:
    u = resp.usage
    return Usage(
        input_tokens=u.input_tokens,
        output_tokens=u.output_tokens,
        cache_read_tokens=u.cache_read_input_tokens or 0,
        cache_write_tokens=u.cache_creation_input_tokens or 0,
    )


class OpenAICompatSession:
    """Chat Completions against any OpenAI-compatible endpoint (e.g. an LLM gateway)."""

    def __init__(
        self,
        client: openai.AsyncOpenAI,
        *,
        model: str,
        system: str,
        tools: Sequence[ToolSpec],
        cached_context: str,
        first_user_message: str,
        max_tokens: int = 16000,
    ) -> None:
        self._client = client
        self.model = model
        self._system = system
        self._cached_context = cached_context
        self._max_tokens = max_tokens
        self._tools: list[dict[str, Any]] = [
            {
                "type": "function",
                "function": {
                    "name": t.name,
                    "description": t.description,
                    "parameters": t.input_schema,
                },
            }
            for t in tools
        ]
        self._messages: list[dict[str, Any]] = []
        self.restart(first_user_message)

    def restart(self, first_user_message: str) -> None:
        self._messages = [
            {"role": "system", "content": self._system},
            {"role": "user", "content": f"{self._cached_context}\n\n{first_user_message}"},
        ]

    async def next_turn(self) -> LLMTurn:
        resp = await self._client.chat.completions.create(
            model=self.model,
            messages=cast(Any, self._messages),
            tools=cast(Any, self._tools),
            tool_choice="auto",
            parallel_tool_calls=False,
            max_tokens=self._max_tokens,
        )
        choice = resp.choices[0]
        msg = choice.message
        self._messages.append(msg.model_dump(mode="json", exclude_none=True))
        usage = Usage()
        if resp.usage:
            cached = 0
            details = resp.usage.prompt_tokens_details
            if details and details.cached_tokens:
                cached = details.cached_tokens
            usage = Usage(
                input_tokens=resp.usage.prompt_tokens - cached,
                output_tokens=resp.usage.completion_tokens,
                cache_read_tokens=cached,
            )
        call = None
        for tc in msg.tool_calls or []:
            if tc.type == "function":
                try:
                    args = json.loads(tc.function.arguments or "{}")
                except json.JSONDecodeError:
                    args = {"__invalid_json__": tc.function.arguments}
                call = ToolCall(tc.id, tc.function.name, args if isinstance(args, dict) else {})
                break
        return LLMTurn(call, msg.content or "", usage, resp.model, choice.finish_reason or "")

    def add_tool_result(self, call: ToolCall, output: str, *, is_error: bool) -> None:
        prefix = "ERROR: " if is_error else ""
        self._messages.append({"role": "tool", "tool_call_id": call.id, "content": prefix + output})

    def add_user_text(self, text: str) -> None:
        self._messages.append({"role": "user", "content": text})

    async def summarize(self, instruction: str) -> tuple[str, Usage]:
        resp = await self._client.chat.completions.create(
            model=self.model,
            messages=cast(Any, [*self._messages, {"role": "user", "content": instruction}]),
            max_tokens=self._max_tokens,
        )
        usage = Usage()
        if resp.usage:
            usage = Usage(resp.usage.prompt_tokens, resp.usage.completion_tokens)
        return resp.choices[0].message.content or "", usage


@dataclass(slots=True)
class ReplaySession:
    """Replays recorded turns in order, ignoring inputs: CI and offline demos make no paid calls.

    File format (JSONL): one object per turn, {"tool": name, "input": {...}} plus optional "text",
    "usage" ({input_tokens, output_tokens, cache_read_tokens, cache_write_tokens}), "model" and
    "delay_ms" (simulated model latency, for demos of live streaming).
    A line {"summary": "..."} answers the next summarize() call.
    """

    turns: list[dict[str, Any]]
    model: str = "replay"
    _i: int = 0
    _summaries: list[str] = field(default_factory=list)
    transcript: list[dict[str, Any]] = field(default_factory=list)

    @classmethod
    def from_file(cls, path: Path, model: str = "replay") -> ReplaySession:
        rows = [json.loads(line) for line in path.read_text().splitlines() if line.strip()]
        return cls(
            turns=[r for r in rows if "tool" in r or "text" in r],
            model=model,
            _summaries=[r["summary"] for r in rows if "summary" in r],
        )

    async def next_turn(self) -> LLMTurn:
        if self._i >= len(self.turns):
            return LLMTurn(None, "(replay exhausted)", Usage(), self.model, "end_turn")
        row = self.turns[self._i]
        self._i += 1
        if delay := row.get("delay_ms"):
            await asyncio.sleep(delay / 1000)
        usage = Usage(**row.get("usage", {}))
        call = (
            ToolCall(f"replay-{self._i}", row["tool"], dict(row.get("input", {})))
            if "tool" in row
            else None
        )
        return LLMTurn(call, row.get("text", ""), usage, row.get("model", self.model), "tool_use")

    def add_tool_result(self, call: ToolCall, output: str, *, is_error: bool) -> None:
        self.transcript.append({"tool": call.name, "is_error": is_error, "output": output})

    def add_user_text(self, text: str) -> None:
        self.transcript.append({"user": text})

    async def summarize(self, instruction: str) -> tuple[str, Usage]:
        return (self._summaries.pop(0) if self._summaries else "(no recorded summary)"), Usage()

    def restart(self, first_user_message: str) -> None:
        self.transcript.append({"restart": first_user_message[:200]})


class RecordingSession:
    """Wraps a live session and writes each turn in ReplaySession's format."""

    def __init__(self, inner: LLMSession, path: Path) -> None:
        self._inner = inner
        self.model = inner.model
        self._fh = path.open("w")

    async def next_turn(self) -> LLMTurn:
        turn = await self._inner.next_turn()
        row: dict[str, Any] = {
            "text": turn.text,
            "model": turn.model,
            "usage": {
                "input_tokens": turn.usage.input_tokens,
                "output_tokens": turn.usage.output_tokens,
                "cache_read_tokens": turn.usage.cache_read_tokens,
                "cache_write_tokens": turn.usage.cache_write_tokens,
            },
        }
        if turn.tool_call:
            row |= {"tool": turn.tool_call.name, "input": turn.tool_call.input}
        self._fh.write(json.dumps(row) + "\n")
        self._fh.flush()
        return turn

    def add_tool_result(self, call: ToolCall, output: str, *, is_error: bool) -> None:
        self._inner.add_tool_result(call, output, is_error=is_error)

    def add_user_text(self, text: str) -> None:
        self._inner.add_user_text(text)

    async def summarize(self, instruction: str) -> tuple[str, Usage]:
        text, usage = await self._inner.summarize(instruction)
        self._fh.write(json.dumps({"summary": text}) + "\n")
        return text, usage

    def restart(self, first_user_message: str) -> None:
        self._inner.restart(first_user_message)
