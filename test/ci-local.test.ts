import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const ORIGIN = 'https://github.com/mizuthethird-arch/bp-demo.git';
/** An address nothing listens on, so a broken fake can never reach the Docker of this machine. */
const DEAD_DAEMON = 'tcp://127.0.0.1:1';

let root: string;
let repo: string;
let bin: string;
let work: string;

const slashes = (path: string) => path.replaceAll('\\', '/');

function git(...args: string[]): string {
  return execFileSync('git', ['-C', repo, '-c', 'user.name=ci', '-c', 'user.email=ci@localhost', ...args], { encoding: 'utf8' });
}

function workflow(name: string, trigger: string): void {
  writeFileSync(join(repo, '.github', 'workflows', name), `name: x\n${trigger}\njobs: {}\n`);
}

function commit(): void {
  git('add', '-A');
  git('commit', '-qm', 'x', '--allow-empty');
}

function fakeTool(name: string, body: string): void {
  const file = join(bin, name);
  writeFileSync(file, `#!/bin/sh\n${body}\n`);
  chmodSync(file, 0o755);
}

function run(script: string, args: string[], env: Record<string, string>) {
  const merged: NodeJS.ProcessEnv = { ...process.env, DOCKER_HOST: DEAD_DAEMON, PLATFORM_DRY_RUN: '1', BP_READ_TOKEN: 'secret-token-value', ...env };
  const path = Object.keys(merged).find((name) => name.toUpperCase() === 'PATH') ?? 'PATH';
  merged[path] = `${bin}${delimiter}${merged[path] ?? ''}`;
  return spawnSync('bash', [script, ...args], { encoding: 'utf8', env: merged });
}

const ciLocal = (args: string[], env: Record<string, string> = {}) => run('scripts/ci-local.sh', args, env);

const runner = (env: Record<string, string> = {}) =>
  run('ci-local/run.sh', [], {
    BP_CI_SRC: slashes(join(root, 'src')),
    BP_CI_WORK: slashes(work),
    BP_CI_SOCKET: slashes(join(root, 'docker.sock')),
    ...env,
  });

/** Runs the runner for real against fake tools, the way it runs inside its container. */
function runnerWithAct(act: string) {
  fakeTool('docker', 'exit 0');
  fakeTool('dind', 'exit 0');
  fakeTool('act', act);
  return runner({ PLATFORM_DRY_RUN: '', BP_CI_RUNNER: '1' });
}

const actLines = (output: string) => output.split('\n').filter((line) => line.startsWith('act '));

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'bp-ci-local-'));
  repo = join(root, 'src', 'repo');
  bin = join(root, 'bin');
  work = join(root, 'work');
  mkdirSync(join(repo, '.github', 'workflows'), { recursive: true });
  mkdirSync(bin);
  mkdirSync(work);
  execFileSync('git', ['init', '-q', repo]);
  git('remote', 'add', 'origin', ORIGIN);
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

