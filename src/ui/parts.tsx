import React, { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ClientInstallment } from '../types';
import { draw, type Drawn, type StackLayer } from '../stack';
import { layersOf } from '../plan';

/* Icons: grid 24, line 2, round ends */
const I = {
  home: '<path d="M4 11 12 4l8 7v8a1.500 1.500 0 0 1-1.500 1.500h-13A1.500 1.500 0 0 1 4 19Z"/><path d="M9.500 20.500V14h5v6.500"/>',
  people: '<circle cx="9" cy="8" r="3.500"/><path d="M2.500 20c.4-4 3-6 6.500-6s6.100 2 6.500 6"/><path d="M16 4.800a3.500 3.500 0 0 1 0 6.400M18.500 14.800c1.800.9 2.800 2.700 3 5.200"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  till: '<path d="M6 10V4.500h9V10"/><path d="M3 10h18l-1 6H4Z"/><path d="M3.500 16h17v4.500h-17ZM10 18.300h4"/>',
  more: '<rect x="4" y="4" width="6" height="6" rx="1.500"/><rect x="14" y="4" width="6" height="6" rx="1.500"/><rect x="4" y="14" width="6" height="6" rx="1.500"/><path d="M17 14v6M14 17h6"/>',
  trend: '<path d="M4 4v16h16"/><path d="m7.500 14.500 4-4.500 3.500 3 5-6.500"/><path d="M16 6.500h4v4"/>',
  idea: '<path d="M4 4.500h16v12h-8l-4.500 4v-4H4Z"/><path d="M8 9h8M8 12.500h5"/>',
  flag: '<path d="M6 21V4M6 5h12l-2.500 4L18 13H6"/>',
  chart: '<path d="M4 4v16h16"/><path d="M9 16v-4M13.500 16V7.500M18 16v-6"/>',
  staff: '<rect x="4" y="6.500" width="16" height="14" rx="2"/><path d="M10 6.500v-3h4v3"/><circle cx="12" cy="12" r="2"/><path d="M8.500 17.500c.5-1.600 1.800-2.300 3.500-2.300s3 .7 3.500 2.300"/>',
  help: '<path d="M4 4.500h16v12h-8l-4.500 4v-4H4Z"/><path d="M9.900 8.700c.2-1.200 1-1.800 2.200-1.800 1.300 0 2.200.8 2.200 1.900 0 1.500-2.100 1.500-2.100 3M12.200 14v.1"/>',
  take: '<rect x="2.500" y="11" width="19" height="9.500" rx="2"/><circle cx="12" cy="15.750" r="1.700"/><path d="M12 2.500V8M9.300 5.600 12 8.200l2.700-2.600"/>',
  bell: '<path d="M6 16.500V11a6 6 0 0 1 12 0v5.500l1.500 1.500h-15Z"/><path d="M10 21h4M12 5V3"/>',
  search: '<circle cx="10.500" cy="10.500" r="6.500"/><path d="m15.500 15.500 5 5"/>',
  back: '<path d="M20 12H4M10.500 5.500 4 12l6.500 6.500"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  call: '<path d="M4.500 4H9l1.700 4.500-2.300 1.700a12 12 0 0 0 5.400 5.400l1.700-2.300L20 15v4.500a1 1 0 0 1-1 1C10.500 20.500 3.500 13.500 3.500 5a1 1 0 0 1 1-1Z"/>',
  chat: '<path d="M4 20.500 5.200 16A8.500 8.500 0 1 1 8.300 19.200Z"/><path d="M9 8.500c0 3.600 2.900 6.500 6.500 6.500l.4-1.900-2-.8-.9.900a5 5 0 0 1-2.200-2.200l.9-.9-.8-2Z"/>',
  print: '<path d="M7 8.500V3.500h10v5M7 17H3.500V8.500h17V17H17"/><path d="M7 14h10v6.500H7Z"/>',
  check: '<path d="m5 12.500 4.700 4.700L19 7.500"/>',
  down: '<path d="m5.500 9 6.500 6.500L18.500 9"/>',
  next: '<path d="m9.500 5.500 6.500 6.500-6.500 6.500"/>',
  off: '<path d="M3 3l18 18M2.500 9.500A15 15 0 0 1 6.500 7M21.500 9.500A15 15 0 0 0 11 5.600M5.800 13.200a10 10 0 0 1 4-2.300M18.200 13.200a10 10 0 0 0-2.600-1.800M9 16.700a5 5 0 0 1 5.500-.3M12 20v.1"/>',
  warn: '<circle cx="12" cy="12" r="9"/><path d="M12 7v6M12 16.500v.1"/>',
  exit: '<path d="M14 4H5v16h9M10 12h11M17 8l4 4-4 4"/>',
  dots: '<path d="M5 12v.1M12 12v.1M19 12v.1" stroke-width="3"/>',
  eye: '<path d="M2.500 12C4.500 7.800 7.900 5.500 12 5.500s7.500 2.300 9.500 6.500c-2 4.200-5.400 6.500-9.500 6.500S4.500 16.200 2.500 12Z"/><circle cx="12" cy="12" r="3"/>',
  eyeoff: '<path d="M4 4l16 16M9.700 5.700a9.800 9.800 0 0 1 2.300-.2c4.100 0 7.500 2.300 9.500 6.500a12 12 0 0 1-2.600 3.600M6.500 7.400A12.500 12.500 0 0 0 2.500 12c2 4.200 5.400 6.500 9.500 6.500 1.700 0 3.300-.4 4.700-1.200M10 10a3 3 0 0 0 4 4.200"/>',
  edit: '<path d="M4 20h4.500L20 8.500 15.500 4 4 15.500ZM13 6.500l4.500 4.500"/>',
  key: '<circle cx="8" cy="15.500" r="4.500"/><path d="m11.200 12.300 8.300-8.300M16 7.500l3 3"/>',
  tune: '<path d="M4 7.500h8M17 7.500h3M4 16.500h3M12 16.500h8"/><circle cx="14.500" cy="7.500" r="2.500"/><circle cx="9.500" cy="16.500" r="2.500"/>',
  mail: '<rect x="3" y="5.500" width="18" height="13.500" rx="2"/><path d="m3.500 7.500 8.500 6 8.500-6"/>',
  shop: '<path d="M4.500 10.500V20h15v-9.500M3 8.500 5 4h14l2 4.500a3 3 0 0 1-6 0 3 3 0 0 1-6 0 3 3 0 0 1-6 0ZM10 20v-5h4v5"/>',
  sort: '<path d="M4 7h16M7 12h10M10 17h4"/>',
  file: '<path d="M12 4v11M7.500 11 12 15.500 16.500 11M4 17.500V20h16v-2.500"/>',
  cal: '<rect x="4" y="5.500" width="16" height="15" rx="2"/><path d="M4 10.500h16M8.500 3.500v4M15.500 3.500v4"/>',
  copy: '<rect x="8.500" y="8.500" width="12" height="12" rx="2"/><path d="M15.500 5.500v-2h-12v12h2"/>',
  again: '<path d="M19.500 13a7.500 7.500 0 1 1-1.700-5.800l2.200 2.300M20 4.500v5h-5"/>',
  phone: '<rect x="6.500" y="2.500" width="11" height="19" rx="2.500"/><path d="M10.500 18.500h3"/>',
  page: '<path d="M6 3.500h8l4.500 4.500v12.500H6Z"/><path d="M14 3.500V8h4.500M9 12.500h6M9 16h6"/>',
  trash: '<path d="M4 6.500h16M9 6.500V4h6v2.500M6 6.500 7 20.500h10l1-14M10 10.500v6M14 10.500v6"/>',
};
export type IconName = keyof typeof I;
export const Ic = ({ n, s = 24 }: { n: IconName; s?: number }) => (
  <svg className="ic" viewBox="0 0 24 24" width={s} height={s} aria-hidden="true" focusable="false" dangerouslySetInnerHTML={{ __html: I[n] }} />
);

