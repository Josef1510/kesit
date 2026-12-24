import React, { useState } from "react";
import Icon from "../lib/icons.jsx";

const STEPS = [
  {
    icon: "link",
    title: "Video veya canlı yayın bağlantısı yapıştır",
    body: "YouTube, Twitch, Kick, TikTok, Instagram, Facebook, X, Trovo, Nimo ve 1000'den fazla siteden bağlantı bırak. Canlı yayın sekmesini seçersen yayının anlık son 1–10 dakikası kaydedilip kliplenir. Ya da bilgisayarındaki bir dosyayı sürükle. Video kendi diskine indirilir. Birden fazla video eklemek için “kuyruğa ekle” düğmesini kullan.",
  },
  {
    icon: "palette",
    title: "Düzenini ve altyazını seç",
    body: "Oyun, IRL veya podcast düzenini seç. 9:16, 4:5, 3:4 gibi şekillerden birini belirle, altyazı stiline ve konumuna karar ver. Hazır şablonlarla tek tıkla ayar yapabilir, kendi şablonunu kaydedebilirsin. Önizlemedeki “Güvenli alan” düğmesi TikTok/Shorts/Reels arayüzünün kapladığı bölgeleri gösterir.",
  },
  {
    icon: "spark",
    title: "Kliplerini bul",
    body: "Kesit konuşmayı yazıya çevirir, sahne kesintilerini ve sessiz boşlukları tarar, dokuz yerel ajan en iyi anları puanlar, yüzü takip ederek dikey kadraja alır ve altyazıyı videoya gömer. Her klip için başlık, açıklama, hashtag ve en net kareden kapak üretilir. Ses -14 LUFS'a eşitlenir, kamera hafifçe hareket eder ve açılışta başlık görünür. İlerleme ekranında kalan süreyi de görürsün.",
  },
  {
    icon: "eye",
    title: "Kliplerini incele",
    body: "Sonuç ekranında klipler en iyiden başlayarak gelir. Ok tuşlarıyla gez, Enter ile oynat. Her klip için başlık, açıklama, hashtag, alternatif başlıklar ve “neden seçildi” gerekçeleri otomatik yazılır; tek tıkla kopyala. SRT düğmesi altyazı dosyasını açar.",
  },
  {
    icon: "download",
    title: "Kaydet ve paylaş",
    body: "Klipler otomatik olarak Videolar/Kesit klasörüne yazılır. “Yayın kiti” düğmesi her klip için TikTok, Shorts, Reels ve genel metinleri ayrı dosyalara yazar. İstersen başka bir klasöre kopyala, doğrudan Reels, Shorts veya TikTok'a yükle.",
  },
  {
    icon: "folder",
    title: "Projelerine dön",
    body: "Her iş proje olarak saklanır. Daha sonra Projeler sayfasından açıp klipleri yeniden izleyebilir, klasörünü bulabilirsin.",
  },
  {
    icon: "zap",
    title: "Canlı kanalları izle",
    body: "Canlı izleme sayfasına kanal bağlantısı ekle. Uygulama açık olduğu sürece kanalı arka planda kontrol eder; yayın başladığında ayarladığın kadarlık kayıt alır ve klipleri otomatik hazırlar. 'Şimdi klipleri al' ile istediğin an elle de başlatabilirsin.",
  },
];

