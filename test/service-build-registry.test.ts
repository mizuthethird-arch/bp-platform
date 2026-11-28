import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

type Build = {
  context?: string;
  args?: Record<string, string>;
  network?: string;
};
const { services } = parse(readFileSync("compose.yaml", "utf8")) as {
  services: Record<string, { build?: Build }>;
};

const serviceBuilds = Object.entries(services).filter(([, service]) =>
  service.build?.context?.startsWith("../bp-"),
);

describe("service builds that install @barpraza packages", () => {
  it("finds the service builds", () => {
    expect(serviceBuilds.length).toBeGreaterThan(0);
  });

  it.each(serviceBuilds)(
    "%s takes the registry and the build network from the environment, defaulting to the host Verdaccio",
    (_name, service) => {
      expect(service.build?.args?.NPM_REGISTRY).toBe(
        "${NPM_REGISTRY:-http://host.docker.internal:4873}",
      );
      expect(service.build?.network).toBe("${BUILD_NETWORK:-default}");
    },
  );
});