describe('scripts/ci-local.sh', () => {
  beforeEach(() => {
    workflow('ci.yml', 'on:\n  pull_request:');
    commit();
  });

  it('asks for a repo directory', () => {
    const result = ciLocal([]);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('usage: make ci-local REPO=<path to a repo>');
  });

  it('refuses a directory without workflows', () => {
    const result = ciLocal([join(repo, 'missing')]);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('has no .github/workflows');
  });

  it('refuses a git worktree, whose history lives outside the folder the runner sees', () => {
    rmSync(join(repo, '.git'), { recursive: true, force: true });
    writeFileSync(join(repo, '.git'), 'gitdir: /somewhere/else\n');
    const result = ciLocal([repo]);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('is not a git clone');
  });

  it('builds the runner image and starts one throwaway runner capped at 8 GB with no swap', () => {
    const result = ciLocal([repo]);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('docker build --quiet -t bp-ci-local ci-local');
    expect(result.stdout).toContain('docker run --rm --init --privileged --name bp-ci-local --memory 8g --memory-swap 8g');
  });

  it('never gives the workflows the Docker or the network of this machine', () => {
    const { stdout } = ciLocal([repo]);
    expect(stdout).not.toContain('docker.sock');
    expect(stdout).not.toContain('--network');
  });

  it('shows the repo and bp-platform to the runner read-only', () => {
    const { stdout } = ciLocal([repo]);
    expect(stdout).toMatch(/-v \S+\/src\/repo:\/src\/repo:ro /);
    expect(stdout).toMatch(/-v \S+:\/src\/bp-platform:ro /);
  });

  it('keeps the pulled images and actions between runs, and the artifacts on this machine', () => {
    const { stdout } = ciLocal([repo]);
    expect(stdout).toContain('-v bp-ci-local-docker:/var/lib/docker');
    expect(stdout).toContain('-v bp-ci-local-cache:/root/.cache');
    expect(stdout).toMatch(/-v \S+\/\.ci-local\/repo:\/artifacts /);
  });

  it('passes the token by name and never prints its value', () => {
    const { stdout, stderr } = ciLocal([repo]);
    expect(stdout).toContain('-e BP_READ_TOKEN');
    expect(stdout + stderr).not.toContain('secret-token-value');
  });

  it('takes the token from gh when BP_READ_TOKEN is empty, without printing it', () => {
    fakeTool('gh', 'echo token-from-gh');
    const result = ciLocal([repo], { BP_READ_TOKEN: '' });
    expect(result.status).toBe(0);
    expect(result.stdout + result.stderr).not.toContain('token-from-gh');
  });

  it('fails when there is no token and gh is not signed in', () => {
    fakeTool('gh', 'exit 1');
    const result = ciLocal([repo], { BP_READ_TOKEN: '' });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('gh auth login or set BP_READ_TOKEN');
    expect(result.stdout).not.toContain('docker run');
  });

  it('warns that uncommitted changes are not tested, and says nothing on a clean clone', () => {
    expect(ciLocal([repo]).stderr).not.toContain('uncommitted');
    writeFileSync(join(repo, 'new-file.ts'), 'export {};\n');
    expect(ciLocal([repo]).stderr).toContain('uncommitted changes are not tested');
  });

  it('fails when Docker is not running', () => {
    fakeTool('docker', 'exit 1');
    const result = ciLocal([repo], { PLATFORM_DRY_RUN: '' });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Docker is not running');
  });

  it('refuses to start while another run is active, so Docker is never overloaded', () => {
    fakeTool('docker', 'case "$1" in info) exit 0 ;; ps) echo 0123abc ;; *) exit 1 ;; esac');
    const result = ciLocal([repo], { PLATFORM_DRY_RUN: '' });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('another ci-local run is active');
  });

  it('is wired to make ci-local', () => {
    expect(readFileSync('Makefile', 'utf8')).toContain('ci-local:\n\tbash scripts/ci-local.sh $(REPO)');
  });
});

