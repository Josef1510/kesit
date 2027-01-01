"use strict";

/* Tam Video İndir çekirdeği birim testleri — dış ağa çıkmaz, mock yt-dlp ile çalışır. */

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const {
  createDownloader,
  parseUrlList,
  normalizeHttpUrl,
  normalizeProxy,
  normalizeReferer,
  normalizeAuthOptions,
  buildFormatSelector,
  buildDownloadArgs,
  parseProgressLine,
} = require("../electron/lib/downloader");
const ytdlp = require("../electron/lib/ytdlp");

let passed = 0;
function test(name, fn) {
  return Promise.resolve()
    .then(fn)
    .then(() => {
      passed += 1;
      console.log(`  ✓ ${name}`);
    })
    .catch((err) => {
      console.error(`  ✗ ${name}`);
      console.error(err);
      process.exitCode = 1;
    });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn, timeoutMs = 4000, label = "koşul") {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try { if (fn()) return; } catch {}
    await sleep(25);
  }
  throw new Error(`Zaman aşımı: ${label}`);
}

(async () => {
  console.log("Tam Video İndir birim testleri");

  await test("URL ayrıştırma: satır/boşluk ayırır, tekilleştirir, geçersizi ayırır", () => {
    const r = parseUrlList("https://example.com/a\nhttps://example.com/a  https://youtu.be/xyz\nnotaurl\nftp://x.com/f");
    assert.equal(r.urls.length, 2);
    assert.equal(r.invalid.length, 2);
    assert.equal(normalizeHttpUrl("javascript:alert(1)"), null);
    assert.equal(normalizeHttpUrl("https://example.com/video"), "https://example.com/video");
  });

  await test("URL ayrıştırma: tek seferde en fazla 50 bağlantı", () => {
    const many = Array.from({ length: 60 }, (_, i) => `https://example.com/v/${i}`).join("\n");
    const r = parseUrlList(many);
    assert.equal(r.urls.length, 50);
    assert.equal(r.overflow, 10);
  });

  await test("Proxy ve Referer doğrulama", () => {
    assert.equal(normalizeProxy("127.0.0.1:7890"), "http://127.0.0.1:7890");
    assert.equal(normalizeProxy("socks5://127.0.0.1:1080"), "socks5://127.0.0.1:1080");
    assert.throws(() => normalizeProxy("bad host with spaces"), /Proxy/);
    assert.throws(() => normalizeProxy("ftp://127.0.0.1"), /proxy/i);
    assert.equal(normalizeReferer("https://example.com/page"), "https://example.com/page");
    assert.throws(() => normalizeReferer("javascript:x"), /Referer/);
  });

  await test("cookies.txt varsa dosya doğrulanır ve tarayıcı çerezini ezer", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "kesit-dl-auth-"));
    try {
      const cookieFile = path.join(tmp, "cookies.txt");
      fs.writeFileSync(cookieFile, "# Netscape HTTP Cookie File\n", "utf8");
      const auth = normalizeAuthOptions({ cookiesFile: cookieFile, cookiesFromBrowser: "chrome" });
      assert.equal(auth.cookiesFile, cookieFile);
      assert.throws(() => normalizeAuthOptions({ cookiesFile: path.join(tmp, "yok.txt") }), /cookies\.txt/);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 60 });
    }
  });

  await test("Kalite seçici: 1080p, MP3 ve MP4 birleştirme", () => {
    assert.match(buildFormatSelector("1080p", "mp4").format, /height<=1080/);
    assert.equal(buildFormatSelector("720p", "mkv").mergeFormat, "mkv");
    const audio = buildFormatSelector("audio", "mp4");
    assert.equal(audio.format, "ba/b");
    assert.ok(audio.extraArgs.includes("mp3"));
  });

  await test("Argüman üretimi: cookies.txt, proxy, referer, ffmpeg-location, playlist, çıktı klasörü", () => {
    const args = buildDownloadArgs({
      url: "https://example.com/watch?v=1",
      saveDir: "C:\\Kesit Videolar",
      quality: "1080p",
      container: "mp4",
      cookiesFromBrowser: "firefox",
      cookiesFile: "C:\\cookies.txt",
      proxy: "http://127.0.0.1:7890",
      referer: "https://ref.example/",
      allowPlaylist: true,
      playlistLimit: 7,
    }, { ffmpegArgs: ["--ffmpeg-location", "C:\\ffmpeg"] });

    assert.ok(args.includes("--cookies") && args.includes("C:\\cookies.txt"));
    assert.ok(!args.includes("--cookies-from-browser"), "cookies.txt varken tarayıcı çerezi eklenmemeli");
    assert.ok(args.includes("--proxy") && args.includes("http://127.0.0.1:7890"));
    assert.ok(args.includes("--referer") && args.includes("https://ref.example/"));
    assert.ok(args.includes("--ffmpeg-location") && args.includes("C:\\ffmpeg"));
    assert.ok(args.includes("--yes-playlist") && args.includes("7"));
    assert.ok(!args.includes("--no-playlist"));
    assert.ok(args.includes("after_move:filepath"));
    assert.ok(args.includes("-P") && args.includes("C:\\Kesit Videolar"));
    assert.equal(args[args.length - 1], "https://example.com/watch?v=1");
  });

  await test("Varsayılan tek video indirir (--no-playlist)", () => {
    const args = buildDownloadArgs({
      url: "https://example.com/1",
      saveDir: os.tmpdir(),
      quality: "best",
      container: "mp4",
      allowPlaylist: false,
    });
    assert.ok(args.includes("--no-playlist"));
    assert.ok(!args.includes("--cookies-from-browser"));
  });

  await test("İlerleme satırı ayrıştırma (NA değerleri güvenli)", () => {
    assert.equal(parseProgressLine("normal bir log satırı"), null);
    const p = parseProgressLine("KESITDL|524288|1048576|NA|250000|NA");
    assert.equal(p.percent, 50);
    assert.equal(p.speed, 250000);
    assert.equal(p.eta, 0);
    const full = parseProgressLine("KESITDL|1048576|1048576|NA|524288|2");
    assert.equal(full.percent, 99.8); // 99.8'de sabitlenir; %100 doğrulamadan sonra verilir
    assert.equal(full.eta, 2);
  });

  await test("Hata sınıflandırma: DRM, unsupported, çerez çözme, 403, bot, format, üyelik", () => {
    assert.equal(ytdlp.classifyError("ERROR: Unsupported URL: https://fanvue.com/x").code, "unsupported_url");
    assert.equal(ytdlp.classifyError("ERROR: This video is protected by Widevine DRM").code, "drm");
    assert.equal(ytdlp.classifyError("Failed to decrypt with DPAPI (App-Bound Encryption)").code, "cookie_decrypt");
    assert.equal(ytdlp.classifyError("ERROR: [PornHub] abc: HTTP Error 403: Forbidden").code, "forbidden");
    assert.equal(ytdlp.classifyError("Sign in to confirm you're not a bot").code, "age_gate");
    assert.equal(ytdlp.classifyError("ERROR: Requested format is not available").code, "format");
    assert.equal(ytdlp.classifyError("ERROR: Private video. Login required").code, "login_required");
    assert.equal(ytdlp.classifyError("ERROR: HTTP Error 404: Not Found").code, "not_found");
    assert.equal(ytdlp.classifyError("Zaman aşımı (60 sn): site yanıt vermedi.").code, "timeout");
  });

  await test("Kuyruk: sırayla (tek iş), tam dosya doğrulama, atomik kayıt, tekil kayıt klasörü", async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "kesit-dl-q-"));
    try {
      const saveDir = path.join(tmp, "Kalıcı Videolar");
      const order = [];
      let concurrent = 0;
      let maxConcurrent = 0;
      const mockYt = {
        isInstalled: () => true,
        install: async () => {},
        ffmpegLocationArgs: () => ["--ffmpeg-location", path.join(tmp, "ff")],
        authArgs: (item) => (item.cookiesFile ? ["--cookies", item.cookiesFile] : []),
        classifyError: (m) => ytdlp.classifyError(m),
        probe: async (url) => {
          await sleep(15);
          return {
            id: "id" + url.split("/").pop(),
            title: "Video " + url.split("/").pop(),
            duration: 30,
            platform: { name: "MockSite" },
            availableHeights: [1080, 720],
            isLive: false,
            hasDrm: false,
          };
        },
        run: async (args, { onLine, signal }) => {
          concurrent += 1;
          maxConcurrent = Math.max(maxConcurrent, concurrent);
          const url = args[args.length - 1];
          const tag = url.split("/").pop();
          order.push(tag);
          onLine("KESITDL|500000|1000000|NA|250000|2");
          await sleep(60);
          if (signal?.aborted) {
            concurrent -= 1;
            const e = new Error("İptal edildi");
            e.cancelled = true;
            throw e;
          }
          const dir = args[args.indexOf("-P") + 1];
          fs.mkdirSync(dir, { recursive: true });
          const out = path.join(dir, `Video ${tag} [id${tag}].mp4`);
          fs.writeFileSync(out, Buffer.alloc(2048, 7));
          onLine("[Merger] Merging formats into \"" + out + "\"");
          concurrent -= 1;
          return out + "\n";
        },
      };

      const events = [];
      const dl = createDownloader({
        ytdlp: mockYt,
        userDataDir: path.join(tmp, "userData"),
        defaultSaveDir: path.join(tmp, "DefaultSave"),
        emit: (s) => events.push(s),
      });

      const addRes = dl.add({
        urls: "https://site.test/1\nhttps://site.test/2\nhttps://site.test/3\nhttps://site.test/1",
        startNow: true,
        options: { saveDir, quality: "1080p" },
      });
      assert.equal(addRes.ok, true);
      assert.equal(addRes.addedCount, 3, "Metin içindeki tekrarlar parseUrlList ile tekilleşmeli");
      assert.equal(addRes.duplicatesCount, 0);

      const dupRes = dl.add({ urls: "https://site.test/1", startNow: false, options: { saveDir } });
      assert.equal(dupRes.ok, true);
      assert.equal(dupRes.addedCount, 0, "Zaten aktif kuyrukta olan URL eklenmemeli");
      assert.equal(dupRes.duplicatesCount, 1);

      await waitFor(() => dl.getState().items.filter((i) => i.status === "done").length === 3, 4000, "3 indirme tamamlanmalı");
      await waitFor(() => dl.getState().running === false, 2000, "kuyruk boşalmalı");

      assert.equal(maxConcurrent, 1, "Aynı anda yalnızca 1 video indirilmeli");
      assert.deepEqual(order, ["1", "2", "3"], "Kuyruk ekleme sırasıyla çalışmalı");
      const state = dl.getState();
      for (const item of state.items) {
        assert.equal(item.saveDir, saveDir);
        assert.ok(item.filePath.startsWith(saveDir), "Dosya Temp yerine seçilen klasörde olmalı");
        assert.ok(fs.existsSync(item.filePath));
        assert.equal(item.percent, 100);
        assert.equal(item.fileSize, 2048);
        assert.equal(item.title.startsWith("Video "), true);
      }

      const saved = JSON.parse(fs.readFileSync(path.join(tmp, "userData", "downloads.json"), "utf8"));
      assert.equal(saved.items.length, 3);
      assert.ok(events.length > 0, "Arayüze olay gönderilmiş olmalı");

      dl.shutdown();
    } finally {
      await sleep(60);
      fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 60 });
    }
  });

  await test("İptal: bekleyen kaldırılır, çalışan iptal edilir, kalan kuyruk devam eder", async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "kesit-dl-cancel-"));
    try {
      const downloaded = [];
      const mockYt = {
        isInstalled: () => true,
        install: async () => {},
        ffmpegLocationArgs: () => [],
        classifyError: (m) => ytdlp.classifyError(m),
        probe: async (url) => ({ id: "x", title: url, duration: 10, isLive: false, hasDrm: false, platform: { name: "T" } }),
        run: (args, { signal }) => new Promise((resolve, reject) => {
          const url = args[args.length - 1];
          const tag = url.split("/").pop();
          const t = setTimeout(() => {
            signal.removeEventListener("abort", onAbort);
            downloaded.push(tag);
            const dir = args[args.indexOf("-P") + 1];
            fs.mkdirSync(dir, { recursive: true });
            const out = path.join(dir, `out [${tag}].mp4`);
            fs.writeFileSync(out, "data");
            resolve(out);
          }, 90);
          const onAbort = () => {
            clearTimeout(t);
            const e = new Error("İptal edildi");
            e.cancelled = true;
            reject(e);
          };
          signal.addEventListener("abort", onAbort, { once: true });
        }),
      };

      const dl = createDownloader({ ytdlp: mockYt, userDataDir: path.join(tmp, "ud"), defaultSaveDir: path.join(tmp, "out") });
      dl.add({
        urls: "https://s.test/a\nhttps://s.test/b\nhttps://s.test/c\nhttps://s.test/d",
        startNow: true,
        options: { saveDir: path.join(tmp, "out") },
      });

      await waitFor(() => downloaded.includes("a") && dl.getState().activeId !== null, 3000, "b çalışmaya başlasın");
      const items = dl.getState().items;
      const activeItem = items.find((i) => i.id === dl.getState().activeId);
      const queuedC = items.find((i) => i.url.endsWith("/c"));

      dl.cancel(queuedC.id);
      dl.cancel(activeItem.id);

      await waitFor(() => downloaded.includes("d") && dl.getState().running === false, 3000, "d indirilmeli");
      const finalItems = dl.getState().items;
      assert.deepEqual(downloaded, ["a", "d"]);
      assert.equal(finalItems.find((i) => i.url.endsWith("/b")).status, "cancelled");
      assert.equal(finalItems.find((i) => i.url.endsWith("/c")).status, "cancelled");
      assert.equal(finalItems.find((i) => i.url.endsWith("/d")).status, "done");
      dl.shutdown();
    } finally {
      await sleep(50);
      fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 60 });
    }
  });

  await test("Ön kontrol engelleri: DRM ve bitmeyen canlı yayın indirmeye geçmez; tekrar dene çalışır", async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "kesit-dl-pre-"));
    try {
      let runCalls = 0;
      let failOnce = true;
      const mockYt = {
        isInstalled: () => true,
        install: async () => {},
        ffmpegLocationArgs: () => [],
        classifyError: (m) => ytdlp.classifyError(m),
        probe: async (url) => {
          if (url.endsWith("/drm")) return { id: "drm", title: "DRM", hasDrm: true, isLive: false, platform: { name: "T" } };
          if (url.endsWith("/live")) return { id: "live", title: "Canlı", hasDrm: false, isLive: true, platform: { name: "T" } };
          if (url.endsWith("/uns")) {
            const e = new Error("Bu sayfa özel bir oynatıcı kullanıyor.");
            e.errorCode = "unsupported_url";
            throw e;
          }
          if (url.endsWith("/flaky") && failOnce) {
            failOnce = false;
            throw new Error("ERROR: HTTP Error 403: Forbidden");
          }
          return { id: "okflaky", title: "Tamam", hasDrm: false, isLive: false, platform: { name: "T" } };
        },
        run: async (args) => {
          runCalls += 1;
          const dir = args[args.indexOf("-P") + 1];
          fs.mkdirSync(dir, { recursive: true });
          const out = path.join(dir, "ok [okflaky].mp4");
          fs.writeFileSync(out, "abc");
          return out;
        },
      };

      const dl = createDownloader({ ytdlp: mockYt, userDataDir: path.join(tmp, "ud"), defaultSaveDir: path.join(tmp, "out") });
      dl.add({
        urls: "https://s.test/drm https://s.test/live https://s.test/uns https://s.test/flaky",
        startNow: true,
        options: { saveDir: path.join(tmp, "out") },
      });
      await waitFor(() => dl.getState().running === false && dl.getState().items.every((i) => i.status === "error"), 4000, "4 hata sonuçlanmalı");
      assert.equal(runCalls, 0, "DRM/canlı/analiz hatası olanlar download aşamasına geçmemeli");

      const items = dl.getState().items;
      assert.ok(items.find((i) => i.url.endsWith("/drm")).error.includes("DRM"));
      assert.ok(items.find((i) => i.url.endsWith("/live")).error.includes("canlı"));
      assert.equal(items.find((i) => i.url.endsWith("/uns")).errorCode, "unsupported_url");
      assert.equal(items.find((i) => i.url.endsWith("/flaky")).errorCode, "forbidden");

      const flakyId = items.find((i) => i.url.endsWith("/flaky")).id;
      dl.retry(flakyId);
      await waitFor(() => dl.getState().items.find((i) => i.id === flakyId).status === "done", 3000, "retry başarılı");
      assert.equal(runCalls, 1);
      dl.shutdown();
    } finally {
      await sleep(50);
      fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 60 });
    }
  });

  await test("Uygulama kapanışında yarım kalan kayıt 'Yarıda kesildi' olur, kendiliğinden başlamaz", async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "kesit-dl-resume-"));
    try {
      const ud = path.join(tmp, "ud");
      fs.mkdirSync(ud, { recursive: true });
      fs.writeFileSync(path.join(ud, "downloads.json"), JSON.stringify({
        prefs: { quality: "720p", saveDir: path.join(tmp, "kayit") },
        items: [{ id: "x1", url: "https://s.test/1", status: "downloading", percent: 42, seq: 1 }],
      }), "utf8");

      let started = 0;
      const mockYt = { isInstalled: () => true, probe: async () => { started++; }, run: async () => { started++; } };
      const dl = createDownloader({ ytdlp: mockYt, userDataDir: ud, defaultSaveDir: tmp });
      const st = dl.getState();
      assert.equal(st.items[0].status, "cancelled");
      assert.match(st.items[0].error, /Uygulama kapandığı/);
      assert.equal(st.prefs.quality, "720p");
      assert.equal(st.prefs.saveDir, path.join(tmp, "kayit"));
      await sleep(80);
      assert.equal(started, 0);
      assert.equal(dl.start().started, false);

      const badProxy = dl.savePrefs({ proxy: "http://bad proxy" });
      assert.equal(badProxy.ok, false);
      dl.shutdown();
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 60 });
    }
  });

  console.log(`\n${passed} test ${process.exitCode ? "tamamlandı (bazıları hatalı)" : "başarıyla geçti"}.`);
})();