// The stack corner folds into the letter M; the pale lid is the month not paid yet
export const Mark = ({ s = 28 }: { s?: number }) => (
  <svg className="mark" viewBox="0 0 24 24" width={s} height={s} aria-hidden="true" focusable="false">
    <path className="lid" d="M12 2 20.300 6.800 12 11.600 3.700 6.800Z" />
    <path d="M2.500 9.300 12 14.800l9.500-5.500v9.200L17.300 21v-5.600L12 18.500l-5.300-3.100V21l-4.200-2.500Z" />
  </svg>
);

export const OkDot = ({ lg }: { lg?: boolean }) => (
  <span className={lg ? 'ok lg' : 'ok'} aria-hidden="true"><Ic n="check" s={lg ? 30 : 14} /></span>
);

/* The phone cut into layers */
const DEFS = `<defs>
<linearGradient id="pF" x1="1" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#d5e8ff"/></linearGradient>
<linearGradient id="pS"><stop offset="0" stop-color="#bddcff"/><stop offset=".3" stop-color="#a3ceff"/><stop offset=".4" stop-color="#66a5fa"/><stop offset="1" stop-color="#8cc0ff"/></linearGradient>
<linearGradient id="gF" x1="1" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#b5e0ff" stop-opacity=".5"/><stop offset=".55" stop-color="#7fc0ff" stop-opacity=".22"/><stop offset="1" stop-color="#9fd2ff" stop-opacity=".34"/></linearGradient>
<linearGradient id="gS"><stop offset="0" stop-color="#8ec8ff" stop-opacity=".5"/><stop offset=".33" stop-color="#8ec8ff" stop-opacity=".4"/><stop offset=".4" stop-color="#5aa6ff" stop-opacity=".26"/><stop offset="1" stop-color="#8ec8ff" stop-opacity=".4"/></linearGradient>
<linearGradient id="gE" x1="0" x2="1"><stop offset="0" stop-color="#fff" stop-opacity=".95"/><stop offset=".45" stop-color="#fff" stop-opacity=".4"/><stop offset="1" stop-color="#fff" stop-opacity=".9"/></linearGradient>
<linearGradient id="dF" x1="1" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#d2ecff" stop-opacity=".8"/><stop offset="1" stop-color="#9ed0ff" stop-opacity=".58"/></linearGradient>
<linearGradient id="lF" x1="1" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ff7a72"/><stop offset="1" stop-color="#d9232e"/></linearGradient>
<radialGradient id="gr"><stop offset="0" stop-color="#042679" stop-opacity=".62"/><stop offset=".6" stop-color="#042679" stop-opacity=".26"/><stop offset="1" stop-color="#042679" stop-opacity="0"/></radialGradient>
</defs>`;
export const StackDefs = () => <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true" focusable="false" dangerouslySetInnerHTML={{ __html: DEFS }} />;

