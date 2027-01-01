// Packs the recorded answers (tools/record-demo.mjs) into demo/demo-data.json.gz: identical bodies are stored once.
// Usage: node tools/pack-demo.mjs [recorded.json] [out.json.gz]
import fs from 'node:fs';
import zlib from 'node:zlib';

const src = process.argv[2] || 'demo/recorded.json';
const out = process.argv[3] || 'demo/demo-data.json.gz';
const rec = JSON.parse(fs.readFileSync(src, 'utf8'));
const meta = JSON.parse(rec.__meta__.b);
delete rec.__meta__;
const blobs = [], seen = new Map(), e = {};
for (const [k, v] of Object.entries(rec)) {
  if (v.s >= 500) continue;
  let i = seen.get(v.b);
  if (i === undefined) { i = blobs.length; blobs.push(v.b); seen.set(v.b, i); }
  e[k] = v.bin ? [v.s, v.ct || '', i, true] : [v.s, v.ct || '', i];
}
const json = JSON.stringify({ meta, e, b: blobs });
fs.writeFileSync(out, zlib.gzipSync(json, { level: 9 }));
console.log(`${Object.keys(e).length} answers, ${blobs.length} distinct bodies, ${(json.length / 1e6).toFixed(1)} MB -> ${(fs.statSync(out).size / 1e6).toFixed(2)} MB gz`);
