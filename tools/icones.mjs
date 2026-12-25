// Desenha os ícones a partir da porta.
import { chromium } from "playwright-core"; import { readFileSync } from "node:fs";
const svg = readFileSync("dist/casa/index.html", "utf8").match(/<svg viewBox="0 0 400 330"[\s\S]*?<\/svg>/)[0].replace('viewBox="0 0 400 330"', 'viewBox="70 10 260 320" width="100%" height="100%"').replace("xMidYMax slice", "xMidYMax meet");
const b = await chromium.launch({ executablePath: process.env.CHROME || "/usr/bin/google-chrome", args: ["--no-sandbox"] });
for (const n of [192, 512]) { const p = await b.newPage({ viewport: { width: n, height: n } }); await p.setContent(`<body style="margin:0;background:#fbf4e4;height:100vh">${svg}`); await p.screenshot({ path: `src/icones/icone-${n}.png` }); }
await b.close();
