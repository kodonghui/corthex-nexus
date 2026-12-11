FROM node:24.22.3-bookworm-slim@sha256:873f586f3794f52281bd039bf02c048a0be08fde619338f9941bad1eb6b34530
WORKDIR /app/server
COPY server/package.json /app/server/package.json
COPY server/src/ /app/server/src/
COPY server/web/ /app/server/web/
COPY db/migrations/ /app/db/migrations/
COPY db/checks/ /app/db/checks/
COPY db/rollback/ /app/db/rollback/
COPY tools/stage_keys.mjs /app/tools/stage_keys.mjs
USER 1000:1000
CMD ["sh", "-c", "umask 077; exec node src/main.js"]
