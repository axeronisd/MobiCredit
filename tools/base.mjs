// Work with the base from outside the service: moving it, saving what was written after a restored minute, closing it, taking all sign-ins back.
// Needs only Node and somebody signed in to gcloud (https://shell.cloud.google.com has both). Prints numbers, never a client's name.
//   node tools/base.mjs copy FROM TO [--since=2027-01-20T18:00+06:00] [--list=file] [--lose=N] [--go]
//   node tools/base.mjs closed [BASE] [--all]      rules under which nobody writes (--all: nor reads), and the command that publishes them;
//                                                  after a move name the old base, the settings already name the new one
//   node tools/base.mjs moved                      how many sign-ins have come over from the old address, and logins that have not
//   node tools/base.mjs revoke --go                everybody signs in with the password again
import { execSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual as same, parseArgs } from 'node:util';

const root = new URL('..', import.meta.url), live = JSON.parse(readFileSync(new URL('firebase-applet-config.json', root), 'utf8'));
const local = process.env.FIRESTORE_EMULATOR_HOST, project = local ? 'demo-mobicredit' : live.projectId;
const host = local ? `http://${local}` : 'https://firestore.googleapis.com';
const people = `${local ? `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/` : 'https://'}identitytoolkit.googleapis.com/v1/projects/${project}`;
let key;
async function ask(url, body) {
  key ??= local ? 'owner' : execSync('gcloud auth print-access-token', { encoding: 'utf8' }).trim();
  const r = await fetch(url, { headers: { authorization: `Bearer ${key}`, 'x-goog-user-project': project, 'content-type': 'application/json' }, ...(body && { method: 'POST', body: JSON.stringify(body) }) });
  if (!r.ok) throw new Error(`${r.status} ${(await r.text()).slice(0, 300)}`);
  return r.json();
}
const inside = (base) => `projects/${project}/databases/${base}/documents`, at = (base) => `${host}/v1/${inside(base)}`;

const MARK = 'copies/last'; // in the base that was filled: from which one, and its own time says when
// shortcut: only top collections are read, the service has no others; look for deeper ones when it gets them
export async function all(base) {
  const docs = new Map(), names = [];
  for (let page = ''; ;) {
    const r = await ask(`${at(base)}:listCollectionIds`, { pageSize: 100, pageToken: page });
    names.push(...r.collectionIds ?? []);
    if (!(page = r.nextPageToken ?? '')) break;
  }
  for (const name of names) for (let page = ''; ;) {
    const r = await ask(`${at(base)}/${name}?pageSize=300&pageToken=${encodeURIComponent(page)}`);
    for (const d of r.documents ?? []) docs.set(d.name.slice(inside(base).length + 1), { fields: d.fields ?? {}, time: Date.parse(d.updateTime), version: d.updateTime });
    if (!(page = r.nextPageToken ?? '')) break;
  }
  return docs;
}
async function write(base, writes) {
  for (let i = 0; i < writes.length;) { // Firestore takes 500 at once and 10 MB
    let size = 0, n = 0;
    while (i + n < writes.length && n < 400 && (size += JSON.stringify(writes[i + n]).length) < 4e6 || !n) n++;
    try { await ask(`${at(base)}:commit`, { writes: writes.slice(i, i + n) }); } catch (e) {
      if (/FAILED_PRECONDITION|ALREADY_EXISTS|NOT_FOUND/.test(e.message)) throw new Refused(`Пока копировали, в базе ${base} кто-то записал. Его запись цела, копирование не закончено. Проверьте, что туда никто не пишет, и повторите.`);
      throw e;
    }
    i += n;
  }
}
const contracts = (docs) => [...docs].filter(([id]) => id.startsWith('clients/'));
const left = (docs) => contracts(docs).reduce((s, [, { fields: f }]) => s + Number(f.totalRemaining?.integerValue ?? f.totalRemaining?.doubleValue ?? 0), 0);
const facts = (docs) => ({ записей: docs.size, договоров: contracts(docs).length, остаток: left(docs) });
class Refused extends Error {}