export const StackView = ({ d, small }: { d: Drawn; small?: boolean }) => (
  <svg className={small ? 'stk m' : 'stk'} viewBox={d.box} width={d.w.toFixed(1)} height={d.h.toFixed(1)} aria-hidden="true" focusable="false" dangerouslySetInnerHTML={{ __html: d.html }} />
);

// Small stack in a row. More than 12 months are shown as a share of 12 layers: thinner ones cannot be told apart.
const minis = new Map<string, Drawn>();
export function Mini({ c, today, size = 1, pay }: { c: ClientInstallment; today: Date; size?: number; pay?: boolean }) {
  const rows = layersOf(c, today).map((x) => (x.state === 'due' && !pay ? 'wait' : x.state));
  const most = 12;
  const share = (s: string) => { const k = rows.filter((x) => x === s).length; return rows.length <= most || !k ? k : Math.max(1, Math.floor((k / rows.length) * most)); };
  const paid = share('paid'), late = share('late'), due = share('due'), n = Math.min(rows.length, most);
  const key = [n, paid, late, due, size].join();
  let d = minis.get(key);
  if (!d) {
    const gap = n > 8 ? 0.7 : 1.2;
    const layers: StackLayer[] = Array.from({ length: n }, (_, i) => {
      const state = i < paid ? 'paid' : i < paid + late ? 'late' : i < paid + late + due ? 'due' : 'wait';
      return { state, h: Math.max(24 / n - gap, state === 'late' ? 1.9 : 0) * size };
    });
    minis.set(key, (d = draw({ W: 17 * size, r: 0.24, ratio: 1.75, k: 0.46, gap, pad: 1, small: true, lift: pay ? 9 : 0, layers })));
  }
  return <StackView d={d} small />;
}

