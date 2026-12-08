import { useEffect, useState, type JSX } from 'react';

import type { SystemHealth } from '@tiktok-gift-counter/shared';

import { fetchSystemHealth } from '../api.js';

const LABELS: Record<string, string> = {
  'node-server': 'Node.js sunucusu',
  tiktok: 'TikTok bağlantısı',
  tunnel: 'Cloudflare Tunnel',
  websocket: 'WebSocket',
  storage: 'Yerel depolama',
  'session-archive': 'Oturum arşivi',
};

const STATUS: Record<string, string> = {
  ok: 'Çalışıyor',
  warn: 'Bekliyor',
  error: 'Hata',
  disabled: 'Devre dışı',
  idle: 'Beklemede',
};

export function SystemHealthCard(): JSX.Element {
  const [health, setHealth] = useState<SystemHealth | null>(null);

  useEffect(() => {
    let cancelled = false;
    const load = async (): Promise<void> => {
      try {
        const next = await fetchSystemHealth();
        if (!cancelled) setHealth(next);
      } catch {
        // sağlık kartı sessizce yeniden dener
      }
    };
    const timer = window.setTimeout(() => {
      void load();
    }, 0);
    const id = window.setInterval(load, 5000);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      window.clearInterval(id);
    };
  }, []);

  return (
    <section className="card">
      <div className="card__header">
        <h2>Sistem Sağlığı</h2>
      </div>
      {!health ? (
        <p className="muted">Yükleniyor…</p>
      ) : (
        <div className="list">
          {health.components.map((c) => (
            <div key={c.name} className="list__row">
              <div>
                <strong>{LABELS[c.name] ?? c.name}</strong>
                <div className="muted">{c.message}</div>
              </div>
              <span className={`badge badge--${c.status}`}>{STATUS[c.status] ?? c.status}</span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
