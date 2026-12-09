import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import vm from 'node:vm';

const root = new URL('..', import.meta.url).pathname;
const html = readFileSync(join(root, 'app.html'), 'utf8');
const PASS = 'test-only-passphrase-äöü';
const TOKEN = 'github_pat_TEST_ONLY_NOT_A_SECRET';
const REPO = 'octo/coach-data';

function loadLib() {
  const start = html.indexOf('/* GHSYNC-LIB-START */');
  const end = html.indexOf('/* GHSYNC-LIB-END */');
  assert.ok(start > 0 && end > start);
  const body = html.slice(start, end);
  const factory = new Function(`${body}\nreturn { GH_ITER, GH_APP_REPO, GH_FILE, GH_REC_FILE, parseGhRepo, ghRepoGuard, ghSnapshot, ensureAliases, ghNameForAlias, ghEncrypt, ghDecrypt, ghExchange, ghGuardRepo, ghSetupBlob, ghFinishSetup, ghParseRecommendations, ghAdoptPlan, ghAlreadyAdopted, ghExerciseFromInline, ghFilterDismissed, ghScrub, stripSyncSecrets, bytesFromB64 };`);
  return factory();
}

const lib = loadLib();

function jsonRes(status, body) {
  return { status, ok: status >= 200 && status < 300, json: async () => body };
}
function repoUrl(owner = 'octo', name = 'coach-data') {
  return `https://api.github.com/repos/${owner}/${name}`;
}
function cleanEnv(extra) {
  const env = { ...process.env, ...extra };
  if (!extra || !('COACH_SYNC_PASSPHRASE' in extra)) delete env.COACH_SYNC_PASSPHRASE;
  if (!extra || !('COACH_SYNC_REPO' in extra)) delete env.COACH_SYNC_REPO;
  if (!extra || !('COACH_SYNC_TOKEN' in extra)) delete env.COACH_SYNC_TOKEN;
  return env;
}
function runTool(script, args, env) {
  const argv = [join(root, 'tools', script), ...args];
  const result = spawnSync(process.execPath, argv, { env, encoding: 'utf8' });
  result.argv = argv;
  return result;
}

