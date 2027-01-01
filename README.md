# Kesit

Uzun videolardan dikey, altyazılı short'lar çıkaran **yerel**, **ücretsiz** ve **sınırsız** masaüstü uygulaması.

Bağlantı yapıştır ya da dosya bırak; Kesit en iyi anları bulur, dikey kadraja alır,
Türkçe altyazıyı videoya gömer ve klipleri bilgisayarına kaydeder.

- Türkçe arayüz, yedi sayfalık akış: **Ana sayfa → Klip ayarları → Sonuçlar**, artı **Projeler**, **Canlı izleme**, **Rehber**, **Ayarlar**
- Video bağlantısı (YouTube, Twitch, Kick, X, TikTok, Instagram, Facebook, Vimeo, 1000+ site) veya yerel dosya
- **Canlı yayın desteği:** YouTube, Twitch, Kick, TikTok, Instagram, Facebook, X, Trovo, Nimo, Bigo, Rumble, DLive, Chzzk, SOOP ve yt-dlp'nin desteklediği tüm platformlar; yayının anlık 1–10 dakikasını kaydedip aynı ajanlarla kliplere böler
- **Tarayıcı çerezleri:** TikTok, Instagram, Facebook gibi giriş isteyen yayınlar için Chrome/Edge/Firefox oturumunu kullanma
- Yerel Türkçe transkripsiyon (faster-whisper)
- 9 yerel klip ajanı: hook, tempo, değer, merak, duygu, hikaye, tutma, yapı, netlik
- Her klip için otomatik **başlık, açıklama ve hashtag**; tek tıkla kopyala
- **Profesyonel çıktı:** ses -14 LUFS'a eşitlenir, isteğe bağlı gürültü azaltma, hafif kamera hareketi ve ilk 3 saniyede klip başlığı
- Her klip için **.srt altyazı dosyası**; Sonuçlar sayfasından tek tıkla açılır
- Sonuç kartlarında **“neden seçildi”** gerekçeleri (hook, merak, duygu, bilgi…) ve alternatif başlıklar
- **Toplu kuyruk:** birden çok video/bağlantı aynı ayarlarla sırayla işlenir
- **Şablonlar:** Podcast / Oyun / Spor / Röportaj / Hızlı deneme hazır ayarları, ayrıca kendi şablonunu kaydetme
- **Donanım hızlandırma:** NVENC / Intel QSV / AMD AMF otomatik algılanır, çalışmazsa x264'ê düşer
- **Transkript önbelleği:** aynı video, model ve dil için ses çıkarma/yazıya çevirme atlanır
- **Yayın kiti:** her klip için TikTok / Shorts / Reels / genel metinler ve alternatif başlıklar yazılır
- Önizlemede **güvenli alan göstergesi** (TikTok/Shorts/Reels arayüzünün kapladığı bölgeler)
- **Kanal izleme:** eklediğin kanallar arka planda kontrol edilir; yayın başlayınca Kesit kayıt alıp klipleri otomatik hazırlar
- **Sahne ve sessizlik analizi:** sahne kesintilerinin ortasında klip başlatılmaz; baş/sondaki sessiz boşluklar kırpılır
- **Akıllı kapak:** sabit kare yerine klip içindeki en net kare kapak olarak seçilir
- **Gelişmiş ilerleme:** aşama listesi, yüzde halkası, doğrusal çubuk, tahmini kalan süre ve kuyruk sırası
- 20 altyazı stili, 9 konum, boyut/opaklık; kelime kelime karaoke efekti
- 9:16 / 4:5 / 1:1 / 3:4 / 16:9 kadraj, yüz takibi
- 5 görünüm tonu (sıcak, soğuk, mono, canlı, doğal) + film greni, sesi kısma
- Sınırsız klip, sınırsız süre, filigran yok, abonelik yok
- Klip kitaplığı: her proje `proje.json` ile saklanır, sonra yeniden açılır
- **AI metadata ajanı (v0.7):** başlık/açıklama/hashtag'ler yalnızca konuşmadan değil, klibin **gerçek görüntüsünden** de üretilir. Üç katmanlı ve her zaman çalışır: kayıtlı AI hesabı (Gemini/OpenAI/OpenRouter/Groq) → yerel Ollama (örn. `qwen2.5vl:3b` + `qwen2.5:3b`) → **gömülü ajan** (OpenCV, sıfır kurulum).Taşınabilir sürümü indiren herkes hiçbir şey kurmadan üretim yapar; API anahtarı, ücret veya sınır zorunlu değil
- **Hesaplar (v0.7):** AI servisleri, yayın hesapları (TikTok/YouTube/Instagram/Facebook), tarayıcı oturum profilleri ve yerel kullanıcı profilleri — hepsi yalnızca `%APPDATA%/Kesit/accounts.json` içinde; bulut/giriş yok
- **Ücretsiz AI hesabı (opsiyonel):** Gemini veya Groq'un ücretsiz kotasını Hesaplar sayfasına ekleyebilirsin; anahtar yalnızca bu makinede saklanır, ajan önce bunları dener
- **Tek klip düzenleyici (v0.7):** Sonuçlar sayfasındaki “Düzenle” ile klibi kırp, başlığı/alaltyazı zamanını değiştir ve yeniden render et
- **Logo/filigran ve kapanış kartı (v0.7):** saydam PNG filigran, özel kapanış yazısı ve süresi
- **Altyazı çevirisi (v0.7):** altyazılar seçilen dile yerel olarak çevrilir (argos/yerel sözlük)
- **Konuşan giriş / sesli hook (v0.7):** Windows yerel TTS ile klibin ilk saniyelerine kısa giriş cümlesi
- **Aktif konuşmacı kadrajı (v0.7):** yüz takibi + sohbet sinyaliyle konuşmacıya odaklanma ve bölünmüş ekran modu
- **Sohbet sinyali (v0.7):** Twitch canlı sohbetindeki hareketlilik klip puanlamasına eklenir
- **Kampanya Keşfi (v0.9):** Herkese açık Content Rewards kampanyalarını yerel olarak tarar; $/1K, kalan bütçe, günlük yakma, 24 saatlik ödeme ivmesi, ödeme için gereken görüntülenme, kreatör başına kalan, hedef ülke ve kalan gün metrikleriyle filtreler/sıralar. Seçtiğin kampanyanın kurallarını (süre, zorunlu kelime, sabit hashtag) tek tıkla Kesit'in yerel klip ajanlarına uygulayıp klipleri üretir. Üyelik, API anahtarı, abonelik veya kotası yok; tarama geçmişi yalnızca `%APPDATA%/Kesit/campaigns.json` içinde saklanır

