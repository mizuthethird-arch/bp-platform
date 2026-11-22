FROM mcr.microsoft.com/playwright:v1.65.1-noble
RUN apt-get update \
  && apt-get install -y --no-install-recommends libnss3-tools \
  && rm -rf /var/lib/apt/lists/* \
  && npm install -g pnpm@10.18.0
WORKDIR /work
