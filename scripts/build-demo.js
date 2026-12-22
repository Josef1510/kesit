"use strict";

/* Yerel demo varlıklarını yeniden üretir: gerçek dikey kaynak + kelime zamanlamalı klipler. */

const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { buildAss } = require("../electron/lib/ass");

const root = path.resolve(__dirname, "..");
const ffmpeg = path.join(root, "tools", "ffmpeg.exe");
const source = path.join(root, "public", "samples", "demo-kaynak.mp4");
const projectDir = path.join(root, "public", "demo-project");
const clipsDir = path.join(projectDir, "klipler");
const samplesDir = path.join(root, "public", "samples");

function srtTime(seconds) {
  const ms = Math.max(0, Math.round(Number(seconds) * 1000));
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  const r = ms % 1000;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")},${String(r).padStart(3, "0")}`;
}

function makeWords(phrases) {
  const words = [];
  let index = 0;
  for (const phrase of phrases) {
    const count = phrase.text.split(/\s+/).filter(Boolean).length;
    const step = (phrase.end - phrase.start) / count;
    phrase.text.split(/\s+/).filter(Boolean).forEach((word, i) => {
      const start = phrase.start + i * step;
      words.push({ word, start: Number(start.toFixed(3)), end: Number((start + step * 0.92).toFixed(3)) });
      index += 1;
    });
  }
  return words;
}

function makeSentences(phrases) {
  return phrases.map((phrase, i) => ({
    text: phrase.text,
    start: phrase.start,
    end: phrase.end,
    index: i,
  }));
}

function buildSrtFor(clip, words) {
  const lines = [];
  for (let i = 0; i < words.length; i += 4) {
    const group = words.slice(i, i + 4);
    const start = Math.max(0, group[0].start - clip.start);
    const end = Math.min(clip.duration, group[group.length - 1].end - clip.start + 0.1);
    lines.push(String(Math.floor(i / 4) + 1), `${srtTime(start)} --> ${srtTime(end)}`, group.map((w) => w.word).join(" "), "");
  }
  return lines.join("\n") + "\n";
}

function run(args, cwd = root) {
  execFileSync(ffmpeg, args, { cwd, stdio: "pipe", maxBuffer: 32 * 1024 * 1024 });
}

function renderPreview(file, start, duration, assRel, outFile, posterFile) {
  const out = path.join(samplesDir, outFile);
  const poster = path.join(samplesDir, posterFile);
  run([
    "-hide_banner", "-loglevel", "error", "-y",
    "-ss", String(start), "-i", source, "-t", String(duration),
    "-vf", `subtitles=${assRel},scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920`,
    "-c:v", "libx264", "-preset", "medium", "-crf", "21", "-pix_fmt", "yuv420p", "-an", out,
  ]);
  run(["-hide_banner", "-loglevel", "error", "-y", "-ss", "0.8", "-i", out, "-frames:v", "1", "-q:v", "3", poster]);
  return fs.statSync(out).size;
}

