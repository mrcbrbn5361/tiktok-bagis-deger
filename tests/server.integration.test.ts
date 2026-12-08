import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { WebSocket, type ClientOptions } from 'ws';

import type { CloudflareTunnelStatus } from '@tiktok-gift-counter/shared';

import { buildAdminServer } from '../apps/server/src/app/admin-server.js';
import { buildPublicServer } from '../apps/server/src/app/public-server.js';
import type { ServerConfig } from '../apps/server/src/config.js';
import { RealtimeHub } from '../apps/server/src/realtime/hub.js';
import { wireStateToHub } from '../apps/server/src/realtime/wire.js';
import { AppState } from '../apps/server/src/state/app-state.js';
import { createEmptyTunnelStatus } from '../apps/server/src/storage/defaults.js';
import { createAppStorage } from '../apps/server/src/storage/repositories.js';
import type { TunnelController } from '../apps/server/src/tunnel/cloudflare-tunnel.js';

const TOKEN = 'test-token-1234567890';

type TestServer = Awaited<ReturnType<typeof buildAdminServer>>;

function boundAddress(server: TestServer): { address: string; port: number } {
  const address = server.server.address();
  if (!address || typeof address === 'string') {
    throw new Error('Sunucu adresi alınamadı');
  }
  return { address: address.address, port: address.port };
}

interface SocketClient {
  socket: WebSocket;
  next: () => Promise<Record<string, unknown>>;
}

function openSocket(url: string, options?: ClientOptions): Promise<SocketClient> {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url, options);
    const queued: Record<string, unknown>[] = [];
    const waiters: Array<{
      resolve: (message: Record<string, unknown>) => void;
      reject: (error: Error) => void;
      timer: NodeJS.Timeout;
    }> = [];

    socket.on('message', (data) => {
      let message: Record<string, unknown>;
      try {
        const parsed: unknown = JSON.parse(data.toString());
        if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
          return;
        }
        message = parsed as Record<string, unknown>;
      } catch {
        return;
      }

      const waiter = waiters.shift();
      if (waiter) {
        clearTimeout(waiter.timer);
        waiter.resolve(message);
      } else {
        queued.push(message);
      }
    });

    socket.once('open', () => {
      resolve({
        socket,
        next: () =>
          new Promise((nextResolve, nextReject) => {
            const queuedMessage = queued.shift();
            if (queuedMessage) {
              nextResolve(queuedMessage);
              return;
            }
            const timer = setTimeout(() => {
              const index = waiters.findIndex((waiter) => waiter.timer === timer);
              if (index >= 0) waiters.splice(index, 1);
              nextReject(new Error('WebSocket mesajı zaman aşımı'));
            }, 5000);
            waiters.push({ resolve: nextResolve, reject: nextReject, timer });
          }),
      });
    });
    socket.once('error', reject);
  });
}

