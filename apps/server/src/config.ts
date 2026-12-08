import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createOverlayToken } from './util/token.js';

export const LOOPBACK_HOST = '127.0.0.1' as const;

export interface ServerConfig {
  readonly adminHost: typeof LOOPBACK_HOST;
  readonly adminPort: number;
  readonly publicHost: typeof LOOPBACK_HOST;
  readonly publicPort: number;
  readonly overlayToken: string;
  readonly dataDir: string;
  readonly adminDistDir: string;
  readonly overlayDistDir: string;
  readonly allowTestEvents: boolean;
  /** Euler Stream API anahtarı; yoksa anonim (ücretsiz) limitler geçerlidir. */
  readonly eulerApiKey?: string;
  /**
   * Yeniden bağlanmada kayıp mesajları imleçten tamamla. Tanımsızsa connector
   * varsayılanı (true) kullanılır; false imza kotasından tasarruf ettirir.
   */
  readonly tiktokReconnectResume?: boolean;
  /** cloudflared çalıştırılabilirinin yolu. */
  readonly cloudflaredPath: string;
}

function parsePort(raw: string | undefined, fallback: number, label: string): number {
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 0 || value > 65535) {
    throw new Error(`${label} 0-65535 arasında bir tam sayı olmalı: ${raw}`);
  }
  return value;
}

function parseToken(raw: string | undefined): string {
  if (raw === undefined || raw === '') return createOverlayToken();
  if (!/^[A-Za-z0-9_-]{8,128}$/.test(raw)) {
    throw new Error('OVERLAY_TOKEN 8-128 karakterlik URL güvenli bir değer olmalı');
  }
  return raw;
}

function parseOptionalBoolean(raw: string | undefined, label: string): boolean | undefined {
  if (raw === undefined || raw === '') return undefined;
  const value = raw.trim().toLowerCase();
  if (value === 'true' || value === '1') return true;
  if (value === 'false' || value === '0') return false;
  throw new Error(`${label} true/false (veya 1/0) olmalı: ${raw}`);
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  const root = process.cwd();
  const adminPort = parsePort(env.ADMIN_PORT, 8787, 'ADMIN_PORT');
  const publicPort = parsePort(env.PUBLIC_PORT, 8788, 'PUBLIC_PORT');

  if (adminPort !== 0 && adminPort === publicPort) {
    throw new Error('ADMIN_PORT ve PUBLIC_PORT aynı olamaz');
  }

  // Proje kökü, çalışma dizininden bağımsız (npm start apps/server içinden çalışır).
  const projectRoot = fileURLToPath(new URL('../../../', import.meta.url));
  const localCloudflared = join(projectRoot, 'tools', 'cloudflared.exe');
  const cloudflaredPath =
    env.CLOUDFLARED_PATH?.trim() ||
    (existsSync(localCloudflared) ? localCloudflared : 'cloudflared');

  return {
    adminHost: LOOPBACK_HOST,
    adminPort,
    publicHost: LOOPBACK_HOST,
    publicPort,
    overlayToken: parseToken(env.OVERLAY_TOKEN),
    dataDir: resolve(env.DATA_DIR ?? join(root, 'data')),
    adminDistDir: resolve(env.ADMIN_DIST_DIR ?? join(root, 'apps/admin/dist')),
    overlayDistDir: resolve(env.OVERLAY_DIST_DIR ?? join(root, 'apps/overlay/dist')),
    allowTestEvents: env.ALLOW_TEST_EVENTS !== 'false',
    eulerApiKey: env.EULER_API_KEY?.trim() || undefined,
    tiktokReconnectResume: parseOptionalBoolean(
      env.TIKTOK_RECONNECT_RESUME,
      'TIKTOK_RECONNECT_RESUME',
    ),
    cloudflaredPath,
  };
}
