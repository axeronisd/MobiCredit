import type { ClientInstallment } from './types';
import { contractStatus, fmt } from './report.ts';

const esc = (v: unknown) =>
  String(v ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!);
const som = (n: number) => `${n.toLocaleString('ru-RU')} сом`;

// Printable schedule for the client to sign; the browser's print dialog also saves it as PDF.
export function scheduleHtml(c: ClientInstallment, shop: string, today: Date) {
  const s = contractStatus(c, today);
  const paidLog = (c.paymentLog ?? []).filter((e) => !e.cancelledAt);
  // Lines that a contract does not have are not printed
  const more = (k: string, v: unknown) => (v ? row(k, v) : '');
  const row = (k: string, v: unknown) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`;
  return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>График платежей: ${esc(c.lastName)} ${esc(c.firstName)}</title>
<style>
  body{font:14px/1.45 Arial,sans-serif;color:#000;margin:24px auto;max-width:720px;padding:0 16px}
  h1{font-size:20px;margin:0 0 4px}h2{font-size:15px;margin:18px 0 6px}
  .muted{color:#444;font-size:12px}
  table{width:100%;border-collapse:collapse}
  th,td{border:1px solid #999;padding:5px 7px;text-align:left;vertical-align:top}
  .kv th{width:38%;background:#f3f3f3;font-weight:normal}
  .sign{display:flex;gap:32px;margin-top:36px}.sign div{flex:1}
  .line{border-bottom:1px solid #000;height:28px;margin-bottom:4px}
  @media print{body{margin:0}.noprint{display:none}}
</style></head><body>
<p class="noprint"><button onclick="print()">Печать / сохранить в PDF</button></p>
<h1>График платежей по рассрочке</h1>
<p class="muted">Магазин: ${esc(shop)} · Дата договора: ${esc(c.createdAt ? fmt(new Date(c.createdAt)) : '')} · Номер: ${esc(c.id)} · Напечатано: ${esc(fmt(today))}</p>
<h2>Покупатель</h2>
<table class="kv">${row('Фамилия, имя', `${c.lastName} ${c.firstName}`)}${row('ИНН / паспорт', c.inn)}${row('Телефоны', c.phone)}${more('Адрес', c.address)}${more('Место работы', c.job)}${(c.kin ?? []).map((k) => row(k.who, k.phone)).join('')}</table>${c.guarantor ? `
<h2>Поручитель</h2>
<table class="kv">${row('ФИО', c.guarantor.name)}${more('Телефон', c.guarantor.phone)}</table>` : ''}
<h2>Товар и условия</h2>
<table class="kv">${row('Модель телефона', c.phoneModel)}${row('IMEI', c.imei)}${row('Цена телефона', som(c.phonePrice + (c.down ?? 0)))}${more('Начальный взнос', c.down && som(c.down))}${row('Наценка', `${c.markupPercent}%`)}${row('Сумма рассрочки', som(s.total))}${row('Срок', `${c.payments.length} мес.`)}${row('Оплачено', som(s.paid))}${row('Остаток', som(c.totalRemaining))}</table>
<h2>График платежей</h2>
<table><tr><th>№</th><th>Дата</th><th>Сумма</th><th>Отметка об оплате</th></tr>
${c.payments.map((p, i) => `<tr><td>${i + 1}</td><td>${esc(p.date)}</td><td>${esc(som(p.amount))}</td><td>${p.status === 'paid' || c.totalRemaining === 0 ? 'Оплачено' : ''}</td></tr>`).join('')}
</table>
${paidLog.length ? `<h2>Принятые платежи</h2><table><tr><th>Дата</th><th>Сумма</th><th>Принял</th></tr>${paidLog.map((e) => `<tr><td>${esc(fmt(new Date(e.at)))}</td><td>${esc(som(e.amount))}</td><td>${esc(e.by)}</td></tr>`).join('')}</table>` : ''}
<div class="sign">
  <div><div class="line"></div>Продавец (подпись, ФИО)</div>
  <div><div class="line"></div>Покупатель: ${esc(c.lastName)} ${esc(c.firstName.charAt(0))}.</div>
</div>
</body></html>`;
}

export function printSchedule(c: ClientInstallment, shop: string) {
  const w = window.open('', '_blank');
  if (!w) return false;
  w.document.write(scheduleHtml(c, shop, new Date()));
  w.document.close();
  w.focus();
  setTimeout(() => w.print(), 400);
  return true;
}
