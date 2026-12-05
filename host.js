// VolleyCoach Host – wird vom Loader geladen
const APP_URL = 'https://fischeld.github.io/coach/app.html';

// ---- Speicherorte ----
globalThis.__vcStage = 'iCloud-Ordner';
let fmData, storage = 'icloud';
try { fmData = FileManager.iCloud(); fmData.documentsDirectory(); }
catch (e) { fmData = FileManager.local(); storage = 'local'; }
const fmLocal = FileManager.local();
const dataDir = fmData.joinPath(fmData.documentsDirectory(), 'VolleyCoach');
const localDir = fmLocal.joinPath(fmLocal.documentsDirectory(), 'VolleyCoachLocal');
const videoDir = fmLocal.joinPath(localDir, 'videos');
for (const [fm, d] of [[fmData, dataDir], [fmLocal, localDir], [fmLocal, videoDir]]) if (!fm.fileExists(d)) fm.createDirectory(d, true);
const dataPath = fmData.joinPath(dataDir, 'data.json');
const codeCache = fmLocal.joinPath(localDir, 'app.html');

async function readData() {
  if (!fmData.fileExists(dataPath)) return { data: null, mtime: 0 };
  if (storage === 'icloud' && !fmData.isFileDownloaded(dataPath)) await fmData.downloadFileFromiCloud(dataPath);
  try { return { data: JSON.parse(fmData.readString(dataPath)), mtime: fmData.modificationDate(dataPath).getTime() }; }
  catch (e) { return { data: null, mtime: 0 }; }
}

// ---- App-Code laden (mit Offline-Cache) ----
async function loadCode() {
  try {
    const r = new Request(APP_URL + '?v=' + Date.now());
    r.timeoutInterval = 10;
    const html = await r.loadString();
    if (r.response.statusCode === 200 && html.includes('Volleyball Coach')) { fmLocal.writeString(codeCache, html); return html; }
  } catch (e) {}
  if (fmLocal.fileExists(codeCache)) return fmLocal.readString(codeCache);
  throw new Error('App konnte nicht geladen werden. Bitte einmal mit Internet öffnen.');
}

// ---- Nachrichten der App beantworten ----
const chunks = {};
const safeName = n => String(n).replace(/[^a-zA-Z0-9._-]/g, '');
async function handle(m) {
  switch (m.type) {
    case 'save': {
      fmData.writeString(dataPath, JSON.stringify(m.data));
      return { mtime: fmData.modificationDate(dataPath).getTime() };
    }
    case 'check': {
      if (!fmData.fileExists(dataPath)) return {};
      if (storage === 'icloud' && !fmData.isFileDownloaded(dataPath)) await fmData.downloadFileFromiCloud(dataPath);
      const mt = fmData.modificationDate(dataPath).getTime();
      if (mt > m.mtime + 1) return await readData();
      return {};
    }
    case 'ics': {
      const r = new Request(m.url.replace(/^webcal:/, 'https:'));
      r.timeoutInterval = 15;
      return { text: await r.loadString() };
    }
    case 'videoChunk': {
      const n = safeName(m.name);
      (chunks[n] = chunks[n] || [])[m.i] = m.b64;
      if (m.last) { fmLocal.write(fmLocal.joinPath(videoDir, n), Data.fromBase64String(chunks[n].join(''))); delete chunks[n]; }
      return { ok: true };
    }
    case 'videoGet': {
      const p = fmLocal.joinPath(videoDir, safeName(m.name));
      if (!fmLocal.fileExists(p)) return { missing: true };
      return { b64: fmLocal.read(p).toBase64String() };
    }
    case 'videoDel': {
      const p = fmLocal.joinPath(videoDir, safeName(m.name));
      if (fmLocal.fileExists(p)) fmLocal.remove(p);
      return { ok: true };
    }
    case 'exportFile': {
      fmData.writeString(fmData.joinPath(dataDir, safeName(m.name)), m.text);
      return { ok: true };
    }
    case 'openUrl': { Safari.open(m.url); return { ok: true }; }
  }
  return { error: 'unbekannt' };
}