const FAQ = [
  {
    q: "Yapay zeka anahtarı veya hesap gerekiyor mu?",
    a: "Hayır. Gömülü ajan sayesinde hiçbir hesap, API anahtarı veya kurulum gerekmez; taşınabilir sürümü indirip açtığında çalışır. İstersen Hesaplar sayfasından Gemini/Groq gibi ücretsiz kotalı bir servis veya yerel Ollama ekleyerek daha iyi sonuç alabilirsin; bunlar tamamen isteğe bağlıdır.",
  },
  {
    q: "Klipleri yapay zeka nasıl seçiyor?",
    a: "Kesit transkripti cümlelere böler ve her pencereyi dokuz yerel ajanla puanlar: hook (açılış gücü), tempo (konuşma hızı), değer (somut bilgi ve sayı), merak (soru ve açık uç), duygu (vurgu), hikaye (anlatı akışı), tutma (sonuna kadar izletme), yapı (cümle bütünlüğü) ve netlik (spam cezası). Birbirine değen adaylar elenir, en yüksek puanlı ve en iyi yayılan klipler kalır. Hepsi yerel çalışır, sınır yoktur.",
  },
  {
    q: "Başlık, açıklama ve hashtag nereden geliyor?",
    a: "AI ajanı klibin GERÇEK GÖRÜNTÜSÜNÜ ve konuşmasını birlikte analiz eder. Önce Hesaplar sayfasına eklediğin AI servisini, sonra Ollama'yı, yoksa gömülü ajanı (OpenCV + yerel sezgi) kullanır. Hiçbir kurulum yapmazsan da içeriğe özgü başlık/açıklama/hashtag üretilir. Sonuç kartındaki Metin düğmesi üçünü birlikte kopyalar.",
  },
  {
    q: "Görüntü analizi için ne kurmam gerekiyor?",
    a: "Hiçbir şey kurman gerekmez: gömülü ajan karelerden ışık/renk/kişi/detay etiketleri çıkarır. Daha detaylı tarif istersen Ollama'yı kurup qwen2.5vl:3b (görüntü) ve qwen2.5:3b (metin) modellerini indir; Ayarlar → Yerel AI ajanı bölümünden motoru, adresi ve modelleri değiştirebilirsin. Modeller boşsa uygun olanlar otomatik bulunur. Gömülü/Ollama modunda her şey kendi bilgisayarında kalır, sınır yoktur.",
  },
  {
    q: "Bir klibi sonradan düzenleyebilir miyim?",
    a: "Evet. Sonuçlar sayfasındaki “Düzenle” düğmesiyle klibi aç; baş/son kırpma, başlık ve altyazı zamanlamasını değiştirip yeniden render edebilirsin. Logo/filigran, kapanış kartı, altyazı çevirisi ve sesli giriş (hook) ayarları da Klip ayarları sayfasındadır.",
  },
  {
    q: "Hesaplar sayfasında ne yapabilirim?",
    a: "Dört bölüm var: AI servisleri (opsiyonel API anahtarları), yayın hesapları (TikTok/YouTube/Instagram/Facebook için isim ve kullanıcı adı), tarayıcı oturumları (giriş isteyen canlılar için yt-dlp çerez profili) ve yerel profiller (bu bilgisayardaki kullanıcı alanları). Tümü accounts.json dosyasında tutulur; Kesit'te bulut hesabı veya giriş yoktur. Yayın hesapları otomatik yükleme yapmaz, yayın kitini hazırlar.",
  },
  {
    q: "Kampanya Keşfi nedir, ücretli mi?",
    a: "Tamamen ücretsiz ve sınırsızdır. Kampanya Keşfi sayfası herkese açık Content Rewards kampanyalarını yalnızca sen tıkladığında bu bilgisayara kaydeder; $/1K oranı, kalan bütçe, günlük/24 saatlik ödeme hızı, ödeme için gereken görüntülenme, hedef ülke ve kalan gün gibi metrikleri yerel olarak hesaplar. Bir kampanyayı seçip 'Kampanya için klip üret' dediğinde brief, zorunlu kelimeler ve hashtag'ler Kesit'in yerel klip hattına uygulanır. Hesap, abonelik veya API anahtarı gerekmez; geçmiş yalnızca campaigns.json dosyasında tutulur.",
  },
  {
    q: "Kampanya kimin hesabına gönderilir, Kesit otomatik yükler mi?",
    a: "Hayır, Kesit otomatik yükleme veya gönderim yapmaz ve şifre saklamaz. Her kampanyada banner, marka logosu, kampanya sahibi (yayıncı), doğrulama durumu, yayıncı profili ve kampanya sayfası açıkça gösterilir. Hazırladığın klipleri Content Rewards hesabınla 'Kampanyaya git / katıl' bağlantısından ilgili kampanya sayfasına yükleyebilirsin; güncel şartlar için kampanya sayfası esastır.",
  },
  {
    q: "Kampanya Asistanı bana neler üretir?",
    a: "Seçilen kampanyanın brief'ini ve ödeme kurallarını özetler, varsa en çok izlenen örnek klipleri listeler ve 5 video planı çıkarır: hook, açı, süre, kaynak, neden, başlık, açıklama ve hashtag. Her planı kopyalayabilir, 'Ayarları uygula' ile Kesit ayarlarına taşıyabilir veya 'Bu kaynakla üret' ile doğrudan klip üretebilirsin. Asistan tamamen yerel ve kural tabanlıdır; API anahtarı veya hesap gerekmez.",
  },
  {
    q: "Konuşması olmayan / sessiz videodan klip çıkarılır mı?",
    a: "Evet. Konuşma algılanamadığında, video hiç ses akışı içermediğinde veya yerel Whisper modeli yüklenemediğinde Kesit işi durdurmaz; sahne kesimleri ve süre penceresiyle görsel modda klip üretir. Başlık, açıklama ve hashtag'ler yerel ajanlarla hazırlanır; kampanya modundaysa ses/transkriptten bağımsız olarak her klipte kampanya brief'i, zorunlu kelimeler ve hashtag'ler son kez uygulanır ve kural uygunluğu gösterilir.",
  },
  {
    q: "Destek ve iletişim?",
    a: "Kesit açık kaynaklıdır ve satılmaz. Soru, öneri veya geri bildirim için Telegram/Instagram: josef_1510.",
  },
  {
    q: "Videom bir yere yükleniyor mu?",
    a: "Video indirme, ses çıkarma, konuşma tanıma, yüz takibi ve render işlemlerinin tamamı kendi bilgisayarında yapılır. Gömülü ajan veya Ollama kullanırken hiçbir kare veya ses dosyası sunucuya gönderilmez. Yalnızca sen açıkça bir AI hesabı (Gemini/OpenAI/Groq) eklersen metadata üretimi için kareler o servise API isteğiyle gönderilir; video dosyası yüklenmez.",
  },
  {
    q: "Kesit Pro'da ne var?",
    a: "Pro yok. Kesit'te klip sayısı, video süresi, altyazı stili, çözünürlük veya filigran gibi hiçbir sınır yok. Her özellik herkes için açık.",
  },
  {
    q: "Bilgisayarımda çalışır mı?",
    a: "Windows 10/11, en az 8 GB RAM ve boş disk alanı önerilir. Small model 8 GB RAM'li makinelerde rahat çalışır. Large v3 Turbo daha iyi Türkçe doğruluğu verir ama daha fazla RAM ve süre ister.",
  },
  {
    q: "Türkçe ve diğer diller destekleniyor mu?",
    a: "Evet. Türkçe başta olmak üzere İngilizce, Almanca, Fransızca, İspanyolca, Arapça ve Rusça desteklenir. Otomatik algıla seçeneğiyle dili Kesit bulur. Altyazıda Türkçe büyük harf kuralları doğru uygulanır.",
  },
  {
    q: "Canlı yayından klip alabilir miyim?",
    a: "Evet. Ana sayfada Canlı yayın sekmesini seç, yayın bağlantısını yapıştır ve kayıt süresini belirle. Kesit yayının o anki son 1–10 dakikasını kaydeder; kayıt bitince dokuz ajan en iyi anları seçer, başlık, açıklama ve hashtag yazar. YouTube, Twitch, Kick, TikTok, Instagram, Facebook, X, Trovo, Nimo, Bigo, Rumble, DLive, Chzzk, SOOP ve yt-dlp'nin desteklediği tüm canlı platformlar çalışır. TikTok, Instagram ve Facebook gibi giriş isteyen yayınlarda Ayarlar → Gelişmiş bölümünden tarayıcı çerezlerini aç. Kayıt bittikten sonra yayın devam etse bile klip üretimi tamamlanır. Bir kanalı sürekli izlemek istersen Canlı izleme sayfasına ekle; yayın başladığında iş otomatik başlar.",
  },
  {
    q: "Klipler neden bazen 30 saniyeden kısa?",
    a: "Kesit cümle sınırlarında keser. Cümle bitmeden klip kesilmesin diye hedef sürenin biraz altında veya üstünde durabilir. Uzunluk olarak 15, 30, 45, 60 veya 90 saniye seçebilir, otomatiğe bırakabilirsin.",
  },
];

