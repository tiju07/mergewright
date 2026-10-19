# Sandbox base for Python repos. No secrets baked in; package installs go via the proxy
# (PIP_INDEX_URL is injected at container start by the sandbox manager).
FROM python:3.13-slim-trixie
RUN apt-get update \
    && apt-get install -y --no-install-recommends git ripgrep ca-certificates \
    && rm -rf /var/lib/apt/lists/*
RUN pip install --no-cache-dir pytest==9.1.1 \
    && useradd --create-home --uid 1000 agent \
    && mkdir /workspace && chown agent /workspace
ENV PIP_DISABLE_PIP_VERSION_CHECK=1 PIP_NO_CACHE_DIR=1 PYTHONDONTWRITEBYTECODE=1 \
    HOME=/home/agent GIT_TERMINAL_PROMPT=0
USER agent
WORKDIR /workspace
CMD ["sleep", "infinity"]
