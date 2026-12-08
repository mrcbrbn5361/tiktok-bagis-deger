# FAZ 5.2-A — bağlantı metrikleri ve resume ayarı

Bu belge gerçek LIVE testi hazırlığı için eklenen metrikleri ve ücretsiz kullanım
ayarını özetler. **Gerçek LIVE bağlantısı henüz test edilmemiştir.**

## Bağlantı metrikleri

Admin panelindeki "Bağlantı metrikleri" kartı şu değerleri gösterir
(`TikTokConnectionMetrics`):

| Alan                               | Anlam                                                                         |
| ---------------------------------- | ----------------------------------------------------------------------------- |
| `attempts`                         | Kullanıcı isteğiyle başlatılan bağlantı denemeleri                            |
| `successes`                        | İlk kez başarıyla kurulan bağlantılar                                         |
| `reconnects`                       | Yeniden bağlanma sonrası başarıyla kurulan bağlantılar                        |
| `reconnectAttempts`                | Başlatılan yeniden bağlanma denemeleri                                        |
| `signErrors`                       | İmzalama kaynaklı hatalar (`SIGN_FAILED`, `RATE_LIMITED`, `PREMIUM_REQUIRED`) |
| `rateLimitErrors`                  | Hız sınırına takılma sayısı                                                   |
| `lastError`                        | Son bağlantı hatası                                                           |
| `lastConnectedAt`                  | Son başarılı bağlantı zamanı                                                  |
| `activeSince` / `activeDurationMs` | Aktif bağlantının başlangıcı ve süresi                                        |

Sayaçlar sunucu oturumu içindir; diske yazılmaz. Aktif süre bağlantı sürerken
panelde saniye saniye hesaplanır. Metrikler `metrics` WebSocket mesajıyla ve
`/api/status` yanıtıyla yayınlanır.

## Resume ayarı

`TIKTOK_RECONNECT_RESUME` (true/false, 1/0) yeniden bağlanmada kayıp mesajların
imleçten tamamlanmasını kontrol eder:

- Tanımsız: connector varsayılanı (true).
- `true`: aradaki olaylar kaybolmaz, ancak bir yeniden bağlanma iki imza isteği harcayabilir.
- `false`: imza kotasından tasarruf edilir, ancak bağlantı kopukken gelen olaylar kaybolabilir.

API anahtarı zorunlu değildir; anonim ücretsiz limitler korunur.

## Gerçek LIVE testi

Yayında olan bir hesap bulunmadığından bağlantı testi yapılmamıştır. Paneldeki
"Gerçek LIVE testi adımları" listesi, yayın açıkken testin nasıl yapılacağını
gösterir. Sonuç: **gerçek LIVE testi bekleniyor**.
