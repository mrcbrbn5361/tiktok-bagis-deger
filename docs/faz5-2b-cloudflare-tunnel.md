# FAZ 5.2-B — Cloudflare Quick Tunnel ve overlay

Bu belge, overlay'i yerel ağ dışına çıkarmak için kullanılan Cloudflare Quick
Tunnel'ı ve yenilenen overlay arayüzünü özetler.

## Tünel mimarisi

- `apps/server/src/tunnel/cloudflare-tunnel.ts` içindeki `CloudflareTunnel`,
  `cloudflared tunnel --url http://127.0.0.1:8788 --no-autoupdate` sürecini yönetir.
- Yalnızca **public overlay sunucusu (8788)** tünellenir. Admin sunucusu (8787)
  yapıcıda `forbiddenPort` ile reddedilir; hiçbir koşulda tünellenmez.
- Süreç çıktısındaki HTTPS adresi yalnızca `https://*.trycloudflare.com` biçimindeyse
  kabul edilir; `http`, yabancı alan adı, kimlik bilgisi veya standart dışı port reddedilir.
- URL her başlatmada **değişir**; paneldeki adres her seferinde güncellenmelidir.
- Beklenmedik süreç çıkışında sınırlı sayıda yeniden başlatma denenir; sınır aşılınca
  durum `error` olur. Kullanıcı durdurduğunda veya uygulama kapandığında süreç sonlandırılır.
- Tünel durumu `tunnel` WebSocket mesajıyla **yalnızca admin** istemcisine gönderilir.

## Güvenlik

- Overlay token koruması tünel üzerinden de geçerlidir; geçersiz token 404 döner.
- Public WebSocket token doğrulaması bağlantı yükseltmesinden önce yapılır.
- Public WebSocket salt okunurdur (yalnızca ping).
- Tünel durumu ve overlay URL'si (token içerir) public istemciye gönderilmez.
- Admin API ve admin WebSocket public porta taşınmaz.
- İstek URL'leri loglanmaz; token loglara yazılmaz.

## cloudflared kurulumu

Makinede `cloudflared` yoksa:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/install-cloudflared.ps1
```

Betik sabit sürümü (`2026.8.2`) indirir, SHA256 özetini doğrular ve
`tools/cloudflared.exe` olarak kaydeder (depo tarafından yok sayılır). Sunucu bu
dosyayı proje kökünde arar; `CLOUDFLARED_PATH` ile başka bir yol verilebilir.

## Overlay özellikleri

- Büyük, animasyonlu TL toplam sayacı.
- Son gelen hediye bildirimi (gönderen, hediye adı, adet, TL değeri).
- Hedef ilerleme çubuğu.
- En çok hediye gönderenler listesi.
- TikTok ve WebSocket bağlantı durumu.
- Şeffaf arka plan, 1920×1080 ve 1080×1920 için ölçeklenen `vmin` tabanlı düzen.
- TEST olayları gerçek hediye olarak gösterilmez; yalnızca ayrı ve etiketli sayaç görünür.

## LIVE Studio / OBS

Yerel adres: `http://127.0.0.1:8788/overlay/<token>`
HTTPS adres: admin panelindeki “Cloudflare tüneli” kartı.

LIVE Studio'da sahneye Link/Web kaynağı eklenir, adres yapıştırılır, çözünürlük
1920×1080 (yatay) veya 1080×1920 (dikey) seçilir. OBS'de Browser kaynağı kullanılır.
Overlay arka planı şeffaftır.

> **LIVE Studio üzerinde gerçek test yapılmadı**; bu adımlar doğrulanmış bir
> kurulum iddiası değildir.

## Doğrulama (bu makinede)

Gerçek Quick Tunnel açılarak:

- HTTPS taban adresi süreç çıktısından yakalandı ve birkaç saniye içinde erişilebilir oldu.
- `/overlay/<doğru token>` tünel üzerinden **200**, yanlış token **404**.
- `/api/status` tünel üzerinden **404** (admin API açık değil).
- `wss://.../ws?token=...` bağlantısı `hello` / `overlay` aldı; yanıt token içermedi.
- Tokensiz `wss://.../ws` bağlantısı yükseltme aşamasında **401** ile reddedildi.
- Tünel durdurulduğunda `cloudflared` süreci sonlandı.
- Her başlatmada farklı bir HTTPS adresi üretildi.

## Gerçek TikTok LIVE testi

Hâlâ **bekleniyor**: ortamda yayında olan bir hesap bulunmadığından TikTok LIVE
bağlantısı ve gerçek hediye olayı doğrulanmadı.
