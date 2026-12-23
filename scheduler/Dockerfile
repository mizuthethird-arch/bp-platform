FROM node:22-alpine

ENV SUPERCRONIC_URL=https://github.com/aptible/supercronic/releases/download/v0.2.50/supercronic-linux-amd64 \
    SUPERCRONIC_SHA1SUM=0795da10bf6303e9680a2c2bd8dd6b9aa33ebda2

RUN apk add --no-cache tzdata \
 && wget -q -O /usr/local/bin/supercronic "$SUPERCRONIC_URL" \
 && echo "${SUPERCRONIC_SHA1SUM}  /usr/local/bin/supercronic" | sha1sum -c - \
 && chmod +x /usr/local/bin/supercronic

WORKDIR /app
COPY scheduler/crontab /app/crontab
COPY scripts/call-job.ts scripts/close-business-day.ts scripts/run-close-business-day.ts scripts/cleanup-unconfirmed-photos.ts scripts/run-cleanup-unconfirmed-photos.ts scripts/verify-chain.ts scripts/run-verify-chain.ts scripts/run-job.ts /app/scripts/

USER node
CMD ["supercronic", "/app/crontab"]
