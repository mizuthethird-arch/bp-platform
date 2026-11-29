FROM docker:29.10.1-dind

ARG ACT_VERSION=0.2.98
ARG ACT_SHA256=d3344bd0810c04b000d2444030b08c90ab9fbf905bbe2c3e26298be00c620d65

RUN apk add --no-cache bash git \
  && git config --system --add safe.directory '*' \
  && wget -qO /tmp/act.tar.gz "https://github.com/nektos/act/releases/download/v${ACT_VERSION}/act_Linux_x86_64.tar.gz" \
  && echo "${ACT_SHA256}  /tmp/act.tar.gz" | sha256sum -c - \
  && tar -xzf /tmp/act.tar.gz -C /usr/local/bin act \
  && rm /tmp/act.tar.gz

ENV BP_CI_RUNNER=1
COPY run.sh job.Dockerfile /opt/ci-local/
ENTRYPOINT ["bash", "/opt/ci-local/run.sh"]
