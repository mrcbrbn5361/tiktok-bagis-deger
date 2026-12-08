import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { WebSocket, type ClientOptions } from 'ws';

import { buildAdminServer } from '../apps/server/src/app/admin-server.js';
import { buildPublicServer } from '../apps/server/src/app/public-server.js';
import type { ServerConfig } from '../apps/server/src/config.js';
import { RealtimeHub } from '../apps/server/src/realtime/hub.js';
import { wireStateToHub } from '../apps/server/src/realtime/wire.js';
import { AppState } from '../apps/server/src/state/app-state.js';
import { createAppStorage } from '../apps/server/src/storage/repositories.js';
import { acquireInstanceLock } from '../apps/server/src/util/single-instance-lock.js';
import { createEmptyTunnelStatus } from '../apps/server/src/storage/defaults.js';
import type { TunnelController } from '../apps/server/src/tunnel/cloudflare-tunnel.js';

const TOKEN = 'test-overlay-token-123456';

function makeConfig(dataDir: string): ServerConfig {
  return {
    adminHost: '127.0.0.1',
    adminPort: 0,
    publicHost: '127.0.0.1',
    publicPort: 0,
    overlayToken: TOKEN,
    dataDir,
    adminDistDir: join(dataDir, 'admin-dist-missing'),
    overlayDistDir: join(dataDir, 'overlay-dist-missing'),
    allowTestEvents: true,
    cloudflaredPath: 'cloudflared',
  };
}

interface SocketClient {
  socket: WebSocket;
  messages: unknown[];
  next: () => Promise<unknown>;
}

async function openSocket(url: string, options: ClientOptions = {}): Promise<SocketClient> {
  const socket = new WebSocket(url, options);
  const messages: unknown[] = [];
  const waiters: Array<(value: unknown) => void> = [];
  socket.on('message', (raw) => {
    const message: unknown = JSON.parse(raw.toString());
    const waiter = waiters.shift();
    if (waiter) waiter(message);
    else messages.push(message);
  });
  await new Promise<void>((resolve, reject) => {
    socket.once('open', () => resolve());
    socket.once('error', reject);
  });
  return {
    socket,
    messages,
    next: () =>
      new Promise((resolve) => {
        const queued = messages.shift();
        if (queued) return resolve(queued);
        waiters.push(resolve);
      }),
  };
}

function addr(server: { server: { address(): { port: number } | string | null } }): {
  port: number;
} {
  const a = server.server.address();
  if (!a || typeof a === 'string') throw new Error('port yok');
  return a;
}

async function rmSafe(path: string): Promise<void> {
  for (let i = 0; i < 6; i += 1) {
    try {
      await rm(path, { recursive: true, force: true });
      return;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (i === 5 || !['ENOTEMPTY', 'EBUSY', 'EPERM'].includes(code ?? '')) throw error;
      await new Promise((r) => setTimeout(r, 50 * (i + 1)));
    }
  }
}

