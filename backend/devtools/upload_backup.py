"""Copy a database dump to the off-site backup bucket (BACKUP_S3_* settings in .env).

python -m devtools.upload_backup /backups/mergewright-20261109T031700Z.dump
"""

import os
import sys
from pathlib import Path

import boto3


def main(path: str) -> int:
    bucket = os.environ["BACKUP_S3_BUCKET"]
    client = boto3.client(
        "s3",
        endpoint_url=os.environ.get("BACKUP_S3_ENDPOINT") or None,
        aws_access_key_id=os.environ["BACKUP_S3_ACCESS_KEY"],
        aws_secret_access_key=os.environ["BACKUP_S3_SECRET_KEY"],
        region_name=os.environ.get("BACKUP_S3_REGION", "us-east-1"),
    )
    client.upload_file(path, bucket, f"mergewright/{Path(path).name}")
    print(f"uploaded {path} to s3://{bucket}/mergewright/")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1]))