describe('sync', { concurrency: false }, () => {
  test('strip setup fragment before the service worker', () => {
    const headEnd = html.indexOf('</head>');
    const stripAt = html.indexOf('/* VCSETUP-STRIP-START');
    const stripEnd = html.indexOf('/* VCSETUP-STRIP-END */');
    assert.ok(stripAt > 0 && stripAt < headEnd);
    assert.ok(html.indexOf('history.replaceState') < headEnd);
    assert.ok(stripAt < html.indexOf('serviceWorker.register'));
    const secret = 'fragment-geheim-nicht-in-der-url';
    const code = html.slice(stripAt, stripEnd);
    const sandbox = {
      location: { hash: '#vcsetup=' + secret, pathname: '/coach/app.html', search: '?x=1' },
      history: { replaceState(_a, _b, url) { sandbox.replaced = url; } },
      window: {},
    };
    vm.runInNewContext(code, sandbox);
    assert.equal(sandbox.window.__vcSetup, secret);
    assert.equal(sandbox.replaced, '/coach/app.html?x=1');
    assert.equal(sandbox.replaced.includes(secret), false);
    assert.equal(sandbox.replaced.includes('vcsetup'), false);
    const idle = {
      location: { hash: '#andere', pathname: '/coach/app.html', search: '' },
      history: { replaceState() { throw new Error('soll nicht'); } },
      window: {},
    };
    vm.runInNewContext(code, idle);
    assert.equal(idle.window.__vcSetup, undefined);
  });

  test('service worker does not cache the API or setup urls', () => {
    const sw = readFileSync(join(root, 'sw.js'), 'utf8');
    assert.match(sw, /coach-v14/);
    for (const icon of ['icon-16.png', 'icon-32.png', 'icon-128.png', 'icon-ball.png', 'icon-180.png', 'icon-192.png', 'icon-512.png', 'icon-512-maskable.png']) {
      assert.match(sw, new RegExp(icon.replace('.', '\\.')));
    }
    const guard = sw.indexOf('api.github.com');
    assert.ok(guard > 0 && guard < sw.indexOf('respondWith'));
    assert.ok(sw.indexOf('vcsetup') < sw.indexOf('respondWith'));
  });

  test('pasted setup link yields only the blob', () => {
    const blob = 'eyJ2IjoxLCJhbGciOiJBRVMifQ';
    const url = 'https://fischeld.github.io/coach/app.html#vcsetup=' + blob;
    assert.equal(lib.ghSetupBlob(url), blob);
    assert.equal(lib.ghSetupBlob('  ' + url + '\n'), blob);
    assert.equal(lib.ghSetupBlob('#vcsetup=' + blob), blob);
    assert.equal(lib.ghSetupBlob('  ' + blob + '  '), blob);
    assert.equal(lib.ghSetupBlob('https://fischeld.github.io/coach/app.html?x=1#vcsetup=' + encodeURIComponent(blob + '/+')), blob + '/+');
    assert.equal(lib.ghSetupBlob(''), '');
    assert.equal(lib.ghSetupBlob('   '), '');
    assert.equal(lib.ghSetupBlob('#vcsetup='), '');
    assert.equal(lib.ghSetupBlob('https://fischeld.github.io/coach/app.html#vcsetup=%20'), '');
    assert.equal(lib.ghSetupBlob('https://fischeld.github.io/coach/app.html'), '');
    assert.equal(lib.ghSetupBlob('%E0%A4%A'), '');
    assert.equal(lib.ghSetupBlob(url).includes('vcsetup'), false);
    assert.equal(lib.ghSetupBlob.toString().includes('console'), false);
    assert.match(html, /id="gh-setuplink"/);
    assert.match(html, /data-a="ghPasteSetup"/);
    assert.match(html, /Mit Link einrichten/);
    assert.match(html, /Einrichtungslink einfügen/);
    assert.match(html, /Auf dem iPhone: Link kopieren und hier einfügen, damit die Einrichtung in der Home-Screen-App landet\./);
    const act = html.slice(html.indexOf('ACTIONS.ghPasteSetup'));
    const body = act.slice(0, act.indexOf('ACTIONS.ghSave'));
    assert.match(body, /ghSetupBlob\(/);
    assert.match(body, /window\.__vcSetup = blob/);
    assert.match(body, /vcSetupSheet\(''\)/);
    assert.match(body, /Der Einrichtungslink ist ungültig\./);
    assert.equal(body.includes('console'), false);
  });

  test('tools are standalone and the app keeps secrets out of the snapshot', () => {
    for (const f of ['decrypt.mjs', 'encrypt.mjs', 'make-setup-link.mjs']) {
      const src = readFileSync(join(root, 'tools', f), 'utf8');
      assert.doesNotMatch(src, /from ['"]\./);
      assert.doesNotMatch(src, /require\(/);
      assert.match(src, /COACH_SYNC_PASSPHRASE/);
    }
    assert.match(html, /Jetzt synchronisieren/);
    assert.match(html, /Zugangsdaten löschen/);
    assert.match(html, /Empfohlen von Remi/);
    assert.match(html, /Als eigenes Training übernehmen/);
    assert.match(html, /vbcoach\.ghcred/);
    assert.match(html, /fileJson\(true\)/);
    assert.match(html, /fileJson\(false\)/);
    assert.equal(lib.GH_ITER, 600000);
    assert.equal(lib.GH_APP_REPO, 'fischeld/coach');
    assert.equal(lib.GH_FILE, 'data.enc.json');
    assert.equal(lib.GH_REC_FILE, 'recommended.enc.json');
    const snap = lib.ghSnapshot({
      players: [{ id: 'p', name: 'Beispielspielerin', num: 'TRIKOT88', stats: { ann: 80 } }],
      att: { e1: { p: 1 } },
      events: { e1: { guests: [{ id: 'g', name: 'Gast Beispiel' }] } },
      exercises: [{ id: 'x', name: 'Annahme', cat: 'Annahme', desc: 'Plattform' }],
      trainings: [{ id: 't', title: 'Dienstag', note: 'Beispielspielerin', items: [] }],
      icsCache: [{ id: 'i', title: 'Kalender', loc: 'Halle', start: 1, end: 2 }],
      manualEvents: [{ id: 'm', title: 'Serie', start: 1, end: 2, type: 'training' }],
      settings: { icsUrl: 'https://secret.example/cal', token: 'should-not-leak', lineup: {} },
      boards: [{ id: 'b' }],
      videos: [{ file: 'clip.mp4' }],
      token: TOKEN,
    });
    assert.deepEqual(Object.keys(snap), ['players', 'att', 'events', 'exercises', 'trainings', 'icsCache', 'manualEvents', 'syncedAt']);
    assert.deepEqual(Object.keys(snap.players[0]), ['alias', 'pos', 'stats']);
    assert.equal(snap.events.e1.guests[0].name, undefined);
    assert.match(snap.events.e1.guests[0].alias, /^G\d+$/);
    const blob = JSON.stringify(snap);
    assert.equal(blob.includes('Beispielspielerin'), false);
    assert.equal(blob.includes('Gast Beispiel'), false);
    assert.equal(blob.includes('TRIKOT88'), false);
    assert.equal(blob.includes('should-not-leak'), false);
    assert.equal(blob.includes('secret.example'), false);
    assert.equal(blob.includes('clip.mp4'), false);
    assert.equal(blob.includes(TOKEN), false);
    assert.equal(blob.includes('Halle'), false);
    assert.match(snap.syncedAt, /^\d{4}-\d{2}-\d{2}T/);
    const d = { v: 1, settings: { icsUrl: 'u', lineup: { a: 1 }, teamMode: '3', token: 't', pass: 'p' }, players: [{ name: 'A' }], token: 'x', pass: 'y' };
    lib.stripSyncSecrets(d);
    assert.equal(d.settings.icsUrl, 'u');
    assert.equal(d.settings.teamMode, '3');
    assert.deepEqual(d.settings.lineup, { a: 1 });
    assert.equal('token' in d.settings, false);
    assert.equal('token' in d, false);
    assert.equal(d.players[0].name, 'A');
    assert.equal(lib.ghScrub('Fehler ' + TOKEN + ' hier', { token: TOKEN, pass: PASS }).includes(TOKEN), false);
  });

  test('repo guard blocks the app repo and any public repo', async () => {
    assert.equal(lib.parseGhRepo('https://github.com/Fischeld/coach.git').full, 'fischeld/coach');
    assert.equal(lib.parseGhRepo('not a repo'), null);
    assert.ok(lib.ghRepoGuard('fischeld/coach', { private: true, full_name: 'Fischeld/coach' }));
    assert.ok(lib.ghRepoGuard('octo/coach-data', { private: false, full_name: 'octo/coach-data', visibility: 'public' }));
    assert.ok(lib.ghRepoGuard('octo/coach-data', { private: true, visibility: 'public', full_name: 'octo/coach-data' }));
    assert.ok(lib.ghRepoGuard('octo/coach-data', { private: true, full_name: 'other/repo' }));
    assert.ok(lib.ghRepoGuard('octo/coach-data', null));
    assert.equal(lib.ghRepoGuard('octo/coach-data', { private: true, full_name: 'octo/coach-data', visibility: 'private' }), '');

    let called = false;
    const blocked = await lib.ghExchange(
      { repo: 'https://github.com/Fischeld/coach.git', token: TOKEN },
      { fetch() { called = true; }, sleep: async () => {}, upload: '{}', pull: true, online: true });
    assert.equal(blocked.ok, false);
    assert.equal(called, false);
    assert.equal(blocked.error.includes(TOKEN), false);

    const calls = [];
    const pub = await lib.ghExchange(
      { repo: REPO, token: TOKEN },
      {
        sleep: async () => {},
        upload: 'ENVELOPE',
        pull: true,
        fetch: async (url, opt) => {
          calls.push({ url, method: (opt && opt.method) || 'GET' });
          return jsonRes(200, { private: false, full_name: 'octo/coach-data', visibility: 'public' });
        },
      });
    assert.equal(pub.ok, false);
    assert.equal(pub.uploaded, false);
    assert.equal(calls.some(c => c.method === 'PUT' || c.url.includes('/contents/')), false);
    assert.equal(calls.every(c => !c.url.includes(TOKEN)), true);

    const offline = await lib.ghGuardRepo({ repo: REPO, token: TOKEN }, { online: false, fetch() { throw new Error('nein'); } });
    assert.equal(offline.ok, false);
    assert.match(offline.error, /Offline/);
  });

  test('upload handles create, 409 and retries without leaking the token', async () => {
    const calls = [];
    let puts = 0;
    const fetch = async (url, opt) => {
      const method = (opt && opt.method) || 'GET';
      calls.push({ url, method, opt });
      assert.equal(url.includes(TOKEN), false);
      assert.equal(opt.cache, 'no-store');
      assert.equal(opt.referrerPolicy, 'no-referrer');
      assert.equal(opt.redirect, 'error');
      assert.equal(opt.headers.Authorization, 'Bearer ' + TOKEN);
      if (url === repoUrl() && method === 'GET') return jsonRes(200, { private: true, full_name: 'octo/coach-data', visibility: 'private' });
      if (url.endsWith('/contents/data.enc.json') && method === 'GET') return jsonRes(404, {});
      if (url.endsWith('/contents/data.enc.json') && method === 'PUT') {
        const body = JSON.parse(opt.body);
        assert.equal(body.sha, undefined);
        assert.equal(Buffer.from(body.content, 'base64').toString('utf8'), 'ENVELOPE');
        assert.equal(url.endsWith('/data.enc.json'), true);
        return jsonRes(201, {});
      }
      if (url.endsWith('/contents/recommended.enc.json')) {
        const content = Buffer.from('{"plans":[]}', 'utf8').toString('base64').replace(/(.{8})/g, '$1\n');
        return jsonRes(200, { encoding: 'base64', content, sha: 'c'.repeat(40) });
      }
      throw new Error('unerwartet ' + method + ' ' + url);
    };
    const created = await lib.ghExchange({ repo: REPO, token: TOKEN }, { fetch, sleep: async () => {}, upload: 'ENVELOPE', pull: true });
    assert.equal(created.ok, true);
    assert.equal(created.uploaded, true);
    assert.equal(created.recommendedText, '{"plans":[]}');

    const shas = ['a'.repeat(40), 'b'.repeat(40)];
    let gets = 0;
    const fetch409 = async (url, opt) => {
      const method = (opt && opt.method) || 'GET';
      if (url === repoUrl() && method === 'GET') return jsonRes(200, { private: true, full_name: 'octo/coach-data' });
      if (url.endsWith('/contents/data.enc.json') && method === 'GET') return jsonRes(200, { sha: shas[Math.min(gets++, shas.length - 1)], encoding: 'base64', content: 'e30=' });
      if (method === 'PUT') {
        puts++;
        const body = JSON.parse(opt.body);
        if (puts === 1) { assert.equal(body.sha, shas[0]); return jsonRes(409, {}); }
        assert.equal(body.sha, shas[1]);
        return jsonRes(200, {});
      }
      throw new Error('unerwartet ' + method);
    };
    const conflict = await lib.ghExchange({ repo: REPO, token: TOKEN }, { fetch: fetch409, sleep: async () => {}, upload: 'ENVELOPE', pull: false });
    assert.equal(conflict.ok, true);
    assert.equal(puts, 2);

    let tries = 0;
    const flaky = async (url, opt) => {
      const method = (opt && opt.method) || 'GET';
      if (url === repoUrl() && method === 'GET') {
        tries++;
        if (tries < 3) throw new Error('offline');
        return jsonRes(200, { private: true, full_name: 'octo/coach-data', visibility: 'private' });
      }
      if (method === 'GET') return jsonRes(404, {});
      return jsonRes(201, {});
    };
    const retried = await lib.ghExchange({ repo: REPO, token: TOKEN }, { fetch: flaky, sleep: async () => {}, upload: 'X', pull: false });
    assert.equal(retried.uploaded, true);
    assert.equal(tries, 3);
  });

  test('recommendations stay read-only until adopted and never replace a training', () => {
    const parsed = lib.ghParseRecommendations(JSON.stringify([
      {
        id: 'remi-1', title: 'Training Dienstag', date: '2026-12-09', eventId: 'ev1', note: 'Hinweis',
        source: 'remi', createdAt: '2026-12-09T18:00:00.000Z', rationale: 'Fokus Annahme.',
        items: [
          { ex: 'e1', dur: 15, who: 'all' },
          { ex: '', dur: 10, who: ['p1', 'p2'], newExercise: { name: 'Neue Übung', cat: 'Angriff', sub: 'Außen', dur: 10, desc: 'Ablauf der Übung' } },
        ],
      },
      { id: 'x', title: 'Fremd', source: 'other', items: [] },
    ]));
    assert.equal(parsed.ok, true);
    assert.equal(parsed.plans.length, 1);
    assert.equal(parsed.plans[0].source, 'remi');
    assert.equal(parsed.plans[0].items[1].newExercise.name, 'Neue Übung');
    assert.deepEqual(lib.ghFilterDismissed(parsed.plans, ['remi-1']), []);

    const trainings = [{ id: 'remi-1', title: 'Mein Training', items: [{ ex: 'e1', dur: 5, who: 'all' }] }];
    const exercises = [{ id: 'e1', name: 'Annahme', cat: 'Annahme', sub: 'Technik', dur: 12, desc: '' }];
    const plan = parsed.plans[0];
    const beforeT = JSON.stringify(trainings);
    const beforeE = JSON.stringify(exercises);
    const beforeP = JSON.stringify(plan);
    const copy = lib.ghAdoptPlan(plan, trainings, exercises, () => 'remi-1');
    assert.equal(JSON.stringify(trainings), beforeT);
    assert.equal(JSON.stringify(exercises), beforeE);
    assert.equal(JSON.stringify(plan), beforeP);
    assert.notEqual(copy.id, 'remi-1');
    assert.equal(copy.origin, 'remi');
    assert.equal(copy.adoptedFrom, 'remi-1');
    assert.equal(copy.items[0].ex, 'e1');
    assert.equal(copy.items[1].ex, '');
    assert.equal(copy.items[1].newExercise.desc, 'Ablauf der Übung');
    copy.items[1].who.push('p9');
    copy.items[1].newExercise.name = 'verändert';
    assert.equal(JSON.stringify(plan), beforeP);
    assert.equal(lib.ghAlreadyAdopted(trainings, 'remi-1'), false);
    assert.equal(lib.ghAlreadyAdopted([copy], 'remi-1'), true);

    exercises.push({ id: 'e2', name: 'Neue Übung', dur: 9 });
    const linked = lib.ghAdoptPlan(plan, trainings, exercises, () => 'frisch');
    assert.equal(linked.items[1].ex, 'e2');
    assert.equal(linked.items[1].newExercise, undefined);
    assert.equal(exercises.length, 2);
    const fresh = lib.ghExerciseFromInline(plan.items[1].newExercise, () => 'neu-id');
    assert.equal(fresh.id, 'neu-id');
    assert.equal(fresh.link, '');
    assert.equal(fresh.video, undefined);
    assert.equal(exercises.length, 2);
  });

  test('encrypted snapshot plaintext has no names or numbers', async () => {
    const NAME = 'Isolde Beispielmann';
    const NUM = 'TRIKOT88';
    const PID = 'pid-XYZZY';
    const GID = 'gid-XYZZY';
    const GUEST = 'Gast Isolde';
    const src = {
      players: [
        { id: PID, name: NAME, num: NUM, pos: ['Außen'], stats: { ann: 70, team: 40 } },
        { id: 'pid-2', name: 'Zweiter Name', num: '4', pos: 'Zuspiel', stats: { set: 60 } },
      ],
      att: { 'ev-1': { [PID]: 1, 'pid-2': 1 } },
      events: {
        'ev-1': { type: 'training', note: 'Notiz ' + NAME, guests: [{ id: GID, name: GUEST }, { id: 'g2', name: 'Noch ein Gast' }] },
      },
      exercises: [{ id: 'e1', name: 'Annahme lang', cat: 'Annahme', sub: 'Technik', dur: 12, desc: 'Plattform', video: { file: 'clip.mp4' }, link: 'https://example.test/v' }],
      trainings: [{ id: 'train-1', title: 'Titel ' + NAME, date: '2026-12-09', eventId: 'ev-1', note: 'Notiz ' + NAME, items: [{ ex: 'e1', dur: 15, who: [PID, 'pid-2'] }] }],
      icsCache: [{ id: 'ics-1', title: 'Spiel gegen ' + NAME, loc: 'Halle ' + NAME, start: 10, end: 20 }],
      manualEvents: [{ id: 'm-1', title: 'Training ' + NAME, loc: 'Ort ' + NAME, type: 'training', start: 30, end: 40, rep: [2], until: '2026-12-31' }],
    };
    const snap = lib.ghSnapshot(src);
    assert.equal(src.players[0].name, NAME);
    assert.match(src.players[0].alias, /^S\d+$/);
    assert.notEqual(src.players[0].alias, src.players[1].alias);
    assert.equal(src.players[0].alias.includes(NAME), false);
    assert.equal(src.players[0].alias.includes(NUM), false);
    assert.match(src.events['ev-1'].guests[0].alias, /^G\d+$/);
    assert.match(src.events['ev-1'].guests[1].alias, /^G\d+$/);
    const again = lib.ghSnapshot(src);
    assert.equal(again.players[0].alias, snap.players[0].alias);
    assert.equal(again.events['ev-1'].guests[0].alias, snap.events['ev-1'].guests[0].alias);
    assert.deepEqual(Object.keys(snap.players[0]).sort(), ['alias', 'pos', 'stats']);
    assert.deepEqual(snap.players[0].pos, ['Außen']);
    assert.equal(snap.players[0].stats.ann, 70);
    assert.equal(snap.att['ev-1'][snap.players[0].alias], 1);
    assert.equal(snap.att['ev-1'][PID], undefined);
    assert.deepEqual(snap.trainings[0].items[0].who, [src.players[0].alias, src.players[1].alias]);
    assert.equal(snap.trainings[0].note, undefined);
    assert.equal(snap.trainings[0].title, undefined);
    assert.equal(snap.exercises[0].name, 'Annahme lang');
    assert.equal(snap.exercises[0].video, undefined);
    assert.equal(snap.icsCache[0].isTraining, false);
    assert.equal(snap.icsCache[0].title, undefined);
    assert.equal(snap.manualEvents[0].isTraining, true);
    assert.equal(snap.events['ev-1'].guestCount, 2);
    assert.equal(lib.ghNameForAlias(src, src.players[0].alias, 'ev-1'), NAME);
    assert.equal(lib.ghNameForAlias(src, src.events['ev-1'].guests[0].alias, 'ev-1'), GUEST);
    assert.equal(lib.ghNameForAlias(src, 'S404', 'ev-1'), 'S404');
    const plain = JSON.stringify(snap);
    for (const secret of [NAME, NUM, PID, 'pid-2', GID, GUEST, 'Zweiter Name', 'Noch ein Gast', 'Halle ', 'Titel ', 'Notiz ', 'Ort ', 'clip.mp4', 'example.test']) {
      assert.equal(plain.includes(secret), false);
    }
    const env = await lib.ghEncrypt(plain, PASS);
    const decoded = await lib.ghDecrypt(env, PASS);
    for (const secret of [NAME, NUM, PID, GID, GUEST, 'Zweiter Name']) assert.equal(decoded.includes(secret), false);
    assert.deepEqual(JSON.parse(decoded), snap);
    const adopted = lib.ghAdoptPlan(
      { id: 'remi-x', title: 'Vorschlag', eventId: 'ev-1', items: [{ ex: 'e1', dur: 8, who: [src.players[0].alias, 'S404'] }] },
      [], src.exercises, () => 'neu-plan', { players: src.players, guests: src.events['ev-1'].guests });
    assert.deepEqual(adopted.items[0].who, [PID, 'S404']);
  });

  test('app encrypt round-trips through decrypt.mjs', async () => {
    const snap = lib.ghSnapshot({
      players: [{ id: 'p1', name: 'Beispielspielerin', num: 'TRIKOT88', stats: { ann: 70 } }],
      att: { 'm-1@2026-12-09': { p1: 1 } },
      events: { 'm-1@2026-12-09': { guests: [{ id: 'g1', name: 'Gast Beispiel' }] } },
      exercises: [{ id: 'e1', name: 'Annahme' }],
      trainings: [{ id: 't', note: 'Beispielspielerin kommt', items: [] }],
      icsCache: [], manualEvents: [],
    });
    const env = await lib.ghEncrypt(JSON.stringify(snap), PASS);
    assert.equal(env.v, 1);
    assert.equal(env.alg, 'AES-256-GCM');
    assert.equal(env.kdf, 'PBKDF2-SHA256');
    assert.equal(env.iter, 600000);
    assert.equal(lib.bytesFromB64(env.salt).length, 16);
    assert.equal(lib.bytesFromB64(env.iv).length, 12);
    const packed = JSON.stringify(env);
    assert.equal(packed.includes('Beispielspielerin'), false);
    assert.equal(packed.includes(PASS), false);
    const dir = mkdtempSync(join(tmpdir(), 'coach-sync-'));
    try {
      const file = join(dir, 'data.enc.json');
      writeFileSync(file, packed);
      const ok = runTool('decrypt.mjs', [file], cleanEnv({ COACH_SYNC_PASSPHRASE: PASS }));
      assert.equal(ok.status, 0, ok.stderr);
      assert.deepEqual(JSON.parse(ok.stdout), snap);
      const bad = runTool('decrypt.mjs', [file], cleanEnv({ COACH_SYNC_PASSPHRASE: 'falsche-passphrase-xyz' }));
      assert.notEqual(bad.status, 0);
      assert.equal(bad.stdout.includes('Beispielspielerin'), false);
      assert.equal(bad.stderr.includes(PASS), false);
      assert.equal(bad.stderr.includes('falsche-passphrase-xyz'), false);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  test('encrypt.mjs round-trips through the app decrypt', async () => {
    const plans = [{
      id: 'remi-dienstag', title: 'Training Dienstag', date: '2026-12-09', eventId: 'ev1', note: '',
      source: 'remi', createdAt: '2026-12-09T18:00:00.000Z', rationale: 'Fokus Annahme.',
      items: [
        { ex: 'e1', dur: 15, who: 'all' },
        { dur: 10, who: ['p1'], newExercise: { name: 'Neue Übung', cat: 'Annahme', sub: 'Technik', dur: 10, desc: 'Ablauf' } },
      ],
    }];
    const dir = mkdtempSync(join(tmpdir(), 'coach-enc-'));
    try {
      const plain = join(dir, 'plans.json');
      const enc = join(dir, 'recommended.enc.json');
      writeFileSync(plain, JSON.stringify(plans));
      const ran = runTool('encrypt.mjs', [plain, enc], cleanEnv({ COACH_SYNC_PASSPHRASE: PASS }));
      assert.equal(ran.status, 0, ran.stderr);
      assert.equal(ran.stdout, '');
      const env = JSON.parse(readFileSync(enc, 'utf8'));
      assert.equal(env.iter, 600000);
      assert.equal(JSON.stringify(env).includes('Neue Übung'), false);
      const text = await lib.ghDecrypt(env, PASS);
      assert.deepEqual(JSON.parse(text), plans);
      const parsed = lib.ghParseRecommendations(text);
      assert.equal(parsed.plans[0].items[1].newExercise.name, 'Neue Übung');
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  test('setup link round-trips and the guard runs before credentials exist', async () => {
    const missing = runTool('make-setup-link.mjs', [], cleanEnv());
    assert.notEqual(missing.status, 0);
    assert.equal(missing.stdout.includes('vcsetup'), false);
    const refused = runTool('make-setup-link.mjs', [], cleanEnv({
      COACH_SYNC_REPO: 'Fischeld/coach', COACH_SYNC_TOKEN: TOKEN, COACH_SYNC_PASSPHRASE: PASS,
    }));
    assert.notEqual(refused.status, 0);
    assert.equal(refused.stdout.includes(TOKEN), false);
    assert.equal(refused.stdout.includes('vcsetup'), false);

    const made = runTool('make-setup-link.mjs', [], cleanEnv({
      COACH_SYNC_REPO: REPO, COACH_SYNC_TOKEN: TOKEN, COACH_SYNC_PASSPHRASE: PASS,
    }));
    assert.equal(made.status, 0, made.stderr);
    assert.equal(made.argv.some(a => a.includes(TOKEN) || a.includes(PASS)), false);
    const url = made.stdout.trim();
    assert.ok(url.startsWith('https://fischeld.github.io/coach/app.html#vcsetup='));
    assert.equal(url.includes(TOKEN), false);
    assert.equal(url.includes(PASS), false);
    assert.equal(url.includes(REPO), false);
    const blob = url.slice(url.indexOf('#vcsetup=') + '#vcsetup='.length);

    let fetches = 0;
    const wrong = await lib.ghFinishSetup(blob, 'falsche-passphrase-xyz', {
      fetch() { fetches++; return jsonRes(200, { private: true, full_name: REPO }); },
      sleep: async () => {},
    });
    assert.equal(wrong.ok, false);
    assert.equal(wrong.error, 'Die Passphrase stimmt nicht.');
    assert.equal(wrong.cred, undefined);
    assert.equal(fetches, 0);
    assert.equal(wrong.error.includes(TOKEN), false);

    const calls = [];
    const ok = await lib.ghFinishSetup(blob, PASS, {
      sleep: async () => {},
      fetch: async (url, opt) => {
        calls.push({ url, method: (opt && opt.method) || 'GET', opt });
        return jsonRes(200, { private: true, full_name: 'octo/coach-data', visibility: 'private' });
      },
    });
    assert.equal(ok.ok, true);
    assert.deepEqual(ok.cred, { repo: REPO, token: TOKEN, pass: PASS, on: true });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].method, 'GET');
    assert.equal(calls[0].url, repoUrl());
    assert.equal(calls[0].url.includes(TOKEN), false);

    const pubCalls = [];
    const pub = await lib.ghFinishSetup(blob, PASS, {
      sleep: async () => {},
      fetch: async (url, opt) => {
        pubCalls.push({ url, method: (opt && opt.method) || 'GET' });
        return jsonRes(200, { private: false, full_name: REPO, visibility: 'public' });
      },
    });
    assert.equal(pub.ok, false);
    assert.equal(pub.cred, undefined);
    assert.equal(pubCalls.some(c => c.method === 'PUT' || c.url.includes('/contents/')), false);

    const forbiddenEnv = await lib.ghEncrypt(JSON.stringify({ repo: 'Fischeld/coach', token: TOKEN }), PASS);
    const b64 = Buffer.from(JSON.stringify(forbiddenEnv), 'utf8').toString('base64url');
    let hit = false;
    const forbidden = await lib.ghFinishSetup(b64, PASS, { fetch() { hit = true; }, sleep: async () => {} });
    assert.equal(forbidden.ok, false);
    assert.equal(hit, false);
    assert.match(forbidden.error, /Fischeld\/coach/);
  });

  test('icons and kennnummer stay in the app shell', () => {
    assert.match(html, /function aliasPill/);
    assert.match(html, /Kennnummer/);
    assert.match(html, /Einrichtungslink einfügen/);
    assert.match(html, /rel="apple-touch-icon" href="icon-180.png"/);
    assert.match(html, /rel="icon" href="icon-32.png"/);
    assert.match(html, /rel="icon" href="icon-16.png"/);
    assert.doesNotMatch(html, /fonts\.googleapis|cdn\.|unpkg\.com|jsdelivr/);
    const index = readFileSync(join(root, 'index.html'), 'utf8');
    assert.match(index, /rel="apple-touch-icon" href="icon-180.png"/);
    const manifest = JSON.parse(readFileSync(join(root, 'manifest.json'), 'utf8'));
    const bySize = Object.fromEntries(manifest.icons.map(i => [i.sizes + ':' + i.purpose, i.src]));
    assert.equal(bySize['180x180:any'], 'icon-180.png');
    assert.equal(bySize['192x192:any'], 'icon-192.png');
    assert.equal(bySize['512x512:any'], 'icon-512.png');
    assert.equal(bySize['512x512:maskable'], 'icon-512-maskable.png');
    const pngSize = name => {
      const buf = readFileSync(join(root, name));
      assert.equal(buf.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
      return [buf.readUInt32BE(16), buf.readUInt32BE(20)];
    };
    assert.deepEqual(pngSize('icon-16.png'), [16, 16]);
    assert.deepEqual(pngSize('icon-32.png'), [32, 32]);
    assert.deepEqual(pngSize('icon-128.png'), [128, 128]);
    assert.deepEqual(pngSize('icon-ball.png'), [256, 256]);
    assert.deepEqual(pngSize('icon-180.png'), [180, 180]);
    assert.deepEqual(pngSize('icon-192.png'), [192, 192]);
    assert.deepEqual(pngSize('icon-512.png'), [512, 512]);
    assert.deepEqual(pngSize('icon-512-maskable.png'), [512, 512]);
  });
});