describe('FAZ 5.3 kalıcılık ve dayanıklılık', () => {
  let dataDir: string;
  const disposables: Array<{ dispose: () => Promise<void> }> = [];

  beforeEach(async () => {
    dataDir = await mkdtemp(join(tmpdir(), 'tgc-faz53-'));
    disposables.length = 0;
  });

  afterEach(async () => {
    await Promise.all(disposables.map((d) => d.dispose().catch(() => undefined)));
    disposables.length = 0;
    await rmSafe(dataDir);
  });

  it('bağlantı metrikleri yeniden başlatma sonrası korunur', async () => {
    const storage = await createAppStorage(dataDir);
    const state1 = await AppState.load(storage);
    disposables.push(state1);
    state1.setConnectionStatus({
      state: 'connecting',
      username: 'alice',
      roomId: null,
      lastError: null,
      lastConnectedAt: null,
      reconnectAttempt: null,
      updatedAt: new Date().toISOString(),
    });
    state1.setConnectionMetrics({
      attempts: 1,
      successes: 0,
      reconnects: 0,
      reconnectAttempts: 0,
      signErrors: 1,
      rateLimitErrors: 1,
      lastError: 'rate',
      lastConnectedAt: null,
      activeSince: null,
      activeDurationMs: 0,
    });
    state1.setConnectionStatus({
      state: 'connected',
      username: 'alice',
      roomId: '1',
      lastError: null,
      lastConnectedAt: new Date().toISOString(),
      reconnectAttempt: null,
      updatedAt: new Date().toISOString(),
    });
    state1.setConnectionMetrics({
      attempts: 1,
      successes: 1,
      reconnects: 0,
      reconnectAttempts: 0,
      signErrors: 1,
      rateLimitErrors: 1,
      lastError: null,
      lastConnectedAt: new Date().toISOString(),
      activeSince: new Date().toISOString(),
      activeDurationMs: 0,
    });
    state1.setConnectionStatus({
      state: 'disconnected',
      username: 'alice',
      roomId: null,
      lastError: null,
      lastConnectedAt: new Date().toISOString(),
      reconnectAttempt: null,
      updatedAt: new Date().toISOString(),
    });
    await state1.flushPersistentMetrics();

    const state2 = await AppState.load(await createAppStorage(dataDir));
    disposables.push(state2);
    const metrics = state2.getPersistentConnectionMetrics();
    expect(metrics.totals.attempts).toBe(1);
    expect(metrics.totals.successes).toBe(1);
    expect(metrics.totals.signErrors).toBe(1);
    expect(metrics.totals.rateLimitErrors).toBe(1);
    expect(metrics.lastUsername).toBe('alice');
    expect(metrics.history.length).toBeGreaterThan(0);
  });

  it('bağlantı geçmişi doğru sıralanır (en yeni önce)', async () => {
    const storage = await createAppStorage(dataDir);
    const state = await AppState.load(storage);
    disposables.push(state);
    state.setConnectionStatus({
      state: 'connecting',
      username: 'a',
      roomId: null,
      lastError: null,
      lastConnectedAt: null,
      reconnectAttempt: null,
      updatedAt: new Date().toISOString(),
    });
    state.setConnectionStatus({
      state: 'connected',
      username: 'a',
      roomId: '1',
      lastError: null,
      lastConnectedAt: new Date().toISOString(),
      reconnectAttempt: null,
      updatedAt: new Date().toISOString(),
    });
    const history = state.getConnectionHistory();
    expect(history[0]?.type).toBe('connected');
    expect(history[history.length - 1]?.type).toBe('attempt');
  });

  it('oturum sıfırlanınca arşivlenir ve yeni oturum devralmaz', async () => {
    const storage = await createAppStorage(dataDir);
    const state = await AppState.load(storage);
    disposables.push(state);
    await state.setGiftPrice({ giftId: '1', giftName: 'Gül', unitKurus: 100 });
    await state.processGift(
      {
        msgId: 'm1',
        giftId: '1',
        giftName: 'Gül',
        userId: 'u1',
        userName: 'Ali',
        repeatCount: 2,
        repeatEnd: true,
        receivedAt: new Date().toISOString(),
      },
      'live',
    );
    const before = state.getSession();
    expect(before.totalKurus).toBe(200);
    await state.resetSession('manual_reset');
    const after = state.getSession();
    expect(after.id).not.toBe(before.id);
    expect(after.totalKurus).toBe(0);
    expect(after.giftCount).toBe(0);
    const archives = await state.listSessionArchives();
    expect(archives).toHaveLength(1);
    expect(archives[0]?.totalKurus).toBe(200);
    expect(archives[0]?.giftCount).toBe(1);
    expect(archives[0]?.topGifters[0]?.displayName).toBe('Ali');
  });

  it('aynı oturum iki kez arşivlenmez', async () => {
    const storage = await createAppStorage(dataDir);
    const state = await AppState.load(storage);
    disposables.push(state);
    await state.setGiftPrice({ giftId: '1', giftName: 'Gül', unitKurus: 100 });
    await state.processGift(
      {
        msgId: 'm1',
        giftId: '1',
        giftName: 'Gül',
        userId: 'u1',
        userName: 'Ali',
        repeatCount: 1,
        repeatEnd: true,
        receivedAt: new Date().toISOString(),
      },
      'live',
    );
    await state.resetSession('manual_reset');
    await state.resetSession('manual_reset');
    const archives = await state.listSessionArchives();
    expect(archives).toHaveLength(1);
  });

  it('beklenmedik kapanma sonrası aktif oturum kurtarılır', async () => {
    const storage1 = await createAppStorage(dataDir);
    const state1 = await AppState.load(storage1);
    disposables.push(state1);
    await state1.setGiftPrice({ giftId: '1', giftName: 'Gül', unitKurus: 100 });
    await state1.processGift(
      {
        msgId: 'm1',
        giftId: '1',
        giftName: 'Gül',
        userId: 'u1',
        userName: 'Ali',
        repeatCount: 1,
        repeatEnd: true,
        receivedAt: new Date().toISOString(),
      },
      'live',
    );
    // çökme simülasyonu: dispose/flush çağrılmadan yeniden yükleme
    const state2 = await AppState.load(await createAppStorage(dataDir));
    disposables.push(state2);
    expect(state2.getSession().totalKurus).toBe(100);
    expect(state2.getSession().giftCount).toBe(1);
    expect(await state2.listSessionArchives()).toHaveLength(0);
  });

  it('TEST olayı oturum arşivine girmez', async () => {
    const storage = await createAppStorage(dataDir);
    const state = await AppState.load(storage);
    disposables.push(state);
    await state.setGiftPrice({ giftId: '1', giftName: 'Gül', unitKurus: 100 });
    await state.processGift(
      {
        msgId: 't1',
        giftId: '1',
        giftName: 'Gül',
        userId: 'u1',
        userName: 'Ali',
        repeatCount: 1,
        repeatEnd: true,
        receivedAt: new Date().toISOString(),
      },
      'test',
    );
    await state.resetSession('manual_reset');
    const archives = await state.listSessionArchives();
    expect(archives).toHaveLength(0);
  });

  it('bozuk JSON dosyası açılışı engellemez', async () => {
    const storage = await createAppStorage(dataDir);
    await writeFile(storage.paths.connectionMetricsFile, '{bozuk', 'utf8');
    await writeFile(storage.paths.tunnelHistoryFile, '{bozuk', 'utf8');
    const state = await AppState.load(await createAppStorage(dataDir));
    disposables.push(state);
    expect(state.getPersistentConnectionMetrics().totals.attempts).toBe(0);
    expect(state.getTunnelHistory()).toEqual([]);
  });

  it('eşzamanlı oturum mutasyonları kayıp oluşturmaz', async () => {
    const storage = await createAppStorage(dataDir);
    const state = await AppState.load(storage);
    disposables.push(state);
    await state.setGiftPrice({ giftId: '1', giftName: 'Gül', unitKurus: 100 });
    await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        state.processGift(
          {
            msgId: `m${i}`,
            giftId: '1',
            giftName: 'Gül',
            userId: `u${i % 3}`,
            userName: `U${i % 3}`,
            repeatCount: 1,
            repeatEnd: true,
            receivedAt: new Date().toISOString(),
          },
          'live',
        ),
      ),
    );
    const session = state.getSession();
    expect(session.giftCount).toBe(10);
    expect(session.totalKurus).toBe(1000);
  });

  it('ikinci uygulama örneği engellenir', async () => {
    const storage = await createAppStorage(dataDir);
    const lock = await acquireInstanceLock(storage.paths.instanceLockFile, dataDir);
    await expect(acquireInstanceLock(storage.paths.instanceLockFile, dataDir)).rejects.toThrow(
      /zaten çalışıyor/,
    );
    await lock.release();
  });

  it('eski kilit güvenli temizlenir ve aktif kilit korunur', async () => {
    const storage = await createAppStorage(dataDir);
    await writeFile(
      storage.paths.instanceLockFile,
      JSON.stringify({
        pid: 999999999,
        startedAt: new Date().toISOString(),
        hostname: 'x',
        dataDir,
      }),
      'utf8',
    );
    const lock = await acquireInstanceLock(storage.paths.instanceLockFile, dataDir);
    await expect(acquireInstanceLock(storage.paths.instanceLockFile, dataDir)).rejects.toThrow(
      /zaten çalışıyor/,
    );
    await lock.release();
    const lock2 = await acquireInstanceLock(storage.paths.instanceLockFile, dataDir);
    await lock2.release();
  });

  it('tünel durumu yeniden başlatmada sıfırlanır (eski URL aktif görünmez)', async () => {
    const storage = await createAppStorage(dataDir);
    const state = await AppState.load(storage);
    disposables.push(state);
    state.setTunnelStatus({
      state: 'running',
      publicUrl: 'https://old.trycloudflare.com',
      overlayUrl: 'https://old.trycloudflare.com/overlay/x',
      lastError: null,
      restarts: 0,
      pid: 123,
      updatedAt: new Date().toISOString(),
    });
    const state2 = await AppState.load(await createAppStorage(dataDir));
    disposables.push(state2);
    expect(state2.getTunnel().state).toBe('stopped');
    expect(state2.getTunnel().publicUrl).toBeNull();
  });

  it('admin API uçları çalışır ve public porttan erişilemez', async () => {
    const config = makeConfig(dataDir);
    const { mkdir } = await import('node:fs/promises');
    await mkdir(config.overlayDistDir, { recursive: true });
    await writeFile(
      join(config.overlayDistDir, 'index.html'),
      '<!doctype html><html><body>OK</body></html>',
      'utf8',
    );
    const storage = await createAppStorage(config.dataDir);
    const state = await AppState.load(storage);
    disposables.push(state);
    const hub = new RealtimeHub();
    const unwire = wireStateToHub(state, hub);
    const tunnel: TunnelController = {
      getStatus: () => createEmptyTunnelStatus(),
      start: () => undefined,
      stop: async () => createEmptyTunnelStatus(),
    };
    const admin = await buildAdminServer({ config, state, hub, tunnel });
    const pub = await buildPublicServer({ config, state, hub });
    await admin.listen({ host: '127.0.0.1', port: 0 });
    await pub.listen({ host: '127.0.0.1', port: 0 });
    const a = addr(admin);
    const p = addr(pub);
    try {
      const health = await fetch(`http://127.0.0.1:${a.port}/api/system/health`);
      expect(health.status).toBe(200);
      const body = (await health.json()) as { components: unknown[] };
      expect(body.components.length).toBeGreaterThan(0);
      expect((await fetch(`http://127.0.0.1:${a.port}/api/sessions`)).status).toBe(200);
      expect((await fetch(`http://127.0.0.1:${a.port}/api/connection/history`)).status).toBe(200);
      expect((await fetch(`http://127.0.0.1:${p.port}/api/system/health`)).status).toBe(404);
      expect((await fetch(`http://127.0.0.1:${p.port}/api/sessions`)).status).toBe(404);
      expect((await fetch(`http://127.0.0.1:${p.port}/api/connection/history`)).status).toBe(404);
      expect((await fetch(`http://127.0.0.1:${p.port}/overlay/${TOKEN}`)).status).toBe(200);
      expect((await fetch(`http://127.0.0.1:${p.port}/overlay/wrong-token`)).status).toBe(404);
      const ws = await openSocket(`ws://127.0.0.1:${p.port}/ws?token=${TOKEN}`);
      try {
        const hello = (await ws.next()) as Record<string, unknown>;
        expect(hello.type).toBe('hello');
        expect(hello.role).toBe('overlay');
        expect(hello.tunnel).toBeUndefined();
        expect(hello.pendingGifts).toBeUndefined();
        expect(hello.giftFeed).toBeUndefined();
        expect(hello.metrics).toBeUndefined();
      } finally {
        ws.socket.close();
      }
    } finally {
      unwire();
      hub.close();
      await Promise.all([admin.close(), pub.close()]);
    }
  });
});
