import { readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { loadEnvFile } from 'node:process';
import { fileURLToPath } from 'node:url';

import { buildAdminServer } from './app/admin-server.js';
import { buildPublicServer } from './app/public-server.js';
import { loadConfig } from './config.js';
import { RealtimeHub } from './realtime/hub.js';
import { wireStateToHub } from './realtime/wire.js';
import { AppState } from './state/app-state.js';
import { createAppStorage } from './storage/repositories.js';
import { TikTokConnectionManager } from './tiktok/connection-manager.js';
import { TikLiveProvider } from './tiktok/tiklive-connector.js';
import { TokioConnectorProvider } from './tiktok/tokio-connector.js';
import { CloudflareTunnel } from './tunnel/cloudflare-tunnel.js';
import { acquireInstanceLock, InstanceLockError } from './util/single-instance-lock.js';

async function main(): Promise<void> {
  try {
    // Proje kökündeki .env; sunucu apps/server içinden başlatılsa da bulunur.
    loadEnvFile(fileURLToPath(new URL('../../../.env', import.meta.url)));
  } catch {
    // .env yoksa ortam değişkenleriyle devam et.
  }
  const config = loadConfig();
  const storage = await createAppStorage(config.dataDir);

  let lock: Awaited<ReturnType<typeof acquireInstanceLock>>;
  try {
    lock = await acquireInstanceLock(storage.paths.instanceLockFile, config.dataDir);
  } catch (error) {
    if (error instanceof InstanceLockError) {
      console.error(error.message);
      process.exitCode = 1;
      return;
    }
    throw error;
  }

  const state = await AppState.load(storage);
  const hub = new RealtimeHub();
  const unwire = wireStateToHub(state, hub);

  // Yetim cloudflared süreci tespiti (güvenli): yalnızca kendi yazdığımız PID dosyasına bakar.
  const tunnelRuntimeFile = join(config.dataDir, 'tunnel-runtime.json');
  try {
    const raw = await readFile(tunnelRuntimeFile, 'utf8');
    const parsed = JSON.parse(raw) as { pid?: unknown; startedAt?: unknown };
    const pid = typeof parsed.pid === 'number' ? parsed.pid : null;
    if (pid && pid > 0) {
      let alive = false;
      try {
        process.kill(pid, 0);
        alive = true;
      } catch {
        alive = false;
      }
      if (alive) {
        console.warn(
          `Uyarı: Önceki cloudflared süreci hâlâ çalışıyor olabilir (PID ${pid}). Manuel kontrol edin.`,
        );
      }
    }
  } catch {
    // Dosya yok veya okunamadı; sorun değil.
  }
  await rm(tunnelRuntimeFile, { force: true }).catch(() => undefined);

  state.on('gift-rejected', (reason) => {
    console.warn('Hediye olayı reddedildi:', reason);
  });
  state.on('gift', (gift) => {
    console.log(
      `Hediye: ${gift.userName} → ${gift.giftName} (${gift.repeatCount}x, ${gift.totalKurus} kuruş)`,
    );
  });

  // Bağlantı yalnızca admin panelinden açık bir istek gelince kurulur.
  const tiktok = new TikTokConnectionManager({
    createProvider: ({ onGift, onStatus, onMetric }) =>
      config.tiktokProvider === 'tiklive'
        ? new TikLiveProvider({ onGift, onStatus, onMetric, ttwid: config.tiktokTtwid })
        : new TokioConnectorProvider({
            apiKey: config.eulerApiKey,
            reconnectResume: config.tiktokReconnectResume,
            onGift,
            onStatus,
            onMetric,
          }),
    onStatus: (status) => state.setConnectionStatus(status),
    onMetrics: (metrics) => state.setConnectionMetrics(metrics),
    onStreamEnd: () => {
      state
        .resetSession('stream_ended')
        .then(() => {
          console.log('Yayın sona erdi; oturum arşivlendi ve toplamlar sıfırlandı.');
        })
        .catch((error: unknown) => {
          console.error('Yayın sonunda oturum sıfırlanamadı:', error);
        });
    },
    onGift: (gift) => {
      state.processGift(gift, 'live').catch((error: unknown) => {
        console.error('Hediye işlenemedi:', error);
      });
    },
  });

  // Quick Tunnel yalnızca public overlay sunucusunu tüneller; admin portu asla.
  const tunnel = new CloudflareTunnel({
    cloudflaredPath: config.cloudflaredPath,
    targetUrl: `http://${config.publicHost}:${config.publicPort}`,
    overlayToken: config.overlayToken,
    forbiddenPort: config.adminPort,
    onStatus: (status) => {
      state.setTunnelStatus(status);
      if (
        status.pid &&
        (status.state === 'starting' || status.state === 'running' || status.state === 'restarting')
      ) {
        void writeFile(
          tunnelRuntimeFile,
          JSON.stringify(
            { pid: status.pid, state: status.state, updatedAt: status.updatedAt },
            null,
            2,
          ),
          'utf8',
        ).catch(() => undefined);
      }
      if (status.state === 'stopped' || status.state === 'error') {
        void rm(tunnelRuntimeFile, { force: true }).catch(() => undefined);
      }
    },
  });

  const admin = await buildAdminServer({ config, state, hub, tiktok, tunnel, logger: true });
  const publicServer = await buildPublicServer({ config, state, hub, logger: true });

  let closing = false;
  const shutdown = async (exitCode = 0): Promise<void> => {
    if (closing) return;
    closing = true;
    try {
      unwire();
      hub.close();
      await Promise.allSettled([
        admin.close(),
        publicServer.close(),
        tiktok.stop(),
        tunnel.stop(),
        state.archiveOnShutdown(),
      ]);
    } finally {
      await lock.release().catch(() => undefined);
    }
    process.exitCode = exitCode;
  };

  try {
    await admin.listen({ host: config.adminHost, port: config.adminPort });
    await publicServer.listen({ host: config.publicHost, port: config.publicPort });
  } catch (error) {
    console.error('Sunucular başlatılamadı:', error);
    await shutdown(1);
    return;
  }

  console.log(`Admin paneli:        http://${config.adminHost}:${config.adminPort}`);
  console.log(
    `Public overlay tabanı: http://${config.publicHost}:${config.publicPort}/overlay/<token>`,
  );
  console.log('Overlay token ve bağlantı adresleri admin panelinde gösterilir.');
  console.log('TikTok LIVE bağlantısı ve Cloudflare tüneli admin panelinden başlatılır.');

  const handleSignal = (signal: string): void => {
    console.log(`\n${signal} alındı, kapatılıyor...`);
    void shutdown(0);
  };

  process.once('SIGINT', () => handleSignal('SIGINT'));
  process.once('SIGTERM', () => handleSignal('SIGTERM'));
}

await main();
