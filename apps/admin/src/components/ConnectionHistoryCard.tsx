import { useEffect, useState, type JSX } from 'react';

import type {
  ConnectionHistoryEntry,
  PersistentConnectionMetrics,
} from '@tiktok-gift-counter/shared';

import { fetchConnectionHistory } from '../api.js';

function formatDate(iso: string | null): string {
  if (!iso) return '-';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString('tr-TR');
}

function typeLabel(type: ConnectionHistoryEntry['type']): string {
  switch (type) {
    case 'attempt':
      return 'Deneme';
    case 'connected':
      return 'Bağlandı';
    case 'reconnecting':
      return 'Yeniden bağlanıyor';
    case 'disconnected':
      return 'Kesildi';
    case 'error':
      return 'Hata';
  }
}

export function ConnectionHistoryCard(): JSX.Element {
  const [metrics, setMetrics] = useState<PersistentConnectionMetrics | null>(null);
  const [history, setHistory] = useState<ConnectionHistoryEntry[]>([]);

  const load = async (): Promise<void> => {
    try {
      const data = await fetchConnectionHistory();
      setMetrics(data.metrics);
      setHistory(data.history);
    } catch {
      // sessiz yeniden deneme
    }
  };

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void load();
    }, 0);
    const id = window.setInterval(load, 5000);
    return () => {
      window.clearTimeout(timer);
      window.clearInterval(id);
    };
  }, []);

  return (
    <section className="card">
      <div className="card__header">
        <h2>Kalıcı Bağlantı Geçmişi</h2>
        <button type="button" className="button button--small" onClick={() => void load()}>
          Yenile
        </button>
      </div>

      {metrics ? (
        <div className="metrics-grid">
          <div className="metric">
            <span className="metric__label">Toplam deneme</span>
            <strong className="metric__value">{metrics.totals.attempts}</strong>
          </div>
          <div className="metric">
            <span className="metric__label">Başarılı bağlantı</span>
            <strong className="metric__value">{metrics.totals.successes}</strong>
          </div>
          <div className="metric">
            <span className="metric__label">Yeniden bağlanma</span>
            <strong className="metric__value">{metrics.totals.reconnects}</strong>
          </div>
          <div className="metric">
            <span className="metric__label">İmza hatası</span>
            <strong className="metric__value">{metrics.totals.signErrors}</strong>
          </div>
          <div className="metric">
            <span className="metric__label">Hız sınırı</span>
            <strong className="metric__value">{metrics.totals.rateLimitErrors}</strong>
          </div>
          <div className="metric">
            <span className="metric__label">Toplam bağlı süre</span>
            <strong className="metric__value">
              {Math.round(metrics.totalConnectedMs / 1000)} sn
            </strong>
          </div>
        </div>
      ) : (
        <p className="muted">Yükleniyor…</p>
      )}

      {metrics ? (
        <p className="muted">
          Son bağlantı: {formatDate(metrics.lastConnectionAt)} · Son kesilme:{' '}
          {formatDate(metrics.lastDisconnectAt)} · Son kullanıcı: @{metrics.lastUsername ?? '-'} ·
          Room: {metrics.lastRoomId ?? '-'}
        </p>
      ) : null}
      {metrics?.lastError ? <p className="muted">Son hata: {metrics.lastError}</p> : null}
      {metrics?.lastDisconnectReason ? (
        <p className="muted">Son kesilme nedeni: {metrics.lastDisconnectReason}</p>
      ) : null}

      <h3>Son olaylar</h3>
      {history.length === 0 ? (
        <p className="muted">Henüz bağlantı geçmişi yok.</p>
      ) : (
        <div className="list">
          {history.slice(0, 30).map((entry) => (
            <div key={entry.id} className="list__row">
              <div>
                <strong>{typeLabel(entry.type)}</strong>{' '}
                {entry.username ? `@${entry.username}` : ''}
                <div className="muted">{entry.message ?? ''}</div>
              </div>
              <span className="muted">{formatDate(entry.at)}</span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
