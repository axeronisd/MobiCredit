import React, { useMemo, useState } from 'react';
import type { ClientInstallment } from '../types';
import { contractStatus, parseDot } from '../report';
import { homeGroups, matches, owedNow, paidCount, stillOwed, type GroupKey, type Person } from '../plan';
import { EmptyPhone } from './Shell';
import { NoteLine } from './Remind';
import { Ic, Mark, Mini, Notes, Sheet, SheetHead } from './parts';
import { daysWord, fullName, longDate, pays, people, som, WEEKDAY } from './words';

const GROUPS: [GroupKey, string][] = [['late', 'Просрочка'], ['today', 'Платят сегодня'], ['week', 'Ближайшие дни']];

const nextDate = (c: ClientInstallment) => parseDot(c.payments.find((p) => p.status === 'pending')?.date ?? '01.01.2000');
function About({ c, today }: { c: ClientInstallment; today: Date }) {
  const s = contractStatus(c, today);
  if (s.overdueCount) return <><b className="red">{daysWord(s.daysOverdue)}</b>, {s.overdueCount > 1 ? `${pays(s.overdueCount)} подряд` : c.phoneModel}</>;
  if (nextDate(c).toDateString() === today.toDateString()) return <>{c.phoneModel}, {paidCount(c)} из {c.payments.length}</>;
  return <>{longDate(nextDate(c))}, {c.phoneModel}</>;
}

const Row = ({ p, today, shop, onOpen }: { p: Person; today: Date; shop?: string; onOpen: () => void }) => (
  <li>
    <button type="button" className="row" id={`client_card_${p.c.id}`} onClick={onOpen}>
      <Mini c={p.c} today={today} size={1.12} />
      <span className="who"><b>{fullName(p.c)}</b><small><About c={p.c} today={today} />{shop && <>, {shop}</>}</small><NoteLine c={p.c} /></span>
      <span className="amt">{som(p.owed)}</span>
    </button>
  </li>
);

const GroupHead = ({ k, title, list }: { k: GroupKey; title: string; list: Person[] }) => (
  <header><h2 className={k === 'late' ? 'red' : ''}>{title}</h2><span>{people(list.length)}</span><span className="tot">{som(stillOwed(list))}</span></header>
);

// The first screen of a shop without contracts
export const HomeEmpty = ({ title, today, onNew, onHelp }: { title: string; today: Date; onNew?: () => void; onHelp: () => void }) => (
  <>
    <header className="top"><Mark s={32} /><p><b>{title}</b><small>{WEEKDAY[today.getDay()]}, {longDate(today)}</small></p></header>
    <main id="clients_list"><Notes /><EmptyPhone onNew={onNew} onHelp={onHelp} /></main>
  </>
);

// Who pays, who to remind, or simply find a client
export function Picker({ kind, clients, today, shopOf, onPerson, onClose }: {
  kind: 'pay' | 'remind' | 'find'; clients: ClientInstallment[]; today: Date; shopOf?: (c: ClientInstallment) => string | undefined; onPerson: (c: ClientInstallment) => void; onClose: () => void;
}) {
  const [term, setTerm] = useState('');
  const groups = useMemo(() => homeGroups(clients, today), [clients]);
  const q = term.trim();
  const found = q ? clients.filter((c) => (kind === 'find' || c.totalRemaining > 0) && matches(c, q)) : [];
  const title = { pay: 'Кто платит', remind: 'Кому напомнить', find: 'Найти клиента' }[kind];
  const row = (x: Person) => <Row key={x.c.id} p={x} today={today} shop={shopOf?.(x.c)} onOpen={() => onPerson(x.c)} />;
  const shown = GROUPS.filter(([k]) => (kind === 'remind' ? k !== 'week' : true) && groups[k].length);
  return (
    <Sheet label={title} onClose={onClose} className="tall">
      <SheetHead title={title} onClose={onClose} />
      <label className="srch"><Ic n="search" s={20} /><span className="sr">Найти клиента</span><input id="pick_search" value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Имя, телефон или IMEI" enterKeyHint="search" autoFocus={kind === 'find'} /></label>
      <div className="scr">
        {q ? (found.length
          ? <section className="grp"><header><h2>Нашлось</h2><span>{people(found.length)}</span></header><ul>{found.slice(0, 40).map((c) => row({ c, owed: c.totalRemaining ? owedNow(c, today) : 0 }))}</ul></section>
          : <p className="tx" role="status">Никого не нашли. Попробуйте часть фамилии или последние цифры телефона.</p>)
          : shown.length ? shown.map(([k, t]) => <section className="grp" key={k}><GroupHead k={k} title={t} list={groups[k]} /><ul>{groups[k].slice(0, 40).map(row)}</ul></section>)
            : <p className="tx">Сейчас по графику никто не платит. Найдите клиента по имени или телефону.</p>}
      </div>
    </Sheet>
  );
}
