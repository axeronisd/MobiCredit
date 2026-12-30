// The preview: the real service on invented data. Starts with a choice of who to sign in as; «Выйти» returns here.
import { StrictMode, useEffect, useState } from 'react';
import { draw } from '../src/stack.ts';
import { createRoot } from 'react-dom/client';
import App from '../src/App.tsx';
import { auth, loginToEmail } from '../src/firebase.ts';
import { onAuthStateChanged, setOnline, signInWithEmailAndPassword } from './fake.ts';
import { serve } from './server.ts';
import { showLand, wantsLand } from '../src/land.ts';
import { Ic, Mark, StackView, type IconName } from '../src/ui/parts.tsx';
import './demo.css';
import '../src/ui/look.css';
import '../src/ui/extra.css';
import '../land/land.css';

// «Посмотреть демо» of the site leads to this build in dist/demo; `npm run demo` alone is the same page without a site around
const SITE = import.meta.env.MODE === 'site';

const WHO: [string, IconName, string, string][] = [
  ['primer-mobile', 'home', 'Магазин', '40 договоров, можно всё'],
  ['kassir1', 'take', 'Кассир', 'принимает платежи, наценку не видит'],
  ['prosmotr', 'eye', 'Только просмотр', 'ничего не меняет'],
  ['novyi', 'plus', 'Новый магазин', SITE ? 'ни одного договора' : 'бесплатно ещё 29 дней'],
  ...(SITE ? [] : [['telefon-osh', 'cal', 'Срок закончился', 'пока подписку не оплатили'] as [string, IconName, string, string]]),
  ['admin', 'staff', 'Админ', 'видит все магазины'],
];

// Phone numbers are invented and may belong to somebody, so nothing here calls, writes, prints or downloads
let say = (_: string) => {};
const OFF: [string, string][] = [['a[href^="tel:"]', 'Позвонит с телефона. В пробе звонки выключены: номера выдуманы.'], ['a[href*="wa.me"]', 'Откроет WhatsApp с готовым текстом. В пробе выключено: номера выдуманы.']];
let chooser = () => {}, signIn = () => {};
document.addEventListener('click', (e) => {
  if ((e.target as Element).closest?.('#btn_demo_signin')) { e.preventDefault(); e.stopPropagation(); return chooser(); }
  const to = !SITE && (e.target as Element).closest?.('a[href^="/"]')?.getAttribute('href'); // the page for newcomers, with the site around it played here
  if (to === '/demo/') { e.preventDefault(); showLand(false); return chooser(); }
  if (to) { showLand(wantsLand(to)); signIn(); }
  if (SITE && (e.target as Element).closest?.('#btn_add_client_trigger')) say('Это демо: договор исчезнет, когда вы закроете страницу.');
  const off = OFF.find(([sel]) => (e.target as Element).closest?.(sel));
  if (off) { e.preventDefault(); say(off[1]); }
}, true);
window.open = () => { say('Откроет лист для печати. В пробе печать выключена.'); return { document: { write() {}, close() {} }, focus() {}, print() {} } as unknown as Window; };
const click = HTMLAnchorElement.prototype.click;
HTMLAnchorElement.prototype.click = function () { if (this.download) say('Скачает файл для Excel. В пробе файлы не скачиваются.'); else click.call(this); };

if (!SITE) {
  serve((text) => say(text));
  history.pushState = history.replaceState = () => {}; // the preview has an address of its own
}

const PIC = draw({ W: 150, steps: 12, ratio: 1.95, gap: 26, lift: 12, screen: true, layers: Array.from({ length: 6 }, (_, i) => ({ state: i < 3 ? 'paid' : i === 3 ? 'due' : 'wait', h: 11 })) });

function Start() {
  const [out, setOut] = useState(true), [form, setForm] = useState(false), [cut, setCut] = useState(false), [busy, setBusy] = useState(false), [note, setNote] = useState('');
  useEffect(() => onAuthStateChanged(auth as never, (u) => { setOut(!u); setBusy(false); if (u) setForm(false); }), []);
  useEffect(() => { say = setNote; chooser = () => setForm(false); signIn = () => setForm(true); if (SITE) say('Это демо: люди и суммы выдуманы, ничего не сохраняется.'); }, []);
  useEffect(() => { if (!note) return; const t = setTimeout(() => setNote(''), 5000); return () => clearTimeout(t); }, [note]);
  const go = async (login: string) => {
    setOnline(true);
    setBusy(true);
    await signInWithEmailAndPassword(auth as never, loginToEmail(login));
    if (cut) setTimeout(() => setOnline(false), 900);
  };
  return (
    <>
      {out && !form && (
        <main className="mc start">
          <section className="blue"><p className="brand"><Mark s={30} /><b>MobileCredit</b></p><h1>Демо</h1><p>Люди и суммы выдуманы, ничего не сохраняется. Нажимайте что угодно: обновите страницу, и всё вернётся.</p><StackView d={PIC} /></section>
          <div>
            <h2>Кем войти?</h2>
            <ul>{WHO.map(([l, i, t, s]) => <li key={l}><button type="button" id={`as_${l}`} disabled={busy} onClick={() => go(l)}><Ic n={i} /><span><b>{t}</b><small>{s}</small></span><Ic n="next" s={20} /></button></li>)}</ul>
            <label className="cut"><input type="checkbox" checked={cut} onChange={(e) => setCut(e.target.checked)} />Показать, как всё выглядит без интернета</label>
            {SITE ? <a className="lnk" id="link_real_signin" href="/">Закрыть демо</a> : <><button type="button" className="lnk" id="btn_land" onClick={() => showLand(true)}>Страница для новых</button><br /><button type="button" className="lnk" onClick={() => setForm(true)}>Вход и регистрация</button></>}
            <p className="mut">Сюда возвращает кнопка «Выйти».</p>
          </div>
        </main>
      )}
      {note && <p className="mc said" role="status">{note}</p>}
    </>
  );
}

const show = () => createRoot(document.getElementById('root')!).render(<StrictMode><App /><Start /></StrictMode>);
// From the site the shop opens at once, as it always did; the choice of people is behind «Выйти»
if (SITE) signInWithEmailAndPassword(auth as never, loginToEmail(WHO[0][0])).then(show); else show();
