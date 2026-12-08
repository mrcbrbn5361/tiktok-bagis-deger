/**
 * Token iki biçimde okunur:
 * - Üretim: /overlay/<token>
 * - Geliştirme (Vite 5174): /?token=<token>
 */
export function readOverlayToken(): string | null {
  const fromQuery = new URLSearchParams(window.location.search).get('token');
  if (fromQuery) return fromQuery;

  const segments = window.location.pathname.split('/').filter(Boolean);
  if (segments[0] === 'overlay' && segments[1]) return segments[1];

  return null;
}
