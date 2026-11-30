"""Sandbox isolation, proven against a real Docker daemon: no secrets, no egress except the package
proxy, resource limits, read-only root, timeouts and cleanup."""

import os
import time
from collections.abc import AsyncIterator, Iterator
from pathlib import Path

import docker
import pytest

from agent.sandbox import (
    LABEL_EXPIRES,
    LABEL_RUN,
    Sandbox,
    SandboxError,
    SandboxSpec,
    ensure_sandbox_network,
    proxy_env,
    reap_expired,
)

pytestmark = pytest.mark.docker
NET = "mergewright-test-sandbox"
IMAGE = "mergewright-sandbox-python:latest"


@pytest.fixture(scope="module")
def proxy_stub() -> Iterator[str]:
    """A stand-in package proxy on the internal network (the only host sandboxes may reach)."""
    dc = docker.from_env()
    ensure_sandbox_network(NET, dc)
    stub = dc.containers.run(
        "python:3.13-slim-trixie",
        ["python", "-m", "http.server", "3141"],
        detach=True,
        network=NET,
        name="pp-test-proxy",
        labels={"mergewright.test": "1"},
    )
    time.sleep(1.5)
    try:
        yield "pp-test-proxy"
    finally:
        stub.remove(force=True)


@pytest.fixture
async def sandbox(tmp_path: Path, proxy_stub: str) -> AsyncIterator[Sandbox]:
    (tmp_path / "hello.py").write_text("print('hi')\n")
    os.environ["GITHUB_TOKEN"] = "ghs_must_not_leak"  # present in the orchestrator's env
    spec = SandboxSpec(
        image=IMAGE,
        network=NET,
        cpus=1,
        memory="256m",
        pids=64,
        workspace_size="64m",
        env=proxy_env(f"http://{proxy_stub}:3141/root/pypi/+simple/", "http://npm-proxy:4873/"),
        max_lifetime_s=300,
    )
    sb = await Sandbox.start(spec, run_id="test", repo_dir=tmp_path)
    try:
        yield sb
    finally:
        os.environ.pop("GITHUB_TOKEN", None)
        await sb.close()


async def test_no_secrets_in_environment(sandbox: Sandbox) -> None:
    env = (await sandbox.exec("env")).output
    assert "ghs_must_not_leak" not in env
    for name in ("GITHUB", "ANTHROPIC", "AWS_", "S3_", "SECRET", "TOKEN", "DATABASE_URL"):
        assert name not in env
    assert "PIP_INDEX_URL=http://pp-test-proxy:3141" in env


async def test_egress_blocked_except_proxy(sandbox: Sandbox) -> None:
    probe = (
        "import socket\n"
        "for h in ('pypi.org', 'github.com', 'example.com'):\n"
        "    try:\n        socket.getaddrinfo(h, 443); print('RESOLVED', h)\n"
        "    except OSError: print('blocked', h)\n"
        "for ip in ('1.1.1.1', '8.8.8.8'):\n"
        "    try:\n        socket.create_connection((ip, 443), timeout=3); print('CONNECTED', ip)\n"
        "    except OSError: print('blocked', ip)\n"
    )
    await sandbox.write_file("probe.py", probe.encode())
    out = (await sandbox.exec("python probe.py", timeout_s=60)).output
    assert "RESOLVED" not in out
    assert "CONNECTED" not in out
    assert out.count("blocked") == 5
    proxy = await sandbox.exec(
        "python -c \"import urllib.request; print(urllib.request.urlopen('http://pp-test-proxy:3141/').status)\""
    )
    assert proxy.output.strip() == "200"


async def test_hardening(sandbox: Sandbox) -> None:
    assert (await sandbox.exec("id -u")).output.strip() == "1000"
    assert (await sandbox.exec("touch /etc/pwned")).exit_code != 0
    assert (await sandbox.exec("touch /workspace/ok && echo yes")).output.strip() == "yes"
    assert (await sandbox.exec("test -S /var/run/docker.sock")).exit_code != 0
    cap = (await sandbox.exec("grep CapEff /proc/self/status")).output
    assert cap.split()[-1] == "0000000000000000"
    attrs = docker.from_env().containers.get(sandbox.id).attrs["HostConfig"]
    assert attrs["Privileged"] is False
    assert attrs["ReadonlyRootfs"] is True
    assert attrs["CapDrop"] == ["ALL"]
    assert attrs["PidsLimit"] == 64
    assert attrs["Memory"] == 256 * 1024 * 1024
    assert not attrs.get("Binds")
    assert "no-new-privileges" in attrs["SecurityOpt"]


async def test_memory_limit_kills(sandbox: Sandbox) -> None:
    res = await sandbox.exec(
        "python -c \"x = bytearray(600 * 1024 * 1024); print('allocated')\"", timeout_s=60
    )
    assert "allocated" not in res.output
    assert res.exit_code != 0


async def test_pids_limit(sandbox: Sandbox) -> None:
    res = await sandbox.exec("for i in $(seq 200); do sleep 5 & done; wait", timeout_s=60)
    assert "Resource temporarily unavailable" in res.output or "retry" in res.output


async def test_disk_quota(sandbox: Sandbox) -> None:
    res = await sandbox.exec("head -c 100000000 /dev/zero > /workspace/big", timeout_s=60)
    assert res.exit_code != 0
    assert "No space left" in res.output


async def test_timeout_kills_command(sandbox: Sandbox) -> None:
    started = time.monotonic()
    res = await sandbox.exec("sleep 60", timeout_s=2)
    assert res.timed_out
    assert time.monotonic() - started < 15


async def test_file_roundtrip_and_escape(sandbox: Sandbox) -> None:
    assert (await sandbox.read_file("hello.py")) == b"print('hi')\n"
    await sandbox.write_file("pkg/new.py", b"x = 1\n")
    assert (await sandbox.exec("cat pkg/new.py && stat -c %u pkg/new.py")).output.split() == [
        "x",
        "=",
        "1",
        "1000",
    ]
    with pytest.raises(SandboxError):
        await sandbox.read_file("../../etc/passwd")
    with pytest.raises(FileNotFoundError):
        await sandbox.read_file("missing.py")
    with pytest.raises(IsADirectoryError):
        await sandbox.read_file("pkg")


async def test_cleanup_and_reaper(tmp_path: Path, proxy_stub: str) -> None:
    dc = docker.from_env()
    spec = SandboxSpec(image=IMAGE, network=NET, max_lifetime_s=1)
    sb = await Sandbox.start(spec, run_id="reap-me", repo_dir=None)
    cid = sb.id
    assert dc.containers.get(cid).labels[LABEL_RUN] == "reap-me"
    assert int(dc.containers.get(cid).labels[LABEL_EXPIRES]) <= int(time.time()) + 1
    assert reap_expired(dc, now=time.time() + 5) >= 1
    with pytest.raises(docker.errors.NotFound):
        dc.containers.get(cid)
    sb2 = await Sandbox.start(SandboxSpec(image=IMAGE, network=NET), run_id="close-me")
    await sb2.close()
    with pytest.raises(docker.errors.NotFound):
        dc.containers.get(sb2.id)


def test_refuses_non_internal_network() -> None:
    dc = docker.from_env()
    net = dc.networks.create("pp-test-not-internal")
    try:
        with pytest.raises(SandboxError):
            ensure_sandbox_network("pp-test-not-internal", dc)
    finally:
        net.remove()
