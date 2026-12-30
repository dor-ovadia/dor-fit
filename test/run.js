'use strict';
// npm test : checks that saving never erases data. Runs on an empty temporary database, never on the real one.
const fs = require('fs'), os = require('os'), path = require('path'), { spawn } = require('child_process'), root = path.join(__dirname, '..');
let bad = 0, n = 0; const ck = (name, ok) => { n++; if (!ok) bad++; console.log((ok ? 'PASS ' : 'FAIL ') + name); };
const block = f => (fs.readFileSync(path.join(root, f), 'utf8').match(/\/\*SYNC-CORE start[\s\S]*?SYNC-CORE end\*\//) || [''])[0];
const A = block('server.js'), SD = eval(A + ';SD'), J = x => JSON.parse(JSON.stringify(x));
ck('server and app use the same merge code', A.length > 1000 && A === block('index.html'));
const merge = (b, x, y) => SD.apply(SD.apply(b, J(SD.diff(b, x))), J(SD.diff(b, y)));
const P = { progs: [{ id: 'g1', days: [{ id: 'd1', name: 'a', ex: [{ id: 'e1', sets: 3 }] }, { id: 'd2', name: 'b', ex: [] }] }] };
let x = J(P), y = J(P); x.progs[0].days.reverse(); y.progs[0].days[0].ex.push({ id: 'e2' }); let m = merge(P, x, y);
ck('reordering days on one device and adding an exercise on another', m.progs[0].days[0].id === 'd2' && m.progs[0].days[1].ex.length === 2);
const U = { log: [{ date: 1 }], weights: [['01.01', 80]] }; x = J(U); y = J(U); x.log.push({ date: 9 }); y.log.push({ date: 5 }); y.weights.push(['02.01', 81]); m = merge(U, x, y);
ck('two workouts from two devices are both kept, in order', m.log.map(l => l.date).join() === '1,5,9' && m.weights.length === 2);
ck('the merge cannot reach the object prototype', (SD.apply({}, JSON.parse('{"o":{"__proto__":{"s":{"z":1}}}}')), ({}).z === undefined));

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dorfit-test-')), port = 4900 + Math.floor(Math.random() * 90), base = 'http://127.0.0.1:' + port;
const srv = spawn(process.execPath, ['server.js'], { cwd: root, stdio: 'ignore', env: { ...process.env, NODE_ENV: 'test', PORT: port, DB_PATH: path.join(dir, 'app.db'), COACH_USER: 'coach', COACH_PASS: 'coachpass1', NO_REMINDERS: '1' } });
const client = () => { let ck2 = ''; return async (method, url, body) => { const r = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', 'X-App': '1', Cookie: ck2 }, body: body && JSON.stringify(body) }); const c = r.headers.get('set-cookie'); if (c) ck2 = c.split(';')[0]; return { s: r.status, j: await r.json().catch(() => ({})), c: ck2 }; }; };
(async () => {
  for (let i = 0; i < 80; i++) { try { if ((await fetch(base + '/healthz')).ok) break; } catch (e) {} await new Promise(r => setTimeout(r, 100)); }
  const co = client(), t = client(), t2 = client(); await co('POST', '/api/login', { user: 'coach', pass: 'coachpass1' });
  const id = (await co('POST', '/api/users', { name: 'Test', user: 'tester', pass: 'testpass1' })).j.user.id;
  await t('POST', '/api/login', { user: 'tester', pass: 'testpass1' }); await t2('POST', '/api/login', { user: 'tester', pass: 'testpass1' });
  const add = (date, pid) => ({ pid, p: { o: { log: { k: 't', m: {}, r: [], a: 1, n: [[date + '#1', { date, items: [] }, 1]] } } } });
  const st = async f => (await f('GET', '/api/state')).j, len = async () => (await st(co)).users.find(u => u.id === id).log.length;
  await t('PUT', '/api/me', add(100, 'aaaaaaaa-1')); await t2('PUT', '/api/me', add(200, 'bbbbbbbb-1')); await t('PUT', '/api/me', add(100, 'aaaaaaaa-1'));
  ck('two devices save a workout, and a repeated send is ignored', await len() === 2);
  ck('a trainee cannot change coach fields', (await t('PUT', '/api/me', { pid: 'cccccccc-1', p: { o: { status: { s: 'ארכיון' } } } })).s === 200 && (await st(co)).users.find(u => u.id === id).status === 'פעיל');
  ck('a malformed workout is refused', (await t('PUT', '/api/me', { log: [null] })).s === 400 && await len() === 2);
  ck('a change that belongs to another account is refused', (await t('PUT', '/api/me', { who: 'someone', water: 5 })).s === 409);
  ck('a trainee cannot write to the library', (await t('PUT', '/api/library', { p: { o: {} } })).s === 403);
  const s0 = await st(co), d = (await co('GET', '/api/state?since=' + s0.rev + '&ep=' + s0.ep)).j; ck('nothing changed: an almost empty answer', d.part === 1 && !d.users && !d.progs);
  const D = require('better-sqlite3')(path.join(dir, 'app.db'), { readonly: true }), tok = D.prepare('select token from sessions').get().token; D.close();
  ck('a token taken from the database does not log in', (await fetch(base + '/api/state', { headers: { Cookie: 'sid=' + tok } })).status === 401);
  srv.kill(); fs.rmSync(dir, { recursive: true, force: true }); console.log((n - bad) + '/' + n); process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); srv.kill(); process.exit(1); });
