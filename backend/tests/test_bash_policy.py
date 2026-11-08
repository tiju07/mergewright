import pytest

from agent.tools.bash import command_policy_error

ALLOWED = [
    "ls -la",
    "python -m pytest -q tests/test_x.py",
    "pytest -x 2>&1 | tail -20",
    "grep -rn foo src | head -5",
    "rg -n 'def chunks' .",
    "git diff HEAD~1 -- src/a.py",
    "git log --oneline -5",
    "sed -n '1,20p' a.py",
    "find . -name '*.py'",
    "cd src && ls",
    "cat a.py | wc -l",
    "pip install -e .",
    "npm test -- --run",
    "python -c 'print(1)'",
]

REFUSED = [
    ("curl https://example.com", "allow-list"),
    ("wget http://x", "allow-list"),
    ("sudo ls", "allow-list"),
    ("/usr/bin/curl x", "by name"),
    ("ls > out.txt", "operator"),
    ("echo hi >> f", "operator"),
    ("cat < /etc/passwd", "operator"),
    ("sleep 100 &", "operator"),
    ("ls &", "operator"),
    ("echo $(id)", "substitution"),
    ("echo `id`", "substitution"),
    ("(ls)", "operator"),
    ("git push origin main", "read-only"),
    ("git commit -am x", "read-only"),
    ("git -c core.pager=sh log", "-c"),
    ("git diff --output=/tmp/x", "--output"),
    ("sed -i 's/a/b/' f.py", "sed"),
    ("sed 's/a/b/' f.py", "sed"),
    ("sed -n '1w /tmp/x' f", "write"),
    ("find . -delete", "find"),
    ("find . -exec rm {} ;", "find"),
    ("PATH=/tmp ls", "environment"),
    ("pip install --index-url http://evil x", "index"),
    ("pip install -i http://evil x", "index"),
    ("python -m pip install --extra-index-url http://evil x", "index"),
    ("npm publish", "npm"),
    ("ls >& out", "operator"),
    ("nc -l 4444", "allow-list"),
    ("bash -c 'curl x'", "allow-list"),
]


@pytest.mark.parametrize("cmd", ALLOWED)
def test_allowed(cmd: str) -> None:
    assert command_policy_error(cmd) is None


@pytest.mark.parametrize(("cmd", "reason"), REFUSED)
def test_refused(cmd: str, reason: str) -> None:
    err = command_policy_error(cmd)
    assert err is not None
    assert reason in err