export async function copy(from, to, { since, list, lose, go } = {}) {
  const began = `${new Date(Date.now() + 216e5).toISOString().slice(0, 19)}+06:00`; // for --since afterwards: nobody has to look at the clock
  if (!from || !to || from === to) throw new Refused('Назовите две разные базы: откуда и куда.');
  const [a, b] = [await all(from), await all(to)], markA = a.get(MARK), markB = b.get(MARK);
  a.delete(MARK); b.delete(MARK);
  if (!a.size) throw new Refused(`База ${from} пустая, копировать нечего.`);
  const after = since && Date.parse(since), chosen = list && new Set(readFileSync(list, 'utf8').split('\n').map((l) => l.trim().split(/\s/)[0]).filter(Boolean));
  // Without an offset the time would be read by the clock of Cloud Shell, six hours away from Bishkek
  if (since && (Number.isNaN(after) || !/(Z|[+-]\d\d:\d\d)$/.test(since))) throw new Refused('Время не понято. Нужен и часовой пояс, пример: 2027-01-20T18:00+06:00');
  if (chosen && !after) throw new Refused('Вместе с --list назовите ту же минуту: --since=…');
  // What is only in the filled base may be new there, not deleted here: a person has to look at every line first
  if (after && go && !chosen) throw new Refused('С --since сначала посмотрите список: та же команда без --go, потом --list=changes.txt --go.');
  const part = !!after, wanted = (id) => !chosen || chosen.has(id);
  const put = [...a].filter(([id, d]) => wanted(id) && !(d.time <= after) && !same(d.fields, b.get(id)?.fields)).map(([id]) => id);
  const gone = [...b.keys()].filter((id) => wanted(id) && !a.has(id));

  // Whatever was written into the filled base after that minute, or after the last copy between these two, would be lost: shops may already work there
  const was = after || Math.max(markB?.fields.from.stringValue === from ? markB.time : 0, markA?.fields.from.stringValue === to ? markA.time : 0);
  const fresh = [...put, ...gone].filter((id) => b.get(id)?.time > was);
  const plan = { начато: began, откуда: facts(a), куда: facts(b), 'записать или заменить': put.length, [part ? 'есть только в той, куда копируем' : 'удалить']: gone.length, ...((go || !part) && { 'пропадёт записанное там позже': fresh.length }) };
  if (part && !go) {
    const name = 'changes.txt', when = (id) => new Date((a.get(id) ?? b.get(id)).time + 216e5).toISOString().slice(0, 16).replace('T', ' ');
    writeFileSync(name, [...put.map((id) => `${id}  ${when(id)}  ${b.has(id) ? 'изменено' : 'новое'}`), ...gone.map((id) => `${id}  ${when(id)}  только в ${to}, перенос её УДАЛИТ`)].join('\n') + '\n');
    return { ...plan, список: name };
  }
  if (!go) return plan;
  if (fresh.length && Number(lose) !== fresh.length) throw new Refused(`В базе ${to} после ${part ? 'этой минуты' : 'прошлого копирования'} изменили записей: ${fresh.length}. Они пропадут. Если там уже работают магазины, останавливайтесь. Если это была проверка, повторите с --lose=${fresh.length}`);
  await write(to, [...put.map((id) => ({ update: { name: `${inside(to)}/${id}`, fields: a.get(id).fields }, currentDocument: b.has(id) ? { updateTime: b.get(id).version } : { exists: false } })),
    ...gone.map((id) => ({ delete: `${inside(to)}/${id}`, currentDocument: { updateTime: b.get(id).version } }))]);
  // `at` makes every mark differ: Firestore keeps the former time of a document that is written with the same content
  if (!part) await write(to, [{ update: { name: `${inside(to)}/${MARK}`, fields: { from: { stringValue: from }, at: { stringValue: new Date().toISOString() } } } }]);
  // Both are read anew: a payment that slipped into the first base during the copy must not pass unnoticed
  const [a2, c] = [await all(from), await all(to)]; a2.delete(MARK); c.delete(MARK);
  const wrong = (part ? [...put, ...gone] : [...new Set([...a2.keys(), ...c.keys()])]).filter((id) => !same(a2.get(id)?.fields, c.get(id)?.fields));
  if (wrong.length) throw new Refused(`Не сошлось записей: ${wrong.length}. Магазины не пускать. Проверьте, что запись в базу ${from} закрыта, и повторите.`);
  return { ...plan, стало: facts(c), сошлось: true };
}

