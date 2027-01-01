// Every fx.* text is used, every used fx.* key exists (the words of lib/facts.ts live in tr.json).
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import tr from '../../src/i18n/tr.json';

const dict = tr as Record<string, string>;
const files = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap(e => (e.isDirectory() ? files(join(d, e.name)) : /\.tsx?$/.test(e.name) ? [join(d, e.name)] : []));
const src = files('src').map(f => readFileSync(f, 'utf8')).join('\n');
const fxKeys = Object.keys(dict).filter(k => k.startsWith('fx.') || k === 'ys.wn.title');

describe('fx.* texts', () => {
  it('every key used in the source exists', () => {
    const used = [...src.matchAll(/['"`](fx\.[A-Za-z0-9.]+)['"`]/g)].map(m => m[1]);
    const missing = used.filter(k => !k.endsWith('.') && !(k in dict));
    expect(missing).toEqual([]);
  });
  it('every fx.* key is used, directly or through its prefix', () => {
    const prefixes = [...src.matchAll(/['"`](fx\.[A-Za-z0-9.]+\.)['"`]\s*\+/g)].map(m => m[1]);
    const unused = fxKeys.filter(k => !src.includes(`'${k}'`) && !src.includes(`"${k}"`) && !prefixes.some(p => k.startsWith(p)));
    expect(unused).toEqual([]);
  });
});
