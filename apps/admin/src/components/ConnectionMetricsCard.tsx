import { useEffect, useState, type JSX } from 'react';

import type { TikTokConnectionMetrics } from '@tiktok-gift-counter/shared';

function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '0 sn';
  const totalSeconds = Math.floor(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) return `${hours} sa ${minutes} dk`;
  if (minutes > 0) return `${minutes} dk ${seconds} sn`;
  return `${seconds} sn`;
}

function formatTime(value: string | null): string {
  if (!value) return 'Yok';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString('tr-TR');
}

export interface ConnectionMetricsCardProps {
  metrics: TikTokConnectionMetrics;
}

export function ConnectionMetricsCard({ metrics }: ConnectionMetricsCardProps): JSX.Element {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!metrics.activeSince) return undefined;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [metrics.activeSince]);

  const activeMs = metrics.activeSince
    ? Math.max(0, now - Date.parse(metrics.activeSince))
    : metrics.activeDurationMs;

  const rows: Array<[string, string | number]> = [
    ['Toplam bağlantı denemesi', metrics.attempts],
    ['Başarılı bağlantı', metrics.successes],
    ['Yeniden bağlanma', `${metrics.reconnects} (${metrics.reconnectAttempts} deneme)`],
    ['İmza hatası', metrics.signErrors],
    ['Hız sınırı hatası', metrics.rateLimitErrors],
    ['Aktif bağlantı süresi', formatDuration(activeMs)],
    ['Son bağlantı zamanı', formatTime(metrics.lastConnectedAt)],
  ];

  return (
    <section className="card" aria-labelledby="metrics-title">
      <div className="card__header">
        <h2 id="metrics-title">Bağlantı metrikleri</h2>
        <span className="badge badge--neutral">oturum içi</span>
      </div>

      <dl className="metrics">
        {rows.map(([label, value]) => (
          <div className="metrics__row" key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>

      {metrics.lastError ? (
        <p className="error">Son hata: {metrics.lastError}</p>
      ) : (
        <p className="muted">Son bağlantı hatası yok.</p>
      )}

      <p className="hint">
        Sayaçlar bu sunucu oturumu içindir. Aktif süre bağlantı sürerken canlı hesaplanır; imza ve
        hız sınırı sayıları yalnızca imzalama kaynaklı hataları kapsar.
      </p>
    </section>
  );
}