// Reading stays: a shop sees its contracts and debts while the base is being copied
export const closed = (rules, forAll) => rules.replace(/allow ([a-z, ]+): if ([^;]+);/g, (_, what, when) => (!forAll && /\bread\b/.test(what) ? `allow read: if ${when};` : 'allow read, write: if false;'));
function close(database, forAll) {
  const out = new URL('dist-closed/', root), firestore = [{ database, rules: 'firestore.rules' }];
  mkdirSync(out, { recursive: true });
  writeFileSync(new URL('firestore.rules', out), closed(readFileSync(new URL('firestore.rules', root), 'utf8'), forAll));
  writeFileSync(new URL('firebase.json', out), JSON.stringify({ firestore }));
  return `База ${database}. Правила готовы: ${forAll ? 'никто не читает и не пишет' : 'все читают, никто не пишет'}. Ничего не изменено. Опубликовать:
cd "${fileURLToPath(root)}"; npx -y firebase-tools@13 deploy --config dist-closed/firebase.json --project ${live.projectId} --only firestore
Открыть обратно: консоль Firebase, Rules, история, прошлая версия, Restore.`;
}

const everybody = async () => {
  const users = [];
  for (let page = ''; ;) {
    const r = await ask(`${people}/accounts:batchGet?maxResults=1000&nextPageToken=${encodeURIComponent(page)}`);
    users.push(...r.users ?? []);
    if (!(page = r.nextPageToken ?? '')) return users;
  }
};
export async function revoke(go) {
  const users = await everybody(), now = String(Math.floor(Date.now() / 1000));
  if (go) for (const { localId } of users) await ask(`${people}/accounts:update`, { localId, validSince: now });
  return { логинов: users.length, отозвано: go ? users.length : 0 };
}
export async function moved(base) {
  const docs = await all(base), of = (name) => [...docs].filter(([id]) => id.startsWith(`${name}/`)).map(([id, d]) => ({ ...d.fields, id: id.slice(name.length + 1) }));
  const came = of('moves').filter((m) => m.movedAt?.timestampValue), uids = new Set(came.map((m) => m.uid.stringValue));
  return { 'входов перенесено': came.length, 'логины без переноса': of('users').filter((u) => !uids.has(u.id)).map((u) => u.login?.stringValue) };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { values: o, positionals: [what, ...bases] } = parseArgs({ allowPositionals: true, options: { since: { type: 'string' }, list: { type: 'string' }, lose: { type: 'string' }, go: { type: 'boolean' }, all: { type: 'boolean' } } });
  try {
    const answer = what === 'copy' ? await copy(...bases, o) : what === 'revoke' ? await revoke(o.go) : what === 'moved' ? await moved(bases[0] ?? live.firestoreDatabaseId)
      : what === 'closed' ? close(bases[0] ?? live.firestoreDatabaseId, o.all) : 'Команды: copy, closed, moved, revoke. Подробности вверху этого файла.';
    console.log(answer);
    if (!o.go && (what === 'copy' || what === 'revoke')) console.log(o.since ? 'Ничего не изменено. Перенести: оставить в changes.txt нужные строки и повторить с --list=changes.txt --go.' : 'Ничего не изменено. Сделать: та же команда с --go.');
  } catch (e) {
    console.error(e instanceof Refused ? `Остановлено: ${e.message}` : e);
    process.exitCode = 1;
  }
}
