import {
  assertKurus,
  type GiftEvent,
  type GifterTotal,
  type SessionSummary,
} from '@tiktok-gift-counter/shared';

export function applyGiftToSession(session: SessionSummary, gift: GiftEvent): SessionSummary {
  const previous = session.gifters[gift.userId];
  const gifter: GifterTotal = {
    userId: gift.userId,
    displayName: gift.userName,
    totalKurus: assertKurus((previous?.totalKurus ?? 0) + gift.totalKurus, 'Gönderen toplamı'),
    giftCount: (previous?.giftCount ?? 0) + 1,
  };

  return {
    ...session,
    totalKurus: assertKurus(session.totalKurus + gift.totalKurus, 'Oturum toplamı'),
    giftCount: session.giftCount + 1,
    gifters: {
      ...session.gifters,
      [gift.userId]: gifter,
    },
  };
}