> Kesit bağımsız bir açık kaynak projedir. ClipShlip ile bağlı değildir;
hiçbir kodu, görseli veya markası kullanılmamıştır. Akış ve özellik düzeni
benzerdir, görsel tasarım tamamen özgündür.

> YouTube, Twitch, Kick, TikTok, Instagram, Facebook, X, Trovo ve katalogdaki
> diğer adlar ilgili sahiplerinin ticari markalarıdır. Kesit bu platformlarla
> bağlı değildir; logolar tanımlama amaçlı özgün geometrik temsillerdir.

## Yeni (v0.9.9) — Tam Video İndir (bağımsız tam video indirme sayfası)

Üst menüdeki **Tam Video İndir** sayfası Ana sayfadaki klip hattından tamamen ayrı çalışır: videoyu kesmeden, altyazı yakmadan ve geçici `%TEMP%` klasörüne düşürmeden doğrudan seçtiğin kalıcı klasöre kaydeder.

- **Tek bağlantı veya çoklu liste (en fazla 50 URL):** Bağlantıyı yapıştırıp **“Bağlantıyı analiz et”** ile başlığı, süreyi, mevcut çözünürlükleri, oynatma listesi/DRM/canlı yayın durumunu önceden görebilirsin. Birden çok satır girdiğinde kuyruk sırayla çalışır (aynı anda tek indirme).
- **Kalite ve format:** En iyi kalite, 4K (2160p), 2K (1440p), 1080p, 720p, 480p ve **Sadece ses (MP3)**; video için **MP4**, **MKV** veya **Orijinal** (yeniden birleştirme/birleştirme ayarı) seçenekleri. Birleştirme paketli `ffmpeg` ile yapılır.
- **Kayıt klasörü ve geçmiş:** **Klasör seç** ile kalıcı hedef belirlenir (varsayılan: `İndirilenler/Kesit Videolar`). Geçmiş ve tercihler atomik olarak `%APPDATA%/Kesit/downloads.json` içine yazılır; uygulama kapanırsa yarım kalanlar “Yarıda kesildi” olur, kendiliğinden başlamaz — **Tekrar dene** kaldığı yerden (`--continue`) sürdürür.
- **Desteklenen kaynaklar:** yt-dlp'nin desteklediği herkese açık siteler (YouTube, Vimeo, X/Twitter, Twitch VOD, TikTok, Instagram, Pornhub, XVideos, XNXX, xHamster, RedTube, YouPorn vb.) ve doğrudan `.mp4` / `.webm` / `.m3u8` (HLS) bağlantıları. Özel oynatıcılar veya üyelik duvarı arkasındaki özel sunucular yt-dlp tarafından çözülemeyebilir.
- **Çerez, proxy ve Referer:** Tarayıcı çerezleri (Firefox/Edge önerilir; Chrome/Brave App-Bound Encryption kısıtı nedeniyle okunamayabilir) veya Netscape formatında `cookies.txt` (`--cookies`). Gelişmiş bölümünde `--proxy` ve `--referer` alanları bulunur. Hatalar (DRM, 403, 401, 404, çerez çözme, yaş doğrulaması, bölge kısıtı, zaman aşımı, format yok) açıklayıcı Türkçe metinlerle gösterilir.
- **İptal ve süreç güvenliği:** Satır bazında veya toplu iptal çalışır; Windows'ta tüm süreç ağacı (`taskkill /T /F`) sonlandırıldığı için arka planda `ffmpeg`/`yt-dlp` artığı kalmaz. Bitmeyen canlı yayınlar ve DRM korumalı içerikler indirilmez.
- **Sınırlar (değişmez ilke):** Yalnızca herkese açık içerikler ve kendi hesabınla yasal erişimin olan videolar indirilir. Abonelik/PPV/ödeme kilitleri aşılmaz, DRM (Widevine/PlayReady/FairPlay) kırılmaz, mozaik/bulanıklaştırma geri getirilemez. Otomatik tarama, otomatik indirme veya yükleme yoktur; her işlem senin tıklamanla başlar.
- **yt-dlp kalıcı güncelleme:** “Güncelle” düğmesi yt-dlp'yi paketin geçici klasörü yerine `%APPDATA%/Kesit/tools/yt-dlp.exe` konumuna indirir; uygulama yeniden açıldığında güncel sürüm korunur.
- **Doğrulama:** `npm run test:downloader` (URL/kalite/çerez/proxy/argüman üretimi, hata sınıflandırma, kuyruk sırası, iptal, atomik geçmiş).

