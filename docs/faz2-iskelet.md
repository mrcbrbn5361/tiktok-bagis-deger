# FAZ 2 iskeleti

Bu belge FAZ 2'de kurulan temel altyapıyı özetler. Gerçek TikTok bağlantısı,
Cloudflare Tunnel ve hediye algılama bu fazda yoktur.

## Portlar ve dinleyiciler

| Sunucu         | Adres            | Amaç                                                    |
| -------------- | ---------------- | ------------------------------------------------------- |
| Admin          | `127.0.0.1:8787` | React paneli, ayar API'si, yönetici WebSocket'i         |
| Public overlay | `127.0.0.1:8788` | Token korumalı overlay sayfası ve salt okunur WebSocket |

Her iki dinleyici de yalnızca loopback adresine bağlanır. Public sunucu tünele
açılmak üzere tasarlanmıştır; admin sunucusu asla tünellenmez.

## Çalışma akışı

1. Node süreci iki Fastify sunucusunu başlatır.
2. `AppState` ayarları, hediye fiyatlarını ve oturumu JSON dosyalarından yükler.
3. Admin paneli `/api/status` ile durumu alır ve `/ws` üzerinden canlı güncelleme dinler.
4. Overlay `/overlay/<token>` altından yüklenir ve aynı kökenden `/ws?token=...` ile bağlanır.
5. Test sayacı yalnızca WebSocket yayınını denemek içindir; TL toplamına etki etmez.

## Depolama

Varsayılan veri dizini `./data` (depo içinde, `.gitignore` kapsamında):

- `settings.json` — overlay ve hedef ayarları
- `gift-prices.json` — hediye kimliği → kuruş
- `session.json` — güncel oturum özeti
- `sessions/current.jsonl` — eklemeli hediye günlüğü

Yazma işlemi geçici dosya + `fsync` + atomik `rename` ile yapılır. Para değerleri
kuruş cinsinden tam sayıdır.

## Güvenlik modeli

- Admin ve public sunucular ayrı portlarda, ikisi de `127.0.0.1` üzerinde.
- Public overlay yolu ve WebSocket bağlantısı rastgele token ister.
- Token sabit zamanlı karşılaştırılır; geçersiz overlay isteği 404 döner.
- Public WebSocket salt okunurdur: yalnızca `ping` kabul edilir.
- Admin WebSocket ve mutasyon API'leri loopback Origin kontrolü yapar.
- Admin API'de bilinmeyen JSON alanları reddedilir, gövde boyutu sınırlıdır.
- Token loglara yazılmaz.

## Bilinen sınırlar

- TikTok bağlantısı yoktur; `@tokioapp/connector` henüz kurulmadı.
- Cloudflare Tunnel yoktur.
- Overlay'de gerçek hediye verisi yoktur; yalnızca test sayacı vardır.
- JSON depolama tek kullanıcılı yerel kullanım içindir; çoklu süreç kilidi yoktur.

## Komutlar

```powershell
npm install
npm run typecheck
npm run build
npm test
npm run dev
```
