"""Per-run sandbox containers (Docker SDK).

Isolation model: non-root user, all capabilities dropped, no-new-privileges, read-only root FS,
size-capped tmpfs for the workspace/home/tmp (that cap is the disk quota), cgroup CPU/memory/pids
limits, and a single network attachment: the internal sandbox network whose only members are the
package proxies. No host mounts, no Docker socket, and the environment carries no secrets.
"""

import asyncio
import io
import shlex
import socket
import tarfile
import time
from collections.abc import Iterable
from dataclasses import dataclass, field
from pathlib import Path, PurePosixPath
from typing import Any, cast

import docker
import structlog
from docker.errors import APIError, NotFound
from docker.models.containers import Container

log = structlog.get_logger()

LABEL_RUN = "mergewright.run_id"
LABEL_EXPIRES = "mergewright.expires_at"
MAX_EXEC_OUTPUT = 2_000_000  # bytes kept from one exec; the rest is cut inside the container
EXCLUDE_FROM_UPLOAD = {".venv", "node_modules", "__pycache__", ".mypy_cache", ".pytest_cache"}


class SandboxError(RuntimeError):
    pass


@dataclass(frozen=True, slots=True)
class SandboxSpec:
    image: str
    network: str
    workdir: str = "/workspace"
    cpus: float = 2.0
    memory: str = "4g"
    pids: int = 512
    workspace_size: str = "4g"
    runtime: str = "runc"
    # SWE-bench instance images need a writable root (conda env, /testbed) and run as root.
    read_only_root: bool = True
    user: str | None = "1000:1000"
    env: dict[str, str] = field(default_factory=dict)
    max_lifetime_s: int = 3600


@dataclass(frozen=True, slots=True)
class ExecResult:
    exit_code: int
    output: str
    duration_ms: int
    timed_out: bool


def proxy_env(pypi_index_url: str, npm_registry_url: str) -> dict[str, str]:
    """The only environment a sandbox gets beyond the image defaults."""
    host = pypi_index_url.split("//", 1)[-1].split("/", 1)[0].split(":", 1)[0]
    return {
        "PIP_INDEX_URL": pypi_index_url,
        "PIP_TRUSTED_HOST": host,
        "NPM_CONFIG_REGISTRY": npm_registry_url,
        "CI": "1",
    }