## Yeni (v0.9.8) — Reddetme Kalkanı 2.0, Türkçe dolgu/sessizlik kesici, izleme listesi ve takip panosu

- **Reddetme Kalkanı 2.0:** Min/max süre (±2 sn tolerans), en-boy oranı, `Caption:` kalıbı, zorunlu hashtag, `@mention`, yasaklı kelimeler ve logo/CTA/müzik/filigran kontrolleri. Her klip için **0–100 kalkan skoru** ve **Geçti / Kaldı / Elle kontrol** rozeti gösterilir (klip vurgu skorundan ayrıdır). **“Kurallara uygun düzelt”** metin onarımını (hashtag, `@mention`, yasaklı kelime temizliği, CTA ve zorunlu kalıp; “Bölüm 1” veya “Konuşma algılanamadığı için…” gibi teknik kalıntıları klibin kendi anından türetilen gerçek başlıkla değiştirme), süreyi kural aralığına kırpmayı, sesi **-14 LUFS / -1 dBTP** seviyesine eşitlemeyi ve CTA/logo bindirmeyi tek tıkla uygular. Sonuç kartlarında ve Editör'de **TikTok/Reels güvenli alan çerçevesi** ve altyazıları güvenli alana yukarı kaydırma seçeneği vardır.
- **Türkçe dolgu & sessizlik kesici:** Transkript kelime zamanlarıyla dolgu adayları (`eee`, `ııı`…) ve eşik üstü sessizlikler listelenir. Anlam taşıyabilen kelimeler (`şey`, `yani`, `hani`) **kör kesim yapılmaması için varsayılan kapalıdır**; sen listeden tek tek açıp kapatabilir, “Tümünü aç / Tümünü kapat” ve min. sessizlik eşiğini kullanabilirsin. Kesme ve birleştirme yerel ffmpeg ile yapılır; `.srt` ve altyazı zamanları yeni oynatma süresine göre kaydırılır (`proje.json` içindeki kelime zamanları kaynak-zamanlı korunur). **“Önerilen kancayı ilk 2,5 sn'ye taşı”** en güçlü cümleyi klibin başına alır; kesme sınırında oluşan 0,25 sn altı yetim parçalar otomatik elenir.
- **İzleme listesi + yan yana kural farkı + Windows bildirimi:** Kartlardaki **“İzle”** ile kampanyaları **İzlediklerim** sekmesine ekle. **“İzlediklerimi şimdi kontrol et”** yalnızca sen tıkladığında çalışır (otomatik zamanlayıcı yoktur). Oran (CPM), kalan bütçe, kural/brief metni veya kampanya kapanma değişiminde yerel **Windows bildirimi** ve uygulama içi **toast** gösterilir. “Değişimler” ve “Kuralları yeniden oku” akışındaki **“Farkı gör”** penceresi eski ve yeni kuralları alan alan ve satır satır **yan yana** karşılaştırır.
- **Kampanya takip panosu + “Senin skorun”:** **Takip Panosu** sekmesinde `Keşif → Kuyrukta → Kesildi → Yüklendi → Ödeme bekleniyor → Ödendi / Reddedildi` sütunları bulunur. Yayın linkini, görüntülenmeyi ve ödemeyi **manuel** girebilir veya **CSV** ile içe aktarabilirsin (otomatik yükleme yoktur). Panoda onay oranı, toplam/ödenen/bekleyen tutarlar, gerçek CPM ve toplam görüntülenme özetlenir. Kartlarda gerçek verilerinden hesaplanan **“Senin skorun”** (0–100) ve bütçe yanma hızından tahmini **“bu hızla ~X günde biter”** rozetleri yer alır.
- **Veri güvenliği & destek paketi:** `accounts.json` içindeki API anahtarları ve şifreler Windows `safeStorage` (DPAPI) ile şifreli tutulur (`enc:v1:`); düz metin kayıtlar ilk okumada otomatik şifreliye taşınır. `campaigns.json`, `library.json`, `submissions.json`, `settings.json` ve `watchers.json` atomik olarak yazılır ve son **10 yedek** `backups/` klasöründe saklanır. Ayarlar > **Verilerim** altındaki **“Destek paketi oluştur”**, API anahtarlarını, şifreleri, hesap kayıtlarını ve kişisel dosya/kullanıcı yollarını çıkarıp maskeleyen güvenli bir `.zip` üretir.
- **Yerel doğrulama:** `npm run test:shield` (kalkan + backend/ESM mirror birebirlik testi), `npm run test:cleanup` (dolgu/sessizlik/kanca zamanlama), `npm run test:storage` (DPAPI göçü, atomik yazma, ZIP maskeleme), `npm run test:tracker` (izleme, diff, yanma hızı, pano, skor) ve `npm run test:meta` ile tüm çekirdek akışlar API anahtarı ve internet olmadan doğrulanır.

