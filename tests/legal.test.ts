// Run: node tests/legal.test.ts  The terms and the policy: every blank filled, nothing published half-filled
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { documents } from '../legal/build.ts';

const all = { LEGAL_NAME: 'ИП <Проба> & Ко', LEGAL_INN: '111', LEGAL_REG: '222', LEGAL_ADDRESS: 'Бишкек', LEGAL_EMAIL: 'a@b.kg', SUPPORT_WHATSAPP: '+996 700 000 001' };
const days = readdirSync(new URL('../legal/', import.meta.url)).filter((d) => /^\d{4}-\d\d-\d\d$/.test(d)).sort(), last = days.at(-1)!;
const inWords = (day: string) => `с ${new Date(day).toLocaleDateString('ru', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).replace(/ г\.$/, '')} года`;
const build = (env: object) => {
  const p = documents(env as Record<string, string>) as any, files: Record<string, string> = {};
  p.generateBundle.call({ emitFile: (f: { fileName: string; source: string }) => { files[f.fileName] = f.source; } });
  return { files, define: p.config().define as Record<string, string> };
};

const none = build({ SUPPORT_WHATSAPP: '996700000001' }); // the number for messages alone does not make the documents
assert.deepEqual(none.files, {});
assert.equal(none.define['import.meta.env.VITE_EDITION'], '""');
assert.equal(none.define['import.meta.env.VITE_RELEASE'], `"${days[0]}"`);

const { files, define } = build(all);
assert.equal(define['import.meta.env.VITE_EDITION'], `"${last}"`);
assert.deepEqual(Object.keys(files).sort(), ['terms', 'privacy'].flatMap((k) => [`${k}.html`, ...days.map((d) => `${k}-${d}.html`)]).sort());
for (const [name, html] of Object.entries(files)) {
  assert.ok(!html.includes('{{') && !html.includes('undefined'));
  for (const s of ['ИП &#60;Проба&#62; &#38; Ко', '111', '222', 'Бишкек', 'a@b.kg', '+996 700 000 001', inWords(days.find((d) => name.includes(d)) ?? last)]) assert.ok(html.includes(s), s);
}
assert.ok(files['terms.html'].includes('href="/terms-' + last + '.html"'));

assert.throws(() => build({ ...all, LEGAL_REG: ' ' }), /LEGAL_REG/); // the site stays as it was

// Shops that accepted the edition named in src/legal.ts are not asked again: it is a published one, and every later one says so
const asks = readFileSync(new URL('../src/legal.ts', import.meta.url), 'utf8').match(/ASKS = '([\d-]+)'/)![1];
assert.ok(days.includes(asks));
for (const d of days.filter((d) => d > asks)) assert.ok(files[`terms-${d}.html`].includes('принимать условия заново не нужно'), d);
console.log('legal: ok');
