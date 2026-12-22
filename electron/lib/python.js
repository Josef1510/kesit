"use strict";

const fs = require("node:fs");
const path = require("node:path");

let appRef = null;
try { appRef = require("electron").app; } catch {}

function resolvePython() {
  if (process.env.KESIT_PYTHON && String(process.env.KESIT_PYTHON).trim()) {
    return String(process.env.KESIT_PYTHON).trim();
  }
  const candidates = [];
  if (appRef) {
    const res = process.resourcesPath || path.join(path.dirname(appRef.getPath("exe")), "resources");
    candidates.push(path.join(res, "python-runtime", "python.exe"));
    candidates.push(path.join(res, "python", "python.exe"));
    candidates.push(path.join(path.dirname(appRef.getPath("exe")), "python-runtime", "python.exe"));
  }
  candidates.push(path.join(__dirname, "..", "..", "python-runtime", "python.exe"));
  for (const c of candidates) {
    try { if (fs.existsSync(c)) return c; } catch {}
  }
  return "python";
}

module.exports = { resolvePython };
