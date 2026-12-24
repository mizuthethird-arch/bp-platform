import { request } from 'node:http';
import { hostname } from 'node:os';

const socketPath = () => process.env.DOCKER_SOCKET ?? '/var/run/docker.sock';

/** Calls the Docker Engine API on the mounted socket and answers the status and the body. */
function callDocker(method: string, path: string, body?: object): Promise<{ status: number; text: string }> {
  return new Promise((resolve, reject) => {
    const headers = { 'Content-Type': 'application/json' };
    const call = request({ socketPath: socketPath(), path, method, headers }, (response) => {
      let text = '';
      response.on('data', (chunk: Buffer) => (text += chunk.toString()));
      response.on('end', () => resolve({ status: response.statusCode ?? 0, text }));
    });
    call.on('error', reject);
    call.end(body && JSON.stringify(body));
  });
}

async function callContainer(name: string, action: string): Promise<void> {
  const { status } = await callDocker('POST', `/containers/${name}/${action}`);
  if (status !== 204) throw new Error(`${action} ${name} answered ${status}`);
}

/** Restarts one container through the Docker Engine API on the mounted socket and waits until it answers. */
export const restartContainer = (name: string): Promise<void> => callContainer(name, 'restart?t=2');

export const stopContainer = (name: string): Promise<void> => callContainer(name, 'stop?t=2');

export const startContainer = (name: string): Promise<void> => callContainer(name, 'start');

async function changeNetwork(network: string, action: 'connect' | 'disconnect', container: string): Promise<void> {
  const { status } = await callDocker('POST', `/networks/${network}/${action}`, { Container: container });
  if (status !== 200) throw new Error(`${action} ${network} answered ${status}`);
}

/**
 * Takes the container of the browser out of its networks, like a tablet that loses the wifi, and answers how to put it
 * back. The Docker socket is a file, so it still works without network.
 */
export async function cutNetwork(container = hostname()): Promise<() => Promise<void>> {
  const { status, text } = await callDocker('GET', `/containers/${container}/json`);
  if (status !== 200) throw new Error(`inspect ${container} answered ${status}`);
  const networks = Object.keys((JSON.parse(text) as { NetworkSettings: { Networks: object } }).NetworkSettings.Networks);
  for (const network of networks) await changeNetwork(network, 'disconnect', container);
  return async () => {
    for (const network of networks) await changeNetwork(network, 'connect', container);
  };
}
