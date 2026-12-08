# FAZ 4 — gerçek TikTok LIVE entegrasyonu

Bu belge admin panelinden yönetilen gerçek TikTok LIVE bağlantısını özetler.
**Canlı bir yayına bağlanılarak gerçek hediye olayı henüz doğrulanmamıştır.**

## Bağlantı akışı

1. Admin panelindeki "TikTok bağlantısı" kartına kullanıcı adı yazılır
   (`@ad`, düz `ad` veya `https://www.tiktok.com/@ad/live`).
2. `POST /api/tiktok/connect` isteği `TikTokConnectionManager.start()` çağırır.
3. Kullanıcı adı doğrulanır; geçersizse `400` döner ve connector hiç oluşturulmaz.
4. `TokioConnectorProvider`, `@tokioapp/connector` ile bağlanır.
5. Bağlantı durumu `status` WebSocket mesajıyla panele, hediye olayları
   `gift-feed` mesajıyla canlı akışa gider.
6. "Kes" düğmesi `POST /api/tiktok/disconnect` çağırır; dinleyiciler kaldırılır
   ve connector kapatılır.

Bağlantı **yalnızca kullanıcı açıkça başlattığında** kurulur; sunucu açılışında
otomatik bağlanılmaz.

## Yönetim uçları (yalnızca 127.0.0.1:8787)

| Uç                            | Amaç                                    |
| ----------------------------- | --------------------------------------- |
| `GET /api/tiktok/status`      | Bağlantı durumu                         |
| `POST /api/tiktok/connect`    | `{ "username": "..." }` ile bağlan      |
| `POST /api/tiktok/disconnect` | Bağlantıyı kes                          |
| `POST /api/test/gift`         | Panelde TEST kaynaklı yapay hediye üret |

Test hediyesi gerçek TikTok verisi değildir; akışta `TEST` olarak işaretlenir ve
oturum toplamına, günlüğe veya bekleyen hediyelere işlenmez.
`ALLOW_TEST_EVENTS=false` ise uç `403` döner.

## Hediye olayları

Connector'ün `GiftMessage` alanları `toRawGiftEvent()` ile normalize edilir:

| Alan                        | Kaynak                                              |
| --------------------------- | --------------------------------------------------- |
| `msgId`                     | `common.msgId`                                      |
| `giftId`                    | `giftId`                                            |
| `giftName`                  | `gift.name`                                         |
| `diamondCount`              | `gift.diamondCount`                                 |
| `repeatCount` / `repeatEnd` | doğrudan alanlar                                    |
| `userId` / `userName`       | `user.userId` / `user.nickname` (yoksa `displayId`) |

Olaylar `GiftEngine.process()` hattına girer: fiyat tanımlıysa TL toplamı
güncellenir, değilse bekleyen hediyelere eklenir. Diamond değeri hiçbir zaman
TL'ye çevrilmez.

## Yeniden bağlanma

Yeniden bağlanma `@tokioapp/connector`'ın kendi mekanizmasıyla yapılır
(backoff + jitter, imleçten devam, `msgId` tekilleştirme). Uygulama yeniden
bağlanma olaylarında **yeni bir `connect()` çağrısı yapmaz**. Bağlantı kesilince
provider'ın tüm olay dinleyicileri kaldırılır; ikinci bir bağlantı açılırsa eski
dinleyiciler taşınmaz.

## Ücretsiz kullanım ve imzalama

- İzleme için TikTok şifresi/çerezi gerekmez.
- İmzalama Euler Stream üzerinden yapılır; API anahtarı yoksa anonim ücretsiz
  limitler geçerlidir (dakikada 5 imza isteği).
- Her bağlanma ve yeniden bağlanma denemesi bir imza isteğidir. Hız sınırında
  connector bekler; uygulama sürekli istek göndermez.
- Ücretli plan etkinleştirilmez; `EULER_API_KEY` tanımlanmadıkça ücret riski yoktur.

## Doğrulama durumu

- Birim/entegrasyon testleri: bağlantı başlatma, kesme, geçersiz kullanıcı adı,
  connector hatası, olay normalizasyonu, motora aktarım, fiyatsız/seri/yinelenen
  hediye, yeniden bağlanma durumu, dinleyici temizliği, kapanış.
- **Gerçek LIVE bağlantısı test edilmedi:** ortamda yayında olan bir kullanıcı
  bulunmadığından gerçek hediye olayı gözlemlenemedi.
- Gerçek test, yayında olan bir hesabın kullanıcı adıyla ve ücretsiz anonim
  limitlerle panelden yapılabilir.
