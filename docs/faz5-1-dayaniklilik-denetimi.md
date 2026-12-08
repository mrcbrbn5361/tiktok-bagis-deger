# FAZ 5.1 — bağlantı dayanıklılığı denetimi

Bu belge FAZ 4 bağlantı sisteminin denetimini ve kanıtlanmış sorunlara yapılan
düzeltmeleri özetler. Gerçek LIVE bağlantısı hâlâ test edilmemiştir.

## Bulunan sorunlar ve düzeltmeler

### 1. Süren `connect()` iptal edilemiyordu

`stop()` kuyruğa girmek zorunda olduğundan, devam eden bir bağlantı denemesi
bitene kadar (connector zaman aşımına kadar) bekliyordu.

- `TokioConnectorProvider` artık her bağlantı için bir `AbortController` tutar
  ve sinyali connector'ün `signal` seçeneğine verir.
- `disconnect()` sinyali hemen iptal eder; `connection.disconnect()` de çağrılır.
- Bir nesil (generation) sayacı, iptal edilen eski `connect()` çağrısının
  ardından "bağlı" durumu yazmasını engeller.
- `TikTokConnectionManager.stop()` iptali kuyruğu beklemeden başlatır; kuyruktaki
  durdurma işlemi iptalin bitmesini bekleyip durumu kesinleştirir.
- Durdurma isteğinden sonra kuyrukta bekleyen `start()` çağrıları yeni bağlantı
  açmaz (`#stopRequested`).

### 2. TEST olayları gerçek toplama karışabiliyordu

Test hediyesi fiyatı tanımlıysa oturum toplamına, günlüğe; fiyatsızsa bekleyen
hediyelere yazılabiliyordu.

- `TEST` kaynaklı olaylar artık yalnızca panel akışında görünür.
- Oturum toplamı, `session.jsonl` günlüğü ve bekleyen hediye listesi yalnızca
  `CANLI` olaylardan etkilenir.

### 3. `msgId` olmayan olayların tekilleştirmesi

- Connector'ün `common.createTime` değeri artık `receivedAt` olarak taşınır.
- `msgId` yoksa ve kaynak zaman damgası varsa alanlardan en iyi çaba bir parmak
  izi üretilir, SHA-256 ile özetlenir (`fp-…`) ve günlükte kalıcı kimlik olarak
  kullanılır. Aynı olay yeniden gelirse sayılmaz.
- Aynı kullanıcı, hediye, adet ve milisaniyedeki iki gerçek gönderim ayırt
  edilemez; **kesin tekilleştirme garantisi verilmez**.
- Ne `msgId` ne kaynak zaman damgası varsa tekilleştirme yapılmaz.

## Kalan sınırlamalar

- Gerçek LIVE bağlantısı ve gerçek hediye olayı henüz doğrulanmadı.
- Anonim imza kotası düşüktür (dakikada 5 imza isteği). Her bağlanma/yeniden
  bağlanma denemesi bir imza harcar; `resume` nedeniyle bir yeniden bağlanma iki
  imza harcayabilir. Connector hız sınırında bekler, isteği zorlamaz.
- Panel akışı ve bağlantı geçmişi bellektedir; süreç yeniden başlayınca sıfırlanır.
- `@tokioapp/connector` 0.x sürümündedir; ileride kırıcı değişiklik olabilir.

## Doğrulama

`npm run typecheck`, `npm run lint`, `npm test` (74 test) ve `npm run build`
başarılıdır.
