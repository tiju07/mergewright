import time
from collections.abc import Iterator
from pathlib import Path

import httpx2
import pytest
from testcontainers.core.container import DockerContainer
from testcontainers.core.wait_strategies import LogMessageWaitStrategy

from agent.storage import LocalStore, S3Store


async def test_local_store_roundtrip_and_escape(tmp_path: Path) -> None:
    store = LocalStore(tmp_path)
    uri = await store.put("runs/1/patch.diff", b"diff")
    assert await store.get(uri) == b"diff"
    assert store.presign(uri) == uri
    with pytest.raises(ValueError, match="escapes"):
        await store.put("../outside", b"x")


@pytest.fixture(scope="module")
def rustfs() -> Iterator[str]:
    c = (
        DockerContainer("rustfs/rustfs:1.0.3")
        .with_exposed_ports(9000)
        .with_env("RUSTFS_ACCESS_KEY", "testkey")
        .with_env("RUSTFS_SECRET_KEY", "testsecret123")
    )
    c.waiting_for(LogMessageWaitStrategy("Starting:"))
    with c:
        url = f"http://{c.get_container_host_ip()}:{c.get_exposed_port(9000)}"
        deadline = time.monotonic() + 30
        while time.monotonic() < deadline:
            try:
                if httpx2.get(f"{url}/health").status_code == 200:
                    break
            except httpx2.TransportError:
                pass
            time.sleep(0.5)
        yield url


@pytest.mark.docker
async def test_s3_store_against_rustfs(rustfs: str) -> None:
    store = S3Store(
        endpoint=rustfs, bucket="pp-test", access_key="testkey", secret_key="testsecret123"
    )
    uri = await store.put("runs/x/trajectory.jsonl", b'{"a":1}\n', "application/x-ndjson")
    assert uri == "s3://pp-test/runs/x/trajectory.jsonl"
    assert await store.get(uri) == b'{"a":1}\n'
    url = store.presign(uri, 60)
    async with httpx2.AsyncClient() as client:
        assert (await client.get(url)).content == b'{"a":1}\n'
    with pytest.raises(ValueError, match="not an object"):
        await store.get("s3://other/x")
