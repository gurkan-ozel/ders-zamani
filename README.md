# Ders Zamanı

Ders bazında çalışma süresi tutan, iPhone'da Safari'den kurulabilen kişisel bir PWA.
Ücretsiz ve reklamsız. Üyelik gerekmez. Veriler yalnızca cihazın `localStorage`'ında durur ve hiçbir sunucuya gönderilmez.
Analitik veya takip kodu yoktur.

## Dosyalar

| Dosya | İçerik |
|---|---|
| `index.html`, `styles.css` | Arayüz iskeleti ve görünüm |
| `js/time.js` | Zaman hesapları: gün/hafta (pazartesi)/ay/dönem aralıkları, gece yarısı bölme, biçimlendirme |
| `js/model.js` | Veri modeli, doğrulama, eski yedek uyumluluğu, localStorage |
| `js/app.js` | Arayüz (yalnızca `textContent` ile yazar, `innerHTML` yok) |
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
TZ=Europe/Istanbul BACKUP=/yol/ders-zamani-yedek.json node --test tests/
# tarayıcı testi (Playwright + Chrome; önce yerel sunucuyu başlatın)
BACKUP=/yol/ders-zamani-yedek.json OUT=/tmp/ekranlar node tests/e2e.cjs
```
