"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");

function sanitizeText(text) {
  return String(text || "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 220);
}

function psQuote(value) {
  return `'${String(value ?? "").replace(/'/g, "''")}'`;
}

function runPowerShell(script, timeoutMs = 30000) {
  return new Promise((resolve) => {
    const child = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script], {
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    let done = false;
    const finish = (result) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(result);
    };
    const timer = setTimeout(() => {
      try { child.kill("SIGKILL"); } catch {}
      finish({ ok: false, code: -1, stdout, stderr: `${stderr}\nPowerShell zaman aşımı`.trim() });
    }, timeoutMs);
    child.stdout.on("data", (d) => { stdout += d.toString(); });
    child.stderr.on("data", (d) => { stderr += d.toString(); });
    child.on("error", (error) => finish({ ok: false, code: -1, stdout, stderr: String(error?.message || error) }));
    child.on("close", (code) => finish({ ok: code === 0, code: code ?? -1, stdout, stderr }));
  });
}

async function generateHookWav({ text, voice, outFile, rate = 0, volume = 100 } = {}) {
  const clean = sanitizeText(text);
  if (!clean) return { ok: false, error: "Hook metni boş." };
  if (!outFile) return { ok: false, error: "Çıkış WAV yolu eksik." };
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  const safeRate = Math.max(-10, Math.min(10, Math.round(Number(rate) || 0)));
  const safeVolume = Math.max(0, Math.min(100, Math.round(Number(volume) || 100)));
  const script = [
    "Add-Type -AssemblyName System.Speech;",
    "$s = New-Object System.Speech.Synthesis.SpeechSynthesizer;",
    `$voice = ${psQuote(voice || "")};`,
    "if ($voice) { try { $s.SelectVoice($voice) } catch {} }",
    `$s.Rate = ${safeRate};`,
    `$s.Volume = ${safeVolume};`,
    `$s.SetOutputToWaveFile(${psQuote(outFile)});`,
    `$s.Speak(${psQuote(clean)});`,
    "$s.Dispose();",
  ].join(" ");

  const result = await runPowerShell(script, 30000);
  if (result.ok && fs.existsSync(outFile) && fs.statSync(outFile).size > 44) {
    return { ok: true, file: outFile };
  }
  const err = (result.stderr || result.stdout || "TTS oluşturulamadı").toString().trim().slice(0, 400);
  try { if (fs.existsSync(outFile) && fs.statSync(outFile).size <= 44) fs.unlinkSync(outFile); } catch {}
  return { ok: false, error: err || "TTS oluşturulamadı." };
}

async function silentWav({ outFile, seconds = 1 } = {}) {
  if (!outFile) return { ok: false, error: "Çıkış WAV yolu eksik." };
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  const sec = Math.max(0.1, Math.min(10, Number(seconds) || 1));
  const script = [
    "$sr = 16000; $ch = 1; $bps = 16;",
    `$samples = [int]($sr * ${sec.toFixed(3)});`,
    "$bytes = $samples * $ch * ($bps/8);",
    `$fs = [System.IO.File]::Open(${psQuote(outFile)}, [System.IO.FileMode]::Create);`,
    "$bw = New-Object System.IO.BinaryWriter($fs);",
    "$bw.Write([Text.Encoding]::ASCII.GetBytes('RIFF'));",
    "$bw.Write([int](36 + $bytes));",
    "$bw.Write([Text.Encoding]::ASCII.GetBytes('WAVEfmt '));",
    "$bw.Write([int]16); $bw.Write([Int16]1); $bw.Write([Int16]$ch); $bw.Write([int]$sr);",
    "$bw.Write([int]($sr * $ch * ($bps/8))); $bw.Write([Int16]($ch * ($bps/8))); $bw.Write([Int16]$bps);",
    "$bw.Write([Text.Encoding]::ASCII.GetBytes('data')); $bw.Write([int]$bytes);",
    "$buf = New-Object byte[] 16000; $left = $bytes; while ($left -gt 0) { $n = [Math]::Min($buf.Length, $left); $bw.Write($buf, 0, $n); $left -= $n }",
    "$bw.Dispose(); $fs.Dispose();",
  ].join(" ");
  const result = await runPowerShell(script, 15000);
  if (result.ok && fs.existsSync(outFile)) return { ok: true, file: outFile };
  return { ok: false, error: (result.stderr || result.stdout || "Sessiz WAV oluşturulamadı").toString().trim().slice(0, 400) };
}

module.exports = { generateHookWav, silentWav, sanitizeText };