describe('sunucu entegrasyonu', () => {
  let root: string;
  let admin: TestServer;
  let publicServer: TestServer;
  let hub: RealtimeHub;
  let state: AppState;
  let tunnel: TunnelController & { started: number; stopped: number };
  let tunnelStatus: CloudflareTunnelStatus;
  let unwire: () => void;
  let basePublic: string;
  let baseAdmin: string;

  beforeEach(async () => {
    await mkdir(join(process.cwd(), 'tests', '.tmp'), { recursive: true });
    root = await mkdtemp(join(process.cwd(), 'tests', '.tmp', 'server-'));

    const overlayDistDir = join(root, 'overlay-dist');
    const adminDistDir = join(root, 'admin-dist');
    await mkdir(join(overlayDistDir, 'assets'), { recursive: true });
    await mkdir(adminDistDir, { recursive: true });
    await writeFile(
      join(overlayDistDir, 'index.html'),
      '<!doctype html><html><body>OVERLAY_FIXTURE</body></html>',
      'utf8',
    );
    await writeFile(join(overlayDistDir, 'assets', 'app.js'), 'console.log("overlay");', 'utf8');
    await writeFile(
      join(adminDistDir, 'index.html'),
      '<!doctype html><html><body>ADMIN_FIXTURE</body></html>',
      'utf8',
    );

    const config: ServerConfig = {
      adminHost: '127.0.0.1',
      adminPort: 0,
      publicHost: '127.0.0.1',
      publicPort: 0,
      overlayToken: TOKEN,
      dataDir: join(root, 'data'),
      adminDistDir,
      overlayDistDir,
      allowTestEvents: true,
    };

    const storage = await createAppStorage(config.dataDir);
    state = await AppState.load(storage);
    hub = new RealtimeHub();
    unwire = wireStateToHub(state, hub);

    tunnelStatus = createEmptyTunnelStatus();
    tunnel = {
      started: 0,
      stopped: 0,
      getStatus: () => ({ ...tunnelStatus }),
      start: () => {
        tunnel.started += 1;
        tunnelStatus = { ...tunnelStatus, state: 'starting' };
      },
      stop: async () => {
        tunnel.stopped += 1;
        tunnelStatus = { ...tunnelStatus, state: 'stopped', publicUrl: null, overlayUrl: null };
        return { ...tunnelStatus };
      },
    };

    admin = await buildAdminServer({ config, state, hub, tunnel });
    publicServer = await buildPublicServer({ config, state, hub });
    await admin.listen({ host: config.adminHost, port: 0 });
    await publicServer.listen({ host: config.publicHost, port: 0 });

    baseAdmin = `http://127.0.0.1:${boundAddress(admin).port}`;
    basePublic = `http://127.0.0.1:${boundAddress(publicServer).port}`;
  });

  afterEach(async () => {
    unwire();
    hub.close();
    await Promise.allSettled([admin.close(), publicServer.close()]);
    await rm(root, { recursive: true, force: true });
  });

  it('iki sunucu da yalnızca loopback adresine bağlanır ve portları ayrıdır', () => {
    const adminAddress = boundAddress(admin);
    const publicAddress = boundAddress(publicServer);

    expect(adminAddress.address).toBe('127.0.0.1');
    expect(publicAddress.address).toBe('127.0.0.1');
    expect(adminAddress.port).not.toBe(publicAddress.port);
  });

  it('overlay token ile açılır, token olmadan reddedilir', async () => {
    const allowed = await fetch(`${basePublic}/overlay/${TOKEN}`);
    expect(allowed.status).toBe(200);
    expect(await allowed.text()).toContain('OVERLAY_FIXTURE');

    const denied = await fetch(`${basePublic}/overlay/yanlis-token-123`);
    expect(denied.status).toBe(404);

    const assets = await fetch(`${basePublic}/overlay-assets/assets/app.js`);
    expect(assets.status).toBe(200);
    expect(await assets.text()).toContain('console.log');
  });

  it('admin uçları public portta, overlay public portta yönetim ucu yoktur', async () => {
    const adminViaPublic = await fetch(`${basePublic}/api/status`);
    expect(adminViaPublic.status).toBe(404);

    const overlayViaAdmin = await fetch(`${baseAdmin}/overlay/${TOKEN}`);
    expect(overlayViaAdmin.status).toBe(404);

    const adminStatus = await fetch(`${baseAdmin}/api/status`);
    expect(adminStatus.status).toBe(200);
    const body = (await adminStatus.json()) as { connection?: { state?: string } };
    expect(body.connection?.state).toBe('disconnected');
  });

  it('public WebSocket token ister ve salt okunurdur', async () => {
    const client = await openSocket(
      `ws://127.0.0.1:${boundAddress(publicServer).port}/ws?token=${TOKEN}`,
    );
    try {
      const hello = await client.next();
      expect(hello).toMatchObject({ type: 'hello', role: 'overlay' });
      expect(JSON.stringify(hello)).not.toContain(TOKEN);

      client.socket.send(JSON.stringify({ type: 'ping' }));
      await expect(client.next()).resolves.toMatchObject({ type: 'pong' });

      client.socket.send(JSON.stringify({ type: 'set-gift-price', giftId: '1', unitKurus: 100 }));
      await expect(client.next()).resolves.toMatchObject({
        type: 'error',
        code: 'READ_ONLY',
      });
    } finally {
      client.socket.close();
    }

    const unauthorized = new WebSocket(`ws://127.0.0.1:${boundAddress(publicServer).port}/ws`);
    const outcome = await new Promise<string>((resolve) => {
      const timer = setTimeout(() => resolve('timeout'), 5000);
      unauthorized.once('message', (data) => {
        clearTimeout(timer);
        try {
          const parsed = JSON.parse(data.toString()) as { code?: string };
          resolve(parsed.code ?? 'message');
        } catch {
          resolve('message');
        }
      });
      unauthorized.once('close', (code) => {
        clearTimeout(timer);
        resolve(`close:${code}`);
      });
      unauthorized.once('error', () => {
        clearTimeout(timer);
        resolve('error');
      });
    });
    expect(['UNAUTHORIZED', 'close:1008', 'error']).toContain(outcome);
  });

  it('admin WebSocket yabancı Origin reddeder, test olayı overlay istemcisine ulaşır', async () => {
    const adminPort = boundAddress(admin).port;
    const publicPort = boundAddress(publicServer).port;

    const forbidden = new WebSocket(`ws://127.0.0.1:${adminPort}/ws`, {
      origin: 'https://evil.example',
    });
    const forbiddenOutcome = await new Promise<string>((resolve) => {
      const timer = setTimeout(() => resolve('timeout'), 5000);
      forbidden.once('close', (code) => {
        clearTimeout(timer);
        resolve(`close:${code}`);
      });
      forbidden.once('error', () => {
        clearTimeout(timer);
        resolve('error');
      });
    });
    expect(['close:1008', 'error']).toContain(forbiddenOutcome);

    const overlayClient = await openSocket(`ws://127.0.0.1:${publicPort}/ws?token=${TOKEN}`);
    try {
      await overlayClient.next();

      const tickResponse = await fetch(`${baseAdmin}/api/test/tick`, {
        method: 'POST',
        headers: { origin: 'http://127.0.0.1:5173' },
      });
      expect(tickResponse.status).toBe(200);

      await expect(overlayClient.next()).resolves.toMatchObject({
        type: 'test-tick',
        count: 1,
      });
    } finally {
      overlayClient.socket.close();
    }
  });

  it('yabancı Origin ile admin API mutasyonu reddedilir', async () => {
    const response = await fetch(`${baseAdmin}/api/test/tick`, {
      method: 'POST',
      headers: { origin: 'https://evil.example' },
    });
    expect(response.status).toBe(403);
  });

  it('test hediyesi olayı motoru ve panel akışını besler', async () => {
    const response = await fetch(`${baseAdmin}/api/test/gift`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'http://127.0.0.1:5173' },
      body: JSON.stringify({ giftId: 'test-gift', giftName: 'Test', userId: 'tester' }),
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ outcome: 'pending' });

    const snapshot = (await (await fetch(`${baseAdmin}/api/status`)).json()) as {
      pendingGifts: unknown[];
      session: { totalKurus: number };
      giftFeed: Array<Record<string, unknown>>;
    };
    // TEST olayı gerçek bekleyen listesine ve toplama işlenmez.
    expect(snapshot.pendingGifts).toHaveLength(0);
    expect(snapshot.session.totalKurus).toBe(0);
    expect(snapshot.giftFeed[0]).toMatchObject({ status: 'pending', source: 'test' });
  });

  it('tünel API başlatır ve durdurur', async () => {
    const headers = { origin: 'http://127.0.0.1:5173' };

    const started = await fetch(`${baseAdmin}/api/tunnel/start`, { method: 'POST', headers });
    expect(started.status).toBe(200);
    expect(await started.json()).toMatchObject({ state: 'starting' });
    expect(tunnel.started).toBe(1);

    const stopped = await fetch(`${baseAdmin}/api/tunnel/stop`, { method: 'POST', headers });
    expect(stopped.status).toBe(200);
    expect(await stopped.json()).toMatchObject({ state: 'stopped' });
    expect(tunnel.stopped).toBe(1);
  });

  it('tünel bilgisi yalnızca admin WebSocket istemcisine gider', async () => {
    const adminClient = await openSocket(`ws://127.0.0.1:${boundAddress(admin).port}/ws`);
    const publicClient = await openSocket(
      `ws://127.0.0.1:${boundAddress(publicServer).port}/ws?token=${TOKEN}`,
    );
    try {
      await adminClient.next();
      await publicClient.next();

      state.setTunnelStatus({
        ...createEmptyTunnelStatus(),
        state: 'running',
        publicUrl: 'https://example.trycloudflare.com',
        overlayUrl: `https://example.trycloudflare.com/overlay/${TOKEN}`,
      });

      await expect(adminClient.next()).resolves.toMatchObject({
        type: 'tunnel',
        tunnel: { state: 'running' },
      });

      // Public istemci tünel mesajını almaz; sıradaki mesaj test-tick olur.
      state.tickTest();
      await expect(publicClient.next()).resolves.toMatchObject({ type: 'test-tick' });
    } finally {
      adminClient.socket.close();
      publicClient.socket.close();
    }
  });

  it('gerçek hediye overlay WebSocket istemcisine gider, TEST olayı gitmez', async () => {
    const client = await openSocket(
      `ws://127.0.0.1:${boundAddress(publicServer).port}/ws?token=${TOKEN}`,
    );
    try {
      await client.next(); // hello

      await state.setGiftPrice({ giftId: '1', giftName: 'Gül', unitKurus: 100 });
      await state.processGift({
        msgId: 'live-1',
        giftId: '1',
        giftName: 'Gül',
        userId: 'u1',
        userName: 'Ali',
        repeatCount: 1,
        repeatEnd: true,
      });

      await expect(client.next()).resolves.toMatchObject({ type: 'session' });
      await expect(client.next()).resolves.toMatchObject({
        type: 'gift',
        gift: { id: 'live-1', totalKurus: 100 },
      });

      await state.processGift(
        {
          msgId: 'test-1',
          giftId: '1',
          giftName: 'Gül',
          userId: 'u1',
          userName: 'Ali',
          repeatCount: 1,
          repeatEnd: true,
        },
        'test',
      );
      state.tickTest();

      // TEST olayı overlay'e hediye olarak gitmez; sıradaki mesaj test-tick olur.
      await expect(client.next()).resolves.toMatchObject({ type: 'test-tick', count: 1 });
    } finally {
      client.socket.close();
    }
  });
});