## Yeni (v0.9.7) — kaynağın kendi sistemini yansıtan canlı senkron, kategori ağacı ve değişim takibi

- **Gerçek canlı kaynak senkronu:** Kaynağın her HTTP yanıtındaki `initialResults` bloklarının tamamı (2 × 50 = 100 kampanya), `nextPageHref` zinciri ve `servingId` okunur; her taramada yüzlerce **benzersiz** kampanya kayda alınır. Aynı ilk 50 reklamın tekrar etmesi giderildi. “Güncel listeyi çek” ve 2/4/6/10/16 sayfa seçimiyle tıklayınca taranır; otomatik tarama yoktur.
- **Kaynak sekmeleri + hiyerarşik kategori ağacı:** Kaynağın **Clipping / UGC** sekmeleri ve 300+ düğümlü üst-alt kategori ağacı (`initialConfiguration`) birebir yansıtılır. Ağaçta arama, açılıp kapanan dallar ve üst kategori seçildiğinde alt kategorileri de kapsayan filtreleme çalışır.
- **Kaynağın orijinal alanları:** `$/1K` ödeme rozeti, harcanan / toplam bütçe etiketleri, bütçe doluluk çubuğu (`progressPercentage`), fonlanma yaşı (`fundedAgo`), kaynak sırası ve canlı/kaldırılmış durumu kart ve detayda görünür; kaynağın çift dolar kaçışı ve yönlendirme karakterleri temizlenir, ham değer `sourceRaw` içinde saklanır.
- **Değişim takibi & uyarı merkezi:** Yerel önbellek 3 saatten eskiyse “Güncel listeyi çek” uyarısı gösterilir. Son taramada **yeni / değişen / kaldırılan** sayıları ve kart rozetleri, ayrıca “Değişimler” panelinde yeni açılan, kural/oranı değişen ve listeden düşen kampanyaların akışı tutulur. “Önce yeni eklenenler”, Son 24s / 7g ve “Kapananlar” filtreleri eklenmiştir. “Kuralları yeniden oku” değişimleri de akışa işler.
- **Yeni / kapanan kampanya akışı:** Canlı listeden düşen kampanyalar silinmez, “Kaldırıldı” olarak işaretlenir (14 gün sonra temizlenir); favoriler, içe aktarılan bağlantılar ve yerel teslim geçmişi korunur. Tüm veriler yalnızca `%APPDATA%/Kesit/campaigns.json` içindedir.
- **Doğrulama:** `npm run test:discovery` ile kaynak ayrıştırıcı, orijinal alanlar, kategori ağacı ve değişim takibi yerel olarak doğrulanır.

## Yeni (v0.9.6) — “Ne yazmalıyım?” hazır kopya paketi, caption kalıbı ve platform varyantları

- **Klip başına hazır kopya paketi:** Sonuçlar sayfasında her klip için **“Ne yazmalıyım?”** paneli; başlık, açıklama, hashtag ve etiketler alan alan kopyalanabilir, **“Tümünü kopyala”** ile tek tıkda yapıştırılabilir. Zorunlu caption kalıbı, hashtag’ler, anahtar kelimeler, süre kuralı ve hedef bağlantı aynı panelde görünür.
- **Brief caption kalıbı birebir:** Brief’teki `Caption: ...` satırı (veya zorunlu hashtag kalıbı) her klibin açıklamasına aynen yerleştirilir ve kural kontrolünde eksikse uyarılır.
- **Platforma göre metin varyantları:** Genel / TikTok / Instagram Reels / YouTube Shorts / X / Twitter sekmeleri; karakter sınırlarına göre uyarlanır, zorunlu kalıp ve hashtag’ler korunur.
- **Düzenlenebilir etiketler:** Editörde **Etiketler / anahtar kelimeler** alanı eklendi; Elle değiştirdiğin başlık, açıklama, hashtag ve etiketler kampanya motoru tarafından ezilmez, kural kontrolü güncel hâliyle yapılır. Sonuç kartlarında etiketler görünür.
- **Klip bazlı metin dosyası + uygunluk raporu:** Yayın kitinde her klip için `klip-XX-yayin-metni.txt`, ayrıca `KAMPANYA-UYGUNLUK.csv` ve tek tık kopya butonlu `KAMPANYA-UYGUNLUK.html` üretilir.
- **Toplu metin yenileme:** Ayarlardan kampanya brief’ini / kurallarını değiştirdiğinde **“Metinleri yenile”** ile mevcut projenin tüm kliplerinin başlık, açıklama, hashtag ve etiketleri videoları yeniden kodlamadan güncellenir.

## Yeni (v0.9.5) — her klip için kampanyaya özgü başlık, açıklama, etiket ve hashtag

