"use strict";

/* electron/lib/campaign-rules.js içindeki kural motoru çekirdeğini
   src/lib/campaign-helpers.js içindeki ESM kopyayla birebir eşitler (veya --check ile doğrular). */

const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const backendPath = path.join(root, "electron/lib/campaign-rules.js");
const mirrorPath = path.join(root, "src/lib/campaign-helpers.js");

function between(text, startMarker, endMarker) {
  const start = text.indexOf(startMarker);
  if (start < 0) throw new Error(`Başlangıç işareti bulunamadı: ${startMarker}`);
  const end = text.indexOf(endMarker, start + startMarker.length);
  if (end < 0) throw new Error(`Bitiş işareti bulunamadı: ${endMarker}`);
  return text.slice(start, end);
}

function extractPieces() {
  const backend = fs.readFileSync(backendPath, "utf8");
  const shield = between(backend, "/* --- SHIELD_SHARED_START", "/* --- SHIELD_SHARED_END --- */") + "/* --- SHIELD_SHARED_END --- */";
  const parseFn = between(backend, "function parseBriefRules(text, fallbackInput = {}) {", "\nfunction rulesFromSettings(settingsInput");
  const stopWords = between(backend, "const STOPWORDS = new Set([", "\nconst PLACEHOLDER =");
  return { shield, parseFn, stopWords };
}

function buildMirror(current, pieces) {
  let out = current;

  /* STOPWORDS */
  const swStart = out.indexOf("const STOPWORDS = new Set([");
  const swEnd = out.indexOf("\nfunction clean(text)", swStart);
  if (swStart < 0 || swEnd < 0) throw new Error("Mirror STOPWORDS sınırları bulunamadı.");
  out = out.slice(0, swStart) + pieces.stopWords + "\n" + out.slice(swEnd).replace(/^\r?\n+/, "\n");

  /* parseBriefRules */
  const pStart = out.indexOf("export function parseBriefRules(text, fallbackInput = {}) {") >= 0
    ? out.indexOf("export function parseBriefRules(text, fallbackInput = {}) {")
    : out.indexOf("function parseBriefRules(text, fallbackInput = {}) {");
  const pEnd = out.indexOf("function parseBriefKeywords(description, brand) {", pStart);
  if (pStart < 0 || pEnd < 0) throw new Error("Mirror parseBriefRules sınırları bulunamadı.");
  const parseExport = "export " + pieces.parseFn.trimEnd() + "\n\n";
  out = out.slice(0, pStart) + parseExport + out.slice(pEnd).replace(/^\r?\n+/, "");

  /* SHIELD_SHARED */
  const sStart = out.indexOf("/* --- SHIELD_SHARED_START");
  const sEndMarker = "/* --- SHIELD_SHARED_END --- */";
  const exportLine = "\n\nexport { checkClipRules, fixClipMetadata, planShieldFix };";
  if (sStart < 0) throw new Error("Mirror SHIELD_SHARED başlangıcı bulunamadı.");
  let sEnd;
  if (out.indexOf(sEndMarker, sStart) >= 0) {
    sEnd = out.indexOf(sEndMarker, sStart) + sEndMarker.length;
    if (out.slice(sEnd, sEnd + exportLine.length) === exportLine) sEnd += exportLine.length;
  } else {
    sEnd = out.indexOf("/* Hazır kopya paketi", sStart);
    if (sEnd < 0) throw new Error("Mirror SHIELD_SHARED yerleştirme konumu bulunamadı.");
  }
  const shieldExport = pieces.shield + exportLine;
  out = out.slice(0, sStart) + shieldExport + out.slice(sEnd).replace(/^\r?\n+/, "\n\n");

  return out;
}

function main() {
  const checkOnly = process.argv.includes("--check");
  const pieces = extractPieces();
  const current = fs.readFileSync(mirrorPath, "utf8");
  const expected = buildMirror(current, pieces);
  if (checkOnly) {
    if (current !== expected) {
      console.error("HATA: campaign-helpers.js, campaign-rules.js kural çekirdeğiyle eşit değil. `node scripts/sync-shield.js` çalıştırın.");
      process.exit(1);
    }
    console.log("✓ campaign-rules.js ve campaign-helpers.js kural çekirdeği birebir aynı");
    return;
  }
  if (current !== expected) fs.writeFileSync(mirrorPath, expected, "utf8");
  console.log("✓ campaign-helpers.js kural çekirdeği senkronlandı");
}

if (require.main === module) main();

module.exports = { extractPieces, buildMirror };
