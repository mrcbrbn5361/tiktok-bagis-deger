import { useState, type JSX } from 'react';

import type { CloudflareTunnelStatus } from '@tiktok-gift-counter/shared';

const LABELS: Record<CloudflareTunnelStatus['state'], string> = {
  stopped: 'Durduruldu',
  starting: 'Başlatılıyor',
  running: 'Çalışıyor',
  restarting: 'Yeniden başlatılıyor',
  error: 'Hata',
};

const BADGES: Record<CloudflareTunnelStatus['state'], string> = {
  stopped: 'neutral',
  starting: 'connecting',
  running: 'connected',
  restarting: 'reconnecting',
  error: 'error',
};

export interface TunnelCardProps {
  tunnel: CloudflareTunnelStatus;
  onStart: () => Promise<void>;
  onStop: () => Promise<void>;
}

export function TunnelCard({ tunnel, onStart, onStop }: TunnelCardProps): JSX.Element {
  const [copied, setCopied] = useState<string | null>(null);
  const active =
    tunnel.state === 'running' || tunnel.state === 'starting' || tunnel.state === 'restarting';

  const copy = async (key: string, value: string): Promise<void> => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(key);
      window.setTimeout(() => setCopied((current) => (current === key ? null : current)), 1500);
    } catch {
      setCopied('error');
    }
  };

  return (
    <section className="card" aria-labelledby="tunnel-title">
      <div className="card__header">
        <h2 id="tunnel-title">Cloudflare tüneli</h2>
        <span className={`badge badge--${BADGES[tunnel.state]}`}>{LABELS[tunnel.state]}</span>
      </div>

      <div className="tunnel-actions">
        <button
          type="button"
          className="button button--small"
          disabled={active}
          onClick={() => void onStart()}
        >
          Tüneli başlat
        </button>
        <button
          type="button"
          className="button button--small button--ghost"
          disabled={!active && tunnel.state !== 'error'}
          onClick={() => void onStop()}
        >
          Durdur
        </button>
      </div>

      {tunnel.publicUrl ? (
        <div className="copy-row">
          <code>{tunnel.publicUrl}</code>
          <button
            type="button"
            className="button button--small"
            onClick={() => void copy('public', tunnel.publicUrl!)}
          >
            {copied === 'public' ? 'Kopyalandı' : 'Kopyala'}
          </button>
        </div>
      ) : (
        <p className="muted">HTTPS adresi henüz yok.</p>
      )}

      {tunnel.overlayUrl ? (
        <>
          <p className="muted">Overlay (HTTPS):</p>
          <div className="copy-row">
            <code>{tunnel.overlayUrl}</code>
            <button
              type="button"
              className="button button--small"
              onClick={() => void copy('overlay', tunnel.overlayUrl!)}
            >
              {copied === 'overlay' ? 'Kopyalandı' : 'Kopyala'}
            </button>
          </div>
        </>
      ) : null}

      {copied === 'error' ? <p className="error">Panoya kopyalanamadı.</p> : null}
      {tunnel.restarts > 0 ? (
        <p className="muted">Yeniden başlatma sayısı: {tunnel.restarts}</p>
      ) : null}
      {tunnel.pid !== null ? <p className="muted">Süreç kimliği: {tunnel.pid}</p> : null}
      {tunnel.lastError ? <p className="error">{tunnel.lastError}</p> : null}

      <p className="hint">
        Quick Tunnel ücretsizdir ve Cloudflare hesabı gerektirmez; HTTPS adresi her başlatmada
        değişir. Yalnızca overlay sunucusu (8788) tünellenir, admin paneli (8787) asla tünellenmez.
        Token koruması tünel üzerinden de geçerlidir.
      </p>
    </section>
  );
}
