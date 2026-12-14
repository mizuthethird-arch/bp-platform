import { request } from 'node:http';

const socketPath = () => process.env.DOCKER_SOCKET ?? '/var/run/docker.sock';

/** Calls one container action of the Docker Engine API on the mounted socket and waits for its answer. */
function callContainer(name: string, action: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const call = request({ socketPath: socketPath(), path: `/containers/${name}/${action}`, method: 'POST' }, (response) => {
      response.resume();
      response.on('end', () => (response.statusCode === 204 ? resolve() : reject(new Error(`${action} ${name} answered ${response.statusCode}`))));
    });
    call.on('error', reject);
    call.end();
  });
}

/** Restarts one container through the Docker Engine API on the mounted socket and waits until it answers. */
export const restartContainer = (name: string): Promise<void> => callContainer(name, 'restart?t=2');

export const stopContainer = (name: string): Promise<void> => callContainer(name, 'stop?t=2');

export const startContainer = (name: string): Promise<void> => callContainer(name, 'start');