- **Konuya göre ayrı metadata:** Bölünen her klip için seçili kampanyanın brief’i, markası, zorunlu hashtag/anahtar kelimeleri ve klibin kendi konuşma/görsel anı birlikte kullanılır; “bölüm 1 / bölüm 2” kopyası veya “konuşma algılanamadı” gibi teknik metin üretilmez. Sessiz/ses akışsız ya da görsel fallback ile bölünen klipler de dâhil her klip farklı başlık, açıklama, etiket ve hashtag alır.
- **Gömülü ajan kampanya bilincinde:** API anahtarı, Ollama veya internet olmadan çalışan gömülü metadata ajanı da kampanya kurallarını alır; brief’ten konu kelimelerini, görsel etiket/özeti ve zorunlu kelimeleri çıktıya işler. Harici sağlayıcı kullanıldığında da etiket/kural kontrolü aynı motorla kesinleştirilir.
- **Kampanya bazlı doğrulama:** `npm run test:meta` ile farklı kampanyaların ve konuşmalı/konuşmasız kliplerin birbirinden farklı, kurallara uygun metadata ürettiği yerel olarak doğrulanır.

## Yeni (v0.9.4) — yerel video seçimi, canlı kural kontrolü, teslim kontrolü, Verilerim ve link filtresi

- **Yerel video seçimi (Önerilen):** Kampanya Keşfi'nde herhangi bir kampanyayı seçip **“Video dosyası seç”** ile bilgisayarındaki bir videoyu doğrudan kliplenebilirsin; kaynak bağlantısı veya indirme gerekmez, kampanya kuralları aynen uygulanır. “Ayarlara uygula” ile kuralları yerel video ve ayarlarına yükleyebilirsin.
- **Editörde canlı kural kontrolü:** Kampanya modunda klip düzenlerken başlık, açıklama, hashtag ve süre değiştikçe zorunlu hashtag/anahtar kelime/süre ihlalleri anında gösterilir; **“Eksikleri tamamla”** ile tek tıkda giderilir.
- **Teslim kontrolü + not / CSV:** Kampanya Teslim Masası'na teslim öncesi kontrol listesi (kurallar, başlık/açıklama/hashtag, altyazı, kapak, hedef bağlantı) ve yerel teslim notu eklendi. Teslim geçmişinde durum filtresi, not düzenleme ve **CSV dışa aktarma** var.
- **Verilerim / yedek paneli:** Ayarlar > **Verilerim** sekmesinde yerel kayıtların boyutu ve sayısı, **JSON yedek al**, **yedekten geri yükle** (önce otomatik güvenlik kopyası) ve veri klasörünü açma. Tümü çevrimdışı, bulutsuz.
- **Link filtresi ve kuralları yeniden oku:** Filtreler'de kaynak türüne göre ayıklama (reklam/bağlantı, Whop, Content Rewards linki, diğer web, brief, tarama); kampanya detayında **“Kuralları yeniden oku”** ile herkese açık sayfadaki değişiklikler ve favori korunarak güncellenir, değişen alanlar özetlenir. Otomatik tarama yapılmaz.

## Yeni (v0.9.3) — reklam/kampanya bağlantısı, favoriler, karşılaştırma ve teslim geçmişi

- **Reklam / kampanya bağlantısı oku (Filtreler alanı):** Whop, Content Rewards veya herkese açık herhangi bir tanıtım sayfasının bağlantısını yapıştır; Kesit sayfanın açık içeriğinden kuralları, zorunlu hashtag/anahtar kelimeleri, süre aralığını, banner ve marka logosunu okur, kayda alır ve klip + metadata üretiminde uygular. İstersen doğrudan brief metni de yapıştırabilirsin. Giriş, şifre, API anahtarı, paywall veya özel panel aşılmaz; sayfa kapalıysa açıkça bildirir. Tarama yalnızca bağlantıyı okuduğunda çalışır.
- **Favoriler ve karşılaştırma:** kartlardaki yıldızla kampanyaları favorilere ekle, “Sadece favoriler” filtresiyle ayıkla; karşılaştırma düğmesiyle en fazla 4 kampanyayı oran, kalan bütçe, views, yakma, kural, süre ve hashtag açısından yan yana gör.
- **Yerel teslim geçmişi:** teslim kiti hazırlandığında `%APPDATA%/Kesit/submissions.json` içine kayıt düşer; “Teslim ettim” işaretini sen koyarsın. Kampanya sayfasındaki **Teslim geçmişi** panelinden hedef bağlantıyı açabilir, proje klasörünü görebilir, durumu güncelleyebilir veya kaydı silebilirsin. Otomatik yükleme/gönderim yoktur.
- **Tek tık kural düzeltme:** Sonuçlar > Kampanya Teslim Masası'nda eksik başlık/açıklama/hashtag/etiketler ve süre ihlali tek tıkla (klip bazlı veya “ihlalleri düzelt” ile tümü) kampanya kuralına göre düzeltilir.

## Yeni (v0.9.2) — kampanya sağ paneli kaydırma düzeltmesi

- Kampanya Keşfi'nde sağdaki **Kampanya detayı** paneli artık kendi kaydırma alanına sahip: fareyi sağ tarafa getirip tekerlekle indiğinde detay, brief, örnek klipler ve aksiyonların tamamına ulaşılır; sol taraftaki liste de bağımsız kaydırılır. Dar ekranlarda iki panel alt alta akar.

## Yeni (v0.9.1) — Kampanya Teslim Masası ve tam entegrasyon

