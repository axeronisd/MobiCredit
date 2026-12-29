// The terms and the privacy policy become pages of the site here.
// A folder is an edition, its name is the day the edition came out; editions already accepted by shops are never changed or deleted.
// Who runs the service (name, address, numbers) is in a file outside this repository (tools/ship.mjs), because this one is open to everybody.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { Plugin } from 'vite';

const NEED = ['LEGAL_NAME', 'LEGAL_INN', 'LEGAL_REG', 'LEGAL_ADDRESS', 'LEGAL_EMAIL', 'SUPPORT_WHATSAPP'];
const PAGES = {
  terms: ['Условия', 'Условия сервиса MobileCredit: что он делает, сколько стоит, как вернуть деньги и чьи данные в нём хранятся.', 'Действуют'],
  privacy: ['Политика данных', 'Какие данные хранит MobileCredit, зачем, где и как их удалить.', 'Действует'],
};
const MONTH = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const safe = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

// `as`: for a check before the release, the folder `next` under this day. On the day of the release `next` is renamed instead.
export function documents(env: Record<string, string | undefined>, as = ''): Plugin {
  const read = (...file: string[]) => readFileSync(path.join(import.meta.dirname, ...file), 'utf8').replace(/\r/g, '');
  const days = readdirSync(import.meta.dirname).filter((d) => /^\d{4}-\d\d-\d\d$/.test(d)).concat(as || []).sort();
  const missing = NEED.filter((k) => !env[k]?.trim());
  const on = NEED.some((k) => k.startsWith('LEGAL_') && !missing.includes(k));
  if (on && missing.length) throw new Error(`Условия и политика не собраны. В файле с настройками не хватает: ${missing.join(', ')}`);
  if (on && !days.length) throw new Error('Условия и политика не собраны. Папке legal/next нужно имя: день выкладки, например legal/2027-01-31');

  const digits = (env.SUPPORT_WHATSAPP ?? '').replace(/\D/g, '');
  const who = { name: env.LEGAL_NAME, inn: env.LEGAL_INN, reg: env.LEGAL_REG, address: env.LEGAL_ADDRESS, email: env.LEGAL_EMAIL, phone: `+${digits}`, phone_words: `+${digits.replace(/^(996)(\d{3})(\d{3})(\d{3})$/, '$1 $2 $3 $4')}` };
  const make = (kind: keyof typeof PAGES, day: string) => {
    const [title, about, from] = PAGES[kind], [y, m, d] = day.split('-').map(Number);
    const marks: Record<string, string> = {
      ...Object.fromEntries(Object.entries(who).map(([k, v]) => [k, safe(v?.trim() ?? '')])),
      title, about, from: `${from} с ${d} ${MONTH[m - 1]} ${y} года`, edition: day, address_of_edition: `/${kind}-${day}.html`,
    };
    return read('page.html').replace('{{text}}', () => read(day === as ? 'next' : day, `${kind}.html`)).replace(/\{\{(\w+)\}\}/g, (_, k) => {
      if (!(k in marks)) throw new Error(`Неизвестная метка {{${k}}} в ${kind}.html`);
      return marks[k];
    });
  };
  return {
    name: 'documents',
    // The day of the first edition is the day the new look came out
    config: () => ({ define: { 'import.meta.env.VITE_RELEASE': JSON.stringify(days[0] ?? ''), 'import.meta.env.VITE_EDITION': JSON.stringify(on ? days.at(-1) : '') } }),
    generateBundle() {
      if (!on) return;
      for (const kind of ['terms', 'privacy'] as const) {
        for (const day of days) this.emitFile({ type: 'asset', fileName: `${kind}-${day}.html`, source: make(kind, day) });
        this.emitFile({ type: 'asset', fileName: `${kind}.html`, source: make(kind, days.at(-1)!) });
      }
    },
  };
}
