import React from 'react';
import type { Period } from '../period';
import { Field, Options, Sheet, SheetHead } from './parts';
import { deals, NB } from './words';

const PERIOD: Record<Period['type'], string> = { all: 'За всё время', week: 'За неделю', month: 'За месяц', year: 'За год', custom: 'Свои даты' };
const dot = (iso: string) => iso.split('-').reverse().join('.');
export const periodText = (p: Period) => (p.type !== 'custom' ? PERIOD[p.type] : [p.from && `с${NB}${dot(p.from)}`, p.to && `по${NB}${dot(p.to)}`].filter(Boolean).join(' ') || PERIOD.custom);

export const PeriodFields = ({ period, label, onPeriod }: { period: Period; label: string; onPeriod: (p: Period) => void }) => (
  <>
    <Options name="period" label={label} map={PERIOD} value={period.type} onChange={(type) => onPeriod({ ...period, type })} />
    {period.type === 'custom' && (
      <div className="twin">
        <Field id="period_from" label="С" type="date" value={period.from} onChange={(e) => onPeriod({ ...period, from: e.target.value })} />
        <Field id="period_to" label="По" type="date" value={period.to} onChange={(e) => onPeriod({ ...period, to: e.target.value })} />
      </div>
    )}
  </>
);

// The period works at once: the button only says what will be seen and closes the window
export const PeriodSheet = ({ period, count, onPeriod, onClose }: { period: Period; count: number; onPeriod: (p: Period) => void; onClose: () => void }) => (
  <Sheet label="Период" className="form" onClose={onClose}>
    <SheetHead title="Период" sub="Действует на клиентов, суммы и отчёты" onClose={onClose} />
    <PeriodFields period={period} label="Период" onPeriod={onPeriod} />
    <button type="button" className="btn xl" id="btn_period_done" onClick={onClose}>Показать {deals(count)}</button>
  </Sheet>
);
