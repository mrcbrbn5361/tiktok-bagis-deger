import { useEffect, useState, type CSSProperties, type JSX } from 'react';

import {
  formatTry,
  getTopGifters,
  type GiftEvent,
  type SessionSummary,
  type TikTokConnectionStatus,
} from '@tiktok-gift-counter/shared';

import { readOverlayToken } from './token.js';
import { useCountUp } from './useCountUp.js';
import { useOverlaySocket, type SocketState } from './useOverlaySocket.js';

type Layout = 'horizontal' | 'vertical';

interface ConnectionPillProps {
  socket: SocketState;
  tiktok: TikTokConnectionStatus | null;
}

function connectionLabel(
  socket: SocketState,
  tiktok: TikTokConnectionStatus | null,
): { text: string; tone: string } {
  if (socket !== 'open') {
    return socket === 'connecting'
      ? { text: 'Bağlanıyor', tone: 'warn' }
      : { text: 'Panel bağlantısı yok', tone: 'off' };
  }
  if (!tiktok) return { text: 'Sunucuya bağlı', tone: 'ok' };

  switch (tiktok.state) {
    case 'connected':
      return { text: 'TikTok canlı', tone: 'ok' };
    case 'connecting':
      return { text: 'TikTok bağlanıyor', tone: 'warn' };
    case 'reconnecting':
      return { text: 'TikTok yeniden bağlanıyor', tone: 'warn' };
    case 'error':
      return { text: 'TikTok hatası', tone: 'error' };
    case 'disconnected':
      return { text: 'TikTok bağlı değil', tone: 'off' };
  }
}

function ConnectionPill({ socket, tiktok }: ConnectionPillProps): JSX.Element {
  const { text, tone } = connectionLabel(socket, tiktok);
  return (
    <span className={`pill pill--${tone}`}>
      <i className="pill__dot" aria-hidden="true" />
      {text}
    </span>
  );
}

function LiveBadge({ connected }: { connected: boolean }): JSX.Element {
  return (
    <span className={`live-badge ${connected ? 'live-badge--on' : 'live-badge--off'}`}>
      <i className="live-badge__dot" aria-hidden="true" />
      CANLI
    </span>
  );
}

function GoalBar({
  totalKurus,
  goalKurus,
}: {
  totalKurus: number;
  goalKurus: number;
}): JSX.Element {
  const progress = Math.min(100, (totalKurus / goalKurus) * 100);
  const remaining = Math.max(0, goalKurus - totalKurus);
  const percent = Math.round(progress);

  return (
    <div className="goal">
      <div className="goal__meta">
        <span>Hedef {formatTry(goalKurus)}</span>
        <span>%{percent}</span>
      </div>
      <div
        className="goal__bar"
        role="progressbar"
        aria-label="Hedef ilerlemesi"
        aria-valuenow={percent}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <span style={{ width: `${progress}%` }} />
      </div>
      <p className="goal__text">
        {remaining === 0 ? 'Hedefe ulaşıldı' : `Kalan ${formatTry(remaining)}`}
      </p>
    </div>
  );
}

const MEDALS = ['🥇', '🥈', '🥉'] as const;

function TopGifters({ session }: { session: SessionSummary | null }): JSX.Element {
  const top = session ? getTopGifters(session, 3) : [];

  return (
    <div className="top-gifters">
      <p className="top-gifters__title">En çok gönderenler</p>
      {top.length === 0 ? (
        <p className="top-gifters__empty">Henüz hediye yok</p>
      ) : (
        <ol className="top-gifters__list">
          {top.map((gifter, index) => (
            <li key={gifter.userId} className={`top-gifters__item top-gifters__item--${index + 1}`}>
              <span className="top-gifters__medal" aria-hidden="true">
                {MEDALS[index] ?? '•'}
              </span>
              <span className="top-gifters__name">{gifter.displayName}</span>
              <span className="top-gifters__amount">{formatTry(gifter.totalKurus)}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function GiftToast({ gift }: { gift: GiftEvent | null }): JSX.Element | null {
  const [hiddenId, setHiddenId] = useState<string | null>(null);

  useEffect(() => {
    if (!gift) return undefined;
    const timer = window.setTimeout(() => setHiddenId(gift.id), 4200);
    return () => window.clearTimeout(timer);
  }, [gift]);

  if (!gift || hiddenId === gift.id) return null;

  return (
    <div className="gift-toast" key={gift.id} role="status" aria-live="polite">
      <span className="gift-toast__icon" aria-hidden="true">
        🎁
      </span>
      <div className="gift-toast__body">
        <p className="gift-toast__title">
          {gift.userName} <span className="gift-toast__sep">·</span> {gift.giftName}{' '}
          <span className="gift-toast__count">x{gift.repeatCount}</span>
        </p>
        <p className="gift-toast__user">{formatTry(gift.totalKurus)}</p>
      </div>
    </div>
  );
}

export function Overlay(): JSX.Element {
  const [token] = useState<string | null>(() => readOverlayToken());
  const [isPortrait, setIsPortrait] = useState<boolean>(
    () => window.innerHeight > window.innerWidth,
  );
  const state = useOverlaySocket(token);

  useEffect(() => {
    const onResize = (): void => setIsPortrait(window.innerHeight > window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const orientation = state.settings?.overlay.orientation ?? 'auto';
  const layout: Layout =
    orientation === 'auto' ? (isPortrait ? 'vertical' : 'horizontal') : orientation;
  const accent = state.settings?.overlay.accentColor ?? '#22c55e';
  const totalKurus = state.session?.totalKurus ?? 0;
  const animatedTotal = useCountUp(totalKurus);
  const goalKurus = state.settings?.goalKurus ?? 0;
  const showGoal = goalKurus > 0;
  const isLive = state.serverConnection?.state === 'connected';

  if (!token) {
    return (
      <div className="overlay overlay--error" data-layout={layout}>
        <p>Overlay token bulunamadı.</p>
        <p className="overlay__small">Adres /overlay/&lt;token&gt; biçiminde olmalı.</p>
      </div>
    );
  }

  return (
    <div className="overlay" data-layout={layout} style={{ '--accent': accent } as CSSProperties}>
      <header className="overlay__header">
        <div className="overlay__brand-wrap">
          <LiveBadge connected={isLive} />
          <span className="overlay__brand">
            {state.settings?.overlay.title ?? 'TikTok Hediye Sayacı'}
          </span>
        </div>
        {(state.settings?.overlay.showConnectionStatus ?? true) ? (
          <ConnectionPill socket={state.socket} tiktok={state.serverConnection} />
        ) : null}
      </header>

      <section className="overlay__hero" aria-live="polite">
        <div className="overlay__total-block">
          <p className="overlay__label">Toplam bağış</p>
          <p className="overlay__total">{formatTry(animatedTotal)}</p>
          {showGoal ? <GoalBar totalKurus={totalKurus} goalKurus={goalKurus} /> : null}
        </div>

        <aside className="overlay__side">
          <TopGifters session={state.session} />
          {state.testTick > 0 ? (
            <p className="overlay__test">
              <span className="overlay__test-badge">TEST</span> Sayaç: {state.testTick}
            </p>
          ) : null}
        </aside>
      </section>

      <GiftToast gift={state.lastGift} />

      <footer className="overlay__footer">
        {state.error ?? (state.socket === 'open' ? '' : 'Bağlantı kuruluyor…')}
      </footer>
    </div>
  );
}
