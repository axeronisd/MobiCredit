// Puts together everything for the new address and, only with --go, publishes it. Rules of the base are not touched here at all.
//   node tools/ship.mjs <settings file>            build and check
//   node tools/ship.mjs <settings file> --go       and publish the site together with the server
//   node tools/ship.mjs --spare [--go]             the page "still on the old address", published once before everything else
// The settings file (LEGAL_*, SUPPORT_WHATSAPP, FINIK_ACCOUNT_ID) lies outside this repository, which is open to everybody.
import { execFileSync, execSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { fileURLToPath } from 'node:url';

process.chdir(fileURLToPath(new URL('..', import.meta.url)));
const read = (file) => JSON.parse(readFileSync(file, 'utf8'));
const address = read('site.json'), { projectId } = read('firebase-applet-config.json');
const flags = process.argv.slice(2), go = flags.includes('--go'), spare = flags.includes('--spare'), file = flags.find((f) => !f.startsWith('--'));
process.env.FUNCTIONS_DISCOVERY_TIMEOUT ??= '60'; // a slow disk: the first start of the server's code took more than the usual 10 s
const run = (command, env) => execSync(command, { stdio: 'inherit', env: { ...process.env, VITE_EMULATORS: '', ...env } }); // a leftover of a local check must not send the live site to this computer
const stop = (why) => { console.error(`\nОстановлено: ${why}`); process.exit(1); };

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
if (go) {
  if (git('status', '--porcelain')) stop('есть незаписанные изменения.');
  git('fetch', '-q', 'origin');
  if (git('rev-parse', 'HEAD') !== git('rev-parse', '@{upstream}')) stop('код отличается от ветки на GitHub.');
}

const hosting = ({ folder, server, open }) => {
  const kept = { key: 'Cache-Control', value: 'public, max-age=31536000, immutable' };
  const page = [
    // Without this Hosting lets browsers keep a page for an hour, and "Обновить" would bring the old one
    { key: 'Cache-Control', value: 'no-cache' },
    // Somebody else's window that opened ours loses hold of it. Only for our pages: on /__/auth/handler it would cut off Google's window
    { key: 'Cross-Origin-Opener-Policy', value: 'same-origin-allow-popups' },
  ];
  return {
    site: new URL(address.site).host.split('.')[0], public: folder, ignore: [],
    ...(server && { rewrites: [{ source: '/api/**', function: { functionId: 'api', region: address.region, pinTag: true } }] }),
    headers: [
      { source: '**', headers: [
        { key: 'X-Content-Type-Options', value: 'nosniff' }, { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
        ...(open ? [] : [{ key: 'X-Robots-Tag', value: 'noindex' }]),
      ] },
      ...['/', '/*.html', '/demo/', '/demo/*.html'].map((source) => ({ source, headers: page })),
      ...['/assets/**', '/demo/assets/**'].map((source) => ({ source, headers: [kept] })),
    ],
  };
};

if (spare) {
  mkdirSync('dist-spare', { recursive: true });
  writeFileSync('dist-spare/index.html', readFileSync('old/spare.html', 'utf8').replaceAll('{{old}}', address.old));
  writeFileSync('firebase.site.json', JSON.stringify({ hosting: { ...hosting({ folder: 'dist-spare' }), rewrites: [{ source: '**', destination: '/index.html' }] } }, null, 2));
} else {
  if (!file) stop('назовите файл с данными ИП и номером счёта.');
  const own = parseEnv(readFileSync(file, 'utf8'));
  // The terms are published only when their folder has got its day; until then nobody is asked and search engines are kept away
  const open = readdirSync('legal').some((d) => /^\d{4}-\d\d-\d\d$/.test(d));
  for (const key of ['SUPPORT_WHATSAPP', 'FINIK_ACCOUNT_ID']) if (!own[key]) go ? stop(`в файле нет ${key}.`) : console.warn(`Внимание: в файле нет ${key}, выложить не получится.`);
  run('npx tsc --noEmit');
  run('npm test --silent');
  run('npm run build', open ? own : { SUPPORT_WHATSAPP: own.SUPPORT_WHATSAPP });
  if (open && !readdirSync('dist').includes('terms.html')) stop('условия не собраны.');

  const { build } = await import('esbuild');
  await build({ entryPoints: ['server/google.ts'], outfile: 'dist-server/index.js', bundle: true, platform: 'node', format: 'esm', target: 'node22', packages: 'external' });
  const version = (name) => read(`node_modules/${name}/package.json`).version;
  writeFileSync('dist-server/package.json', JSON.stringify({ name: 'mobilecredit-server', private: true, type: 'module', main: 'index.js', engines: { node: '22' }, dependencies: Object.fromEntries(['firebase-admin', 'firebase-functions'].map((name) => [name, version(name)])) }, null, 2));
  writeFileSync('dist-server/.env', ['SUPPORT_WHATSAPP', 'FINIK_ACCOUNT_ID'].map((key) => `${key}=${own[key] ?? ''}\n`).join(''));
  writeFileSync('firebase.site.json', JSON.stringify({ hosting: hosting({ folder: 'dist', server: true, open }), functions: { source: 'dist-server', runtime: 'nodejs22', ignore: ['node_modules'] } }, null, 2));
  console.log(`\nСобрано. Условия: ${open ? 'есть' : 'нет, поисковикам закрыто'}. Сервер: ${address.region}.`);
}
const only = spare ? 'hosting' : 'functions,hosting';
if (go) run(`npx -y firebase-tools@13 deploy --config firebase.site.json --project ${projectId} --only ${only}`);
else console.log('Ничего не выложено. Выложить: та же команда с --go.');
