# Kesit — Üçüncü Taraf Bildirimleri

Kesit'in kendi kaynak kodu MIT lisansıdır (`LICENSE`). Aşağıdaki bileşenler kendi lisansları altında
kalır ve portable EXE ile birlikte dağıtılır. Tam lisans metinlerine bağlantılar aşağıdadır.

## Paketlenen bileşenler

| Bileşen | Lisans | Kaynak / lisans metni |
| --- | --- | --- |
| Electron | MIT | https://github.com/electron/electron/blob/main/LICENSE |
| React, React DOM | MIT | https://github.com/facebook/react/blob/main/LICENSE |
| Vite, @vitejs/plugin-react | MIT | https://github.com/vitejs/vite/blob/main/LICENSE |
| FFmpeg / ffprobe (gyan.dev essentials) | GPL-2.0-or-later | https://ffmpeg.org/legal.html · https://ffmpeg.org/download.html |
| yt-dlp | Unlicense | https://github.com/yt-dlp/yt-dlp/blob/master/LICENSE |
| Python 3.12 (gömülü runtime) | PSF License | https://docs.python.org/3/license.html |
| faster-whisper | MIT | https://github.com/SYSTRAN/faster-whisper/blob/master/LICENSE |
| CTranslate2 | MIT | https://github.com/OpenNMT/CTranslate2/blob/master/LICENSE |
| PyAV (`av`) | BSD-2-Clause | https://github.com/PyAV-Org/PyAV/blob/main/LICENSE.txt |
| `huggingface-hub` | Apache-2.0 | https://github.com/huggingface/huggingface_hub/blob/main/LICENSE |
| `tokenizers` | Apache-2.0 | https://github.com/huggingface/tokenizers/blob/main/LICENSE |
| ONNX Runtime | MIT | https://github.com/microsoft/onnxruntime/blob/main/LICENSE |
| NumPy | BSD-3-Clause | https://github.com/numpy/numpy/blob/main/LICENSE.txt |
| OpenCV (`opencv-python-headless`) | Apache-2.0 | https://github.com/opencv/opencv/blob/4.x/LICENSE |
| YuNet yüz modeli (OpenCV Zoo) | MIT | https://github.com/opencv/opencv_zoo/blob/main/LICENSE |
| Whisper small model (`Systran/faster-whisper-small`) | MIT | https://github.com/openai/whisper/blob/main/LICENSE |

İlgili paketlerin bağımlılıkları da kendi lisanslarına tabidir.

## FFmpeg (GPL) uyumluluk notu

Portable EXE, GPL lisanslı FFmpeg/ffprobe ikili dosyalarını içerir. FFmpeg'in kaynak kodu
**https://ffmpeg.org/download.html** adresinden, uygulanabilir lisans metni ise
**https://ffmpeg.org/legal.html** adresinden ücretsiz olarak temin edilebilir. Bu bildirim,
GPL kapsamındaki kaynak temin yükümlülüğünü karşılamak içindir. Kesit'in kendi kodu GPL kapsamına
girmez; FFmpeg ayrı bir süreç olarak çağrılır.

## Markalar

YouTube, Twitch, Kick, TikTok, Instagram, Facebook, X, Trovo ve katalogdaki diğer adlar ilgili
sahiplerinin ticari markalarıdır. Kesit bu platformlarla bağlı değildir, sponsor edilmemiştir veya
onaylanmamıştır. Logo işaretleri Kesit için özgün olarak çizilmiş sade geometrik temsillerdir;
katalogdaki diğer siteler için yerel monoagram logolar üretilir. Hiçbir marka varlığı kopyalanmaz
ve harici görsel/API kullanılmaz.

## Örnek videolar (demo)

`public/samples/` ve `public/demo-project/` içindeki örnek klipler Pexels lisanslı, ücretsiz
kullanılabilir kaynak görüntülerden ffmpeg ile birleştirilip yerel olarak yeniden kodlanmıştır.
Altyazılar, kapak metni ve örnek proje transkripti Kesit tarafından üretilmiştir.

- **Video of a Woman Talking** — Alexander Suhorucov — https://www.pexels.com/video/video-of-a-woman-talking-6535040/ — Pexels License (https://www.pexels.com/license/)
- **Woman Talking In Front of the Camera** — Antoni Shkraba — https://www.pexels.com/video/woman-talking-in-front-of-the-camera-8048443/ — Pexels License (https://www.pexels.com/license/)

Pexels içeriği ücretsizdir; atıf zorunlu değildir, ancak kaynağı belirtiyoruz. Bu klipler yalnızca
ürün demosu içindir; Kesit/Pexels/yazarlar arasında sponsorluk veya onay ilişkisi yoktur.

## Site kataloğu verisi

`src/lib/sites.js` içindeki alan adları herkese açık top-site listelerinden birleştirilip
filtrelenmiştir:

- https://github.com/MonaxGT/DNSspoof/blob/master/top-1000.txt
- https://github.com/bensooter/URLchecker/blob/master/top-1000-websites.txt
- https://github.com/libscore/crawler/blob/master/sites-1000.txt

Yalnızca alan adı verisi kullanılmıştır; listelerin sıralama/ölçüm verileri dahil edilmemiştir.
