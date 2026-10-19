FROM python:3.13-slim-trixie
RUN pip install --no-cache-dir devpi-server==6.20.3 && useradd --create-home --uid 10001 devpi \
    && mkdir /data && chown devpi /data
USER devpi
VOLUME /data
EXPOSE 3141
# Initialise once, then serve the root/pypi mirror. --restrict-modify root: only root (never a sandbox)
# can create users or indexes. 60 s request timeout: the first lookup downloads PyPI's full project
# list, which takes longer than devpi's 5 s default.
CMD ["sh", "-c", "[ -f /data/.serverversion ] || devpi-init --serverdir /data; exec devpi-server --serverdir /data --host 0.0.0.0 --port 3141 --restrict-modify root --request-timeout 60"]
