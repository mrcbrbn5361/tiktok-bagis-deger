import { EventEmitter } from 'node:events';

import { describe, expect, it } from 'vitest';

import type { CloudflareTunnelStatus } from '@tiktok-gift-counter/shared';

import {
  CloudflareTunnel,
  extractQuickTunnelUrl,
  validateQuickTunnelUrl,
  type CloudflareTunnelOptions,
  type TunnelProcess,
} from '../apps/server/src/tunnel/cloudflare-tunnel.js';

class FakeStream extends EventEmitter {
  pushChunk(text: string): void {
    this.emit('data', Buffer.from(text, 'utf8'));
  }
}

class FakeProcess {
  readonly pid = 4321;
  readonly stdout = new FakeStream();
  readonly stderr = new FakeStream();
  killed = false;
  readonly #exitHandlers: Array<(code: number | null, signal: NodeJS.Signals | null) => void> = [];
  readonly #errorHandlers: Array<(error: Error) => void> = [];

  on(event: 'exit', listener: (code: number | null, signal: NodeJS.Signals | null) => void): this;
  on(event: 'error', listener: (error: Error) => void): this;
  on(
    event: 'exit' | 'error',
    listener:
      ((code: number | null, signal: NodeJS.Signals | null) => void) | ((error: Error) => void),
  ): this {
    if (event === 'exit') {
      this.#exitHandlers.push(
        listener as (code: number | null, signal: NodeJS.Signals | null) => void,
      );
    } else {
      this.#errorHandlers.push(listener as (error: Error) => void);
    }
    return this;
  }

  kill(): boolean {
    this.killed = true;
    this.exit(0);
    return true;
  }

  exit(code: number | null, signal: NodeJS.Signals | null = null): void {
    for (const handler of [...this.#exitHandlers]) handler(code, signal);
  }

  emitError(error: Error): void {
    for (const handler of [...this.#errorHandlers]) handler(error);
  }
}

interface Harness {
  tunnel: CloudflareTunnel;
  statuses: CloudflareTunnelStatus[];
  processes: FakeProcess[];
  commands: Array<{ command: string; args: string[] }>;
}

function setup(
  overrides: Partial<CloudflareTunnelOptions> = {},
  spawnOverride?: CloudflareTunnelOptions['spawn'],
): Harness {
  const statuses: CloudflareTunnelStatus[] = [];
  const processes: FakeProcess[] = [];
  const commands: Array<{ command: string; args: string[] }> = [];

  const tunnel = new CloudflareTunnel({
    cloudflaredPath: 'cloudflared',
    targetUrl: 'http://127.0.0.1:8788',
    overlayToken: 'overlay-token-123',
    forbiddenPort: 8787,
    onStatus: (status) => statuses.push(status),
    spawn:
      spawnOverride ??
      ((command, args) => {
        const process = new FakeProcess();
        processes.push(process);
        commands.push({ command, args });
        return process as unknown as TunnelProcess;
      }),
    restartDelayMs: 1,
    maxRestarts: 2,
    ...overrides,
  });

  return { tunnel, statuses, processes, commands };
}

const wait = (ms = 10): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

describe('Cloudflare Quick Tunnel', () => {
  it('süreci yalnızca public portuna başlatır', async () => {
    const { tunnel, commands, processes } = setup();

    tunnel.start();

    expect(commands).toHaveLength(1);
    expect(commands[0]?.args).toEqual([
      'tunnel',
      '--url',
      'http://127.0.0.1:8788',
      '--no-autoupdate',
    ]);
    expect(commands[0]?.args.join(' ')).not.toContain('8787');
    expect(tunnel.getStatus()).toMatchObject({ state: 'starting', pid: 4321 });

    await tunnel.stop();
    expect(processes[0]?.killed).toBe(true);
  });

  it('HTTPS adresini süreç çıktısından yakalar', async () => {
    const { tunnel, processes } = setup();
    tunnel.start();

    processes[0]?.stderr.pushChunk(
      'INF |  Your quick Tunnel has been created: https://abc-def.trycloudflare.com  |',
    );

    expect(tunnel.getStatus()).toMatchObject({
      state: 'running',
      publicUrl: 'https://abc-def.trycloudflare.com',
      overlayUrl: 'https://abc-def.trycloudflare.com/overlay/overlay-token-123',
      lastError: null,
    });

    await tunnel.stop();
  });

  it('geçersiz URL biçimlerini reddeder', () => {
    expect(validateQuickTunnelUrl('https://abc.trycloudflare.com')).toBe(
      'https://abc.trycloudflare.com',
    );
    expect(validateQuickTunnelUrl('http://abc.trycloudflare.com')).toBeNull();
    expect(validateQuickTunnelUrl('https://abc.trycloudflare.com.evil.com')).toBeNull();
    expect(validateQuickTunnelUrl('https://user:pass@abc.trycloudflare.com')).toBeNull();
    expect(validateQuickTunnelUrl('https://evil.com/?next=.trycloudflare.com')).toBeNull();
    expect(validateQuickTunnelUrl('bozuk')).toBeNull();
    expect(extractQuickTunnelUrl('https://evil.com https://ok-1.trycloudflare.com')).toBe(
      'https://ok-1.trycloudflare.com',
    );
  });

  it('admin portunu tünellemeyi reddeder', () => {
    expect(
      () =>
        new CloudflareTunnel({
          cloudflaredPath: 'cloudflared',
          targetUrl: 'http://127.0.0.1:8787',
          forbiddenPort: 8787,
          onStatus: () => undefined,
        }),
    ).toThrow(/Admin portu/);
  });

  it('yabancı hedefi reddeder', () => {
    expect(
      () =>
        new CloudflareTunnel({
          cloudflaredPath: 'cloudflared',
          targetUrl: 'https://ornek.com',
          onStatus: () => undefined,
        }),
    ).toThrow(/loopback/);
  });

  it('durdurma süreci sonlandırır ve durumu sıfırlar', async () => {
    const { tunnel, processes } = setup();
    tunnel.start();
    processes[0]?.stdout.pushChunk('https://abc.trycloudflare.com');

    const status = await tunnel.stop();

    expect(processes[0]?.killed).toBe(true);
    expect(status).toMatchObject({ state: 'stopped', publicUrl: null, overlayUrl: null });
  });

  it('beklenmedik çıkışta yeniden başlatır, sınırda durur', async () => {
    const { tunnel, processes } = setup({ maxRestarts: 1 });
    tunnel.start();

    processes[0]?.exit(1);
    await wait();

    expect(processes).toHaveLength(2);
    expect(tunnel.getStatus()).toMatchObject({ state: 'restarting', restarts: 1 });

    processes[1]?.exit(1);
    await wait();

    expect(processes).toHaveLength(2);
    expect(tunnel.getStatus().state).toBe('error');
  });

  it('başlatma hatasını gösterir', () => {
    const { tunnel } = setup({ maxRestarts: 0 }, () => {
      throw new Error('cloudflared bulunamadı');
    });

    tunnel.start();

    expect(tunnel.getStatus()).toMatchObject({
      state: 'error',
      lastError: 'cloudflared bulunamadı',
    });
  });

  it('süreç hatası olayını işler', () => {
    const { tunnel, processes } = setup({ maxRestarts: 0 });
    tunnel.start();

    processes[0]?.emitError(new Error('spawn ENOENT'));

    expect(tunnel.getStatus()).toMatchObject({ state: 'error', lastError: 'spawn ENOENT' });
  });

  it('çift başlatma ikinci süreç açmaz', () => {
    const { tunnel, processes } = setup();

    tunnel.start();
    tunnel.start();

    expect(processes).toHaveLength(1);
  });

  it('her yeni başlatmada URL değişebilir', async () => {
    const { tunnel, processes } = setup();

    tunnel.start();
    processes[0]?.stderr.pushChunk('https://first.trycloudflare.com');
    expect(tunnel.getStatus().publicUrl).toBe('https://first.trycloudflare.com');
    await tunnel.stop();

    tunnel.start();
    processes[1]?.stderr.pushChunk('https://second.trycloudflare.com');

    expect(tunnel.getStatus().publicUrl).toBe('https://second.trycloudflare.com');
    await tunnel.stop();
  });
});
