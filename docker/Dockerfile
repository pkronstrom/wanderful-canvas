FROM oven/bun:1.3.8-debian

# git and ps are needed, and ffmpeg for speech to text. setpriv, which start.sh uses, is in the image. The rest is for the agent's commands.
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl ffmpeg git iptables procps python3 ripgrep \
 && rm -rf /var/lib/apt/lists/*

# Belongs to root, so a command cannot change the app.
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production
COPY . .
RUN bun scripts/build.ts && mkdir /data && chown bun:bun /data

ENV WANDERFUL_HOME=/data/app WANDERFUL_CANVASES=/data/canvases WANDERFUL_LISTEN=0.0.0.0
VOLUME /data
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD curl -fsS -o /dev/null http://127.0.0.1:4747/
CMD ["sh", "/app/docker/start.sh"]
