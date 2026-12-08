import { describe, expect, it } from 'vitest';

import { assertKurus, formatTry, parseTryToKurus } from '@tiktok-gift-counter/shared';

describe('para yardımcıları', () => {
  it('kuruşu Türkçe TL biçiminde gösterir', () => {
    const formatted = formatTry(123456);
    expect(formatted).toContain('1.234,56');
  });

  it('Türkçe ve noktalı girdileri kuruşa çevirir', () => {
    expect(parseTryToKurus('1.234,56')).toBe(123456);
    expect(parseTryToKurus('12,50')).toBe(1250);
    expect(parseTryToKurus('12.50')).toBe(1250);
    expect(parseTryToKurus('1.234')).toBe(123400);
    expect(parseTryToKurus('₺ 0,01')).toBe(1);
  });

  it('geçersiz ve negatif tutarları reddeder', () => {
    expect(() => assertKurus(1.5)).toThrow(RangeError);
    expect(() => assertKurus(-1)).toThrow(RangeError);
    expect(() => assertKurus(Number.NaN)).toThrow(RangeError);
    expect(() => parseTryToKurus('abc')).toThrow();
    expect(() => parseTryToKurus('-5')).toThrow();
  });
});
