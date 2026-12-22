"use strict";

/**
 * Komut satırı çalıştırıcısı (arayüzsüz).
 * Kullanım:
 *   electron electron/cli.js "C:\yol\video.mp4"
 * İsteğe bağlı ortam değişkenleri:
 *   KESIT_MODEL, KESIT_LANG, KESIT_OUT, KESIT_CLIPS, KESIT_LEN, KESIT_ASPECT, KESIT_RES
 */

const { app } = require("electron");
const path = require("node:path");
const { startPipeline } = require("./lib/pipeline");

const sourcePath = process.argv.slice(2).find((arg) => !arg.startsWith("-"));

if (!sourcePath) {
  console.error("Kullanım: electron electron/cli.js <video-dosyası>");
  process.exit(1);
}

const settings = {
  model: process.env.KESIT_MODEL || "small",
  language: process.env.KESIT_LANG || "tr",
  clipCount: Number(process.env.KESIT_CLIPS) || 5,
  clipLength: Number(process.env.KESIT_LEN) || 30,
  aspect: process.env.KESIT_ASPECT || "9:16",
  resolution: process.env.KESIT_RES || "1080p",
  captions: process.env.KESIT_NO_CAPTIONS !== "1",
  captionStyle: process.env.KESIT_STYLE || "punch",
  faceFollow: process.env.KESIT_NO_FACES !== "1",
  outputDir: process.env.KESIT_OUT || "",
};

function emit(event) {
  if (event.type === "log") {
    console.log(`[log] ${String(event.message).slice(0, 240)}`);
  } else if (event.type === "progress") {
    process.stdout.write(`\r[%${String(event.percent).padStart(3)}] ${event.stage || ""}            `);
  } else if (event.type === "stage") {
    console.log(`\n[stage] ${event.stage} → ${event.status}`);
  } else if (event.type === "clip") {
    console.log(`\n[klip] #${event.clip.index} ${path.basename(event.clip.output)} (${event.clip.duration.toFixed(1)} sn)`);
  } else if (event.type === "done") {
    console.log(`\n[done] ${event.clips.length} klip · ${event.projectDir}`);
  } else if (event.type === "error") {
    console.error(`\n[hata] ${event.message}`);
  } else if (event.type === "cancelled") {
    console.log("\n[iptal]");
  }
}

app.whenReady().then(async () => {
  try {
    await new Promise((resolve) => {
      startPipeline({
        payload: { sourcePath: path.resolve(sourcePath) },
        settings,
        emit,
        onFinish: resolve,
      });
    });
    app.exit(0);
  } catch {
    app.exit(1);
  }
});