- **Kampanya sahibi ve gönderim netliği:** her kart ve detayda banner, marka logosu, kampanya sahibi (doğrulama durumuyla), yayıncı profili, kampanya sayfası, platformlar ve ödeme koşulları görünür. **“Kime / nereye gönderilir?”** bloğu ve **“Kampanyaya git / katıl”** bağlantısıyla klipleri kimin hesabına, hangi kampanya sayfasından yükleyeceğin bellidir. Kesit giriş/şifre istemez, otomatik gönderim yapmaz.
- **Kurallı metadata, ses bağımsız:** konuşma olmasa, sessiz/ses akışsız video veya görsel fallback ile klip bölünse bile **her klip** için kampanya brief’inden başlık, açıklama, etiket ve zorunlu hashtag’ler üretilir; AI/Ollama/gömülü ajan çıktısının üzerine kampanya kuralları son kez uygulanır. Her klipte **kural uygunluk kontrolü** gösterilir.
- **Kampanya Teslim Masası (Sonuçlar):** kampanya görseli, sahibi, hedef bağlantı, süre/hashtag/kelime kuralları, uygun klip sayısı, tek tık kopyalama ve **Kampanya teslim kiti** (`KAMPANYA-TESLIM.txt` + platform metinleri + `.srt` + kapaklar) tek ekranda.
- **Profesyonel görsel dil:** banner/kapak kartları, logo rozetleri, koyu gradyan kampanya hero'u ve düzenli bilgi blokları.

## Yeni (v0.9.0) — Kampanya Keşfi

- **Kampanya Keşfi** sayfası: herkese açık Content Rewards kampanyalarını yerel, ücretsiz ve sınırsız tarar; $/1K oranı, kalan bütçe, günlük/24 saatlik ödeme, kalan görüntülenme, ödeme eşiği, kreatör başına kazanç, hedef ülke ve kalan gün metrikleriyle filtreler/sıralar.
- **Kampanya Asistanı (yerel, API anahtarsız):** seçilen kampanyanın kurallarını özetler, en çok izlenen/kazandıran örnek klipleri çıkarır ve **5 video planı** (hook, açı, süre, kaynak, neden, başlık, açıklama, hashtag) üretir. Plandan kopyalayabilir, ayarlara uygulayabilir veya seçtiğin kaynakla doğrudan klip üretebilirsin; “oyun kampanyası bul” gibi sorularla yerel listede arama yapar, kampanya bağlantısı yapıştırdığında içe aktarma yönlendirmesi verir.
- Kampanya detayından **kaynak video bağlantıları** listelenir; **“Kampanya için klip üret”** brief, zorunlu kelime ve hashtag'leri Kesit'in yerel klip hattına uygulayıp klipleri üretir.
- **Konuşmasız / sessiz kaynak desteği:** transkript boşsa, ses akışı yoksa veya yerel Whisper modeli yüklenemezse iş durmaz; sahne kesimi ve süre penceresiyle görsel modda klip üretilir.
- Tarama yalnızca istediğinde çalışır; geçmiş `%APPDATA%/Kesit/campaigns.json` içinde saklanır. İnternetsiz JSON içe aktarma desteklenir.

## Yeni (v0.8.2) — platform logoları, 1000+ site ve temalı başlık

- Ana sayfada **canlı önizleme** en üstte durur; kaynak seçilmeden önce profesyonel demo klip oynar, dosya seçince senin videon gösterilir. Örnek projeye tek tıkla açılır.
- **Canlı & video:** YouTube, Twitch, Kick, TikTok, Instagram, Facebook, X ve Trovo logoları tek tıkla bağlantı alanını doldurur.
- **1000+ site kataloğu:** 1.638 yerel alan adı, kategori filtreleri ve arama ile açılır; logolar çevrimdışı üretilir, API/görsel indirilmez.
- **Temalı pencere başlığı:** Windows'un beyaz başlık çubuğu kaldırıldı; üst Kesit/logo alanı koyu tema, gradyan ayraç ve native düğmelerle tek parça görünür.
- Site seçildiğinde canlı yayın platformuysa (Twitch, Kick, Trovo vb.) otomatik **Canlı yayın** moduna geçilir.
- **Örnek projeyi aç** düğmesiyle bu kliplerin sonuç ekranını doğrudan açabilir, Düzenle / Sil / Yeniden render akışını deneyebilirsin.
- Demo dosyaları `public/samples/` ve `public/demo-project/` altında bulunur; portable pakete de eklenir. Lisans/atıf: `THIRD_PARTY_NOTICES.md`.
- Demo proje artık kullanıcı veri klasörüne kopyalanır; sahne klibi ve manuel düzenleme paket klasörüne yazmaya çalışmaz.
- **Sürükle-bırak + toplu video:** birden fazla dosyayı aynı anda bırak veya “Çoklu ekle” ile seç; aynı ayarlarla sırayla işlenir.
- **Birleşik altyazı preset’leri:** Viral, röportaj, oyun/neon, karaoke, sinematik ve üstte güvenli görünümleri tek tıkla uygula; stil + konum + boyut + renk birlikte değişir.
- **Sahnelerden klip:** Sonuçlar > **Sahnelerden klip** ile sahne kapaklarını gör, istemediklerini işaretini kaldır, kalanları tek klipte birleştir.
- **Model seçici + ilk açılış sihirbazı:** Small pakete dahil; Medium / Large v3 Turbo / Large v3 isteğe bağlı indirilir. İlk açılışta dil, altyazı ve model seçimi yapılır.
- **Güncelleme kontrolü:** Ayarlar > Güncelleme alanına `kullanici/repo` gir; yeni Release çıkarsa haber verir ve indirme bağlantısını açar. Otomatik indirme yapmaz.

