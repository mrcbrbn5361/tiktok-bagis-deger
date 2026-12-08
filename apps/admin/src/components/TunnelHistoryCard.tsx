import { useEffect, useState, type JSX } from 'react';

import type { TunnelHistoryEntry } from '@tiktok-gift-counter/shared';

import { fetchTunnelHistory } from '../api.js';

function formatDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString('tr-TR');
}

export function TunnelHistoryCard(): JSX.Element {
  const [history, setHistory] = useState<TunnelHistoryEntry[]>([]);

  const load = async (): Promise<void> => {
    try {
      const data = await fetchTunnelHistory();
      setHistory(data.history);
    } catch {
      // sessiz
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
        <h2>Tünel Geçmişi</h2>
        <button type="button" className="button button--small" onClick={() => void load()}>
          Yenile
        </button>
      </div>
      {history.length === 0 ? (
        <p className="muted">
          Henüz tünel geçmişi yok. Uygulama yeniden başladığında eski URL'ler otomatik geçersiz
          sayılır.
        </p>
      ) : (
        <div className="list">
          {history.slice(0, 20).map((entry) => (
            <div key={entry.id} className="list__row">
              <div>
                <strong>{entry.state}</strong>
                <div className="muted">{entry.message ?? entry.publicUrl ?? '-'}</div>
              </div>
              <span className="muted">{formatDate(entry.at)}</span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
