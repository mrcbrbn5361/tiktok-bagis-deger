import type { MoneyKurus, OverlaySettings } from '@tiktok-gift-counter/shared';

export interface SettingsPatch {
  overlay?: Partial<OverlaySettings>;
  goalKurus?: MoneyKurus;
}

export interface GiftPriceInput {
  giftId: string;
  giftName: string;
  unitKurus: MoneyKurus;
}
