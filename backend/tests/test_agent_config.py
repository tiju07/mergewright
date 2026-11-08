from decimal import Decimal

from agent.config import DEFAULT_PROTECTED_PATHS, RepoConfig, parse_agent_yml


def test_empty_gives_defaults() -> None:
    cfg, errors = parse_agent_yml(None)
    assert errors == []
    assert cfg.resolved_test_command == "python -m pytest -q"


def test_full_config() -> None:
    cfg, errors = parse_agent_yml(
        "language: typescript\nsetup: [npm ci]\ntest_command: npx vitest run\n"
        "test_selector_template: '{test_command} {selector}'\nprotected_paths: ['migrations/**']\n"
        "max_steps: 30\nmax_cost_usd: 1.5\n"
    )
    assert errors == []
    assert cfg.language == "typescript"
    assert cfg.max_cost_usd == Decimal("1.5")
    assert cfg.selector_command("a.test.ts") == "npx vitest run a.test.ts"
    assert "migrations/**" in cfg.all_protected_paths
    assert set(DEFAULT_PROTECTED_PATHS) <= set(cfg.all_protected_paths)


def test_errors_are_explained_and_defaults_used() -> None:
    cfg, errors = parse_agent_yml("langauge: python\nmax_steps: -1\n")
    assert cfg == RepoConfig()
    assert any("`langauge`: unknown key" in e for e in errors)
    assert any("`max_steps`" in e for e in errors)


def test_bad_yaml_and_bad_template() -> None:
    assert "YAML syntax error" in parse_agent_yml("a: [")[1][0]
    assert "mapping" in parse_agent_yml("- a\n- b")[1][0]
    assert "{selector}" in parse_agent_yml("test_selector_template: pytest")[1][0]


def test_node_default_image() -> None:
    cfg = RepoConfig(language="javascript")
    assert cfg.image("py", "node") == "node"
    assert cfg.resolved_test_command == "npm test --"
    assert RepoConfig(sandbox_image="custom").image("py", "node") == "custom"
