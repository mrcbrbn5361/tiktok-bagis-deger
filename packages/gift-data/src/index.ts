import type { IsoTimestamp } from '@tiktok-gift-counter/shared';

export type GiftCatalogSource = 'tiktok-room' | 'tiktok-region' | 'manual';

export interface GiftCatalogEntry {
  giftId: string;
  name: string;
  diamondCount: number | null;
  imageUrl: string | null;
  source: GiftCatalogSource;
  updatedAt: IsoTimestamp | null;
}

export interface GiftCatalog {
  version: 1;
  entries: Readonly<Record<string, GiftCatalogEntry>>;
}

/**
 * FAZ 2'de katalog boştur. Gerçek hediye verisi ancak canlı TikTok bağlantısı
 * kurulduğunda (FAZ 3) doldurulur; uydurma hediye kayıtları eklenmez.
 */
export const EMPTY_GIFT_CATALOG: GiftCatalog = {
  version: 1,
  entries: {},
};

export function getGiftEntry(catalog: GiftCatalog, giftId: string): GiftCatalogEntry | null {
  return catalog.entries[giftId] ?? null;
}

export function upsertGiftEntry(catalog: GiftCatalog, entry: GiftCatalogEntry): GiftCatalog {
  return {
    version: 1,
    entries: {
      ...catalog.entries,
      [entry.giftId]: entry,
    },
  };
}
