import { randomUUID } from 'node:crypto';

import type { GiftFeedItem, GiftFeedSource } from '@tiktok-gift-counter/shared';

import type { GiftEngineOutcome } from './engine.js';

/**
 * Motor sonucunu panel akışındaki tek bir kayda çevirir.
 * Seri ara güncellemeleri (ignored) akışa girmez; bunlar zaten toplamı değiştirmez.
 */
export function toFeedItem(
  outcome: GiftEngineOutcome,
  source: GiftFeedSource,
  processedAt: string,
): GiftFeedItem | null {
  switch (outcome.kind) {
    case 'counted':
      return {
        id: outcome.gift.id,
        status: 'counted',
        source,
        giftId: outcome.gift.giftId,
        giftName: outcome.gift.giftName,
        userId: outcome.gift.userId,
        userName: outcome.gift.userName,
        repeatCount: outcome.gift.repeatCount,
        diamondCount: outcome.diamondCount,
        unitKurus: outcome.gift.unitKurus,
        totalKurus: outcome.gift.totalKurus,
        reason: null,
        receivedAt: outcome.gift.receivedAt,
        processedAt,
      };
    case 'pending':
      return {
        id: outcome.gift.msgId,
        status: 'pending',
        source,
        giftId: outcome.gift.giftId,
        giftName: outcome.gift.giftName,
        userId: outcome.gift.userId,
        userName: outcome.gift.userName,
        repeatCount: outcome.gift.repeatCount,
        diamondCount: outcome.gift.diamondCount,
        unitKurus: null,
        totalKurus: null,
        reason: null,
        receivedAt: outcome.gift.receivedAt,
        processedAt,
      };
    case 'rejected':
      return {
        id: `rejected-${randomUUID()}`,
        status: 'rejected',
        source,
        giftId: null,
        giftName: null,
        userId: null,
        userName: null,
        repeatCount: null,
        diamondCount: null,
        unitKurus: null,
        totalKurus: null,
        reason: outcome.reason,
        receivedAt: processedAt,
        processedAt,
      };
    case 'ignored':
      return null;
  }
}