describe('ci-local/run.sh', () => {
  it.each([
    ['without the runner mark', { BP_CI_RUNNER: '' }, false],
    ['next to a Docker daemon it did not start', { BP_CI_RUNNER: '1' }, true],
  ])('refuses to run %s, before it touches Docker', (_name, env, hasSocket) => {
    workflow('ci.yml', 'on:\n  pull_request:');
    commit();
    fakeTool('docker', `touch "${slashes(join(root, 'docker-was-called'))}"`);
    if (hasSocket) writeFileSync(join(root, 'docker.sock'), '');
    const result = runner({ PLATFORM_DRY_RUN: '', ...env });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('runs only inside the ci-local runner');
    expect(existsSync(join(root, 'docker-was-called'))).toBe(false);
  });

  it('checks the last commit in a clean clone named after the GitHub repository, like a runner', () => {
    workflow('ci.yml', 'on:\n  pull_request:');
    commit();
    writeFileSync(join(repo, '.env'), 'NPM_TOKEN=local\n');
    expect(runner().status).toBe(0);
    const clone = join(work, 'bp-demo');
    expect(existsSync(join(clone, '.github', 'workflows', 'ci.yml'))).toBe(true);
    expect(existsSync(join(clone, '.env'))).toBe(false);
    expect(execFileSync('git', ['-C', clone, 'remote', 'get-url', 'origin'], { encoding: 'utf8' }).trim()).toBe(ORIGIN);
  });

  it('fails when the repo has no origin remote', () => {
    workflow('ci.yml', 'on:\n  pull_request:');
    commit();
    git('remote', 'remove', 'origin');
    const result = runner();
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('has no origin remote');
  });

  it.each([
    ['ci.yml', 'on:\n  pull_request:\n  push:'],
    ['inline.yml', 'on: pull_request'],
    ['inline-list.yml', 'on: [push, pull_request]'],
    ['block-list.yml', 'on:\n  - push\n  - pull_request'],
    ['long-extension.yaml', 'on:\n  pull_request:\n    types: [opened]'],
  ])('runs %s, which starts on a pull request', (file, trigger) => {
    workflow(file, trigger);
    commit();
    const result = runner();
    expect(result.status).toBe(0);
    expect(actLines(result.stdout).join('\n')).toContain(`-W .github/workflows/${file} `);
  });

  it('skips reusable, scheduled-only and pull_request_target workflows', () => {
    workflow('ci.yml', 'on:\n  pull_request:');
    workflow('service-ci.yml', 'on:\n  workflow_call:');
    workflow('nightly.yml', "on:\n  schedule:\n    - cron: '0 1 * * *'");
    workflow('target.yml', 'on:\n  pull_request_target:');
    workflow('target-list.yml', 'on: [push, pull_request_target]');
    workflow('push.yml', "on:\n  push:\njobs-note:\n  if: github.event_name == 'pull_request'");
    commit();
    expect(actLines(runner().stdout)).toHaveLength(1);
  });

  it('fails before it starts a daemon when no workflow starts on a pull request', () => {
    workflow('service-ci.yml', 'on:\n  workflow_call:');
    commit();
    const result = runner();
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('no workflow starts on a pull request');
    expect(result.stdout).not.toContain('dockerd');
  });

  describe('act', () => {
    let output: string;
    let command: string;

    beforeEach(() => {
      workflow('ci.yml', 'on:\n  pull_request:');
      commit();
      const result = runner();
      output = result.stdout + result.stderr;
      command = actLines(result.stdout)[0] ?? '';
    });

    it('runs both Ubuntu labels in the job image, so no job is skipped', () => {
      expect(command).toContain('-P ubuntu-latest=bp-ci-job -P ubuntu-24.04=bp-ci-job --pull=false');
    });

    it('builds the job image on the ubuntu-24.04 act image', () => {
      expect(output).toMatch(/docker build --quiet -t bp-ci-job --build-arg BASE=catthehacker\/ubuntu:act-24\.04 -f \S+job\.Dockerfile/);
    });

    it('takes the reusable workflow from the local bp-platform', () => {
      expect(command).toMatch(/--local-repository mizuthethird-arch\/bp-platform@dev=\S+\/src\/bp-platform /);
    });

    it('keeps artifacts, uses the host network of the runner and runs one job at a time', () => {
      expect(command).toContain('--artifact-server-path /artifacts');
      expect(command).toContain('--bind --network host --concurrent-jobs 1');
    });

    it('removes the containers of a failed job too, so its services free their ports for the next one', () => {
      expect(command).toContain(' --rm ');
    });

    it('shares the work folder and /tmp with the jobs, so their docker mounts find the files', () => {
      expect(command).toContain(`--container-options -v ${slashes(work)}:${slashes(work)} -v /tmp:/tmp`);
    });

    it('sends a pull request against dev with the e2e label', () => {
      expect(command).toContain(`-e ${slashes(work)}/event.json`);
      const event = JSON.parse(readFileSync(join(work, 'event.json'), 'utf8'));
      expect(event).toEqual({ pull_request: { base: { ref: 'dev' }, labels: [{ name: 'e2e' }] } });
    });

    it('passes both tokens by name and never prints them', () => {
      expect(command).toContain('--secret BP_READ_TOKEN --secret GITHUB_TOKEN');
      expect(output).not.toContain('secret-token-value');
    });

    it('starts its own daemon and empties it before the jobs run, like a new runner', () => {
      const order = [
        'dind dockerd --host=unix://',
        'docker ps -aq | xargs -r docker rm -f -v',
        'docker volume prune --all --force',
        'docker network prune --force',
        'docker builder prune --all --force',
        'label=com.docker.compose.project | xargs -r docker rmi -f',
        'docker build --quiet -t bp-ci-job',
        'act pull_request',
      ].map((line) => output.indexOf(line));
      expect(order.every((index) => index >= 0)).toBe(true);
      expect([...order].sort((a, b) => a - b)).toEqual(order);
    });
  });

  it('lets BP_ACT_IMAGE choose the base of the job image', () => {
    workflow('ci.yml', 'on:\n  pull_request:');
    commit();
    expect(runner({ BP_ACT_IMAGE: 'example/runner:1' }).stdout).toContain('--build-arg BASE=example/runner:1');
  });

  it('runs every workflow even after one failed, and names the failed one', () => {
    workflow('ci.yml', 'on:\n  pull_request:');
    workflow('gitleaks.yml', 'on:\n  pull_request:');
    commit();
    const result = runnerWithAct('case "$*" in *workflows/ci.yml*) echo ci-broke; exit 1 ;; *) echo ran-gitleaks ;; esac');
    expect(result.status).toBe(1);
    expect(result.stdout).toContain('ci-broke');
    expect(result.stdout).toContain('ran-gitleaks');
    expect(result.stdout).toContain('passed: gitleaks.yml');
    expect(result.stdout).toContain('failed: ci.yml');
  });

  it('succeeds when every workflow passes', () => {
    workflow('ci.yml', 'on:\n  pull_request:');
    commit();
    const result = runnerWithAct('echo ok');
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('failed: none');
  });

  it('fails when act skips a job, so a job that never ran cannot pass', () => {
    workflow('ci.yml', 'on:\n  pull_request:');
    commit();
    const result = runnerWithAct("echo 'Skipping unsupported platform -- Try running with -P windows-latest'");
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('a job did not run');
    expect(result.stdout).toContain('failed: ci.yml');
  });

  it('fails with the daemon log when its Docker daemon does not start', () => {
    workflow('ci.yml', 'on:\n  pull_request:');
    commit();
    fakeTool('docker', 'exit 1');
    fakeTool('dind', 'echo daemon-log-line');
    const result = runner({ PLATFORM_DRY_RUN: '', BP_CI_RUNNER: '1', BP_CI_DOCKER_WAIT: '1' });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('daemon-log-line');
    expect(result.stderr).toContain('did not start');
  });
});

