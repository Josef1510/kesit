const { buildAss } = require("../electron/lib/ass.js");

const clip = {
  start: 0,
  duration: 3,
  words: [
    { word: "istanbul", start: 0.1, end: 0.8 },
    { word: "is", start: 0.9, end: 1.2 },
    { word: "güzel", start: 1.3, end: 1.9 },
    { word: "bir", start: 2.0, end: 2.3 },
    { word: "şehir", start: 2.4, end: 2.9 },
  ],
};

for (const locale of ["tr-TR", "en-US"]) {
  const ass = buildAss(clip, { width: 1080, height: 1920, styleName: "punch", locale });
  const line = ass.split("\n").find((l) => l.startsWith("Dialogue"));
  console.log(locale, "→", line);
}
