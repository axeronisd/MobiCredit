// The lines of the paper contract that may stay empty. One set of fields for a new contract and for a ready one.
import React from 'react';
import { typedPhone } from '../contract';
import type { LineErrors, Lines } from '../draft';
import { Field } from './parts';

// The code stands still; a number of another country starts with + and hides it
export const PhoneBox = ({ value, onText, ...input }: Omit<React.ComponentProps<'input'>, 'value'> & { value: string; onText: (v: string) => void }) => (
  <span className={value.startsWith('+') ? 'tp far' : 'tp'}>
    <i aria-hidden="true">+996</i>
    <input type="tel" autoComplete="off" {...input} value={value} onChange={(e) => onText(typedPhone(e.target.value))} />
  </span>
);

export function LineFields({ at, l, errors, onChange }: { at: 'new' | 'edit'; l: Lines; errors: LineErrors; onChange: (part: Partial<Lines>, ...fixed: (keyof LineErrors)[]) => void }) {
  const kin = (i: number, part: Partial<Lines['kin'][number]>) => onChange({ kin: l.kin.map((k, n) => (n === i ? { ...k, ...part } : k)) }, `kin_phone_${i}` as keyof LineErrors);
  const phone = (key: keyof LineErrors, value: string, put: (v: string) => void, label = 'Телефон') => (
    <Field id={`${at}_${key}`} label={label} error={errors[key]}>{(aria) => <PhoneBox {...aria} value={value} onText={put} placeholder="555 123 456" />}</Field>
  );
  return (
    <>
      <Field id={`${at}_address`} label="Проживает по адресу" maxLength={200} value={l.address} onChange={(e) => onChange({ address: e.target.value })} />
      <Field id={`${at}_job`} label="Место работы" maxLength={200} value={l.job} onChange={(e) => onChange({ job: e.target.value })} />
      <Field id={`${at}_surety`} label="Поручитель" autoCapitalize="words" placeholder="ФИО" maxLength={200} value={l.surety} error={errors.surety} onChange={(e) => onChange({ surety: e.target.value }, 'surety')} />
      {phone('surety_phone', l.suretyPhone, (suretyPhone) => onChange({ suretyPhone }, 'surety_phone', 'surety'), 'Телефон поручителя')}
      <div className="twin tels">
        {l.kin.map((k, i) => (
          <React.Fragment key={i}>
            <Field id={`${at}_kin_${i}`} label={`Доп. номер ${i + 1}, чей`} placeholder={i ? 'брат' : 'мама'} maxLength={200} value={k.who} onChange={(e) => kin(i, { who: e.target.value })} />
            {phone(`kin_phone_${i}` as keyof LineErrors, k.phone, (v) => kin(i, { phone: v }))}
          </React.Fragment>
        ))}
      </div>
    </>
  );
}
