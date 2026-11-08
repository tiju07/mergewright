"""Artifact storage for trajectories, patches and full tool outputs (S3-compatible or local)."""

import asyncio
from pathlib import Path
from typing import Protocol

import boto3
from botocore.client import Config
from botocore.exceptions import ClientError


class ArtifactStore(Protocol):
    async def put(
        self, key: str, data: bytes, content_type: str = "application/octet-stream"
    ) -> str: ...

    async def get(self, uri: str) -> bytes: ...

    def presign(self, uri: str, expires_s: int = 900) -> str: ...


class LocalStore:
    def __init__(self, root: Path) -> None:
        self.root = root.resolve()

    async def put(
        self, key: str, data: bytes, content_type: str = "application/octet-stream"
    ) -> str:
        path = (self.root / key).resolve()
        if self.root not in path.parents:
            raise ValueError(f"key escapes the store: {key}")
        path.parent.mkdir(parents=True, exist_ok=True)
        await asyncio.to_thread(path.write_bytes, data)
        return path.as_uri()

    async def get(self, uri: str) -> bytes:
        return await asyncio.to_thread(Path(uri.removeprefix("file://")).read_bytes)

    def presign(self, uri: str, expires_s: int = 900) -> str:
        return uri


class S3Store:
    def __init__(
        self,
        *,
        endpoint: str,
        bucket: str,
        access_key: str,
        secret_key: str,
        public_endpoint: str | None = None,
    ) -> None:
        self.bucket = bucket
        kwargs = {
            "aws_access_key_id": access_key,
            "aws_secret_access_key": secret_key,
            "region_name": "us-east-1",
            "config": Config(signature_version="s3v4", s3={"addressing_style": "path"}),
        }
        self._s3 = boto3.client("s3", endpoint_url=endpoint, **kwargs)  # type: ignore[call-overload]
        # Signed URLs must use a host the browser can reach, which differs from the in-network one.
        self._signer = boto3.client("s3", endpoint_url=public_endpoint or endpoint, **kwargs)  # type: ignore[call-overload]
        self._bucket_ready = False

    def _ensure_bucket(self) -> None:
        if self._bucket_ready:
            return
        try:
            self._s3.head_bucket(Bucket=self.bucket)
        except ClientError:
            self._s3.create_bucket(Bucket=self.bucket)
        self._bucket_ready = True

    def _key(self, uri: str) -> str:
        prefix = f"s3://{self.bucket}/"
        if not uri.startswith(prefix):
            raise ValueError(f"not an object in {self.bucket}: {uri}")
        return uri.removeprefix(prefix)

    async def put(
        self, key: str, data: bytes, content_type: str = "application/octet-stream"
    ) -> str:
        def _put() -> None:
            self._ensure_bucket()
            self._s3.put_object(Bucket=self.bucket, Key=key, Body=data, ContentType=content_type)

        await asyncio.to_thread(_put)
        return f"s3://{self.bucket}/{key}"

    async def get(self, uri: str) -> bytes:
        def _get() -> bytes:
            body = self._s3.get_object(Bucket=self.bucket, Key=self._key(uri))["Body"]
            return bytes(body.read())

        return await asyncio.to_thread(_get)

    def presign(self, uri: str, expires_s: int = 900) -> str:
        return str(
            self._signer.generate_presigned_url(
                "get_object",
                Params={"Bucket": self.bucket, "Key": self._key(uri)},
                ExpiresIn=expires_s,
            )
        )
