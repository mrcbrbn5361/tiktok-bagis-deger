import { useState, type FormEvent, type JSX } from 'react';

import { parseTryToKurus, type PendingGift } from '@tiktok-gift-counter/shared';

export interface PendingGiftsCardProps {
  gifts: PendingGift[];
  onSetPrice: (giftId: string, giftName: string, unitKurus: number) => Promise<void>;
  onDismiss: (msgId: string) => Promise<void>;
}

interface PendingGiftRowProps {
  gift: PendingGift;
  onSetPrice: PendingGiftsCardProps['onSetPrice'];
  onDismiss: PendingGiftsCardProps['onDismiss'];
}

function PendingGiftRow({ gift, onSetPrice, onDismiss }: PendingGiftRowProps): JSX.Element {
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    try {
      setBusy(true);
      setError(null);
      await onSetPrice(gift.giftId, gift.giftName, parseTryToKurus(amount));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Fiyat uygulanamadı');
    } finally {
      setBusy(false);
    }
  };

  const dismiss = async (): Promise<void> => {
    try {
      setBusy(true);
      setError(null);
      await onDismiss(gift.msgId);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Hediye yoksayılamadı');
    } finally {
      setBusy(false);
    }
  };

  return (
    <li className="pending-item">
      <div className="pending-item__info">
        <strong>{gift.giftName}</strong>
        <span className="muted">
          ID {gift.giftId} · {gift.repeatCount}x
          {gift.diamondCount !== null ? ` · ${gift.diamondCount} elmas` : ''} · {gift.userName}
        </span>
      </div>
      <form className="pending-item__form" onSubmit={(event) => void submit(event)}>
        <input
          aria-label={`${gift.giftName} için TL fiyat`}
          placeholder="ör. 12,50"
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
          inputMode="decimal"
        />
        <button type="submit" className="button button--small" disabled={busy || !amount.trim()}>
          Fiyat uygula
        </button>
        <button
          type="button"
          className="button button--small button--ghost"
          disabled={busy}
          onClick={() => void dismiss()}
        >
          Yoksay
        </button>
      </form>
      {error ? <p className="error">{error}</p> : null}
    </li>
  );
}

export function PendingGiftsCard({
  gifts,
  onSetPrice,
  onDismiss,
}: PendingGiftsCardProps): JSX.Element {
  return (
    <section className="card" aria-labelledby="pending-title">
      <div className="card__header">
        <h2 id="pending-title">Eşleştirme bekleyen hediyeler</h2>
        <span className="badge badge--neutral">{gifts.length}</span>
      </div>

      {gifts.length === 0 ? (
        <p className="muted">Fiyatı tanımlanmamış hediye yok.</p>
      ) : (
        <ul className="pending-list">
          {gifts.map((gift) => (
            <PendingGiftRow
              key={gift.msgId}
              gift={gift}
              onSetPrice={onSetPrice}
              onDismiss={onDismiss}
            />
          ))}
        </ul>
      )}

      <p className="hint">
        Elmas değeri TL&apos;ye çevrilmez; fiyatı kullanıcı belirler. Fiyat tanımlanınca bekleyen
        hediye oturuma yalnızca bir kez işlenir.
      </p>
    </section>
  );
}
