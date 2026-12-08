# FAZ 5.3 — Kalıcı Veri, Oturum Arşivi ve Dayanıklılık

Bu belge FAZ 5.3 kapsamında eklenen kalıcı veri, oturum arşivi, tek örnek kilidi,
bağlantı/tünel dayanıklılığı ve admin paneli genişletmelerini özetler.

## Yeni veri dizini yapısı

`DATA_DIR` (varsayılan `./data`) altında:

- `settings.json` — uygulama ayarları.
- `gift-prices.json` — hediye fiyat tablosu.
- `pending-gifts.json` — eşleştirme bekleyen hediyeler.
- `session.json` — aktif oturum özeti (çökme sonrası kurtarma için kalır).
- `connection-metrics.json` — kalıcı bağlantı sayaçları ve geçmişi.
- `tunnel-history.json` — tünel durum geçmişi.
- `app.lock` — tek örnek kilidi (PID/başlangıç zamanı).
- `tunnel-runtime.json` — çalışan cloudflared PID bilgisini geçici tutar (sadece tespit için).
- `sessions/current.jsonl` — aktif oturum hediye günlüğü (eklemeli).
- `sessions/<sessionId>.json` — arşivlenmiş oturum kaydı.

Notlar:

- JSON yazımları atomiktir (`.tmp` + rename).
- Bozuk `connection-metrics.json` / `tunnel-history.json` / arşiv dosyaları açılışı engellemez; varsayılan/atlanır.
- Hassas bilgiler (overlay token, Euler API anahtarı, çerez/şifre) bu dosyalara yazılmaz.

## Oturum arşivi çalışma mantığı

- Aktif oturum `session.json` içindedir; uygulama yeniden başlasa da korunur.
- Manuel "Oturumu sıfırla" işleminde, oturumda veri varsa önce `sessions/<sessionId>.json` arşivi yazılır, sonra yeni boş oturum oluşturulur.
- Aynı `sessionId` için arşiv dosyası zaten varsa tekrar yazılmaz (çift arşivleme engeli).
- Arşiv kayıtları yalnızca yeni dosya olarak yazılır; mevcut arşiv dosyaları üzerine yazılmaz.
- Boş oturumlar (hediye/toplam/gönderen yok) gereksiz arşiv oluşturmaz.
- TEST kaynaklı olaylar oturum toplamına/günlüğüne/pending listesine yazılmadığı için arşive de girmez.

Arşiv kaydı alanları: session özeti, bitiş zamanı, bitiş nedeni, TikTok kullanıcı adı,
roomId, bağlantı durumu, benzersiz gönderen sayısı, ilk 5 gönderen, hediye dağılımı.

## Tek örnek kilidi

- Kilit dosyası: `DATA_DIR/app.lock`.
- İçerik: PID, başlangıç zamanı, hostname, dataDir.
- İkinci süreç aynı `dataDir` için başlarken kilidi okur; PID canlıysa anlaşılır hata verir ve veri dosyalarına yazmaz.
- PID canlı değilse/bozuksa kilit eski sayılır ve güvenli şekilde yeniden alınır.
- Kilit alma `wx` (exclusive create) ile yarış koşullarına karşı korunur.
- Normal kapanışta kilit yalnızca kendi PID'si eşleşiyorsa silinir.

## Bağlantı metriklerinin kalıcılığı

`connection-metrics.json` şunları tutar:

- Toplam deneme/başarılı bağlantı/yeniden bağlanma/imza hatası/hız sınırı.
- Son bağlantı zamanı, son kesilme zamanı, son hata, son kullanıcı adı, son roomId.
- Son kesilme nedeni.
- Toplam bağlı kalma süresi (ms).
- Sınırlı bağlantı geçmişi (`history`, son 300 kayıt).

Yazım davranışı:

- Bellekte güncellenir; disk yazımı kısa aralıklarla (throttle) ve kapanışta zorlanır.
- Yüksek frekanslı olaylarda her olay ayrı disk yazımı yapmaz.

## Cloudflare Tunnel dayanıklılığı

- Tünel yalnızca `http://127.0.0.1:<PUBLIC_PORT>` hedefine açılır; admin portu tünellenmez.
- Uygulama yeniden başladığında eski Quick Tunnel URL'si bellekte taşınmaz; durum `stopped` başlar.
- Beklenmedik `cloudflared` çıkışında sınırlı yeniden başlatma vardır (varsayılan 3).
- Tünel durum geçmişi `tunnel-history.json` içinde tutulur (son 200 kayıt).
- Kapanışta tünel süreci durdurulur.
- Uygulama başlangıcında son bilinen tünel PID'si (`tunnel-runtime.json`) kontrol edilir; canlı süreç varsa uyarı loglanır (güvenli tespit, kör sonlandırma yok).

## Yeni/ilgili API uçları (yalnızca admin)

- `GET /api/sessions` — arşiv özeti listesi.
- `GET /api/sessions/export` — JSON dışa aktarma.
- `GET /api/sessions/:id` — arşiv detayı.
- `GET /api/connection/history` — kalıcı metrikler + geçmiş.
- `GET /api/system/health` — sistem sağlık durumu.
- `GET /api/tunnel/history` — tünel durumu + geçmiş.

Public portta bu uçlar yoktur. Admin mutasyon uçları loopback Origin kontrolünü korur.

## Yeni ortam değişkenleri

- `CLOUDFLARED_PATH` — cloudflared yürütülebilir yolu (opsiyonel).

## Yedekleme ve kurtarma

- Yedek için `DATA_DIR` klasörünü kopyalayın (uygulama kapalıyken tercih edilir).
- Kurtarma için yedek `DATA_DIR` içeriğini aynı yola geri koyun.
- Bozuk metrik/tünel geçmişi dosyası uygulamayı durdurmaz; yeni varsayılanla devam eder.
- Aktif oturum için `session.json` ve `sessions/current.jsonl` birlikte korunmalıdır.

## Bilinen riskler

- Gerçek TikTok LIVE bağlantısı/hediyesi bu ortamda doğrulanmadı (yalnızca yerel/test fikstürleri).
- `@tokioapp/connector` 0.x olduğu için upstream kırılmaları mümkündür.
- Quick Tunnel URL'si her başlatmada değişir ve Cloudflare erişimi gerekir.
- Tek örnek kilidi aynı `dataDir` içindir; farklı `dataDir` ile iki süreç yine açılabilir.
- Tünel yeniden başlatma sınırlıdır; uzun ağ kesintilerinde manuel müdahale gerekebilir.
