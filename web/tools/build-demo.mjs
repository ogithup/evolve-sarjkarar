// Builds the single-file demo: demo/sarjkarar-demo.html = the app (vite --mode demo) + the packed recorded data.
// Usage: node tools/build-demo.mjs   (needs demo/demo-data.json.gz, made by tools/pack-demo.mjs)
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const dataFile = 'demo/demo-data.json.gz';
if (!fs.existsSync(dataFile)) throw new Error(dataFile + ' is missing: run tools/record-demo.mjs and tools/pack-demo.mjs first');
execSync('npx vite build --mode demo', { stdio: 'inherit' });
const dist = 'dist-demo';
let html = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
const esc = s => s.replace(/<\/(script)/gi, '<\\/$1');
const read = f => fs.readFileSync(path.join(dist, f.replace(/^\.?\//, '')), 'utf8');
html = html.replace(/<link rel="manifest"[^>]*>\s*/g, '').replace(/<link rel="icon"[^>]*>\s*/g, '');
html = html.replace(/<link rel="stylesheet"[^>]*href="([^"]+)"[^>]*>/g, (_, f) => `<style>${read(f)}</style>`);
const scripts = [];
html = html.replace(/<script type="module"[^>]*src="([^"]+)"[^>]*><\/script>\s*/g, (_, f) => { scripts.push(read(f)); return ''; });
const b64 = fs.readFileSync(dataFile).toString('base64');
const icon = 'data:image/svg+xml;base64,' + fs.readFileSync('public/icon.svg').toString('base64');
html = html.replace('</head>', () => `<link rel="icon" href="${icon}" />\n</head>`);
// a function as the replacement: the minified script contains "$'" and "$&", which a replacement string would expand
html = html.replace('</body>', () => `<script id="demo-data" type="text/plain">${b64}</script>\n` + scripts.map(s => `<script type="module">${esc(s)}</script>`).join('\n') + '\n</body>');
fs.mkdirSync('../demo', { recursive: true });
const outFile = '../demo/sarjkarar-demo.html';
fs.writeFileSync(outFile, html);
console.log(`${outFile}: ${(fs.statSync(outFile).size / 1e6).toFixed(1)} MB`);
