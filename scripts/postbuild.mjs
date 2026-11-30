// Docusaurus copies static/ into every language folder. The German site only needs
// its own copy of the files its pages use, so the second copy of the VLTL app and
// the domain files are removed from build/de/ (VLTL stays at /vltl/).
import fs from 'node:fs';
import path from 'node:path';

const de = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../build/de');
for (const name of ['vltl', 'CNAME', 'robots.txt', 'google54c41ed56dcd890e.html']) {
  fs.rmSync(path.join(de, name), {recursive: true, force: true});
}

// The navbar's VLTL link gets the language prefix on German pages (/de/vltl/).
// VLTL exists only in English, so that address forwards to /vltl/.
fs.mkdirSync(path.join(de, 'vltl'), {recursive: true});
fs.writeFileSync(
  path.join(de, 'vltl', 'index.html'),
  '<!doctype html><html lang="de"><head><meta charset="utf-8"><title>Video Lap Tracking Lab</title>' +
    '<link rel="canonical" href="https://maxd.ax/vltl/"><meta name="robots" content="noindex">' +
    '<meta http-equiv="refresh" content="0; url=/vltl/"><script>location.replace("/vltl/"+location.search+location.hash)</script>' +
    '</head><body><a href="/vltl/">Video Lap Tracking Lab</a></body></html>\n',
);
