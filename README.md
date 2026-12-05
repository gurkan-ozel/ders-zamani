# Ders Zamanı

Ders bazında çalışma süresi tutan, iPhone'da Safari'den kurulabilen kişisel bir PWA.
Ücretsiz ve reklamsız. Veriler cihazın `localStorage`'ında durur. İsteğe bağlı olarak (Ayarlar → Senkronizasyon) e-posta/şifreyle giriş yapılırsa
kendi Firebase projenizle Mac, iPad ve iPhone arasında eşitlenir. Giriş yapılmazsa hiçbir sunucuya veri gönderilmez.
Analitik veya takip kodu yoktur.

## Dosyalar

| Dosya | İçerik |
|---|---|
| `index.html`, `styles.css` | Arayüz iskeleti ve görünüm |
| `js/time.js` | Zaman hesapları: gün/hafta (pazartesi)/ay/dönem aralıkları, gün 03:00'te başlar (gece 00–03 önceki güne sayılır), gün sınırında bölme, biçimlendirme |
| `js/model.js` | Veri modeli, doğrulama, eski yedek uyumluluğu, localStorage |
| `js/insights.js` | Seri, haftalık trend, ısı haritası, sınav geri sayımı, dönem karşılaştırması, değerlendirme ortalamaları, CSV |
| `js/merge.js` | Senkron için üç yönlü birleştirme (iki cihazda eklenenler birleşir, silinen silinmiş kalır) |
| `js/sync.js`, `js/firebase-config.js` | Firebase Auth + Firestore senkronu (REST, SDK yok) ve bağlantı bilgileri |
| `js/app.js` | Arayüz (yalnızca `textContent` ile yazar, `innerHTML` yok) |
| `js/celebrate.js` | Kutlama tetikleyicileri (seri, haftalık hedef); atılanlar eşitlenmeyen `dersZamani.kutlamalar` anahtarında |
| `js/fx.js`, `js/sound.js` | Alev maskotu, konfeti, sayı animasyonları; Web Audio ile sentezlenen sesler (`dersZamani.ses`) |
| `js/charts-data.js`, `js/charts.js` | İstatistik grafikleri: saf veri hesapları (birikim, tempo, tahmin, haftalık yığın, sınav haftaları) ve düz SVG çizimi |
| `js/scenes.js`, `js/focus.js` | Odak modu: çamaşır makinesi / yağmurlu oda / kum kavanozu sahneleri, kart içi görünüm seçici ve tam ekran mod (`dersZamani.odak`) |
| `js/ambient.js` | Odak modu ortam sesleri (Web Audio, dosya yok); varsayılan kapalı, tercih `dersZamani.ortam` |
| `fonts/` | Nunito, Plus Jakarta Sans, DM Mono (woff2, latin + latin-ext; SIL OFL 1.1, lisanslar `fonts/OFL-*.txt`) |
| `sw.js`, `manifest.webmanifest`, `icons/` | PWA: çevrimdışı açılış, ana ekran ikonu |
| `tests/` | Birim ve tarayıcı testleri (uygulamanın çalışması için gerekmez) |

Uygulama derleme gerektirmez. Framework ve sunucu tarafı kodu yoktur.

## Yerelde açma (Mac)

```sh
cd ~/Documents/ders-zamani-pwa
python3 -m http.server 8765
```

Sonra tarayıcıda `http://localhost:8765` adresini açın.
(Service worker `file://` üzerinde çalışmaz. Bu yüzden dosyaya çift tıklamak yerine yukarıdaki komutu kullanın.)

## iPhone'a uygulama olarak kurma

Service worker ve "Ana Ekrana Ekle" için sayfanın **HTTPS** üzerinden açılması gerekir. Mac'teki `localhost` adresi iPhone'dan açılamaz.
Klasörü herhangi bir ücretsiz statik barındırmaya yükleyin. Örneğin GitHub Pages ya da Cloudflare Pages olabilir.
Netlify Drop'ta klasörü sürükleyip bırakmak da yeterlidir.
Sunucu yalnızca dosyaları dağıtır; verileriniz yine yalnızca telefonunuzda kalır.

1. iPhone'da adresi **Safari** ile açın.
2. **Paylaş** → **Ana Ekrana Ekle** → **Ekle**.
3. Uygulamayı ana ekrandaki "Ders Zamanı" ikonundan açın. Bir kez açıldıktan sonra çevrimdışı da çalışır.

> Not: Safari'deki sekme ile ana ekran uygulamasının depoları **ayrıdır**. Verilerinizi ana ekran uygulamasına yükleyin.

## Bulut senkronu (Firebase)

Tek seferlik kurulum (ücretsiz Spark planı yeterli):