## Yeni (v0.7) — manuel düzenleme

- Sonuç ekranından **Manuel klip**: kaynak videonun istediğin aralığını seçip yeni klip üretirsin.
- Sonuç kartından **Sil**: beğenmediğin klibi kalıcı olarak kaldırır.
- Düzenleyicide başlangıç/bitiş kırpma, kelime çıkarma, hız, altyazı zamanı/aç-kapat, kapak karesi, başlık/açıklama/hashtag, bul-değiştir ve Ctrl+Z geri al.


---

## Kurulum ve calistirma

### Hazir uygulama (baska PC / tek tik - onerilen)

- Etiket push edildiğinde **Actions > Build Windows Portable** çalışır ve EXE **Releases** sayfasına yüklenir (geçici olarak Actions > Artifacts'tan da indirilebilir).
- Dosya **kurulumsuzdur**: indir, cift tikla, ac. **CMD penceresi acmaz**.
- EXE imzalanmadığı için Windows SmartScreen uyarısı çıkabilir: **Daha fazla bilgi > Yine de çalıştır** ile açılabilir. Bu normaldir; uygulama açık kaynaklıdır ve internet izni istemez.
- Portable pakete `ffmpeg/ffprobe/yt-dlp` gomulur.
- Tamamen yerel calisir; hesap/API anahtari zorunlu degildir.

**İnternetsiz çalışır (v0.8 ile tamamlandı):**
- Yerel video seçme, render, altyazı gömme, kırpma/düzenleme, yayın kiti.
- Gömülü **Python + faster-whisper + small Whisper modeli** sayesinde transkripsiyon da internetsiz çalışır.
- Gömülü AI metadata ajanı (başlık/açıklama/hashtag) — internet/Ollama gerekmez.
- Yerel profiller/hesap kayıtları/ayarlar, gerçek demo klipler ve örnek proje.

**İnternet gerektiren tek durumlar:**
- Video bağlantısı indirme / canlı yayın kaydı.
- İsteğe bağlı dış AI hesapları (Gemini/Groq/OpenAI) veya Ollama görüntü modeli indirmesi.
- İsteğe bağlı büyük Whisper modellerini indirme ve GitHub Releases güncelleme kontrolü.
  Varsayılan `small` model, altyazı/görüntü analizi ve tüm düzenleme akışı internetsiz çalışır.

Portable EXE; `ffmpeg.exe`, `ffprobe.exe`, `yt-dlp.exe`, Python çalışma zamanı, Whisper modeli, demo videolar ve örnek proje ile birlikte gelir. Başka PC’ye kopyalayıp çift tıklamak yeterlidir.

### Gelistirici modu (kaynak kod)

```bat
cd kesit
npm install
npm run dev
```

- CMD penceresi gormemek icin: **`Kesit.vbs`** (onerilen). `Kesit-Baslat.cmd` da calisir.
- Tasinarabilir exe uretmek icin: `npm run pack` (`tools/` icine `ffmpeg.exe`, `ffprobe.exe`, `yt-dlp.exe` koy).

## Proje yapısı

```
kesit/
├─ electron/
│  ├─ main.js            # pencere, IPC, ayarlar, kitaplık, dışa aktarma
│  ├─ preload.js         # güvenli renderer API'si
│  ├─ cli.js             # arayüzsüz çalıştırıcı
│  └─ lib/
│     ├─ pipeline.js     # iş hattı ve olaylar
│     ├─ media.js        # ffprobe / ffmpeg sarmalayıcıları
│     ├─ highlights.js   # klip seçimi ve puanlama
│     ├─ ass.js          # 20 altyazı stili, konum/boyut/opaklık
│     ├─ downloader.js   # Tam Video İndir kuyruk motoru (bağımsız, kalıcı klasör)
│     └─ ytdlp.js        # yt-dlp kurulum, indirme ve canlı kayıt
├─ python/               # transkripsiyon ve yüz betikleri, YuNet modeli
└─ src/
   ├─ App.jsx            # sayfa yönlendirme, durum, olaylar
   ├─ pages/             # Home, Downloader, ClipSettings, Progress, Results, Projects, Guide, SettingsPage
   ├─ components/UI.jsx  # düğme, anahtar, telefon önizleme, modal
   └─ styles.css         # özgün koyu stüdyo teması
```

---

## Yol haritası

- [x] Çekirdek hat: indirme, transkript, klip seçimi, dikey kadraj, altyazı, render
- [x] Klip kitaplığı ve proje yeniden açma
- [x] 20 altyazı stili, konum/boyut/opaklık, görünüm tonları
- [x] yt-dlp ile bağlantıdan indirme ve otomatik kurulum
- [x] 9 yerel klip ajanı + otomatik başlık, açıklama, hashtag
- [x] Canlı yayından klip (YouTube Live, Twitch, Kick ve yt-dlp destekli tüm platformlar)
- [x] Toplu kuyruk, şablonlar, donanım kodlayıcı, transkript önbelleği, yayın kiti, güvenli alan
- [x] Kanal takibi ve canlı yayın otomasyonu (belirli kanalları izle, yayın başlayınca kliplere böl)
- [x] Sohbet sinyali (Twitch canlı sohbetinden heyecanlı anları bulma)
- [x] Aktif konuşmacıya göre kadraj ve iki kişilik bölünmüş ekran
- [x] Sahne kesintisi algılama, sessizlik kırpma, kapak görseli üretimi, gelişmiş ilerleme çubuğu
- [x] Tek klip düzenleyici (kırpma + yeniden render), logo/filigran, altyazı çevirisi
- [x] Yerel AI metadata ajanı (görüntü + konuşma, Ollama, ücretsiz/sınırsız)
- [x] Konuşan giriş (yerel Windows TTS)
- [ ] Konuşmacı takibi (pyannote)
- [ ] Gaming/Podcast yerleşimlerinde gerçek çoklu kamera düzeni
- [x] Tek `.exe` portable paket (kurulum yok, CMD yok)
- [x] GitHub Releases güncelleme kontrolü ve model seçici/sihirbaz
- [ ] Sessiz arka planda otomatik güncelleme kurulumu
- [x] Kampanya Keşfi: yerel, ücretsiz ve sınırsız kampanya tarama + metrik/filtre + tek tıkla klip üretimi
- [x] Yerel Kampanya Asistanı (kurallar, top klipler, 5 video planı + metadata) ve konuşmasız/sessiz kaynaklarda görsel fallback

## Kampanya Keşfi nasıl çalışır?

**Kampanya Keşfi** sayfasındaki “Kampanyaları tara” düğmesi, yalnızca istediğinde herkese açık
Content Rewards keşif sayfalarını okur ve kampanyaları bu bilgisayara kaydeder. Sonraki taramalarda
bütçe/harcanan tutar farkından **günlük yakma** ve **24 saatlik ivme** yerel olarak hesaplanır
(Content Rewards günlük ödeme geçmişi yayınlamaz; geçmiş anlık görüntüleri yalnızca senin PC'nde tutulur).

Filtreler (minimum $/1K, ödeme için maksimum görüntülenme, kalan bütçe, günlük yakma, hedef ülke,
başvuru gerektirmeyen/aktif/doğrulanmış) tamamen çevrimdışı çalışır; tarama yapmadan önce de
önbellekteki listeyi inceleyebilirsin. İnternet olmadan JSON içe aktarma da desteklenir.

Bir kampanyayı seçip **“Kampanya için klip üret”** dediğinde Kesit kampanya brief'ini, zorunlu
kelimeleri ve hashtag'leri mevcut **Kampanya modu** ayarlarına uygular; kaynak video bağlantısını
(`yt-dlp` → gömülü Whisper → 9 yerel klip ajanı → dikey render → altyazı → metadata → yayın kiti)
hattına besler. HopVisor benzeri bir akışın tamamı ücretsiz, sınırsız ve hesapsız şekilde yerel olarak çalışır.

> Kesit bu platformlarla bağlı değildir; metrikler karar destektir, gelir garantisi değildir.
> Kaynak sayfa yapısı değişirse tarama etkilenebilir; bu durumda JSON/içe aktarma yolu kullanılabilir.

---

## Destek

Kesit **açık kaynaklıdır ve satılmaz**. Tüm işlemler kendi bilgisayarında, ücretsiz ve sınırsız çalışır.
Soru, öneri veya geri bildirim için:

**Telegram / Instagram: [`josef_1510`](https://t.me/josef_1510)** · [Instagram](https://www.instagram.com/josef_1510)

---

## Lisans

Kesit'in kendi kodu **MIT** lisansı altındadır. Kullanılan bileşenler:

- FFmpeg — LGPL/GPL
- faster-whisper — MIT
- OpenCV — Apache-2.0
- YuNet yüz modeli (OpenCV Zoo) — MIT
- yt-dlp — Unlicense
- Whisper modelleri — MIT
- Electron, React, Vite — MIT

## GitHub’a yayınlama (hazır)

1. Tüm dosyaları commit et:
   ```bat
   git init
   git add .
   git commit -m "Kesit v0.9.9 - Tam Video Indir sayfasi ve bagimsiz tam video kuyrugu"
   ```
2. GitHub’da yeni bir **public repository** oluştur, remote ekle ve push et:
   ```bat
   git remote add origin https://github.com/<kullanici>/kesit.git
   git branch -M main
   git push -u origin main
   ```
3. Sürüm etiketi oluştur:
   ```bat
   git tag v0.9.9
   git push origin v0.9.9
   ```
4. GitHub **Actions > Build Windows Portable** işi `v0.9.9` etiketiyle otomatik çalışır; `Kesit-Portable-0.9.9.exe` **Releases** sayfasına yüklenir.
   Workflow, `python-runtime/` ve `models/` klasörlerini CI sırasında oluşturur; bu büyük dosyalar repoya eklenmez (`.gitignore`).
   EXE; ffmpeg/ffprobe/yt-dlp, gömülü Python, Whisper modeli, demo videolar ve örnek projeyle birlikte paketlenir.
5. Kullanıcılar **Releases** sayfasından EXE’yi indirip çift tıklar; kurulum/CMD/API anahtarı gerekmez.

> Destek: **Telegram / Instagram: [`josef_1510`](https://t.me/josef_1510)** · [Instagram](https://www.instagram.com/josef_1510)
