"use strict";

/* Veri güvenliği testleri: atomik yazma + son 10 yedek, DPAPI/safeStorage şifreleme
   ve düz metin göçü, ZIP round-trip, sırsız destek paketi. */

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");

const ssLib = require("../electron/lib/storage-safe");
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "kesit-storage-test-"));
process.env.KESIT_USER_DATA_DIR = tmpRoot;

/* Sahte safeStorage (DPAPI yerine deterministik ters çevrilebilir blob). */
const fakeSs = {
  isEncryptionAvailable: () => true,
  encryptString: (plain) => Buffer.from(`DPAPI::${Buffer.from(String(plain), "utf8").toString("base64")}`, "utf8"),
  decryptString: (buf) => {
    const s = Buffer.from(buf).toString("utf8");
    if (!s.startsWith("DPAPI::")) throw new Error("not dpapi");
    return Buffer.from(s.slice(7), "base64").toString("utf8");
  },
};

(async () => {
  try {
    ssLib.setSafeStorageForTests(fakeSs);

    /* 1. Atomik yazma + en fazla 10 yedek */
    const target = path.join(tmpRoot, "library.json");
    for (let i = 1; i <= 15; i += 1) {
      ssLib.atomicWriteJson(target, { version: i, items: [i] }, { backup: true, maxBackups: 10 });
    }
    assert.deepEqual(JSON.parse(fs.readFileSync(target, "utf8")), { version: 15, items: [15] }, "son yazım okunur");
    const backupDir = path.join(tmpRoot, "backups", "library");
    const backups = fs.readdirSync(backupDir).filter((n) => n.endsWith(".json"));
    assert.ok(backups.length <= 10 && backups.length >= 9, `yedek sayısı <=10 (${backups.length})`);
    const allFiles = fs.readdirSync(tmpRoot);
    assert.ok(!allFiles.some((n) => n.endsWith(".part")), "yarım .part dosyası kalmadı");
    const settingsLike = ["campaigns", "submissions", "settings", "watchers"];
    for (const name of settingsLike) {
      ssLib.atomicWriteJson(path.join(tmpRoot, `${name}.json`), { ok: 1, name }, { backup: true, maxBackups: 10 });
      assert.ok(fs.existsSync(path.join(tmpRoot, `${name}.json`)), `${name}.json atomik yazıldı`);
    }

    /* 2. accounts.json düz metin göçü ve bellekte düz döndürme */
    const accFile = path.join(tmpRoot, "accounts.json");
    fs.writeFileSync(accFile, JSON.stringify({
      ai: [{ id: "a1", name: "Test AI", apiKey: "SECRET123-plain-key" }],
      publish: [], browser: [], profiles: [],
    }), "utf8");

    const accounts = require("../electron/lib/accounts");
    const mem = accounts.read();
    assert.equal(mem.ai[0].apiKey, "SECRET123-plain-key", "bellekte çözülmüş anahtar");
    const onDisk = fs.readFileSync(accFile, "utf8");
    assert.ok(!onDisk.includes("SECRET123-plain-key"), "diskte düz metin anahtar kalmadı");
    const rawJson = JSON.parse(onDisk);
    assert.ok(rawJson.ai[0].apiKey.startsWith("enc:v1:"), "DPAPI enc:v1: ön eki kullanıldı");

    accounts.upsert("ai", { id: "a1", name: "Test AI (güncel)", apiKey: "" });
    const afterUpsert = accounts.read();
    assert.equal(afterUpsert.ai[0].apiKey, "SECRET123-plain-key", "boş apiKey mevcut anahtarı silmedi");
    assert.equal(afterUpsert.ai[0].name, "Test AI (güncel)");
    const st = accounts.securityStatus();
    assert.equal(st.available, true);
    assert.equal(st.allEncrypted, true);
    assert.ok(st.encryptedSecrets >= 1);

    /* Fallback (safeStorage yoksa AES-256-GCM) testi */
    ssLib.setSafeStorageForTests(null);
    const realGetSafe = ssLib.getSafeStorage;
    /* Node düz ortamında electron.safeStorage modül nesnesi fonksiyon olabilir; encryptLocal yolunu doğrudan dene: */
    const localEnc = require("../electron/lib/storage-safe");
    void localEnc;
    /* encryptLocal/dışa açık olmayan fallback'i crypto ile değil, mevcut API ile zorla:
       injected null + electron require edilemeyen düz node'da encryptSecret yerel AES'e düşer. */
    const encFallback = ssLib.encryptSecret("fallback-sır-123");
    const decFallback = ssLib.decryptSecret(encFallback);
    assert.equal(decFallback, "fallback-sır-123", "fallback şifreleme/çözme round-trip");
    assert.ok(ssLib.isEncrypted(encFallback), "fallback çıktısı enc: ön ekli");
    void realGetSafe;
    ssLib.setSafeStorageForTests(fakeSs);

    /* 3. ZIP round-trip */
    const entries = [
      { name: "ozet.json", data: JSON.stringify({ merhaba: "dünya", n: 42 }) },
      { name: "alt/klasör/not.txt", data: "çğıöşüİ 12345".repeat(200) },
    ];
    const zipBuf = ssLib.makeZip(entries);
    assert.equal(zipBuf.readUInt32LE(0), 0x04034b50, "geçerli ZIP imzası");
    const readBack = ssLib.readZip(zipBuf);
    const normMap = {};
    for (const [k, v] of Object.entries(readBack)) {
      normMap[k] = Buffer.isBuffer(v) ? v.toString("utf8") : String(v?.data ?? v);
    }
    assert.equal(normMap["ozet.json"], entries[0].data, "zip json girişi eşleşti");
    assert.equal(normMap["alt/klasör/not.txt"], entries[1].data, "zip utf-8 alt klasör girişi eşleşti");
    assert.ok(crypto.createHash("sha1").update(zipBuf).digest("hex").length === 40);

    /* 4. Destek paketi: sır ve kişisel veri yok */
    const username = os.userInfo().username;
    const bundle = ssLib.buildSupportBundle({
      userData: tmpRoot,
      appVersion: "0.9.8",
      settingsData: { apiKey: "SECRET123", outputDir: path.join(os.homedir(), "KesitVideo"), cookiesFromBrowser: "chrome", safeZone: true },
      logText: `Hata oluştu: password=SECRET123 yol=${path.join(os.homedir(), "Belgeler", "proje.mp4")} kullanıcı=${username} mail=test@ornek.com`,
    });
    const zipAgain = ssLib.readZip(bundle.buffer);
    let combined = "";
    for (const val of Object.values(zipAgain)) {
      combined += (Buffer.isBuffer(val) ? val.toString("utf8") : String(val?.data ?? val)) + "\n";
    }
    assert.ok(!combined.includes("SECRET123"), "destek paketinde SECRET123 yok");
    assert.ok(!combined.includes("ornek.com"), "destek paketinde e-posta yok");
    if (username && username.length >= 2) {
      assert.ok(!combined.toLocaleLowerCase("tr-TR").includes(username.toLocaleLowerCase("tr-TR")), "destek paketinde Windows kullanıcı adı yok");
    }
    assert.ok(!combined.includes(os.homedir()), "destek paketinde ev dizini tam yolu yok");
    assert.ok(!combined.includes("proje.mp4") && !combined.includes("Belgeler"), "loglarda kişisel klasör/dosya adı kalmadı");
    const redactedSmoke = ssLib.redactText("hata path=C:\\Users\\15eki\\OneDrive\\Belgeler\\gizli.mp4 son=ok ve D:\\Videolar\\ozel.mp4 bitti");
    assert.ok(!redactedSmoke.includes("gizli.mp4") && !redactedSmoke.includes("OneDrive") && !redactedSmoke.includes("ozel.mp4"), `tam yollar maskelendi: ${redactedSmoke}`);
    assert.ok(redactedSmoke.includes("son=ok") && redactedSmoke.includes("bitti"), "log mesajının geri kalanı korundu");
    assert.ok(bundle.entries.every((n) => n !== "accounts.json"), "accounts.json destek paketine eklenmez");

    console.log("OK test-storage-safe: atomik yazma, şifreleme göçü, ZIP ve destek paketi testleri geçti.");
  } finally {
    ssLib.setSafeStorageForTests(null);
    delete process.env.KESIT_USER_DATA_DIR;
    try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch {}
  }
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
