/**
 * Para değerleri her zaman kuruş cinsinden tam sayıdır.
 * Örnek: 1234 kuruş = 12,34 TL.
 */
export type MoneyKurus = number;

const TRY_FORMATTER = new Intl.NumberFormat('tr-TR', {
  style: 'currency',
  currency: 'TRY',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function assertKurus(value: number, label = 'Tutar'): MoneyKurus {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(`${label} negatif olmayan bir tam sayı (kuruş) olmalıdır: ${value}`);
  }
  return value;
}

export function formatTry(kurus: MoneyKurus): string {
  return TRY_FORMATTER.format(assertKurus(kurus) / 100);
}

/**
 * Türkçe biçimlendirilmiş TL metnini kuruşa çevirir.
 * "1.234,56" -> 123456, "12,50" -> 1250, "12.50" -> 1250.
 */
export function parseTryToKurus(input: string): MoneyKurus {
  const cleaned = input.trim().replace(/₺/g, '').replace(/\s/g, '');
  if (!cleaned) {
    throw new Error('Tutar boş olamaz');
  }
  if (!/^\d[\d.,]*$/.test(cleaned)) {
    throw new Error(`Geçersiz tutar: ${input}`);
  }

  let normalized: string;
  if (cleaned.includes(',')) {
    // Türkçe biçim: nokta binlik ayırıcı, virgül ondalık ayırıcı.
    normalized = cleaned.replace(/\./g, '').replace(',', '.');
  } else if (/^\d{1,3}(\.\d{3})+$/.test(cleaned)) {
    // Yalnızca nokta var ve binlik gruplama gibi görünüyor: "1.234" -> 1234 TL.
    normalized = cleaned.replace(/\./g, '');
  } else {
    // "12.50" gibi ondalık nokta kullanımı.
    normalized = cleaned;
  }

  const value = Number(normalized);
  if (!Number.isFinite(value) || value < 0) {
    throw new Error(`Geçersiz tutar: ${input}`);
  }
  return assertKurus(Math.round(value * 100));
}
