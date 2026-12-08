/**
 * Yönetici arayüzü yalnızca yerel makineden (loopback) erişilebilir olmalıdır.
 * Origin başlığı yoksa istek tarayıcı dışı bir istemciden geliyordur; buna izin verilir,
 * çünkü port zaten 127.0.0.1'e bağlıdır.
 */
export function isLoopbackOrigin(origin: string | undefined): boolean {
  if (!origin) return true;
  if (origin === 'null') return false;

  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    return false;
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
  return ['127.0.0.1', 'localhost', '[::1]', '::1'].includes(url.hostname);
}
