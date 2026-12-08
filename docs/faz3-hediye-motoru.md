# FAZ 3 — hediye motoru ve TikTok connector

Bu belge FAZ 3'te eklenen hediye hattını ve connector araştırmasını özetler.
Gerçek TikTok LIVE bağlantısı bu ortamda **doğrulanmamıştır** (aşağıya bakın).

## Hediye hattı

`apps/server/src/gifts/engine.ts` içindeki `GiftEngine` şu sırayı uygular:

1. **Normalleştirme** — `giftId`, `userId`, `msgId`, `repeatCount`, `repeatEnd`,
   kullanıcı/hediye adları ve `diamondCount` savunmacı doğrulanır.
2. **Doğrulama** — eksik/bozuk olaylar `rejected` döner, uygulama çökmez.
3. **Yinelenen kontrolü** — `msgId` varsa sınırlı boyutta bir küme ile tekrar
   işlenmez (süreç yeniden başlayınca günlükteki kimliklerle beslenir).
4. **Seri kontrolü** — `repeatEnd=false` olan ara güncellemeler yalnızca izlenir;
   toplam artmaz.
5. **Fiyat eşleştirme** — fiyat yalnızca kullanıcının tanımladığı tablodan gelir.
   Diamond değeri **hiçbir zaman** TL'ye çevrilmez.
6. **Oturuma ekleme** — `repeatEnd=true` olayı `repeatCount × unitKurus` ile bir
   kez işlenir; `applyGiftToSession` mevcut toplamları günceller.
7. **Yayın** — `session`, `gift` ve `pending-gifts` mesajları admin ve overlay
   WebSocket'lerine gider.

Fiyatı tanımlanmamış hediyeler `data/pending-gifts.json` dosyasına yazılır ve
panelde "Eşleştirme bekleyen hediyeler" kartında görünür. Fiyat sonradan
tanımlandığında bekleyen hediye oturuma **yalnızca bir kez** işlenir. Oturum
sıfırlanınca bekleyen liste de temizlenir.

Tüm para değerleri tam sayı kuruştur (`MoneyKurus`); ondalıklı hesap yapılmaz.

## Connector karşılaştırması

|                            | `@tokioapp/connector` 0.2.2                                                                                                         | `tiktok-live-connector` 2.5.0                                                                                                      |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Lisans                     | MIT                                                                                                                                 | AGPL-3.0-only                                                                                                                      |
| Node                       | ≥24                                                                                                                                 | ≥20                                                                                                                                |
| Çalışma zamanı bağımlılığı | 1 (`ws`)                                                                                                                            | 6 (`ws`, `got`, `typed-emitter`, `tiktok-live-proto`, `@bufbuild/protobuf`, `tiktok-live-api-sdk`)                                 |
| Yeniden bağlanma           | Yerleşik: backoff + jitter, imleçten devam, `msgId` tekilleştirme                                                                   | Yok; `connect()` elle tekrar çağrılır                                                                                              |
| Hediye olayı               | `common.msgId`, `user.userId/nickname/displayId`, `giftId`, `gift.name`, `gift.diamondCount`, `repeatCount`, `repeatEnd`, `groupId` | `msgId`, `userId`, `uniqueId`, `nickname`, `giftId`, `giftName`, `diamondCount`, `repeatCount`, `repeatEnd`, `groupId`, `giftType` |
| Seri yardımcıları          | `isStreakable()`, `isStreakEnd()`                                                                                                   | README'deki `giftType === 1 && !repeatEnd` kuralı                                                                                  |
| İmzalama                   | Varsayılan `EulerSigner` (Euler Stream)                                                                                             | Euler Stream imza sunucusu                                                                                                         |

### Ücretsiz kullanım ve ücret riski

- İki connector de kimlik bilgisi istemeden **izleme** yapabilir; hediye göndermek
  veya hesap oturumu gerekmez.
- İmzalama için Euler Stream kullanılır. API anahtarı olmadan anonim, ücretsiz
  limitler geçerlidir; `@tokioapp/connector` belgelerine göre bu limit düşüktür
  (dakikada 5 imza isteği). Her bağlanma ve yeniden bağlanma denemesi bir imza
  isteğidir.
- API anahtarı isteğe bağlıdır ve ücretli planlara erişim sağlayabilir. Bu proje
  hiçbir ücretli servisi etkinleştirmez ve sizden ücret/abonelik istemez.
- Uygulama sizden TikTok şifresi, çerezi veya oturumu istemez.

## Gerçek bağlantının doğrulanma durumu

Bu çalışma ortamında canlı bir TikTok yayınına bağlanılmadı:

- Elimizde şu anda yayında olan bir kullanıcı adı yok.
- Gerçek hediye olayı görülmedi; entegrasyon **doğrulanmış sayılmaz**.
- Connector'ün sınıfı, hediye olayı alan eşlemesi ve seri mantığı birim testleriyle
  doğrulandı; ağ davranışı test edilmedi.

Gerçek test, `TIKTOK_USERNAME` tanımlıyken ve bir yayın açıkken ücretsiz anonim
limitlerle yapılabilir. O ana kadar panelde ve overlay'de yalnızca test sayacı ve
yerel veriler gösterilir.
