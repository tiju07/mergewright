# Sandbox base for JS/TS repos. NPM_CONFIG_REGISTRY is injected at container start.
FROM node:24-trixie-slim
RUN apt-get update \
    && apt-get install -y --no-install-recommends git ripgrep ca-certificates python3 \
    && rm -rf /var/lib/apt/lists/*
RUN corepack enable \
    && usermod --login agent --move-home --home /home/agent node \
    && groupmod --new-name agent node \
    && mkdir /workspace && chown agent /workspace
ENV HOME=/home/agent NPM_CONFIG_UPDATE_NOTIFIER=false NPM_CONFIG_FUND=false GIT_TERMINAL_PROMPT=0
USER agent
WORKDIR /workspace
CMD ["sleep", "infinity"]