1. [console.firebase.google.com](https://console.firebase.google.com) → **Create a project** (Google Analytics kapalı olabilir).
2. **Build → Authentication → Get started → Email/Password → Enable → Save**.
3. **Build → Firestore Database → Create database** → konum `eur3` (Europe) → **production mode**.
   Sonra **Rules** sekmesine aşağıdaki kuralları yapıştırıp **Publish**:

   ```
   rules_version = '2';
   service cloud.firestore {
     match /databases/{database}/documents {
       match /users/{uid} {
         allow read, write: if request.auth != null && request.auth.uid == uid;
       }
     }
   }
   ```
4. **Project settings (⚙︎) → General → Your apps → Web (`</>`)** → bir ad verip kaydedin.
   Çıkan `firebaseConfig` içindeki `apiKey` ve `projectId` değerlerini `js/firebase-config.js` dosyasına yazın.
   (Bu değerler gizli değildir; erişimi kurallar korur.)
5. Yeni sürümü yayımlayın. Uygulamada **Ayarlar → Senkronizasyon → Hesap oluştur** (ilk cihazda, verilerin olduğu iPhone'da),
   diğer cihazlarda aynı bilgilerle **Giriş yap**.

Nasıl çalışır:

- Uygulama yine önce `localStorage`'a yazar; çevrimdışı da çalışır. Bağlantı olunca, uygulama öne gelince ve açıkken dakikada bir eşitler.
- Tüm veri Firestore'da `users/{uid}` belgesinde tek JSON metni olarak durur. Yazmalar belgenin `updateTime`'ına koşullu yapılır;
  arada başka cihaz yazdıysa yeniden okunup birleştirilir.
- Birleştirme son ortak duruma göre yapılır (`dersZamani.senkronTaban`): iki cihazda eklenen oturumlar birleşir, bir cihazda silinen silinir.
- İlk girişte cihazda kayıt yoksa buluttaki veri olduğu gibi alınır; varsa ikisi birleştirilir. Hiçbir kayıt silinmez.
- Çıkış yapınca veriler cihazda kalır. Yedek geri yükleme, giriş yapılıysa tüm cihazlardaki veriyi değiştirir.

## Yedek

- **Ayarlar → Yedeği indir**: Tüm veriler `ders-zamani-yedek-YYYY-AA-GG.json` olarak kaydedilir. iPhone'da paylaşım menüsü açılır; oradan "Dosyalar'a Kaydet"i seçin.
- **Ayarlar → Yedeği geri yükle**: JSON dosyasını seçin. Uygulama önce özet gösterir (ders/oturum sayısı, toplam süre) ve mevcut verilerin değişeceğine dair onay ister.
  Bozuk veya uyumsuz dosyada hata gösterilir ve mevcut verilere dokunulmaz.
  Geri yüklemeden hemen önceki veriler `dersZamani.iceAktarmaOncesi` anahtarında ayrıca saklanır.
- Eski (sürüm 1) yedekler doğrudan içe aktarılır. Onlarda manuel kayıt alanı yoktur; tüm oturumlar "Kronometre" kaydı sayılır ve hiçbir oturum veya süre kaybolmaz.

### Yedek şeması (sürüm 2)

```json
{
  "app": "ders-zamani", "version": 2, "exportedAt": "2026-11-10T20:30:00.000Z",
  "courses":  [{ "id": "psyc100", "name": "PSYC 100", "color": "#66836a" }],
  "sessions": [{ "id": "…", "courseId": "psyc100", "source": "timer" | "manual",
                 "date": "2026-11-10 (yalnızca manuel)", "createdAt": 0,
                 "segments": [{ "start": 1793000000000, "end": 1793003600000 }] }],
  "active":   { "courseId": "psyc100", "segments": [], "runningSince": null } | null,
  "semester": { "start": "2026-09-01", "end": "2027-01-31" }
}
```

Sürüm 1 bunun alt kümesidir. Sürüm 1'de `app`, `source`, `date` ve `createdAt` alanları yoktur.

## Nasıl hesaplanır

- Süreler hep zaman damgalarından hesaplanır (`Date.now()`). Ekranda sayan saniyelere bağlı değildir.
  Ekran kilitlense, Safari arka plana gitse veya sayfa kapanıp açılsa da süre doğru kalır.
- Kronometre çalışırken `runningSince` tutulur. Duraklatınca o parça kapatılır. Duraklatılan aralık hiçbir parçada yer almadığı için toplama girmez.
- Toplamlar her parçanın aralıkla kesişimi alınarak hesaplanır. Gece yarısını, hafta ya da ay sınırını aşan oturumlar bu sayede doğru güne, haftaya ve aya bölünür. Aralık dışı süre sayılmaz.
- Manuel kayıt: başlangıç saati girilmezse kayıt seçilen günün içine yerleştirilir (bugünse "şimdi"de biter). Böylece tamamı o güne yazılır.
  Süre 1 dakika ile 23 sa 59 dk arasında olmalıdır.

## Yeni sürüm yayımlama

`sw.js` içindeki `VERSION` değerini ve `js/app.js` içindeki `APP_VERSION` değerini birlikte artırın, örneğin `1.0.1`.
Yeni service worker dosyaları önbelleğe almadan alır. Uygulamada "Yeni sürüm hazır → Yenile" çubuğu görünür.
Yenile'ye basınca eski önbellek silinir.

## Testler

```sh
# birim testleri (Node 20+)
TZ=Europe/Istanbul BACKUP=/yol/ders-zamani-yedek.json node --test tests/*.test.js
# tarayıcı testi (Playwright + Chrome; önce yerel sunucuyu başlatın)
BACKUP=/yol/ders-zamani-yedek.json OUT=/tmp/ekranlar node tests/e2e.cjs
```
