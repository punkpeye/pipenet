import type { AddressInfo } from 'net';

import http from 'http';
import net from 'net';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { TunnelCluster } from './TunnelCluster.js';

const listen = (server: http.Server | net.Server): Promise<number> =>
  new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve((server.address() as AddressInfo).port);
    });
  });

describe('TunnelCluster socket timeouts', () => {
  const cleanup: Array<() => void> = [];

  afterEach(() => {
    vi.restoreAllMocks();
    while (cleanup.length > 0) {
      cleanup.pop()!();
    }
  });

  it('guards the connect only, so an established tunnel connection can stay idle', async () => {
    const local = http.createServer((_req, res) => {
      res.end();
    });
    const localPort = await listen(local);
    const remote = net.createServer();
    const remotePort = await listen(remote);
    cleanup.push(() => {
      remote.close();
      local.closeAllConnections();
      local.close();
    });

    const connect = vi.spyOn(net, 'connect');
    const cluster = new TunnelCluster({
      localHost: '127.0.0.1',
      localPort,
      remoteHost: '127.0.0.1',
      remotePort,
    });
    cluster.on('error', () => {});
    const opened = new Promise<void>((resolve) => {
      cluster.once('open', () => resolve());
    });
    cluster.open();

    const remoteSocket = connect.mock.results[0].value as net.Socket;
    cleanup.push(() => remoteSocket.destroy());
    expect(remoteSocket.timeout, 'tunnel connection timeout while connecting').toBe(30000);

    await opened;
    const localSocket = connect.mock.results[1].value as net.Socket;
    cleanup.push(() => localSocket.destroy());
    if (localSocket.connecting) {
      await new Promise((resolve) => localSocket.once('connect', resolve));
    }

    expect.soft(remoteSocket.timeout, 'tunnel connection timeout after connect').toBe(0);
    expect.soft(localSocket.timeout, 'local connection timeout after connect').toBe(0);
  });
});
