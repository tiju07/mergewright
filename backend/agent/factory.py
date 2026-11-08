"""Builds LLM sessions from settings (shared by the worker, the CLI and the eval runners)."""

from collections.abc import Sequence
from pathlib import Path

import anthropic
import openai

from agent.llm import (
    AnthropicSession,
    Effort,
    LLMSession,
    OpenAICompatSession,
    RecordingSession,
    ReplaySession,
    ToolSpec,
)
from agent.loop import SessionFactory, load_prompt
from agent.sandbox import SandboxSpec, proxy_env
from app.config import Settings


def make_session_factory(
    *,
    provider: str,
    model: str,
    anthropic_api_key: str | None = None,
    openai_base_url: str | None = None,
    openai_api_key: str | None = None,
    replay_path: Path | None = None,
    record_path: Path | None = None,
    effort: Effort = "medium",
    fallbacks: bool = True,
) -> SessionFactory:
    system = load_prompt("system.md")

    def factory(cached_context: str, first: str, tools: Sequence[ToolSpec]) -> LLMSession:
        session: LLMSession
        if replay_path is not None:
            session = ReplaySession.from_file(replay_path, model=f"replay:{model}")
        elif provider == "openai_compat":
            client = openai.AsyncOpenAI(
                base_url=openai_base_url, api_key=openai_api_key or "unused"
            )
            session = OpenAICompatSession(
                client,
                model=model,
                system=system,
                tools=tools,
                cached_context=cached_context,
                first_user_message=first,
            )
        else:
            client_a = (
                anthropic.AsyncAnthropic(api_key=anthropic_api_key)
                if anthropic_api_key
                else anthropic.AsyncAnthropic()
            )
            session = AnthropicSession(
                client_a,
                model=model,
                system=system,
                tools=tools,
                cached_context=cached_context,
                first_user_message=first,
                effort=effort,
                fallbacks=fallbacks,
            )
        if record_path is not None:
            session = RecordingSession(session, record_path)
        return session

    return factory


def sandbox_spec_from_settings(
    s: Settings,
    *,
    image: str,
    lifetime_s: int,
    read_only_root: bool = True,
    user: str | None = "1000:1000",
    workdir: str = "/workspace",
) -> SandboxSpec:
    return SandboxSpec(
        image=image,
        network=s.sandbox_network,
        workdir=workdir,
        cpus=s.sandbox_cpus,
        memory=s.sandbox_memory,
        pids=s.sandbox_pids,
        runtime=s.sandbox_runtime,
        read_only_root=read_only_root,
        user=user,
        env=proxy_env(s.package_proxy_url, s.npm_proxy_url),
        max_lifetime_s=lifetime_s,
    )


def session_factory_from_settings(
    s: Settings,
    *,
    model: str | None = None,
    replay_path: Path | None = None,
    record_path: Path | None = None,
) -> SessionFactory:
    return make_session_factory(
        provider=s.llm_provider,
        model=model or s.llm_model_agent,
        anthropic_api_key=s.anthropic_api_key.get_secret_value() if s.anthropic_api_key else None,
        openai_base_url=s.openai_compat_base_url,
        openai_api_key=(
            s.openai_compat_api_key.get_secret_value() if s.openai_compat_api_key else None
        ),
        replay_path=replay_path,
        record_path=record_path,
    )
