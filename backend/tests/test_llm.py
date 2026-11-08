import json
from pathlib import Path
from typing import Any

import anthropic
import httpx2
import openai

from agent.llm import (
    AnthropicSession,
    OpenAICompatSession,
    RecordingSession,
    ReplaySession,
    ToolCall,
    ToolSpec,
)

TOOLS = [
    ToolSpec("view", "View a file", {"type": "object", "properties": {"path": {"type": "string"}}})
]


def anthropic_reply(
    content: list[dict[str, Any]], stop: str = "tool_use", **extra: Any
) -> dict[str, Any]:
    return {
        "id": "msg_1",
        "type": "message",
        "role": "assistant",
        "model": "claude-sonnet-5-5",
        "content": content,
        "stop_reason": stop,
        "stop_sequence": None,
        "usage": {
            "input_tokens": 100,
            "output_tokens": 20,
            "cache_read_input_tokens": 900,
            "cache_creation_input_tokens": 50,
        },
        **extra,
    }


def mock_client(
    replies: list[dict[str, Any]], seen: list[dict[str, Any]]
) -> anthropic.AsyncAnthropic:
    def handler(request: httpx2.Request) -> httpx2.Response:
        seen.append({"body": json.loads(request.content), "headers": dict(request.headers)})
        return httpx2.Response(200, json=replies[len(seen) - 1])

    return anthropic.AsyncAnthropic(
        api_key="test", http_client=httpx2.AsyncClient(transport=httpx2.MockTransport(handler))
    )


async def test_anthropic_request_shape_and_append_only_history() -> None:
    seen: list[dict[str, Any]] = []
    thinking = {"type": "thinking", "thinking": "", "signature": "sig-abc"}
    replies = [
        anthropic_reply(
            [
                thinking,
                {"type": "text", "text": "Looking."},
                {"type": "tool_use", "id": "tu_1", "name": "view", "input": {"path": "a.py"}},
            ]
        ),
        anthropic_reply(
            [{"type": "tool_use", "id": "tu_2", "name": "view", "input": {"path": "b.py"}}]
        ),
    ]
    s = AnthropicSession(
        mock_client(replies, seen),
        model="claude-sonnet-5-5",
        system="SYS",
        tools=TOOLS,
        cached_context="MAP+ISSUE",
        first_user_message="Fix it",
    )
    turn = await s.next_turn()
    assert turn.tool_call == ToolCall("tu_1", "view", {"path": "a.py"})
    assert turn.text == "Looking."
    assert (
        turn.usage.input_tokens,
        turn.usage.cache_read_tokens,
        turn.usage.cache_write_tokens,
    ) == (100, 900, 50)

    body = seen[0]["body"]
    assert body["tool_choice"] == {"type": "auto", "disable_parallel_tool_use": True}
    assert body["thinking"] == {"type": "adaptive"}
    assert body["output_config"] == {"effort": "medium"}
    assert body["cache_control"] == {"type": "ephemeral"}
    assert body["fallbacks"] == "default"
    assert "server-side-fallback-2026-07-01" in seen[0]["headers"]["anthropic-beta"]
    assert body["system"][0]["cache_control"] == {"type": "ephemeral"}
    first = body["messages"][0]["content"]
    assert first[0] == {"type": "text", "text": "MAP+ISSUE", "cache_control": {"type": "ephemeral"}}

    s.add_tool_result(turn.tool_call, "contents", is_error=False)
    s.add_user_text("<working_notes>n</working_notes>")
    await s.next_turn()
    msgs = seen[1]["body"]["messages"]
    # The first request's messages are an exact prefix of the second's (append-only),
    # and the thinking block is replayed verbatim.
    assert msgs[: len(body["messages"])] == body["messages"]
    assert msgs[1]["content"][0] == thinking
    assert msgs[2]["content"][0]["tool_use_id"] == "tu_1"
    assert msgs[2]["content"][1]["text"] == "<working_notes>n</working_notes>"


async def test_anthropic_refusal_and_summarize_without_tools() -> None:
    seen: list[dict[str, Any]] = []
    replies = [
        anthropic_reply(
            [],
            stop="refusal",
            stop_details={"type": "refusal", "category": "cyber", "explanation": None},
        ),
        anthropic_reply([{"type": "text", "text": "SUMMARY"}], stop="end_turn"),
    ]
    s = AnthropicSession(
        mock_client(replies, seen),
        model="claude-sonnet-5-5",
        system="S",
        tools=TOOLS,
        cached_context="C",
        first_user_message="F",
        fallbacks=False,
    )
    turn = await s.next_turn()
    assert turn.stop_reason == "refusal"
    assert turn.refusal_category == "cyber"
    assert "fallbacks" not in seen[0]["body"]
    text, _ = await s.summarize("Summarize")
    assert text == "SUMMARY"
    assert seen[1]["body"]["tool_choice"] == {"type": "none"}
    assert seen[1]["body"]["tools"] == seen[0]["body"]["tools"]  # same prefix -> cache hit


async def test_openai_compat_session() -> None:
    seen: list[dict[str, Any]] = []

    def handler(request: httpx2.Request) -> httpx2.Response:
        seen.append(json.loads(request.content))
        return httpx2.Response(
            200,
            json={
                "id": "c1",
                "object": "chat.completion",
                "created": 0,
                "model": "gw-model",
                "choices": [
                    {
                        "index": 0,
                        "finish_reason": "tool_calls",
                        "message": {
                            "role": "assistant",
                            "content": None,
                            "tool_calls": [
                                {
                                    "id": "call_1",
                                    "type": "function",
                                    "function": {"name": "view", "arguments": '{"path": "x.py"}'},
                                }
                            ],
                        },
                    }
                ],
                "usage": {
                    "prompt_tokens": 50,
                    "completion_tokens": 5,
                    "total_tokens": 55,
                    "prompt_tokens_details": {"cached_tokens": 30},
                },
            },
        )

    client = openai.AsyncOpenAI(
        api_key="k",
        base_url="http://gw/v1",
        http_client=httpx2.AsyncClient(transport=httpx2.MockTransport(handler)),
    )
    s = OpenAICompatSession(
        client,
        model="gw-model",
        system="S",
        tools=TOOLS,
        cached_context="C",
        first_user_message="F",
    )
    turn = await s.next_turn()
    assert turn.tool_call == ToolCall("call_1", "view", {"path": "x.py"})
    assert (turn.usage.input_tokens, turn.usage.cache_read_tokens) == (20, 30)
    assert seen[0]["parallel_tool_calls"] is False
    assert seen[0]["tools"][0]["function"]["name"] == "view"


async def test_replay_and_recording_roundtrip(tmp_path: Path) -> None:
    src = tmp_path / "in.jsonl"
    src.write_text(
        json.dumps({"tool": "view", "input": {"path": "a"}, "usage": {"input_tokens": 5}})
        + "\n"
        + json.dumps({"summary": "S1"})
        + "\n"
    )
    out = tmp_path / "out.jsonl"
    rec = RecordingSession(ReplaySession.from_file(src), out)
    turn = await rec.next_turn()
    assert turn.tool_call is not None
    assert turn.tool_call.name == "view"
    assert turn.usage.input_tokens == 5
    assert (await rec.summarize("x"))[0] == "S1"
    assert (await rec.next_turn()).tool_call is None  # exhausted
    replayed = ReplaySession.from_file(out)
    again = await replayed.next_turn()
    assert again.tool_call is not None
    assert again.tool_call.input == {"path": "a"}
