// 크롬 창이 게임 뒤에 가려진 상황: 음성 탭 두 개를 다른 탭 뒤로 보내고(진짜 hidden), 위치와 소리가 계속 따라오는지 본다.
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import http from 'node:http'; import path from 'node:path';
const WebSocket = createRequire(new URL('../web/', import.meta.url))('ws'), here = path.dirname(new URL(import.meta.url).pathname), site = path.resolve(process.env.SITE || path.join(here, '../..')), tmp = path.join(here, 'tmpbg'), dir = tmp + '/DoNotStarveTogether';
const wait = ms => new Promise(r => setTimeout(r, ms)), kids = [];
fs.rmSync(tmp, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true }); const log = dir + '/master_server_log.txt'; fs.writeFileSync(log, 'start\n');
const types = { '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
const srv = http.createServer((q, r) => { const f = path.join(site, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html')); if (!f.startsWith(path.resolve(site)) || !fs.existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': types[path.extname(f)] || 'text/plain' }); r.end(fs.readFileSync(f)); }).listen(0, '127.0.0.1'); await wait(100);
const web = `http://localhost:${srv.address().port}`; kids.push(spawn('node', [here + '/relay.mjs', '7448']));
const exe = fs.readdirSync('/opt/pw-browsers').filter(d => /^chromium-\d+$/.test(d)).map(d => ['chrome-linux64', 'chrome-linux'].map(x => `/opt/pw-browsers/${d}/${x}/chrome`).find(fs.existsSync)).find(Boolean);
kids.push(spawn(exe, ['--no-sandbox', '--remote-debugging-port=9444', '--user-data-dir=' + tmp + '/prof', '--no-first-run', '--no-default-browser-check', '--allow-loopback-in-peer-connection', '--autoplay-policy=no-user-gesture-required', 'about:blank'], { stdio: 'ignore' }));
let list; for (let i = 0; i < 60 && !list; i++) { await wait(250); list = await fetch('http://127.0.0.1:9444/json').then(r => r.json()).catch(() => null); }
async function tab(url) {
  const t = await fetch('http://127.0.0.1:9444/json/new?' + encodeURIComponent(url), { method: 'PUT' }).then(r => r.json()), ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise(r => ws.on('open', r)); let n = 0; const wait4 = new Map();
  ws.on('message', m => { const d = JSON.parse(m); if (d.id) { wait4.get(d.id)(d); wait4.delete(d.id); } }); const call = (method, params = {}) => new Promise(r => { const id = ++n; wait4.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
  return { id: t.id, call, run: async e => { const r = await call('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true, userGesture: true }); return r.result?.result?.value; } };
}
const front = t => fetch('http://127.0.0.1:9444/json/activate/' + t.id);
let bad = 0, ok = 0; const check = (n, c, x) => { if (c) ok++; else { bad++; console.log('  FAIL', n, x ?? ''); } };
try {
  const a = await tab(`${web}/?relay=ws://localhost:7448&tone=440#backgroundroom1`), b = await tab(`${web}/?relay=ws://localhost:7448&tone=720#backgroundroom1`); await wait(1200);
  for (const t of [a, b]) { await front(t); await wait(300); await t.run(`document.getElementById('enter').click()`); await wait(700); }
  for (let i = 0; i < 60; i++) { if (await b.run('campfire.state().peers.length===1 && campfire.state().peers[0].now!==null') && await a.run('campfire.state().peers.length===1 && campfire.state().peers[0].now!==null')) break; await wait(250); }
  await front(a); await wait(300); const data = { items: [], files: [dir], dragOperationsMask: 1 }; for (const type of ['dragEnter', 'dragOver', 'drop']) await a.call('Input.dispatchDragEvent', { type, x: 300, y: 300, data });
  let gap = 3, seq = 0, live = true; const f = fs.openSync(log, 'a'), hex = s => Buffer.from(s).toString('hex');
  (async () => { while (live) { if (seq % 25 === 0) fs.writeSync(f, `[00:01:00]: [CAMPFIRE]{"v":1,"w":"W","n":[["KA","${hex('웬디')}"],["KB","${hex('윌슨')}"]]}\n`); fs.writeSync(f, `[00:01:00]: [CAMPFIRE]{"v":1,"w":"W","c":0,"p":[["KA",0.0,0.0,0],["KB",${gap.toFixed(1)},${(seq++ % 2) / 10},0]]}\n`); await wait(200); } })();
  for (let i = 0; i < 40 && !(await b.run('campfire.state().feed.alive')); i++) await wait(250);
  for (const [t, k] of [[a, 'KA'], [b, 'KB']]) await t.run(`{const s=document.getElementById('who'); s.value='${k}'; s.dispatchEvent(new Event('change'))}`);
  const watch = `window.moved=[]; {const old=AudioParam.prototype.setTargetAtTime; let last=null; AudioParam.prototype.setTargetAtTime=function(v,t,c){ if(c===.1&&v!==last){last=v; moved.push([Date.now(),v]);} return old.call(this,v,t,c);} }`; await a.run(watch); await b.run(watch);
  async function lag(name) {
    const L = { a: [], b: [] };
    for (const g of [19, 3, 27, 11, 36, 5, 19, 30]) { const want = Math.max(0, Math.min(1, 1 - (g - 3) / 32)); await a.run('moved.length=0'); await b.run('moved.length=0'); const t = Date.now(); gap = g; await wait(900 + Math.random() * 300);
      for (const [k, q] of [['a', a], ['b', b]]) { const m = (await q.run('moved')).find(x => Math.abs(x[1] - want) < .01); L[k].push(m ? m[0] - t : null); } }
    const miss = [...L.a, ...L.b].filter(x => x === null).length, S = [...L.a, ...L.b].filter(x => x !== null).sort((x, y) => x - y); console.log(`  ${name}: 위치가 바뀐 뒤 음량이 바뀌기까지 보통 ${S[S.length >> 1]}ms, 가장 늦어도 ${S.at(-1)}ms, 놓친 것 ${miss}`); return { miss, max: S.at(-1) };
  }
  await front(b); await wait(500); console.log('  b tab in front:', await a.run('document.visibilityState'), await b.run('document.visibilityState')); const seen = await lag('앞에 있을 때');
  const o = await tab('about:blank'); await front(o); await wait(1500); const hid = [await a.run('document.visibilityState'), await b.run('document.visibilityState')]; check('both tabs are really hidden', hid.every(v => v === 'hidden'), hid);
  const back = await lag('뒤에 가려졌을 때'); check('hidden: nothing missed', back.miss === 0, back); check('hidden: still fast', back.max < 700, back);
  await wait(+(process.argv[2] || 0) * 1000); if (process.argv[2]) { const later = await lag(`${process.argv[2]}초 뒤에도`); check('hidden for long: nothing missed', later.miss === 0 && later.max < 1200, later); }
  gap = 3; await wait(900); const loud = await b.run('campfire.tone(440)'); gap = 19; await wait(1100); const half = await b.run('campfire.tone(440)'); gap = 40; await wait(1100); const none = await b.run('campfire.tone(440)'); check('hidden: real sound follows', loud > .1 && Math.abs(half / loud - .25) < .06 && none < .004, [loud, half, none]); console.log('  hidden sound:', [1, half / loud, none / loud].map(x => x.toFixed(2)).join(' / '));
  live = false;
} finally { for (const k of kids) k.kill(); srv.close(); }
console.log('BACKGROUND', ok, 'ok', bad, 'FAIL'); process.exit(0);
