import { spawn } from 'node:child_process';

import type { CloudflareTunnelStatus } from '@tiktok-gift-counter/shared';

import { createEmptyTunnelStatus } from '../storage/defaults.js';

const QUICK_TUNNEL_PATTERN = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/gi;
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]', '::1']);
const STOP_TIMEOUT_MS = 3000;

/** Tünel sürecinin test edilebilir en küçük arayüzü. */
export interface TunnelProcess {
  readonly pid?: number;
  readonly stdout: NodeJS.ReadableStream | null;
  readonly stderr: NodeJS.ReadableStream | null;
  kill(signal?: NodeJS.Signals | number): boolean;
  on(
    event: 'exit',
    listener: (code: number | null, signal: NodeJS.Signals | null) => void,
  ): unknown;
  on(event: 'error', listener: (error: Error) => void): unknown;
}

export type TunnelSpawn = (command: string, args: string[]) => TunnelProcess;

export interface TunnelController {
  getStatus(): CloudflareTunnelStatus;
  start(): void;
  stop(): Promise<CloudflareTunnelStatus>;
}

export interface CloudflareTunnelOptions {
  cloudflaredPath: string;
  /** Tünellenecek yerel taban adres: yalnızca public sunucu. */
  targetUrl: string;
  /** Overlay URL'sini oluşturmak için kullanılır. */
  overlayToken?: string;
  /** Asla tünellenmemesi gereken port (admin portu). */
  forbiddenPort?: number;
  onStatus: (status: CloudflareTunnelStatus) => void;
  spawn?: TunnelSpawn;
  restartDelayMs?: number;
  maxRestarts?: number;
}

/**
 * Cloudflare Quick Tunnel'ı yönetir (`cloudflared tunnel --url <public>`).
 * Yalnızca public overlay sunucusunu tüneller; admin portunu tünellemeyi
 * yapıcıda reddeder. URL her başlatmada değişebilir.
 */
export class CloudflareTunnel implements TunnelController {
  readonly #options: CloudflareTunnelOptions;
  readonly #targetUrl: string;
  #status: CloudflareTunnelStatus = createEmptyTunnelStatus();
  #process: TunnelProcess | null = null;
  #desiredRunning = false;
  #restartTimer: NodeJS.Timeout | null = null;

  constructor(options: CloudflareTunnelOptions) {
    const target = new URL(options.targetUrl);
    if (target.protocol !== 'http:' && target.protocol !== 'https:') {
      throw new Error('Tünel hedefi http(s) olmalı');
    }
    if (!LOOPBACK_HOSTS.has(target.hostname)) {
      throw new Error('Tünel hedefi yalnızca yerel makine (loopback) olabilir');
    }
    const effectivePort = target.port
      ? Number(target.port)
      : target.protocol === 'https:'
        ? 443
        : 80;
    if (
      options.forbiddenPort !== undefined &&
      options.forbiddenPort !== 0 &&
      effectivePort === options.forbiddenPort
    ) {
      throw new Error('Admin portu tünellenemez');
    }

    this.#options = options;
    this.#targetUrl = target.origin;
  }

