import type { JSX } from 'react';

import { formatTry, type GiftFeedItem } from '@tiktok-gift-counter/shared';

const STATUS_LABELS: Record<GiftFeedItem['status'], string> = {
  counted: 'Sayıldı',
  pending: 'Fiyat bekliyor',
  rejected: 'Reddedildi',
};

const STATUS_BADGE: Record<GiftFeedItem['status'], string> = {
  counted: 'connected',
  pending: 'connecting',
  rejected: 'error',
};

function formatTime(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleTimeString('tr-TR');
}

export interface LiveGiftFeedCardProps {
  items: GiftFeedItem[];
  onSendTestGift: () => Promise<void>;
}

export function LiveGiftFeedCard({ items, onSendTestGift }: LiveGiftFeedCardProps): JSX.Element {
  return (
    <section className="card card--wide" aria-labelledby="feed-title">
      <div className="card__header">
        <h2 id="feed-title">Canlı hediye akışı</h2>
        <span className="badge badge--neutral">{items.length}</span>
      </div>

      <button type="button" className="button button--small" onClick={() => void onSendTestGift()}>
        Test hediyesi gönder
      </button>

      {items.length === 0 ? (
        <p className="muted">Henüz hediye olayı yok.</p>
      ) : (
        <ul className="feed-list">
          {items.map((item) => (
            <li key={item.id} className={`feed-item feed-item--${item.status}`}>
              <div className="feed-item__head">
                <span className={`badge badge--${item.source === 'live' ? 'connected' : 'test'}`}>
                  {item.source === 'live' ? 'CANLI' : 'TEST'}
                </span>
                <span className={`badge badge--${STATUS_BADGE[item.status]}`}>
                  {STATUS_LABELS[item.status]}
                </span>
                <time className="muted" dateTime={item.processedAt}>
                  {formatTime(item.processedAt)}
                </time>
              </div>
              <p className="feed-item__title">
                {item.userName ?? 'Bilinmeyen kullanıcı'}
                {item.giftName ? (
                  <>
                    {' · '}
                    <strong>{item.giftName}</strong>
                  </>
                ) : null}
                {item.repeatCount !== null ? ` ×${item.repeatCount}` : ''}
              </p>
              <p className="muted">
                {item.diamondCount !== null ? `${item.diamondCount} elmas` : 'Elmas bilgisi yok'}
                {' · '}
                {item.totalKurus !== null ? formatTry(item.totalKurus) : 'TL değeri yok'}
              </p>
              {item.reason ? <p className="error">{item.reason}</p> : null}
            </li>
          ))}
        </ul>
      )}

      <p className="hint">
        CANLI = TikTok bağlayıcısından gelen gerçek olay. TEST = panelde üretilen yapay olay. Elmas
        değeri TL&apos;ye çevrilmez; TL yalnızca tanımladığın fiyattan gelir.
      </p>
    </section>
  );
}