// ---- Start ----
globalThis.__vcStage = 'App laden';
const html = await loadCode();
globalThis.__vcStage = 'Daten lesen';
const boot = await readData();
boot.storage = storage;
const json = JSON.stringify(boot).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
const DIAG_HEAD = `<script>window.__errs=[];window.addEventListener('error',function(e){__errs.push((e.message||'Fehler')+' (Zeile '+(e.lineno||'?')+':'+(e.colno||'?')+')')});window.addEventListener('unhandledrejection',function(e){__errs.push('Promise: '+(e.reason&&e.reason.message||e.reason))});</script>`;
const DIAG_END = `<script>setTimeout(function(){
  if(document.querySelector('.tabs'))return;
  try{ if(window.__BOOT&&typeof window.__boot==='function'&&(typeof data==='undefined'||data===null)) window.__boot(window.__BOOT); }catch(e){__errs.push('boot: '+e.message+'\\n'+(e.stack||''))}
  try{ if(typeof render==='function') render(); }catch(e){__errs.push('render: '+e.message+'\\n'+(e.stack||''))}
  if(document.querySelector('.tabs'))return;
  var d=document.createElement('pre');
  d.style.cssText='position:fixed;left:12px;right:12px;top:70px;color:#fca5a5;background:#1f2937;padding:14px;border-radius:12px;white-space:pre-wrap;z-index:999;font:13px/1.4 Menlo,monospace;max-height:80vh;overflow:auto';
  d.textContent='Diagnose (bitte Screenshot schicken)\\n\\nBOOT: '+(typeof window.__BOOT)+'  __boot: '+(typeof window.__boot)+'  render: '+(typeof render)+'  host: '+(typeof window.__host)+'\\nreadyState: '+document.readyState+'  HTML: '+document.documentElement.innerHTML.length+'\\nUA: '+navigator.userAgent+'\\n\\nFehler:\\n'+(__errs.length?__errs.join('\\n\\n'):'keine');
  document.body.appendChild(d);
},2500);</script>`;
const page = html.replace('<head>', '<head>' + DIAG_HEAD).replace('<body>', `<body><script>window.__BOOT=${json}</script>`).replace(/<\/body>(?![\s\S]*<\/body>)/, DIAG_END + '</body>');

globalThis.__vcStage = 'Fenster öffnen';
const wv = new WebView();
await wv.loadHTML(page, APP_URL);
const sleep = ms => new Promise(r => Timer.schedule(ms, false, () => r()));

// Selbsttest, bevor das Fenster aufgeht: Läuft die App in der WebView?
globalThis.__vcStage = 'Selbsttest';
let check = null;
for (let i = 0; i < 6; i++) {
  await sleep(400);
  try { check = await wv.evaluateJavaScript(`JSON.stringify({ok: !!document.querySelector('.tabs'), ready: document.readyState, len: document.documentElement.innerHTML.length, boot: typeof window.__boot, host: typeof window.__host, errs: window.__errs || []})`); }
  catch (e) { check = 'evaluateJavaScript-Fehler: ' + e; }
  if (String(check).includes('"ok":true')) break;
}
if (!String(check).includes('"ok":true')) {
  const a = new Alert();
  a.title = 'Volleyball Coach – Diagnose';
  a.message = 'Bitte Screenshot an Claude schicken:\n\n' + String(check).slice(0, 900);
  a.addAction('Trotzdem öffnen');
  a.addCancelAction('Abbrechen');
  if (await a.presentAlert() === -1) return;
}

globalThis.__vcStage = 'App läuft';
let open = true;
const presented = wv.present(true).then(() => { open = false; return null; });
// Nachrichten der App abholen (kurzes Abfragen statt dauerhaft wartendem Aufruf)
const POLL = '(function(){var h=window.__host;if(!h)return "[]";var q=h.queue.splice(0);return JSON.stringify(q);})()';
while (open) {
  let raw = null;
  try { raw = await Promise.race([wv.evaluateJavaScript(POLL), presented]); } catch (e) { raw = null; }
  if (!open) break;
  let msgs = [];
  try { msgs = JSON.parse(raw || '[]'); } catch (e) {}
  for (const msg of msgs) {
    let res;
    try { res = await handle(msg); } catch (e) { res = { error: String(e) }; }
    try { await wv.evaluateJavaScript(`__host.reply(${msg.id}, ${JSON.stringify(res)})`); } catch (e) {}
  }
  if (!msgs.length) await Promise.race([sleep(250), presented]);
}
// Letzte, noch nicht gespeicherte Änderung sichern
try { const last = await Promise.race([wv.evaluateJavaScript('window.__pendingData()'), new Promise(r => Timer.schedule(1500, false, () => r(null)))]); if (last) fmData.writeString(dataPath, last); } catch (e) {}
