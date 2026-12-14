import { request } from 'node:http';

const socketPath = () => process.env.DOCKER_SOCKET ?? '/var/run/docker.sock';

/** Restarts one container through the Docker Engine API on the mounted socket and waits until it answers. */
export function restartContainer(name: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const call = request({ socketPath: socketPath(), path: `/containers/${name}/restart?t=2`, method: 'POST' }, (response) => {
      response.resume();
      response.on('end', () => (response.statusCode === 204 ? resolve() : reject(new Error(`restart ${name} answered ${response.statusCode}`))));
    });
    call.on('error', reject);
    call.end();
  });
}