// The same small stack for a sum of many contracts: ten layers, each one is a tenth of the money
export const Mini10 = ({ paid, late, size }: { paid: number; late: number; size: number }) => (
  <StackView small d={draw({ W: 17 * size, r: 0.24, ratio: 1.75, k: 0.46, gap: 0.7, pad: 1, small: true, layers: Array.from({ length: 10 }, (_, i) => ({ state: i < paid ? 'paid' : i < paid + late ? 'late' : 'wait', h: 1.7 * size })) })} />
);

const touch = () => matchMedia('(pointer: coarse)').matches;
// Before the screen changes under an open keyboard: Safari would leave the new one scrolled past its end
export const closeKeyboard = () => { if (touch()) (document.activeElement as HTMLElement | null)?.blur(); };

const wideQuery = () => matchMedia('(min-width: 1000px)');
export function useWide() {
  const [wide, setWide] = useState(() => wideQuery().matches);
  useEffect(() => {
    const q = wideQuery();
    const on = () => setWide(q.matches);
    q.addEventListener('change', on);
    return () => q.removeEventListener('change', on);
  }, []);
  return wide;
}

// Window over the screen. The browser itself keeps the focus inside, closes it on Esc and gives the focus back.
export function Sheet({ label, onClose, locked, className = '', children }: {
  label: string; onClose: () => void; locked?: boolean; className?: string; children: React.ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  // Closed while still on the page: only then the browser gives the focus back to the button that opened it
  useLayoutEffect(() => {
    const win = ref.current!;
    win.showModal();
    // The browser itself would put the focus on the first button, the cross
    const first = win.querySelector<HTMLElement>('[data-first]');
    // A field on a phone waits for a touch: Safari opens the keyboard over a window that is still coming up and does not lift it
    if (first?.matches('input,textarea') && touch()) win.focus();
    else first?.focus();
    return () => win.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={`mc sheet ${className}`}
      tabIndex={-1}
      aria-label={label}
      onCancel={(e) => { e.preventDefault(); if (!locked) close.current(); }}
      onClick={(e) => { if (e.target === e.currentTarget && !locked) close.current(); }}
    >
      {children}
    </dialog>
  );
}

// A window that comes by itself: a finger already on its way to the page under it presses nothing here
export function useLate() {
  const born = useRef(0);
  useEffect(() => { born.current = performance.now(); }, []);
  return (act: () => void) => () => { if (performance.now() - born.current > 500) act(); };
}

export const SheetHead = ({ title, sub, art, onClose, locked }: { title: string; sub?: React.ReactNode; art?: React.ReactNode; onClose: () => void; locked?: boolean }) => (
  <header>
    <div><h2>{title}</h2>{sub && <p className="mut">{sub}</p>}</div>{art}
    <button type="button" className="icb" onClick={onClose} disabled={locked} aria-label="Закрыть"><Ic n="close" /></button>
  </header>
);

// A message with one button stands in the middle; a choice comes from the edge, the safe answer first and with the focus
export interface Question { title: string; text?: React.ReactNode; art?: React.ReactNode; yes: string; no?: string; danger?: boolean; done: (ok: boolean) => void }
export const Ask = ({ q }: { q: Question }) => {
  const text = typeof q.text === 'string' ? <p>{q.text}</p> : q.text;
  return q.no ? (
    <Sheet label={q.title} onClose={() => q.done(false)} className="ask">
      <SheetHead title={q.title} art={q.art} onClose={() => q.done(false)} />
      {text}
      <div className="pair">
        <button type="button" className="btn xl" id="btn_ask_no" data-first onClick={() => q.done(false)}>{q.no}</button>
        <button type="button" className={`btn xl ${q.danger ? 'danger' : 'quiet2'}`} id="btn_ask_yes" onClick={() => q.done(true)}>{q.yes}</button>
      </div>
    </Sheet>
  ) : (
    <Sheet label={q.title} onClose={() => q.done(false)} className="ask tell">
      <h2>{q.title}</h2>
      {text}
      <div className="pair"><button type="button" className="btn xl" id="btn_ask_yes" onClick={() => q.done(true)}>{q.yes}</button></div>
    </Sheet>
  );
};

export const Note = ({ icon = 'warn', children, id }: { icon?: IconName; children: React.ReactNode; id?: string }) => (
  <p className="note" id={id}><Ic n={icon} /><span>{children}</span></p>
);

// What is true for every screen: no connection, whose shop the admin looks at. Stands first in each main.
// Sign-in and registration on a phone start with blue at the very top, and so does the strip with the clock: .brow in look.css, theme-color for phones before iOS 26.
// Only while the cover is there: with the keyboard open it goes away, and white fields go under the clock
export function BlueTop() {
  const [blue, setBlue] = useState(true);
  useEffect(() => {
    const eye = window.visualViewport; // the keyboard moves this one and not always the page
    const look = () => setBlue((document.querySelector('.cover')?.getBoundingClientRect().bottom ?? 0) - (eye?.offsetTop ?? 0) > 40);
    window.scrollTo({ top: 0, behavior: 'instant' });
    window.addEventListener('scroll', look, { passive: true });
    eye?.addEventListener('scroll', look);
    eye?.addEventListener('resize', look);
    return () => {
      window.removeEventListener('scroll', look);
      eye?.removeEventListener('scroll', look);
      eye?.removeEventListener('resize', look);
    };
  }, []);
  useEffect(() => {
    const meta = document.querySelector<HTMLMetaElement>('meta[name=theme-color]');
    if (!meta) return;
    meta.content = blue ? '#0a46dc' : '#ffffff';
    return () => { meta.content = '#ffffff'; };
  }, [blue]);
  return blue ? <i className="brow" aria-hidden="true" /> : null;
}
export const NotesCtx = createContext<React.ReactNode>(null);
export const Notes = () => <>{useContext(NotesCtx)}</>;

interface Aria { id: string; 'aria-invalid'?: true; 'aria-describedby'?: string }
type FieldProps = Omit<React.ComponentProps<'input'>, 'children'> & {
  id: string; label: string; hint?: React.ReactNode; error?: string;
  secret?: boolean; // password: hidden, with an eye
  children?: (a: Aria) => React.ReactNode; // something else instead of an input
};
export function Field({ id, label, hint, error, secret, children, ...input }: FieldProps) {
  const [seen, setSeen] = useState(false);
  const aria: Aria = { id, ...(error && { 'aria-invalid': true as const }), ...((error || hint) && { 'aria-describedby': `${id}_note` }) };
  return (
    <div className="f">
      <label htmlFor={id}>{label}</label>
      {children ? children(aria) : secret ? (
        <div className="eye">
          <input {...input} {...aria} type={seen ? 'text' : 'password'} autoCapitalize="none" spellCheck={false} />
          <button type="button" aria-pressed={seen} aria-label="Показать пароль" onClick={() => setSeen(!seen)}><Ic n={seen ? 'eyeoff' : 'eye'} /></button>
        </div>
      ) : <input autoComplete="off" {...input} {...aria} />}
      {error ? <p className="er" id={`${id}_note`}><Ic n="warn" s={18} /><span>{error}</span></p> : hint && <p className="hint" id={`${id}_note`}>{hint}</p>}
    </div>
  );
}

// One of several: drawn as tiles, works as ordinary radio buttons
export function Options<T extends string>({ name, label, map, value, onChange }: { name: string; label: string; map: Record<T, React.ReactNode>; value: T; onChange: (v: T) => void }) {
  return (
    <div className="opts" role="radiogroup" aria-label={label}>
      {(Object.entries(map) as [T, React.ReactNode][]).map(([k, t]) => <label key={k}><input type="radio" name={name} id={`${name}_${k}`} value={k} checked={k === value} onChange={() => onChange(k)} /><span>{t}</span></label>)}
    </div>
  );
}

// Small phone made of empty layers: nothing here yet
export const Bare = ({ layers = 4, W = 26, gap = 5, h = 4 }: { layers?: number; W?: number; gap?: number; h?: number }) => (
  <StackView small d={draw({ W, r: 0.24, ratio: 1.75, k: 0.46, gap, pad: 1, small: true, layers: Array.from({ length: layers }, () => ({ state: 'wait', h })) })} />
);