export default function Guide({ onStart, env, tool }) {
  const [open, setOpen] = useState(0);

  return (
    <div className="guide-page">
      <header className="page-head simple">
        <div className="page-head-titles">
          <span className="eyebrow"><Icon name="guide" size={14} /> Rehber</span>
          <h1>Yedi adımda ilk klip</h1>
          <p>Kesit'i ilk kez kullanıyorsan buradan başla. Ortalama işlem süresi videonun uzunluğuna göre 3–15 dakika.</p>
        </div>
        <div className="page-head-actions">
          <button type="button" className="btn primary" onClick={onStart}>
            <Icon name="spark" size={16} /> Hemen başla
          </button>
        </div>
      </header>

      <div className="guide-grid">
        <section className="guide-steps">
          {STEPS.map((step, index) => (
            <article className="guide-step card" key={step.title}>
              <span className="guide-num">{String(index + 1).padStart(2, "0")}</span>
              <span className="guide-icon"><Icon name={step.icon} size={19} /></span>
              <div>
                <h3>{step.title}</h3>
                <p>{step.body}</p>
              </div>
            </article>
          ))}
        </section>

        <aside className="guide-side">
          <div className="card faq-card">
            <div className="panel-head">
              <h3><Icon name="info" size={16} /> Sık sorulanlar</h3>
            </div>
            {FAQ.map((item, index) => (
              <div className={`faq ${open === index ? "open" : ""}`} key={item.q}>
                <button type="button" onClick={() => setOpen(open === index ? -1 : index)}>
                  <span>{item.q}</span>
                  <Icon name="chevron" size={15} className={open === index ? "down" : ""} />
                </button>
                {open === index ? <p>{item.a}</p> : null}
              </div>
            ))}
          </div>

          <div className="card guide-check">
            <div className="panel-head">
              <h3><Icon name="cpu" size={16} /> Hazırlık durumu</h3>
            </div>
            <div className="check-row">
              <span className={`dot ${env?.ffmpeg?.ok ? "ok" : "bad"}`} />
              <div><b>FFmpeg</b><small>{env?.ffmpeg?.ok ? "Video işleme hazır" : "Bulunamadı — kurulum gerekli"}</small></div>
            </div>
            <div className="check-row">
              <span className={`dot ${env?.python?.ok ? "ok" : "bad"}`} />
              <div><b>Whisper + OpenCV</b><small>{env?.python?.ok ? "Konuşma ve yüz takibi hazır" : "Python paketleri eksik"}</small></div>
            </div>
            <div className="check-row">
              <span className={`dot ${tool?.installed ? "ok" : "muted"}`} />
              <div><b>Bağlantı indirici</b><small>{tool?.installed ? `yt-dlp ${tool.version || ""} hazır` : "İlk bağlantıda otomatik kurulur"}</small></div>
            </div>
            <p className="tiny">Eksik bir şey varsa Ayarlar → Başlangıç bölümünden kontrol edebilirsin.</p>
          </div>

          <div className="card tip-card">
            <span className="tip-icon"><Icon name="zap" size={18} /></span>
            <div>
              <b>İpucu</b>
              <p>Uzun videolarda "Otomatik" klip sayısı videonun tamamını tarar. Hızlı deneme için 10–20 dakikalık bir bölümle başla.</p>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