function main() {
  if (!fs.existsSync(source)) throw new Error("demo-kaynak.mp4 bulunamadı");
  fs.mkdirSync(clipsDir, { recursive: true });

  const phrases = [
    { text: "Uzun videodaki en iyi anı bulmak zor değil", start: 1.05, end: 4.7 },
    { text: "Kesit konuşmayı dinler, güçlü anı settle alır", start: 4.8, end: 8.8 },
    { text: "Başlık, altyazı ve kapak hazır gelir", start: 10.05, end: 13.6 },
    { text: "Tek tıkla düzenle, yeniden render et ve paylaş", start: 13.7, end: 16.9 },
  ];
  const allWords = makeWords(phrases);
  const allSentences = makeSentences(phrases);

  const defs = [
    {
      index: 1, start: 1, end: 9, duration: 8, style: "karaoke",
      title: "En iyi anı saniyeler içinde yakala",
      words: allWords.filter((w) => w.start >= 1 && w.end <= 9),
      sentences: allSentences.filter((s) => s.start >= 1 && s.end <= 9),
    },
    {
      index: 2, start: 10, end: 17, duration: 7, style: "karaoke",
      title: "Başlık ve hashtag’ler otomatik hazır",
      words: allWords.filter((w) => w.start >= 10 && w.end <= 17),
      sentences: allSentences.filter((s) => s.start >= 10 && s.end <= 17),
    },
  ];

  const summary = JSON.parse(fs.readFileSync(path.join(projectDir, "proje.json"), "utf8"));
  summary.source.name = "Kesit Demo — Profesyonel Dikey Kaynak";
  summary.transcript = {
    language: "tr",
    segments: allSentences.map((s, i) => ({
      id: i, start: s.start, end: s.end, text: s.text,
      words: allWords.filter((w) => w.start >= s.start && w.end <= s.end + 0.01),
    })),
  };
  summary.settings.captionStyle = "karaoke";
  summary.settings.coverTitle = true;

  for (const def of defs) {
    const clip = { ...def, words: def.words, sentences: def.sentences, captionTiming: 0, speed: 1 };
    const assRel = `public/demo-project/klipler/.demo-${def.index}.ass`;
    const assPath = path.join(root, assRel);
    fs.writeFileSync(assPath, buildAss(clip, {
      width: 1080,
      height: 1920,
      styleName: def.style,
      wordsPerLine: 4,
      locale: "tr-TR",
      position: "bottom-center",
      sizeScale: 1.02,
      opacity: 1,
      hookTitle: def.title,
      endCardText: "Kesit",
      endCardSeconds: 1,
      color: "#ffffff",
      highlight: "#5ce1ff",
      shadow: true,
    }), "utf8");
    const out = path.join(clipsDir, `klip-${String(def.index).padStart(2, "0")}.mp4`);
    run([
      "-hide_banner", "-loglevel", "error", "-y",
      "-ss", String(def.start), "-i", source, "-t", String(def.duration),
      "-vf", `subtitles=${assRel}`,
      "-c:v", "libx264", "-preset", "medium", "-crf", "21", "-pix_fmt", "yuv420p", "-an", out,
    ]);
    run(["-hide_banner", "-loglevel", "error", "-y", "-ss", "0.9", "-i", out, "-frames:v", "1", "-q:v", "3", path.join(clipsDir, `klip-${String(def.index).padStart(2, "0")}.jpg`)]);
    const srtFile = `klip-${String(def.index).padStart(2, "0")}.srt`;
    fs.writeFileSync(path.join(clipsDir, srtFile), buildSrtFor(clip, def.words), "utf8");
    fs.rmSync(assPath, { force: true });

    const target = summary.clips.find((c) => c.index === def.index);
    if (target) {
      target.words = def.words;
      target.sentences = def.sentences;
      target.captions = true;
      target.captionTiming = 0;
      target.coverTime = 1.2;
      target.srt = srtFile;
      target.sizeBytes = fs.statSync(out).size;
      target.description = `${def.title}. Kesit altyazıyı kelime kelime zamanlar, kapak metnini ve paylaşım metnini otomatik hazırlar. Yerel işlem, ücretsiz ve sınırsız.`;
      target.altTitles = [`${def.title} — kısa video`, `${def.title} | Kesit`];
      target.hashtags = ["#kesit", "#shorts", "#reels", "#tiktok", "#yerelyazilim"];
    }
  }

  summary.createdAt = new Date("2026-12-20T12:00:00.000Z").toISOString();
  fs.writeFileSync(path.join(projectDir, "proje.json"), JSON.stringify(summary, null, 2) + "\n", "utf8");

  const previews = [
    { out: "demo-klip-1.mp4", poster: "demo-poster-1.jpg", start: 1, duration: 8, style: "karaoke", title: "EN İYİ ANI YAKALA", color: "#ffffff", highlight: "#5ce1ff" },
    { out: "demo-klip-2.mp4", poster: "demo-poster-2.jpg", start: 10, duration: 7, style: "punch", title: "TEK TIKLA PAYLAŞ", color: "#ffffff", highlight: "#ffd400" },
    { out: "demo-klip-3.mp4", poster: "demo-poster-3.jpg", start: 3.2, duration: 6, style: "box", title: "OTOMATIK ALTYAZI", color: "#ffffff", highlight: "#ffd400" },
    { out: "demo-klip-4.mp4", poster: "demo-poster-4.jpg", start: 12, duration: 6, style: "neon", title: "YEREL VE ÜCRETSİZ", color: "#6effc3", highlight: "#ffffff" },
  ];
  previews.forEach((item, i) => {
    const rel = `public/samples/.demo-preview-${i + 1}.ass`;
    fs.writeFileSync(path.join(root, rel), buildAss({
      start: item.start,
      duration: item.duration,
      words: [
        { word: "Profesyonel", start: item.start + 0.5, end: item.start + 1.6 },
        { word: "kısa", start: item.start + 1.7, end: item.start + 2.6 },
        { word: "video", start: item.start + 2.7, end: item.start + 4.2 },
        { word: "Kesit", start: item.start + 4.3, end: item.start + 5.6 },
      ],
    }, {
      width: 1080, height: 1920, styleName: item.style, wordsPerLine: 3,
      locale: "tr-TR", position: "bottom-center", sizeScale: 1,
      hookTitle: item.title, endCardText: "kesit.app", endCardSeconds: 0.9,
      color: item.color, highlight: item.highlight, shadow: true,
    }), "utf8");
    renderPreview(item.out, item.start, item.duration, rel, item.out, item.poster);
    fs.rmSync(path.join(root, rel), { force: true });
  });

  console.log("Demo varlıkları yeniden üretildi.");
}

main();
