# FAZ 6.1 — Güvenli LIVE Gözlem Runbook'u

Bu belge, TikTok LIVE bağlantısını **kullanıcı onayıyla ve salt-okunur gözlem** amacıyla test etmek için hazırlanmıştır. Gerçek bağlantı bu belgede otomatik olarak başlatılmaz.

## 1. Testin amacı

- Mevcut TikTok connector/connection manager'ın gerçek bir LIVE yayında durum geçişlerini gözlemlemek.
- Gelen olayların (özellikle hediye olaylarının) uygulama tarafından nasıl işlendiğini doğrulamak.
- Hata/yeniden bağlanma/kesinti durumlarının kullanıcıya güvenli biçimde yansıdığını görmek.

Bu test bir "hesap işlemi" değildir; uygulama kullanıcı adına hediye göndermez, yayın yönetmez veya TikTok hesabında değişiklik yapmaz.

## 2. Gereken ön koşullar

- `npm run typecheck`, `npm run lint`, `npm test`, `npm run build` yeşil.
- Uygulama yerelde çalışıyor (`npm start`).
- Admin paneli yalnızca `http://127.0.0.1:8787` üzerinden erişiliyor.
- Public overlay yalnızca `http://127.0.0.1:8788` üzerinde; admin portu tünellenmiyor.
- Ağ erişimi TikTok/Euler imzalama servislerine açık (anonim mod).
- Gözlem sırasında bilgisayar başında yetkili kullanıcı bulunuyor.

## 3. Kullanıcı tarafından sağlanması gereken yayıncı kullanıcı adı

- Yalnızca yayıncı **kullanıcı adı** gerekir (örn. `yayinci_adi`).
- Kullanıcı adı kullanıcı tarafından açıkça verilmeli.
- Şifre, oturum çerezi, erişim token'ı, e-posta, telefon numarası veya özel anahtar **istenmez ve girilmez**.

## 4. Gerçek bağlantı için açık kullanıcı onayı gerekliliği

- Gerçek LIVE bağlantısı yalnızca kullanıcı açıkça "bağlan" talimatı verdiğinde başlatılır.
- Kullanıcı onayı yoksa bağlantı denenmez.
- Yayıncının gerçekten LIVE olduğu kullanıcı tarafından doğrulanmalıdır.
- Test, izinli/size ait veya açık izin verilmiş bir hesapla yapılmalıdır.

## 5. Test öncesi yapılandırma kontrolü

- `.env` içinde gizli anahtar yoksa anonim mod kullanılacak; bu normaldir.
- `EULER_API_KEY` varsa değeri loglanmaz/ekrana yapıştırılmaz.
- `ALLOW_TEST_EVENTS` test fikstürleri için açık olabilir; gerçek gözlemde TEST ve gerçek olaylar ayrılır.
- `data/` dizini yedeklenebilir (opsiyonel, uygulama kapalıyken).

## 6. Bağlantı başlatma

1. Admin panelini aç: `http://127.0.0.1:8787`.
2. TikTok bağlantı kartına kullanıcı adını gir.
3. Kullanıcı onayı alındıktan sonra "Bağlan"a bas.
4. Durumun `connecting -> connected` geçişini gözle.

## 7. Bağlantı durumunu gözlemleme

Admin panelinde gözlemlenecek alanlar:

- Bağlantı durumu (`connecting/connected/reconnecting/disconnected/error`).
- Kullanıcı adı / roomId.
- Son hata.
- Kalıcı bağlantı metrikleri (deneme, başarı, yeniden bağlanma, imza/hız sınırı hataları).
- Bağlantı geçmişi.
- Sistem sağlık kartı.

Gözlem salt-okunurdur; panelden sadece mevcut bağlantı başlat/durdur kontrolü kullanılır.

## 8. Gelen olayların doğrulanması

- Gerçek hediye olayı geldiyse "olay gözlemlendi" olarak not edilir; gerçek bağış alındığı ayrıca iddia edilmez.
- Hediye olayı yoksa "olay gözlemlenmedi" yazılır.
- Olay sayısı, türü, yinelenen/geçersiz olay sayısı admin akışı/metrikleri üzerinden gözlemlenir.
- TEST olayları gerçek hediye olarak işaretlenmez; test paneli "TEST" kaynağını gösterir.
- Fixture/mock verileri gerçek veri deposuna karıştırılmaz.

## 9. Bağlantıyı güvenli biçimde kapatma

1. Gözlem bittiğinde "Bağlantıyı kes"e bas.
2. Durumun `disconnected` olduğundan emin ol.
3. Gerekirse uygulamayı `Ctrl+C` ile kapat.
4. Kapanışta tunnel/cloudflared süreçlerinin durduğu doğrulanır.

## 10. Hata durumunda izlenecek adımlar

- `RATE_LIMITED`: anonim imza kotası dolmuş olabilir; bekle, sık tekrar deneme.
- `SIGN_FAILED`: ağ/imzalama servisi hatası; hata mesajını not et, API anahtarını loglama.
- `ROOM_NOT_FOUND` / `OFFLINE`: kullanıcı adı veya yayın durumu yanlış olabilir.
- `RECONNECT_GAVE_UP`: bağlantı kesildi; kullanıcı onayıyla yeniden dene.
- Uygulama çökmesi olmamalı; olursa logdaki hata mesajını (token/anahtar içermeden) kaydet.

## 11. Test sonuçlarının raporlanması

Rapor şablonu:

- Tarih/saat:
- Yayıncı kullanıcı adı (gerekirse maskelenmiş):
- Kullanıcı onayı alındı mı: Evet/Hayır
- Bağlantı sonucu: connected / error / offline / timeout
- Gözlenen olay sayısı:
- Gözlenen hediye olayı: gözlemlendi / gözlemlenmedi
- Yeniden bağlanma sayısı:
- Son hata:
- Kapatma sonucu:
- Notlar:

## 12. Gerçek hediye olayı ile fixture olayının ayrımı

- **Fixture/mock:** `tests/fixtures/*` içindeki deterministik veriler; ağ yok; gerçek TikTok'a bağlanmaz; "mock" olarak adlandırılır.
- **Gerçek gözlem:** Kullanıcı onayı + canlı yayın + gerçek kullanıcı adı ile çalışır; sonuçlar "gözlemlendi/gözlemlenmedi" olarak raporlanır.
- Uygulama içinde TEST kaynaklı olaylar admin akışında `TEST` etiketiyle görünür ve gerçek toplama yazılmaz.
- Gerçek bağlantı yapılmadıysa raporda "gerçek bağlantı denenmedi" açıkça yazılır.
