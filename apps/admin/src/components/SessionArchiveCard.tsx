import { useEffect, useState, type JSX } from 'react';

import type { SessionArchiveRecord, SessionArchiveSummary } from '@tiktok-gift-counter/shared';
import { formatTry } from '@tiktok-gift-counter/shared';

import { fetchSessionArchive, fetchSessionArchives } from '../api.js';

function formatDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString('tr-TR');
}

function formatDuration(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h} sa ${m} dk`;
  if (m > 0) return `${m} dk ${s} sn`;
  return `${s} sn`;
}

export function SessionArchiveCard(): JSX.Element {
  const [items, setItems] = useState<SessionArchiveSummary[]>([]);
  const [selected, setSelected] = useState<SessionArchiveRecord | null>(null);
  const [query, setQuery] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const load = async (): Promise<void> => {
    try {
      setItems(await fetchSessionArchives());
      setNow(Date.now());
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Arşiv yüklenemedi');
    }
  };

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  const filtered = items.filter((item) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      item.sessionId.toLowerCase().includes(q) ||
      (item.tiktokUsername ?? '').toLowerCase().includes(q) ||
      item.endReason.toLowerCase().includes(q)
    );
  });

  const totalKurus = items.reduce((sum, i) => sum + i.totalKurus, 0);
  const dayMs = 24 * 60 * 60 * 1000;
  const daily = items
    .filter((i) => now - Date.parse(i.endedAt) <= dayMs)
    .reduce((sum, i) => sum + i.totalKurus, 0);
  const weekly = items
    .filter((i) => now - Date.parse(i.endedAt) <= 7 * dayMs)
    .reduce((sum, i) => sum + i.totalKurus, 0);

  const exportJson = (): void => {
    window.open('/api/sessions/export', '_blank');
  };

  const openDetail = async (id: string): Promise<void> => {
    try {
      setSelected(await fetchSessionArchive(id));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Oturum detayı alınamadı');
    }
  };

  return (
    <section className="card">
      <div className="card__header">
        <h2>Oturum Geçmişi</h2>
        <div className="button-row">
          <button type="button" className="button button--small" onClick={() => void load()}>
            Yenile
          </button>
          <button type="button" className="button button--small" onClick={exportJson}>
            JSON dışa aktar
          </button>
        </div>
      </div>

      <div className="metrics-grid">
        <div className="metric">
          <span className="metric__label">Toplam kazanç</span>
          <strong className="metric__value">{formatTry(totalKurus)}</strong>
        </div>
        <div className="metric">
          <span className="metric__label">Son 24 saat</span>
          <strong className="metric__value">{formatTry(daily)}</strong>
        </div>
        <div className="metric">
          <span className="metric__label">Son 7 gün</span>
          <strong className="metric__value">{formatTry(weekly)}</strong>
        </div>
        <div className="metric">
          <span className="metric__label">Arşiv sayısı</span>
          <strong className="metric__value">{items.length}</strong>
        </div>
      </div>

      <label className="field">
        <span>Arşivde ara</span>
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="kullanıcı adı / oturum kimliği"
        />
      </label>

      {error ? <p className="muted">Hata: {error}</p> : null}

      {filtered.length === 0 ? (
        <p className="muted">Henüz arşivlenmiş oturum yok.</p>
      ) : (
        <div className="list">
          {filtered.slice(0, 20).map((item) => (
            <button
              key={item.sessionId}
              type="button"
              className="list__row list__row--button"
              onClick={() => void openDetail(item.sessionId)}
            >
              <div>
                <strong>@{item.tiktokUsername ?? 'bilinmiyor'}</strong>
                <div className="muted">
                  {formatDate(item.startedAt)} · {formatDuration(item.durationMs)} ·{' '}
                  {item.giftCount} hediye · {item.uniqueGifters} gönderen
                </div>
              </div>
              <span>{formatTry(item.totalKurus)}</span>
            </button>
          ))}
        </div>
      )}

      {selected ? (
        <div className="detail">
          <div className="card__header">
            <h3>Oturum detayı</h3>
            <button
              type="button"
              className="button button--small"
              onClick={() => setSelected(null)}
            >
              Kapat
            </button>
          </div>
          <p className="muted">
            {selected.session.id} · {formatDate(selected.session.startedAt)} →{' '}
            {formatDate(selected.endedAt)} · neden: {selected.endReason}
          </p>
          <p className="muted">
            Kullanıcı: @{selected.tiktokUsername ?? 'bilinmiyor'} · Room: {selected.roomId ?? '-'} ·
            Durum: {selected.connectionState}
          </p>
          <p>
            <strong>Toplam:</strong> {formatTry(selected.session.totalKurus)} ·{' '}
            <strong>Hediye:</strong> {selected.session.giftCount} · <strong>Gönderen:</strong>{' '}
            {selected.uniqueGifters}
          </p>
          <h4>En çok gönderenler</h4>
          {selected.topGifters.length === 0 ? (
            <p className="muted">Gönderen yok.</p>
          ) : (
            <ul className="plain-list">
              {selected.topGifters.map((g) => (
                <li key={g.userId}>
                  {g.displayName} — {formatTry(g.totalKurus)} ({g.giftCount} hediye)
                </li>
              ))}
            </ul>
          )}
          <h4>Hediye dağılımı</h4>
          {selected.giftBreakdown.length === 0 ? (
            <p className="muted">Hediye yok.</p>
          ) : (
            <ul className="plain-list">
              {selected.giftBreakdown.slice(0, 10).map((g) => (
                <li key={g.giftId}>
                  {g.giftName} — {g.count} adet — {formatTry(g.totalKurus)}
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </section>
  );
}
