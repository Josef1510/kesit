"use strict";

/* Dayanıklılık regresyon testleri (v0.9.10 adayı):
 * - yt-dlp JS runtime (--js-runtimes node:<execPath> + child-only ELECTRON_RUN_AS_NODE)
 * - download / record merdivenleri (403 taze probe + Referer, mweb, progressive, fast-fail, iptal)
 * - classifyError yeni hata kodları, monoton ilerleme, .part temizliği, timeout
 * - 127.0.0.1 HTTP sunucu üzerinde GERÇEK yt-dlp ile 403 -> Referer fallback ve gerçek MP4 indirme
 * - pipeline yardımcıları (persistSourceFile, pruneOldTempJobs, spawnPython timeout/env)
 * - meta-agent Ollama devre kesici (5 dk backoff) + gömülü ajan yedek metası
 * - embedded-agent paketli pythonScript yolu (app.asar dışı)
 *
 * Varsayılan olarak dış ağa çıkmaz (canlı YouTube için KESIT_LIVE_TEST=1).
 */

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const http = require("node:http");
const net = require("node:net");
const Module = require("node:module");
const { spawn } = require("node:child_process");

const REPO = path.resolve(__dirname, "..");
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "kesit-resilience-"));
const isolatedUserData = path.join(tmpRoot, "userData");
const isolatedTemp = path.join(tmpRoot, "temp");
fs.mkdirSync(isolatedUserData, { recursive: true });
fs.mkdirSync(isolatedTemp, { recursive: true });

/* electron.app'i izole klasörlere sabitle: testler asla gerçek %APPDATA%\Kesit'e yazmaz. */
const fakeApp = {
  isPackaged: false,
  getVersion: () => "0.9.9-test",
  getPath(name) {
    if (name === "userData") return isolatedUserData;
    if (name === "temp") return isolatedTemp;
    if (name === "home") return os.homedir();
    return tmpRoot;
  },
};
const originalLoad = Module._load;
Module._load = function patchedLoad(request, parent, isMain) {
  if (request === "electron") return { app: fakeApp };
  return originalLoad.call(this, request, parent, isMain);
};

const savedEnv = {
  KESIT_YTDLP: process.env.KESIT_YTDLP,
  KESIT_TEMP_ROOT: process.env.KESIT_TEMP_ROOT,
  KESIT_JS_RUNTIME: process.env.KESIT_JS_RUNTIME,
  KESIT_PACKAGED: process.env.KESIT_PACKAGED,
  KESIT_RESOURCES: process.env.KESIT_RESOURCES,
  KESIT_FFMPEG: process.env.KESIT_FFMPEG,
};

const preferredYt = path.join(process.env.APPDATA || "", "Kesit", "tools", "yt-dlp.exe");
process.env.KESIT_YTDLP = fs.existsSync(preferredYt) ? preferredYt : path.join(REPO, "tools", "yt-dlp.exe");
process.env.KESIT_TEMP_ROOT = path.join(tmpRoot, "kesit-temp");
delete process.env.KESIT_JS_RUNTIME;
delete process.env.KESIT_PACKAGED;

const ytdlp = require("../electron/lib/ytdlp");
const pipeline = require("../electron/lib/pipeline");
const metaAgent = require("../electron/lib/meta-agent");
const embeddedAgent = require("../electron/lib/embedded-agent");
const media = require("../electron/lib/media");

let passed = 0;
let failed = 0;
async function test(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`  ✗ ${name}`);
    console.error(err && err.stack ? err.stack : err);
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function withEnv(key, value, fn) {
  const prev = process.env[key];
  if (value === undefined) delete process.env[key];
  else process.env[key] = value;
  try { return await fn(); } finally {
    if (prev === undefined) delete process.env[key];
    else process.env[key] = prev;
  }
}