class Sandbox:
    def __init__(self, container: Container, spec: SandboxSpec) -> None:
        self._c = container
        self.spec = spec
        self.workdir = spec.workdir

    @property
    def id(self) -> str:
        return str(self._c.id)

    @classmethod
    async def start(
        cls,
        spec: SandboxSpec,
        *,
        run_id: str,
        repo_dir: Path | None = None,
        client: docker.DockerClient | None = None,
    ) -> Sandbox:
        return await asyncio.to_thread(cls._start_sync, spec, run_id, repo_dir, client)

    @classmethod
    def _start_sync(
        cls,
        spec: SandboxSpec,
        run_id: str,
        repo_dir: Path | None,
        client: docker.DockerClient | None,
    ) -> Sandbox:
        dc = client or docker.from_env()
        tmpfs = {"/tmp": "rw,exec,nosuid,size=1g,mode=1777"}  # noqa: S108 - container path
        if spec.read_only_root:
            tmpfs |= {
                spec.workdir: f"rw,exec,nosuid,size={spec.workspace_size},uid=1000,gid=1000",
                "/home/agent": "rw,exec,nosuid,size=1g,uid=1000,gid=1000",
            }
        container = dc.containers.run(
            spec.image,
            command=["sleep", str(spec.max_lifetime_s)],
            detach=True,
            init=True,
            user=spec.user or "",
            working_dir=spec.workdir,
            environment=spec.env,
            network=spec.network,
            read_only=spec.read_only_root,
            tmpfs=tmpfs,
            cap_drop=["ALL"],
            security_opt=["no-new-privileges"],
            privileged=False,
            nano_cpus=int(spec.cpus * 1e9),
            mem_limit=spec.memory,
            memswap_limit=spec.memory,  # no swap: memory limit is a hard limit
            pids_limit=spec.pids,
            ulimits=[docker.types.Ulimit(name="nofile", soft=4096, hard=4096)],
            runtime=spec.runtime,
            labels={
                LABEL_RUN: run_id,
                LABEL_EXPIRES: str(int(time.time()) + spec.max_lifetime_s),
            },
            hostname="sandbox",
        )
        sb = cls(container, spec)
        if repo_dir is not None:
            try:
                sb._upload_dir_sync(repo_dir)
            except Exception:
                sb._close_sync()
                raise
        log.info("sandbox.started", run_id=run_id, container=container.short_id, image=spec.image)
        return sb

    def _upload_dir_sync(self, repo_dir: Path) -> None:
        buf = io.BytesIO()
        uid = 0 if self.spec.user is None else int(self.spec.user.split(":")[0])

        def _filter(info: tarfile.TarInfo) -> tarfile.TarInfo | None:
            if set(PurePosixPath(info.name).parts) & EXCLUDE_FROM_UPLOAD:
                return None
            info.uid = info.gid = uid
            info.uname = info.gname = ""
            return info

        with tarfile.open(fileobj=buf, mode="w") as tar:
            for child in sorted(repo_dir.iterdir()):
                tar.add(child, arcname=child.name, filter=_filter)
        self._untar_sync(buf.getvalue(), self.workdir)

    def _api(self) -> docker.APIClient:
        if self._c.client is None:
            raise SandboxError("container has no client")
        return self._c.client.api

    def _untar_sync(self, data: bytes, dest: str) -> None:
        """Extract a tar stream inside the container via exec stdin. Docker's put_archive refuses
        containers with a read-only rootfs, even when the target is a writable tmpfs."""
        api = self._api()
        q = shlex.quote(dest)
        try:
            exec_id = api.exec_create(
                self._c.id,
                ["bash", "-c", f"mkdir -p {q} && tar -x -f - -C {q} --no-same-owner"],
                stdin=True,
                user=self.spec.user or "",
                workdir="/",
            )["Id"]
            sock = api.exec_start(exec_id, socket=True)
        except (APIError, NotFound) as exc:
            raise SandboxError(f"upload failed: {exc}") from exc
        raw = cast(socket.socket, getattr(sock, "_sock", sock))
        try:
            raw.sendall(data)
            raw.shutdown(socket.SHUT_WR)
            out = bytearray()
            while chunk := raw.recv(65536):
                out += chunk
        finally:
            raw.close()
        deadline = time.monotonic() + 30
        info = api.exec_inspect(exec_id)
        while info.get("Running") and time.monotonic() < deadline:
            time.sleep(0.05)
            info = api.exec_inspect(exec_id)
        if info.get("ExitCode") != 0:
            detail = bytes(out).decode("utf-8", errors="replace").strip()[-500:]
            raise SandboxError(f"extracting into {dest} failed: {detail}")

    async def exec(
        self, cmd: str, *, timeout_s: int = 120, workdir: str | None = None
    ) -> ExecResult:
        return await asyncio.to_thread(self._exec_sync, cmd, timeout_s, workdir)

    def _exec_sync(self, cmd: str, timeout_s: int, workdir: str | None) -> ExecResult:
        # `timeout` inside the container enforces the limit even if the orchestrator dies; output
        # is capped inside the container so a runaway process can't exhaust worker memory.
        wrapped = (
            f"timeout -k 5 {int(timeout_s)} bash -c {shlex.quote(cmd)} 2>&1 "
            f"| head -c {MAX_EXEC_OUTPUT}; exit ${{PIPESTATUS[0]}}"
        )
        api = self._api()
        started = time.monotonic()
        try:
            exec_id = api.exec_create(
                self._c.id,
                ["bash", "-c", wrapped],
                workdir=workdir or self.workdir,
                user=self.spec.user or "",
            )["Id"]
            raw: bytes = api.exec_start(exec_id)
            code = api.exec_inspect(exec_id).get("ExitCode")
        except (APIError, NotFound) as exc:
            raise SandboxError(f"exec failed: {exc}") from exc
        duration_ms = int((time.monotonic() - started) * 1000)
        exit_code = -1 if code is None else int(code)
        return ExecResult(
            exit_code=exit_code,
            output=raw.decode("utf-8", errors="replace"),
            duration_ms=duration_ms,
            timed_out=exit_code in (124, 137) and duration_ms >= timeout_s * 1000,
        )

    def _abs(self, path: str) -> PurePosixPath:
        p = PurePosixPath(path)
        full = p if p.is_absolute() else PurePosixPath(self.workdir) / p
        # Normalise without touching the filesystem; reject escapes from the workspace.
        parts: list[str] = []
        for part in full.parts[1:]:
            if part == "..":
                if parts:
                    parts.pop()
            elif part != ".":
                parts.append(part)
        norm = PurePosixPath("/", *parts)
        root = PurePosixPath(self.workdir)
        if norm != root and root not in norm.parents:
            raise SandboxError(f"path escapes the workspace: {path}")
        return norm

    def relpath(self, path: str) -> str:
        abs_path = self._abs(path)
        return (
            str(abs_path.relative_to(self.workdir))
            if abs_path != PurePosixPath(self.workdir)
            else "."
        )

    async def read_file(self, path: str, max_bytes: int = 5_000_000) -> bytes:
        return await asyncio.to_thread(self._read_sync, self._abs(path), max_bytes)

    def _exec_bytes(self, argv: list[str], timeout_s: int = 120) -> tuple[int, bytes, bytes]:
        """Run argv and return raw stdout/stderr (no shell wrapper, no output cap)."""
        api = self._api()
        try:
            exec_id = api.exec_create(
                self._c.id,
                ["timeout", "-k", "5", str(timeout_s), *argv],
                workdir=self.workdir,
                user=self.spec.user or "",
            )["Id"]
            out, err = api.exec_start(exec_id, demux=True)
            code = api.exec_inspect(exec_id).get("ExitCode")
        except (APIError, NotFound) as exc:
            raise SandboxError(f"exec failed: {exc}") from exc
        return (-1 if code is None else int(code)), out or b"", err or b""

    def _read_sync(self, path: PurePosixPath, max_bytes: int) -> bytes:
        # Docker's archive API can't see tmpfs mounts, so files are read with cat.
        q = shlex.quote(str(path))
        script = (
            f"[ -d {q} ] && exit 21; [ -e {q} ] || exit 44; "
            f"[ $(stat -c %s {q}) -gt {int(max_bytes)} ] && exit 27; exec cat {q}"
        )
        code, out, err = self._exec_bytes(["bash", "-c", script], 60)
        if code == 21:
            raise IsADirectoryError(str(path))
        if code == 44:
            raise FileNotFoundError(str(path))
        if code == 27:
            raise SandboxError(f"{path} is larger than {max_bytes} bytes")
        if code != 0:
            raise SandboxError(f"cannot read {path}: {err.decode(errors='replace').strip()}")
        return out

    async def write_file(self, path: str, content: bytes) -> None:
        await asyncio.to_thread(self._write_sync, self._abs(path), content)

    def _write_sync(self, path: PurePosixPath, content: bytes) -> None:
        self._untar_sync(self._single_file_tar(path.name, content), str(path.parent))

    def _single_file_tar(self, name: str, content: bytes) -> bytes:
        buf = io.BytesIO()
        with tarfile.open(fileobj=buf, mode="w") as tar:
            info = tarfile.TarInfo(name)
            info.size = len(content)
            info.mode = 0o644
            info.mtime = int(time.time())
            tar.addfile(info, io.BytesIO(content))
        return buf.getvalue()

    async def archive_files(
        self, paths: Iterable[str], max_file_bytes: int = 300_000
    ) -> dict[str, bytes]:
        """Fetch many small files in one round trip (used to build the repo map)."""
        listing = "\n".join(paths).encode()
        tar = self._single_file_tar(".pp_list", listing)
        await asyncio.to_thread(self._untar_sync, tar, "/tmp")  # noqa: S108 - container path
        code, raw, _ = await asyncio.to_thread(
            self._exec_bytes,
            ["tar", "-cf", "-", "--no-recursion", "--ignore-failed-read", "-T", "/tmp/.pp_list"],  # noqa: S108 - container path
            120,
        )
        if code not in (0, 1, 2) or not raw:
            return {}
        out: dict[str, bytes] = {}
        with tarfile.open(fileobj=io.BytesIO(raw)) as archive:
            for m in archive.getmembers():
                if m.isfile() and m.size <= max_file_bytes:
                    fh = archive.extractfile(m)
                    if fh is not None:
                        out[m.name] = fh.read()
        return out

    async def close(self) -> None:
        await asyncio.to_thread(self._close_sync)

    def _close_sync(self) -> None:
        try:
            self._c.remove(force=True, v=True)
            log.info("sandbox.removed", container=self._c.short_id)
        except NotFound:
            pass
        except APIError as exc:
            log.exception("sandbox.remove_failed", container=self._c.short_id, error=str(exc))


def reap_expired(client: docker.DockerClient | None = None, now: float | None = None) -> int:
    """Remove sandboxes past their lifetime (e.g. left behind by a crashed worker)."""
    dc = client or docker.from_env()
    cutoff = now if now is not None else time.time()
    removed = 0
    for c in dc.containers.list(all=True, filters={"label": LABEL_RUN}):
        labels: dict[str, Any] = c.labels or {}
        if int(labels.get(LABEL_EXPIRES, "0")) <= cutoff:
            try:
                c.remove(force=True, v=True)
                removed += 1
            except NotFound, APIError:
                continue
    return removed


def ensure_sandbox_network(name: str, client: docker.DockerClient | None = None) -> None:
    """Create the internal sandbox network when running outside compose (CLI, tests)."""
    dc = client or docker.from_env()
    try:
        net = dc.networks.get(name)
    except NotFound:
        dc.networks.create(name, driver="bridge", internal=True)
        return
    if not net.attrs.get("Internal"):
        raise SandboxError(f"network {name} exists but is not internal; refusing to use it")
