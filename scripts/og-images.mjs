// Makes the link-preview images (og:image, 1200x630) in static/img/og/.
// Run: node scripts/og-images.mjs   (needs Playwright with Chromium)
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';

// require() so a globally installed Playwright is found too.
const {chromium} = createRequire(import.meta.url)('playwright');

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const hex = fs.readFileSync(path.join(ROOT, 'static/img/hero-hex.svg'), 'utf8');
const hexUrl = `data:image/svg+xml;base64,${Buffer.from(hex).toString('base64')}`;

const cards = [
  {file: 'default.png', kicker: 'FPV racing · tools · docs', title: '<span>maxd</span>.ax', sub: 'Free FPV tools that run in your browser, guides for each of them, and a sourced race log.'},
  {file: 'vltl.png', kicker: 'maxd.ax · free browser tool', title: 'Video Lap <span>Tracking</span> Lab', sub: 'Time FPV laps from your DVR frame by frame and put live lap timers on your footage.', small: true},
];

const html = c => `<!doctype html><html><head><meta charset="utf-8"><style>
  *{box-sizing:border-box;margin:0}
  body{width:1200px;height:630px;background:#141416;color:#e7e7ea;font-family:Inter,'Helvetica Neue',Arial,sans-serif;position:relative;overflow:hidden}
  .hex{position:absolute;inset:0;background:url('${hexUrl}') center/cover;opacity:.9;-webkit-mask-image:linear-gradient(100deg,transparent 15%,#000 75%)}
  .bar{position:absolute;left:0;top:0;bottom:0;width:14px;background:#ef5b5b}
  .wrap{position:absolute;left:96px;right:96px;top:0;bottom:0;display:flex;flex-direction:column;justify-content:center}
  .k{font-size:28px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:#9a9aa3}
  h1{font-size:${c.small ? 104 : 168}px;font-weight:900;font-style:italic;letter-spacing:-.03em;line-height:1;margin:18px 0 28px}
  h1 span{color:#ef5b5b}
  p{font-size:34px;line-height:1.35;max-width:820px;color:#c9c9cf}
</style></head><body><div class="hex"></div><div class="bar"></div><div class="wrap"><div class="k">${c.kicker}</div><h1>${c.title}</h1><p>${c.sub}</p></div></body></html>`;

const browser = await chromium.launch();
const page = await browser.newPage({viewport: {width: 1200, height: 630}});
for (const c of cards) {
  await page.setContent(html(c));
  await page.screenshot({path: path.join(ROOT, 'static/img/og', c.file)});
  console.log('wrote', c.file);
}
await browser.close();
