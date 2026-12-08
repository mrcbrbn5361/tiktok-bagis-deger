import type { GiftMessage } from '@tokioapp/connector';

import type { RawGiftEvent } from '../../apps/server/src/gifts/engine.js';

/**
 * Deterministik mock/fixture verileri.
 * GERÇEK TikTok verisi değildir; yalnızca sözleşme/test amaçlıdır.
 */
export const fixtureGiftMessage: GiftMessage = {
  common: {
    method: 'WebcastGiftMessage',
    msgId: 'mock-msg-1001',
    roomId: 'mock-room-1',
    createTime: '1767225600000',
    isShowMsg: true,
  },
  user: {
    userId: 'mock-user-1',
    nickname: 'MockUser',
    displayId: 'mockuser',
    badgeList: [],
  },
  giftId: '5655',
  repeatCount: 1,
  repeatEnd: true,
  comboCount: 1,
  groupId: 'mock-group-1',
  gift: {
    id: '5655',
    name: 'Rose',
    diamondCount: 1,
    type: 1,
    describe: 'Mock rose',
    combo: true,
  },
  isFirstSent: true,
  toMemberId: '0',
  toMemberNickname: '',
};

export const fixtureRawGift: RawGiftEvent = {
  msgId: 'mock-msg-1001',
  giftId: '5655',
  giftName: 'Rose',
  diamondCount: 1,
  repeatCount: 1,
  repeatEnd: true,
  userId: 'mock-user-1',
  userName: 'MockUser',
  receivedAt: '2026-01-01T00:00:00.000Z',
};

export const fixtureDuplicateGift: RawGiftEvent = {
  ...fixtureRawGift,
};

export const fixtureInvalidGift: RawGiftEvent = {
  msgId: 'mock-invalid-1',
  giftId: '',
  giftName: 'Broken',
  repeatCount: 1,
  repeatEnd: true,
  userId: 'mock-user-1',
  userName: 'MockUser',
};

export const fixtureMalformedGift = {
  msgId: 'mock-malformed-1',
  giftId: '5655',
  repeatCount: 'not-a-number',
  repeatEnd: 'yes',
  userId: null,
} as unknown as RawGiftEvent;

export const fixtureStreamEnd = { action: 'end' as const };
export const fixtureDisconnectError = new Error('mock disconnected');