function errWith(code, raw) {
  const e = new Error(raw || code);
  const cls = ytdlp.classifyError(raw || code);
  e.errorCode = code;
  e.userMessage = cls.message;
  e.detail = cls.detail || raw || code;
  return e;
}

async function freeClosedPort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const port = srv.address().port;
      srv.close(() => resolve(port));
    });
  });
}

function argValue(args, flag) {
  const idx = args.indexOf(flag);
  return idx >= 0 ? args[idx + 1] : undefined;
}

(async () => {
  console.log("Dayanıklılık testleri (izole klasör: %s)", tmpRoot);

  await test("jsRuntimeArgs ve childEnv: node runtime, off/mod, child-only ELECTRON_RUN_AS_NODE", async () => {
    assert.deepEqual(ytdlp.jsRuntimeArgs([]), ["--js-runtimes", `node:${process.execPath}`]);
    assert.deepEqual(ytdlp.jsRuntimeArgs(["--js-runtimes", "node:C:/custom.exe"]), []);
    await withEnv("KESIT_JS_RUNTIME", "off", async () => {
      assert.deepEqual(ytdlp.jsRuntimeArgs([]), []);
    });
    await withEnv("KESIT_JS_RUNTIME", "deno", async () => {
      assert.deepEqual(ytdlp.jsRuntimeArgs([]), ["--js-runtimes", "deno"]);
    });
    await withEnv("KESIT_JS_RUNTIME", "node", async () => {
      assert.deepEqual(ytdlp.jsRuntimeArgs([]), ["--js-runtimes", `node:${process.execPath}`]);
    });

    const prevElectron = process.versions.electron;
    try {
      Object.defineProperty(process.versions, "electron", { value: "33.4.11", configurable: true });
      delete process.env.ELECTRON_RUN_AS_NODE;
      const env = ytdlp.childEnv();
      assert.equal(env.ELECTRON_RUN_AS_NODE, "1");
      assert.equal(process.env.ELECTRON_RUN_AS_NODE, undefined, "Ana sürecin process.env'i kirletilmemeli");
    } finally {
      if (prevElectron === undefined) delete process.versions.electron;
      else Object.defineProperty(process.versions, "electron", { value: prevElectron, configurable: true });
      delete process.env.ELECTRON_RUN_AS_NODE;
    }

    /* Düz Node'da childEnv ELECTRON_RUN_AS_NODE eklememeli */
    assert.equal(ytdlp.childEnv().ELECTRON_RUN_AS_NODE, undefined);
  });

  await test("Electron binary ELECTRON_RUN_AS_NODE=1 ile gerçekten Node gibi JS çalıştırır", async () => {
    const electronExe = path.join(REPO, "node_modules", "electron", "dist", "electron.exe");
    if (!fs.existsSync(electronExe)) return; // electron kurulu değilse atla
    const out = await new Promise((resolve, reject) => {
      const child = spawn(electronExe, ["-e", "process.stdout.write('JS_RUNTIME_OK:' + (1 + 2))"], {
        windowsHide: true,
        env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
      });
      let stdout = "";
      let stderr = "";
      const timer = setTimeout(() => {
        spawn("taskkill", ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true });
      }, 15000);
      child.stdout.on("data", (d) => { stdout += d.toString(); });
      child.stderr.on("data", (d) => { stderr += d.toString(); });
      child.on("close", (code) => {
        clearTimeout(timer);
        if (code === 0) resolve(stdout);
        else reject(new Error(`electron node modu çıkış ${code}: ${stderr}`));
      });
      child.on("error", reject);
    });
    assert.ok(out.includes("JS_RUNTIME_OK:3"), out);
  });

  await test("authArgs önceliği (cookiesFile > tarayıcı çerezi) ve ffmpeg-location", () => {
    const cookieFile = path.join(tmpRoot, "cookies.txt");
    const args = ytdlp.authArgs({
      cookiesFromBrowser: "firefox",
      cookiesFile: cookieFile,
      proxy: "http://127.0.0.1:7890",
      referer: "https://ornek.test/sayfa",
    });
    assert.deepEqual(args, [
      "--cookies", cookieFile,
      "--proxy", "http://127.0.0.1:7890",
      "--referer", "https://ornek.test/sayfa",
    ]);
    assert.deepEqual(ytdlp.authArgs({}), []);
    const ffArgs = ytdlp.ffmpegLocationArgs();
    assert.equal(ffArgs.length, 2);
    assert.ok(fs.existsSync(path.join(ffArgs[1], "ffmpeg.exe")), `--ffmpeg-location geçersiz: ${ffArgs[1]}`);
  });

  await test("classifyError: 403/429/416/10231/5xx/404/unavailable/network/DRM kodları ve Türkçe açıklama", () => {
    const cases = [
      ["ERROR: unable to download video data: HTTP Error 403: Forbidden", "forbidden"],
      ["ERROR: HTTP Error 429: Too Many Requests", "rate_limit"],
      ["ERROR: HTTP Error 416: Requested Range Not Satisfiable", "http_416"],
      ["TikTok API status_code: 10231", "tiktok_blocked"],
      ["ERROR: Video unavailable", "unavailable"],
      ["ERROR: HTTP Error 404: Not Found", "not_found"],
      ["ERROR: HTTP Error 503: Service Unavailable", "server_error"],
      ["ERROR: Unsupported URL: https://x.test/a", "unsupported_url"],
      ["This video is protected by Widevine DRM", "drm"],
      ["Sign in to confirm you're not a bot", "age_gate"],
      ["ConnectionResetError: ECONNRESET connection reset", "network"],
      ["Read timed out.", "timeout"],
    ];
    for (const [raw, expected] of cases) {
      const got = ytdlp.classifyError(raw);
      assert.equal(got.code, expected, `${raw} -> ${got.code} (beklenen ${expected})`);
      assert.ok(got.message.length > 10);
    }
    const c403 = ytdlp.classifyError("ERROR: unable to download video data: HTTP Error 403: Forbidden");
    assert.ok(/Referer|çerez/i.test(c403.message));
    assert.ok(!/Teknik detay|HTTP Error 403/.test(c403.message), "message yalnız temiz Türkçe olmalı, ham hata detail alanında");
    assert.ok(/HTTP Error 403/.test(c403.detail || ""), "detail ham teknik satırı içermeli");
  });

  await test("download merdiveni: 403'te taze probe + Referer (origin), sonra progressive; .part temizliği; hata alanları", async () => {
    const work = path.join(tmpRoot, "dl-403");
    fs.mkdirSync(work, { recursive: true });
    const stalePart = path.join(work, "kaynak.mp4.part");
    fs.writeFileSync(stalePart, "partial");

    const calls = [];
    const probeArgs = [];
    const lines = [];
    let sawCleanPart = false;

    const _run = async (args) => {
      calls.push(args);
      if (calls.length === 2) sawCleanPart = !fs.existsSync(stalePart);
      /* İlk deneme yarım dosya bıraksın */
      if (calls.length === 1) fs.writeFileSync(path.join(work, "kaynak.f140.part"), "x");
      throw errWith("forbidden", "ERROR: unable to download video data: HTTP Error 403: Forbidden");
    };
    const _probe = async (url, opts) => {
      probeArgs.push({ url, opts });
      throw errWith("forbidden", "HTTP Error 403: Forbidden");
    };

    await assert.rejects(
      ytdlp.download("https://ornek.test/watch/123", work, {
        cookiesFile: "C:/ck.txt", proxy: "http://127.0.0.1:8080", referer: "",
        onLine: (l) => lines.push(l),
        _run, _probe, _ffmpegArgs: ["--ffmpeg-location", "C:/ff"],
      }),
      (err) => {
        assert.equal(err.stage, "download");
        assert.equal(err.errorCode, "forbidden");
        assert.ok(/403|erişimi reddetti/i.test(err.message));
        assert.equal(err.userMessage, err.message, "userMessage temiz Türkçe mesaj olmalı");
        assert.ok(/403/.test(err.detail || "") && !/Referer/.test(err.detail), "detail ham teknik ayrıntıyı taşımalı");
        return true;
      }
    );

    assert.equal(calls.length, 3, "H264 -> taze/Referer -> progressive olmak üzere 3 deneme");
    assert.equal(probeArgs.length, 1, "İlk 403'te bir kez taze probe");
    assert.equal(probeArgs[0].opts.cookiesFile, "C:/ck.txt");
    assert.equal(probeArgs[0].opts.proxy, "http://127.0.0.1:8080");
    assert.equal(sawCleanPart, true, "Yarım .part dosyaları sonraki denemede temizlenmeli");
    assert.ok(argValue(calls[0], "-f").includes("vcodec^=avc1"), "İlk deneme H.264/AAC format seçicisini kullanmalı");
    assert.equal(argValue(calls[1], "--referer"), "https://ornek.test/", "Referer verilmemişse origin Referer kullanılmalı");
    assert.equal(argValue(calls[1], "--cookies"), "C:/ck.txt", "Çerez dosyası fallback denemede de korunmalı");
    assert.equal(calls[2].includes("--merge-output-format"), false, "Progressive denemesi merge etmez");
    assert.ok(argValue(calls[2], "-f").startsWith("b[height<="));
    for (const args of calls) {
      assert.deepEqual(args.slice(args.indexOf("--ffmpeg-location"), args.indexOf("--ffmpeg-location") + 2), ["--ffmpeg-location", "C:/ff"]);
      assert.ok(argValue(args, "--socket-timeout"));
    }
    assert.ok(lines.some((l) => l.includes("Taze bağlantı") || l.includes("İndirme denemesi başarısız")));
  });

  await test("download YouTube: 403 sonrası mweb ve monoton ilerleme (yüksek su seviyesi gerilemez)", async () => {
    const work = path.join(tmpRoot, "dl-yt-mweb");
    const calls = [];
    let probes = 0;
    const progress = [];

    const _run = async (args, opts) => {
      calls.push(args);
      if (calls.length === 1) {
        opts?.onLine?.("[download]  60.0% of 10MiB");
        throw errWith("forbidden", "HTTP Error 403: Forbidden");
      }
      if (calls.length === 2) throw errWith("forbidden", "HTTP Error 403: Forbidden");
      /* 3. deneme: mweb */
      opts?.onLine?.("[download]  10.0% of 10MiB"); // 60% altına düşmemeli
      opts?.onLine?.("[download]  80.0% of 10MiB");
      opts?.onLine?.("[Merger] Merging formats into kaynak.mp4");
      const file = path.join(work, "kaynak.mp4");
      fs.writeFileSync(file, Buffer.alloc(200 * 1024, 7));
      return file + "\n";
    };

    const file = await ytdlp.download("https://www.youtube.com/watch?v=abcdefghijk", work, {
      onProgress: (f) => progress.push(f),
      _run,
      _probe: async () => { probes += 1; return { id: "abc" }; },
      _ffmpegArgs: [],
    });
    assert.ok(fs.existsSync(file));
    assert.equal(probes, 1);
    assert.equal(calls.length, 3, "YouTube'da 1. H264 + taze deneme + mweb (3. deneme başarılı oldu)");
    assert.ok(calls[2].includes("youtube:player_client=mweb"), "3. deneme mweb oynatıcısını kullanmalı");
    assert.deepEqual(progress, [0.6, 0.8, 0.99], `Monoton ilerleme bozuldu: ${JSON.stringify(progress)}`);
  });

  await test("download FAST_FAIL kodları merdiveni anında durdurur (probe ve ek deneme yapılmaz)", async () => {
    for (const code of ["drm", "unsupported_url", "login_required", "geo", "cookie_decrypt", "not_found", "unavailable"]) {
      let runs = 0;
      let probes = 0;
      await assert.rejects(
        ytdlp.download("https://ornek.test/watch/drm", path.join(tmpRoot, `ff-${code}`), {
          _run: async () => { runs += 1; throw errWith(code, code); },
          _probe: async () => { probes += 1; return {}; },
          _ffmpegArgs: [],
        }),
        (err) => err.errorCode === code && err.stage === "download"
      );
      assert.equal(runs, 1, `${code} için yalnız 1 deneme yapılmalı`);
      assert.equal(probes, 0, `${code} için taze probe çağrılmamalı`);
    }
  });

  await test("download iptal (AbortController): hem önceden iptal hem çalışırken iptal merdiveni keser", async () => {
    const pre = new AbortController();
    pre.abort();
    let runs = 0;
    await assert.rejects(
      ytdlp.download("https://ornek.test/a", path.join(tmpRoot, "cancel-pre"), {
        signal: pre.signal,
        _run: async () => { runs += 1; return ""; },
        _ffmpegArgs: [],
      }),
      (err) => err.cancelled === true
    );
    assert.equal(runs, 0);

    const ac = new AbortController();
    await assert.rejects(
      ytdlp.download("https://ornek.test/b", path.join(tmpRoot, "cancel-mid"), {
        signal: ac.signal,
        _run: async () => { runs += 1; ac.abort(); throw errWith("forbidden", "HTTP Error 403"); },
        _ffmpegArgs: [],
      }),
      (err) => err.cancelled === true
    );
    assert.equal(runs, 1, "İptal sonrası diğer denemelere geçilmemeli");
  });

  await test("record merdiveni: DVR başarısız -> yayın başı fallback; fast-fail; auth/ffmpeg argümanları", async () => {
    const work = path.join(tmpRoot, "rec-ok");
    const sections = [];
    /* Kırpma ffmpeg'i sahte dosyayı hızlıca reddedip orijinal dosyayı döndürsün */
    await withEnv("KESIT_FFMPEG", process.execPath, async () => {
      const file = await ytdlp.record("https://ornek.test/live", work, {
        seconds: 60,
        referer: "https://ornek.test/",
        cookiesFile: "C:/ck.txt",
        _run: async (args) => {
          const sec = argValue(args, "--download-sections");
          sections.push(sec);
          assert.ok(argValue(args, "--ffmpeg-location"), "record --ffmpeg-location içermeli");
          assert.equal(argValue(args, "--referer"), "https://ornek.test/");
          if (sections.length === 1) throw errWith("forbidden", "HTTP Error 403");
          const out = path.join(work, "kaynak.mp4");
          fs.writeFileSync(out, Buffer.alloc(150 * 1024, 1));
          return out + "\n";
        },
      });
      assert.ok(fs.existsSync(file));
    });
    assert.deepEqual(sections, ["*-60", "*0-60"]);

    let runs = 0;
    await assert.rejects(
      ytdlp.record("https://ornek.test/live-drm", path.join(tmpRoot, "rec-drm"), {
        seconds: 60,
        _run: async () => { runs += 1; throw errWith("drm", "Widevine DRM"); },
      }),
      (err) => err.stage === "record" && err.errorCode === "drm"
    );
    assert.equal(runs, 1);
  });

  await test("Gerçek yt-dlp + 127.0.0.1 HTTP: Referer'siz 403 -> Referer ile gerçek MP4 indirme ve timeout", async () => {
    const workBase = path.join(tmpRoot, "http-int");
    fs.mkdirSync(workBase, { recursive: true });
    const sampleMp4 = path.join(workBase, "ornek.mp4");
    const ffmpeg = media.FFMPEG;
    await new Promise((resolve, reject) => {
      const child = spawn(ffmpeg, [
        "-hide_banner", "-loglevel", "error", "-y",
        "-f", "lavfi", "-i", "testsrc2=size=320x240:rate=24",
        "-f", "lavfi", "-i", "sine=frequency=880:sample_rate=44100",
        "-t", "2", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac",
        sampleMp4,
      ], { windowsHide: true });
      let err = "";
      child.stderr.on("data", (d) => { err += d.toString(); });
      child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg örnek üretmedi: ${err}`))));
      child.on("error", reject);
    });
    const mediaBytes = fs.readFileSync(sampleMp4);
    const hits = [];

    const server = http.createServer((req, res) => {
      const origin = `http://127.0.0.1:${server.address().port}`;
      const ref = req.headers.referer || "";
      hits.push({ url: req.url, ref });
      if (req.url.startsWith("/always403.mp4")) {
        res.writeHead(403, { "Content-Type": "text/plain" });
        res.end("Forbidden");
        return;
      }
      if (req.url.startsWith("/hang.mp4")) {
        /* Yanıt verme; client socket-timeout veya test timeout ile kessin */
        return;
      }
      if (req.url.startsWith("/video.mp4")) {
        if (ref !== `${origin}/`) {
          res.writeHead(403, { "Content-Type": "text/plain" });
          res.end("Forbidden");
          return;
        }
        res.writeHead(200, {
          "Content-Type": "video/mp4",
          "Content-Length": mediaBytes.length,
          "Accept-Ranges": "bytes",
        });
        res.end(mediaBytes);
        return;
      }
      res.writeHead(404);
      res.end("not found");
    });

    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });
    const origin = `http://127.0.0.1:${server.address().port}`;

    try {
      /* 1) İlk deneme Referer'siz 403 alır; taze denemede Referer eklenerek GERÇEK MP4 iner. */
      const dlDir = path.join(workBase, "dl");
      const downloaded = await ytdlp.download(`${origin}/video.mp4`, dlDir, {
        maxHeight: 1080,
        timeoutMs: 45000,
      });
      assert.ok(fs.existsSync(downloaded), "İndirilen dosya mevcut olmalı");
      assert.equal(fs.statSync(downloaded).size, mediaBytes.length, "İndirilen MP4 boyutu birebir eşleşmeli");
      const okMediaHit = hits.find((h) => h.url.startsWith("/video.mp4") && h.ref === `${origin}/`);
      assert.ok(okMediaHit, "Sunucu doğru Referer ile istendiğini doğrulamalı");

      /* 2) Her zaman 403 dönen uç: gerçek yt-dlp çıktısı forbidden koduna ve stage:download'a çevrilir. */
      await assert.rejects(
        ytdlp.download(`${origin}/always403.mp4`, path.join(workBase, "dl403"), { timeoutMs: 20000 }),
        (err) => {
          assert.equal(err.stage, "download");
          assert.equal(err.errorCode, "forbidden");
          assert.ok(/403|erişimi reddetti/i.test(err.message));
          return true;
        }
      );

      /* 3) Zaman aşımı: yanıt vermeyen uç timeout errorCode ile kesilir. */
      await assert.rejects(
        ytdlp.probe(`${origin}/hang.mp4`, { timeoutMs: 1500 }),
        (err) => {
          assert.equal(err.errorCode, "timeout");
          return true;
        }
      );
    } finally {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
  });

  await test("pipeline.persistSourceFile: kalıcı userData/cache/sources ve deterministik anahtar", () => {
    const srcDir = path.join(tmpRoot, "persist-src");
    fs.mkdirSync(srcDir, { recursive: true });
    const f1 = path.join(srcDir, "kaynak.mp4");
    fs.writeFileSync(f1, Buffer.alloc(4096, 3));
    const p1 = pipeline._test.persistSourceFile(f1, "https://ornek.test/watch?v=a");
    assert.ok(p1.startsWith(path.join(isolatedUserData, "cache", "sources")), `Kalıcı konum yanlış: ${p1}`);
    assert.ok(fs.existsSync(p1));
    assert.equal(fs.existsSync(f1), false, "Kaynak dosya geçici klasörden kalıcı klasöre taşınır");

    /* Aynı URL ile yeniden indirilen aynı boyutlu dosya -> aynı önbellek adı */
    const f2 = path.join(srcDir, "kaynak.mp4");
    fs.writeFileSync(f2, Buffer.alloc(4096, 3));
    const p2 = pipeline._test.persistSourceFile(f2, "https://ornek.test/watch?v=a");
    assert.equal(p2, p1, "Aynı keyHint aynı dosya adını üretmeli (transkript önbelleği tutar)");
    assert.equal(fs.existsSync(f2), false);

    const f3 = path.join(srcDir, "kaynak.mp4");
    fs.writeFileSync(f3, Buffer.alloc(4096, 3));
    const p3 = pipeline._test.persistSourceFile(f3, "https://ornek.test/watch?v=b");
    assert.notEqual(p3, p1, "Farklı URL farklı dosya adı almalı");
  });

  await test("pipeline.pruneOldTempJobs: yalnız 72 saatten eski job/rerender/scenes klasörlerini siler", () => {
    const tempRoot = process.env.KESIT_TEMP_ROOT;
    const kesitRoot = path.join(tempRoot, "kesit");
    fs.mkdirSync(kesitRoot, { recursive: true });
    const makeOld = (name, days) => {
      const full = path.join(kesitRoot, name);
      fs.mkdirSync(full, { recursive: true });
      const t = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
      fs.utimesSync(full, t, t);
      return full;
    };
    const oldJob = makeOld("job-eski", 5);
    const freshJob = makeOld("job-taze", 0);
    const unrelated = makeOld("baska-klasor", 5);
    pipeline._test.pruneOldTempJobs();
    assert.equal(fs.existsSync(oldJob), false, "Eski job klasörü silinmeli");
    assert.equal(fs.existsSync(freshJob), true, "Taze job klasörü korunmalı");
    assert.equal(fs.existsSync(unrelated), true, "job/rerender/scenes dışı klasöre dokunulmamalı");
  });

  await test("pipeline.spawnPython: KESIT_USER_MODELS_DIR env geçirir ve timeout'ta süreci keser", async () => {
    const scriptName = `_resilience_probe_${process.pid}.py`;
    const scriptPath = path.join(REPO, "python", scriptName);
    fs.writeFileSync(scriptPath, [
      "import json, os, sys, time",
      'print(json.dumps({"type": "status", "message": "MODELS=" + str(os.environ.get("KESIT_USER_MODELS_DIR")) + " OFF=" + str(os.environ.get("HF_HUB_OFFLINE"))}), flush=True)',
      'if "--hang" in sys.argv:',
      "    time.sleep(60)",
      "",
    ].join("\n"), "utf8");

    try {
      const seen = [];
      await pipeline._test.spawnPython(scriptName, [], { timeoutMs: 20000, onJson: (m) => seen.push(m) });
      const status = seen.find((m) => m.type === "status" && String(m.message).startsWith("MODELS="));
      assert.ok(status, "Python JSON çıktısı alınmalı");
      assert.ok(status.message.includes(path.join(isolatedUserData, "models")), status.message);
      assert.ok(status.message.includes("OFF=1"), "spawnPython HF_HUB_OFFLINE=1 vermeli");

      await assert.rejects(
        pipeline._test.spawnPython(scriptName, ["--hang"], { timeoutMs: 1200 }),
        (err) => err.timedOut === true && /zaman aşımı/i.test(err.message)
      );
    } finally {
      try { fs.rmSync(scriptPath, { force: true }); } catch {}
    }
  });

  await test("meta-agent: Ollama ilk hatada 5 dk devre kesiciye girer, sonraki kliplerde tekrar denenmez; gömülü ajan üretir", async () => {
    const closedPort = await freeClosedPort();
    const work = path.join(tmpRoot, "meta-backoff");
    fs.mkdirSync(work, { recursive: true });
    metaAgent._providerBackoff.clear();

    const baseSettings = {
      metaAgentEnabled: true,
      metaAgentProvider: "ollama",
      metaAgentUrl: `http://127.0.0.1:${closedPort}`,
      metaAgentTimeoutMs: 8000,
      metaAgentFrames: 1,
    };
    const logs1 = [];
    const m1 = await metaAgent.generateClipMeta({
      clip: { start: 0, end: 4, text: "Bugün teknoloji dünyasında büyük bir yenilik duyuruldu ve herkes merakla bekliyor." },
      sourceName: "Test videosu",
      language: "tr",
      settings: baseSettings,
      sourcePath: "",
      workDir: work,
      emit: (e) => { if (e?.message) logs1.push(e.message); },
    });
    assert.ok(m1 && m1.title && m1.metaSource === "embedded", "İlk klipte gömülü ajan yedek metası üretmeli");
    assert.ok(logs1.some((l) => l.includes("Ollama atlandı")), "İlk hata loglanmalı");

    const logs2 = [];
    const t0 = Date.now();
    const m2 = await metaAgent.generateClipMeta({
      clip: { start: 4, end: 8, text: "İkinci klip için de aynı yapay zeka sunucusu tekrar tekrar denenmemeli." },
      sourceName: "Test videosu",
      language: "tr",
      settings: baseSettings,
      sourcePath: "",
      workDir: work,
      emit: (e) => { if (e?.message) logs2.push(e.message); },
    });
    assert.ok(m2 && m2.metaSource === "embedded");
    assert.equal(logs2.some((l) => l.includes("Ollama atlandı")), false, "Backoff süresince Ollama tekrar denenmemeli");
    assert.ok(Date.now() - t0 < 3000, "Backoff sırasında ikinci çağrı hızlı dönmeli");
    metaAgent._providerBackoff.clear();
  });

  await test("embedded-agent.pythonScript: geliştirmede repo/python, pakette resources/python (app.asar değil)", async () => {
    const devScript = embeddedAgent.pythonScript("transcribe.py");
    assert.ok(fs.existsSync(devScript), devScript);
    assert.ok(!devScript.includes("app.asar"));

    await withEnv("KESIT_PACKAGED", "1", async () => {
      await withEnv("KESIT_RESOURCES", path.join(tmpRoot, "fake-resources"), async () => {
        const packaged = embeddedAgent.pythonScript("transcribe.py");
        assert.equal(packaged, path.join(tmpRoot, "fake-resources", "python", "transcribe.py"));
        assert.ok(!packaged.includes("app.asar"));
      });
    });
  });

  if (process.env.KESIT_LIVE_TEST === "1") {
    await test("CANLI YouTube: herkese açık kısa video JS runtime ile 403 olmadan iner", async () => {
      const dir = path.join(tmpRoot, "live-yt");
      const file = await ytdlp.download("https://www.youtube.com/watch?v=jNQXAC9IVRw", dir, {
        maxHeight: 360,
        timeoutMs: 180000,
      });
      assert.ok(fs.existsSync(file) && fs.statSync(file).size > 100 * 1024, "Canlı video dosyası indirilmeli");
    });
  }

  /* Temizlik */
  await sleep(150);
  try {
    fs.rmSync(tmpRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  } catch (e) {
    console.warn("Geçici test klasörü tamamen silinemedi (sonra silinebilir):", e.message);
  }

  for (const [k, v] of Object.entries(savedEnv)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  Module._load = originalLoad;

  console.log(`\nSonuç: ${passed} başarılı, ${failed} başarısız`);
  process.exit(failed ? 1 : 0);
})().catch((err) => {
  console.error("BEKLENMEYEN TEST HATASI:", err);
  process.exit(1);
});
