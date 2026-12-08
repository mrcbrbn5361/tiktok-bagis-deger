import type { JSX } from 'react';

import { formatTry, type MoneyKurus, type SessionSummary } from '@tiktok-gift-counter/shared';

export interface TotalCardProps {
  session: SessionSummary;
  goalKurus: MoneyKurus;
}

export function TotalCard({ session, goalKurus }: TotalCardProps): JSX.Element {
  const progress =
    goalKurus > 0 ? Math.min(100, Math.round((session.totalKurus / goalKurus) * 100)) : null;

  return (
    <section className="card card--accent" aria-labelledby="total-title">
      <div className="card__header">
        <h2 id="total-title">Oturum toplamı</h2>
        <span className="badge badge--neutral">{session.giftCount} hediye</span>
      </div>
      <p className="total">{formatTry(session.totalKurus)}</p>
      {goalKurus > 0 && progress !== null ? (
        <div className="goal">
          <div
            className="goal__bar"
            role="progressbar"
            aria-valuenow={progress}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <span style={{ width: `${progress}%` }} />
          </div>
          <p className="muted">
            Hedef: {formatTry(goalKurus)} · %{progress}
          </p>
        </div>
      ) : (
        <p className="muted">Henüz hedef tanımlanmadı.</p>
      )}
      <p className="hint">
        Tutarlar kuruş cinsinden tam sayı olarak saklanır; TL değerleri kullanıcı tarafından
        tanımlanır.
      </p>
    </section>
  );
}
