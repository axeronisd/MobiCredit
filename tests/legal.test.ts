// Run: node tests/legal.test.ts  The terms and the policy: every blank filled, nothing published half-filled
import assert from 'node:assert/strict';
import { documents } from '../legal/build.ts';

const all = { LEGAL_NAME: 'ИП <Проба> & Ко', LEGAL_INN: '111', LEGAL_REG: '222', LEGAL_ADDRESS: 'Бишкек', LEGAL_EMAIL: 'a@b.kg', SUPPORT_WHATSAPP: '+996 700 000 001' };
const build = (env: object, day?: string) => {
  const p = documents(env as Record<string, string>, day) as any, files: Record<string, string> = {};
  p.generateBundle.call({ emitFile: (f: { fileName: string; source: string }) => { files[f.fileName] = f.source; } });
  return { files, define: p.config().define as Record<string, string> };
};

const none = build({ SUPPORT_WHATSAPP: '996700000001' }, '2027-01-31'); // the number for messages alone does not make the documents
assert.deepEqual(none.files, {});
assert.equal(none.define['import.meta.env.VITE_EDITION'], '""');
assert.equal(none.define['import.meta.env.VITE_RELEASE'], '"2027-01-31"');

const { files, define } = build(all, '2027-01-31');
assert.equal(define['import.meta.env.VITE_EDITION'], '"2027-01-31"');
assert.deepEqual(Object.keys(files).sort(), ['privacy-2027-01-31.html', 'privacy.html', 'terms-2027-01-31.html', 'terms.html']);
for (const html of Object.values(files)) {
  assert.ok(!html.includes('{{') && !html.includes('undefined'));
  for (const s of ['ИП &#60;Проба&#62; &#38; Ко', '111', '222', 'Бишкек', 'a@b.kg', '+996 700 000 001', 'с 31 января 2027 года']) assert.ok(html.includes(s), s);
}
assert.ok(files['terms.html'].includes('href="/terms-2027-01-31.html"'));

assert.throws(() => build({ ...all, LEGAL_REG: ' ' }, '2027-01-31'), /LEGAL_REG/); // the site stays as it was
assert.throws(() => build(all), /legal\/next/); // the day has not been written in
console.log('legal: ok');
