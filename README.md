# TikTok Hediye Sayacı

TikTok LIVE yayınlarındaki hediyeleri algılayıp kullanıcı tanımlı TL değerleriyle
hesaplayan ve TikTok LIVE Studio üzerinde overlay olarak gösteren ücretsiz,
yerel çalışan bir uygulama.

> **Durum: FAZ 5.3 (kalıcı metrikler + oturum arşivi + dayanıklılık) uygulandı; gerçek TikTok LIVE testi bekleniyor.**
> Bağlantı admin panelinden başlatılır ve kesilir. Quick Tunnel gerçek bir HTTPS adresiyle
> doğrulanmıştı; gerçek hediye olayı hâlâ gözlemlenmedi. Ayrıntılar:
> [`docs/faz5-3-kalici-veri-ve-dayaniklilik.md`](docs/faz5-3-kalici-veri-ve-dayaniklilik.md).

## Ücretsiz kullanım notu

- Bu proje ücretsiz olarak paylaşılır.
- Resmi TikTok ürünü değildir; TikTok tarafındaki değişiklikler nedeniyle bağlayıcı/özellikler zamanla çalışmayabilir.
- Şifre, çerez veya erişim token'ı istenmez.
- Destek/güncelleme garantisi yoktur; kullanım sorumluluğu kullanıcıya aittir.

## Gereksinimler

- Windows 10/11 (64-bit)
- Node.js 24 veya üzeri
- npm 11 veya üzeri
- Cloudflare tüneli için `cloudflared` (ücretsiz; `scripts/install-cloudflared.ps1` ile indirilebilir)

## Hızlı başlangıç

```powershell
npm install
npm run build
npm test
npm start
```

`npm start` sonrası:

- Admin paneli: <http://127.0.0.1:8787>
- Public overlay sunucusu: <http://127.0.0.1:8788>

Overlay adresi token içerir ve admin panelinde gösterilir. Token olmadan overlay
erişimi reddedilir.

## Cloudflare Quick Tunnel

Admin panelindeki “Cloudflare tüneli” kartından başlatılır. Quick Tunnel
ücretsizdir, Cloudflare hesabı ve özel alan adı gerektirmez; yalnızca public
overlay sunucusunu (8788) tüneller. Admin paneli (8787) hiçbir koşulda tünellenmez.

- HTTPS adresi her başlatmada **değişir** (`https://<rastgele>.trycloudflare.com`).
- `cloudflared` PATH'te yoksa `scripts/install-cloudflared.ps1` sabit sürümü indirip
  SHA256 ile doğrular ve `tools/cloudflared.exe` olarak kaydeder.
- Overlay token koruması tünel üzerinden de geçerlidir.

## LIVE Studio / OBS kurulumu

1. Uygulamayı başlatın: `npm start`.
2. Admin panelinde overlay token'ını kopyalayın (Overlay kartı).
3. Yerel kullanım için: `http://127.0.0.1:8788/overlay/<token>`.
4. Uzak/HTTPS kullanım için: Cloudflare tünelini başlatın ve karttaki
   “Overlay (HTTPS)” adresini kopyalayın.
5. TikTok LIVE Studio'da sahneye **Link/Web** kaynağı ekleyip adresi yapıştırın.
6. Çözünürlüğü yatay için 1920×1080, dikey için 1080×1920 seçin.
7. Overlay'in arka planı şeffaftır; sahne üzerine doğrudan bindirilir.
8. OBS'de aynı adresi **Browser** kaynağı olarak kullanabilirsiniz.

> Not: LIVE Studio üzerinde gerçek bir test yapılmadı; bu talimatlar doğrulanmış
> kurulum iddiası değildir. Tünel adresi değiştiğinde kaynaktaki adresi güncelleyin.

Geliştirme için üç süreci ayrı pencerelerde başlatmak üzere:

```powershell
npm run dev
```

## Proje yapısı

```text
apps/server       Fastify API, WebSocket, yerel depolama, hediye motoru
apps/admin        React + Vite kontrol paneli
apps/overlay      React + Vite overlay
packages/shared   Ortak tipler, para yardımcıları, WS sözleşmesi
packages/gift-data Hediye kataloğu (henüz boş)
scripts           Geliştirme yardımcıları
tests             Vitest birim ve entegrasyon testleri
docs              Mimari ve faz notları
```

## Komutlar

| Komut               | Açıklama                                           |
| ------------------- | -------------------------------------------------- |
| `npm run typecheck` | Tüm çalışma alanlarında TypeScript kontrolü        |
| `npm run build`     | Paylaşılan paketler, sunucu ve iki Vite uygulaması |
| `npm test`          | Vitest testleri                                    |
| `npm run lint`      | ESLint                                             |
| `npm run format`    | Prettier                                           |
| `npm run dev`       | Sunucu + admin + overlay geliştirme süreçleri      |
| `npm start`         | Derlenmiş sunucuyu başlatır                        |

Cloudflared kurulumu (gerekirse):

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/install-cloudflared.ps1
```

## Lisans

Henüz belirlenmedi.