  getStatus(): CloudflareTunnelStatus {
    return { ...this.#status };
  }

  start(): void {
    if (this.#desiredRunning) return;
    this.#desiredRunning = true;
    this.#status = { ...this.#status, restarts: 0 };
    this.#launch();
  }

  async stop(): Promise<CloudflareTunnelStatus> {
    this.#desiredRunning = false;
    if (this.#restartTimer) {
      clearTimeout(this.#restartTimer);
      this.#restartTimer = null;
    }

    const child = this.#process;
    this.#process = null;

    if (child) {
      await new Promise<void>((resolve) => {
        let settled = false;
        const finish = (): void => {
          if (settled) return;
          settled = true;
          resolve();
        };
        const timer = setTimeout(() => {
          try {
            child.kill('SIGKILL');
          } catch {
            // Süreç zaten kapanmış olabilir.
          }
          finish();
        }, STOP_TIMEOUT_MS);
        timer.unref();
        child.on('exit', () => {
          clearTimeout(timer);
          finish();
        });
        try {
          child.kill();
        } catch {
          clearTimeout(timer);
          finish();
        }
      });
    }

    this.#setStatus({ state: 'stopped', publicUrl: null, overlayUrl: null, pid: null });
    return this.getStatus();
  }

  #launch(): void {
    if (!this.#desiredRunning) return;

    this.#setStatus({
      state: this.#status.restarts > 0 ? 'restarting' : 'starting',
      publicUrl: null,
      overlayUrl: null,
      pid: null,
    });

    const args = ['tunnel', '--url', this.#targetUrl, '--no-autoupdate'];
    let child: TunnelProcess;
    try {
      child = (this.#options.spawn ?? defaultSpawn)(this.#options.cloudflaredPath, args);
    } catch (error) {
      this.#handleFailure(error);
      return;
    }

    this.#process = child;
    this.#setStatus({ pid: child.pid ?? null });

    const onOutput = (chunk: unknown): void => {
      const url = extractQuickTunnelUrl(String(chunk));
      if (!url) return;
      this.#setStatus({
        state: 'running',
        publicUrl: url,
        overlayUrl: this.#overlayUrl(url),
        lastError: null,
      });
    };
    child.stdout?.on('data', onOutput);
    child.stderr?.on('data', onOutput);

    child.on('error', (error) => {
      if (this.#process !== child) return;
      this.#process = null;
      this.#handleFailure(error);
    });

    child.on('exit', (code, signal) => {
      if (this.#process !== child) return;
      this.#process = null;
      if (!this.#desiredRunning) {
        this.#setStatus({ state: 'stopped', publicUrl: null, overlayUrl: null, pid: null });
        return;
      }
      this.#handleFailure(
        new Error(
          `cloudflared kapandı (kod ${code ?? 'yok'}${signal ? `, sinyal ${signal}` : ''})`,
        ),
      );
    });
  }

  #handleFailure(error: unknown): void {
    const message = error instanceof Error ? error.message : 'bilinmeyen tünel hatası';

    if (!this.#desiredRunning) {
      this.#setStatus({
        state: 'stopped',
        publicUrl: null,
        overlayUrl: null,
        pid: null,
        lastError: message,
      });
      return;
    }

    const maxRestarts = this.#options.maxRestarts ?? 3;
    if (this.#status.restarts >= maxRestarts) {
      this.#desiredRunning = false;
      this.#setStatus({
        state: 'error',
        publicUrl: null,
        overlayUrl: null,
        pid: null,
        lastError: message,
      });
      return;
    }

    const restarts = this.#status.restarts + 1;
    this.#setStatus({
      state: 'restarting',
      publicUrl: null,
      overlayUrl: null,
      pid: null,
      restarts,
      lastError: message,
    });

    this.#restartTimer = setTimeout(() => {
      this.#restartTimer = null;
      this.#launch();
    }, this.#options.restartDelayMs ?? 3000);
    this.#restartTimer.unref?.();
  }

  #overlayUrl(origin: string): string | null {
    return this.#options.overlayToken ? `${origin}/overlay/${this.#options.overlayToken}` : null;
  }

  #setStatus(patch: Partial<CloudflareTunnelStatus>): void {
    this.#status = { ...this.#status, ...patch, updatedAt: new Date().toISOString() };
    this.#options.onStatus(this.getStatus());
  }
}

/** Quick Tunnel URL'sini doğrular: yalnızca https ve *.trycloudflare.com. */
export function validateQuickTunnelUrl(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'https:') return null;
  if (url.username || url.password) return null;
  if (url.port) return null;
  if (!/^[a-z0-9-]+\.trycloudflare\.com$/i.test(url.hostname)) return null;
  return url.origin;
}

/** Süreç çıktısındaki ilk geçerli Quick Tunnel URL'sini yakalar. */
export function extractQuickTunnelUrl(output: string): string | null {
  for (const match of output.match(QUICK_TUNNEL_PATTERN) ?? []) {
    const valid = validateQuickTunnelUrl(match);
    if (valid) return valid;
  }
  return null;
}

const defaultSpawn: TunnelSpawn = (command, args) =>
  spawn(command, args, {
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  }) as unknown as TunnelProcess;
