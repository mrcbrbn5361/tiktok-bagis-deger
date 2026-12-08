/**
 * Kullanıcının yazdığı TikTok kullanıcı adını doğrular ve sadeleştirir.
 * `@ad`, düz `ad` ve `https://www.tiktok.com/@ad/live` biçimleri kabul edilir.
 * Geçersiz girdi açıklayıcı bir hata fırlatır; çağıran bunu 400 yanıtına çevirir.
 */
export function normalizeTikTokUsername(input: unknown): string {
  if (typeof input !== 'string') {
    throw new Error('TikTok kullanıcı adı metin olmalı');
  }

  let value = input.trim();
  if (!value) {
    throw new Error('TikTok kullanıcı adı boş olamaz');
  }

  const urlMatch = value.match(
    /^(?:https?:\/\/)?(?:www\.|m\.)?tiktok\.com\/@?([^/?#\s]+)(?:[/?#].*)?$/i,
  );
  if (urlMatch?.[1]) {
    value = urlMatch[1];
  }

  value = value.replace(/^@+/, '');

  if (value.length > 64) {
    throw new Error('TikTok kullanıcı adı en fazla 64 karakter olabilir');
  }
  if (!/^[A-Za-z0-9_.]+$/.test(value)) {
    throw new Error('TikTok kullanıcı adı yalnızca harf, rakam, nokta ve alt çizgi içerebilir');
  }

  return value;
}
