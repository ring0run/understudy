FROM ubuntu:24.04
RUN apt-get update && apt-get install -y --no-install-recommends curl ca-certificates python3 git tmux jq lsof procps && rm -rf /var/lib/apt/lists/*
WORKDIR /repo
COPY runtime/seed.sh runtime/seed.sh
RUN bash runtime/seed.sh
COPY runtime runtime
COPY tests/guest.sh tests/guest.sh
CMD ["bash","tests/guest.sh"]
