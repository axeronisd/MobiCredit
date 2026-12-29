// node tests/look.test.ts : a touch may only change the colour. A list whose rows change size under a finger jumps while it is being scrolled
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const ui = new URL('../src/ui/', import.meta.url);
let seen = 0;
for (const file of readdirSync(ui).filter((f) => f.endsWith('.css'))) {
  const css = readFileSync(new URL(file, ui), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  for (const [, selector, body] of css.matchAll(/([^{}]*:active[^{}]*)\{([^{}]*)\}/g)) {
    seen++;
    const other = body.split(';').map((d) => d.split(':')[0].trim()).filter((p) => p && !['background', 'transition'].includes(p) && !(p === 'transform' && selector.trim() === '.btn:active'));
    assert.deepEqual(other, [], `${file}: ${selector.trim()}`);
  }
}
assert.ok(seen > 10, 'no rules found');
console.log('look: ok');