describe('ci-local images', () => {
  it('pins the daemon and act, checks the act download and marks the runner', () => {
    const dockerfile = readFileSync('ci-local/Dockerfile', 'utf8');
    expect(dockerfile).toMatch(/^FROM docker:\d+\.\d+\.\d+-dind$/m);
    expect(dockerfile).toMatch(/ACT_VERSION=\d+\.\d+\.\d+/);
    expect(dockerfile).toMatch(/ACT_SHA256=[0-9a-f]{64}/);
    expect(dockerfile).toContain('sha256sum -c');
    expect(dockerfile).toContain('ENV BP_CI_RUNNER=1');
    expect(dockerfile).toContain('COPY run.sh job.Dockerfile /opt/ci-local/');
  });

  it('adds the gh of the GitHub runners to the job image', () => {
    const dockerfile = readFileSync('ci-local/job.Dockerfile', 'utf8');
    expect(dockerfile).toContain('FROM ${BASE}');
    expect(dockerfile).toContain('https://cli.github.com/packages');
    expect(dockerfile).toMatch(/apt-get install -y --no-install-recommends gh\b/);
  });

  it('keeps the local artifacts out of git', () => {
    expect(readFileSync('.gitignore', 'utf8').split('\n')).toContain('.ci-local');
  });
});
