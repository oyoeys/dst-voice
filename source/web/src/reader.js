// 게임이 적는 위치를 읽는 일꾼. 탭이 게임 뒤에 가려져 있어도 느려지지 않도록 화면과 따로 돕니다.
//  1) 작은 파일 campfire_voice: 모드(1.1.0부터)가 적을 때마다 새로 쓰고 닫습니다. 바로 보이므로 이것을 먼저 씁니다.
//  2) 서버 로그의 [CAMPFIRE] 줄: 게임이 계속 열어 두는 파일이라 늦게 보일 수 있습니다. 작은 파일이 없을 때만 씁니다.
import { cleanMsg } from './logic.js';

const TAG = '[CAMPFIRE]', SMALL = 'campfire_voice';
const LOG = /(^|_)(client|server)_log\.txt$/i;       // client_log.txt, master_server_log.txt, caves_server_log.txt, server_log.txt
const SAVE = /^(client_)?save$/i;                    // 작은 파일이 놓이는 폴더
const SKIP = /^(backup|saves?|client_save|client_temp|mod_config_data|cached_mod_manifests|motd_cache|mods)$/i;
const EVERY = 100, MAX_READ = 256 * 1024, SLEEP_AFTER = 15_000, DAY = 86_400_000;

let root = null, files = new Map(), timer = 0, count = 0, walked = -Infinity, walking = false, lost = false;

self.onmessage = ({ data }) => {
  if (data.root) { root = data.root; files = new Map(); walked = -Infinity; lost = false; clearInterval(timer); timer = setInterval(tick, EVERY); tick(); }
  if (data.stop) { clearInterval(timer); root = null; files = new Map(); }
};

async function findSmall(dir, path, seen) {
  try { seen.set(path + SMALL, { h: await dir.getFileHandle(SMALL), small: true }); } catch { /* 이 폴더에는 없음 */ }
}

async function find(dir, path, depth, seen) {
  for await (const [name, h] of dir.entries()) {
    if (h.kind === 'file') { if (LOG.test(name)) seen.set(path + name, { h, small: false }); else if (name === SMALL) seen.set(path + name, { h, small: true }); }
    else if (SAVE.test(name)) await findSmall(h, `${path}${name}/`, seen);
    else if (depth < 5 && !SKIP.test(name)) await find(h, `${path}${name}/`, depth + 1, seen);
  }
}

async function walk() {
  if (walking) return; walking = true;
  try {
    const seen = new Map();
    if (root.kind === 'file') seen.set(root.name, { h: root, small: root.name === SMALL }); else await find(root, '', 0, seen);
    for (const [path, f] of seen) if (!files.has(path)) files.set(path, { ...f, size: -1, mark: '', rest: '', names: '', live: false, last: 0, poked: 0, busy: false });
    for (const path of files.keys()) if (!seen.has(path)) files.delete(path);
    tell();
  } catch (e) { trouble(e); }
  walked = performance.now(); walking = false;
}

function trouble(e) { if (e && e.name === 'NotAllowedError' && !lost) { lost = true; clearInterval(timer); postMessage({ lost: true }); } }
function tell() { postMessage({ files: files.size, live: [...files].filter(([, f]) => f.live).map(([p]) => p) }); }
const smallLive = () => [...files.values()].some(f => f.small && f.live);

function tick() {
  if (!root) return;
  count++;
  const now = performance.now(), small = smallLive();
  if (now - walked > (small ? 15_000 : 5_000)) walk();
  let i = 0;
  for (const f of files.values()) {                                    // 조용한 파일은 가끔만 봅니다
    if (f.small ? f.live || (count + i) % 5 === 0 : !small && (f.live || (count + i) % 10 === 0)) read(f, now);
    i++;
  }
}

function parse(line) {
  const at = line.indexOf(TAG); if (at < 0) return null;
  try { return cleanMsg(JSON.parse(line.slice(at + TAG.length))); } catch { return null; /* 잘린 줄 */ }
}

function heard(f, now, msgs) { f.last = now; if (!f.live) { f.live = true; tell(); } postMessage({ msgs }); }
function quiet(f, now) { if (f.live && now - f.last > SLEEP_AFTER) { f.live = false; f.names = ''; tell(); } }

async function readSmall(f, now) {
  const file = await f.h.getFile(), mark = `${file.lastModified} ${file.size}`;
  if (mark === f.mark) return quiet(f, now);
  if (!f.mark && Date.now() - file.lastModified > 5_000) { f.mark = mark; return; }        // 지난번 게임이 남긴 파일
  const msgs = (await file.text()).split('\n').map(parse).filter(Boolean), p = msgs.find(m => m.p), n = msgs.find(m => m.n);
  if (!p) return;                                                      // 게임이 적는 도중이면 다음 번에 다시 읽습니다
  f.mark = mark;
  if (!p.p.length && !f.live) return;                                  // 세계는 열렸지만 아직 아무도 없음
  const names = n ? `${n.r} ${n.s}` : '', fresh = n && names !== f.names; f.names = names;
  heard(f, now, fresh ? [n, p] : [p]);
}

async function readLog(f, now) {
  const file = await f.h.getFile();
  if (f.size < 0) { f.size = file.size; return; }                      // 처음 본 순간 뒤에 적힌 것만 읽습니다
  if (file.size < f.size) { f.size = 0; f.rest = ''; }                 // 게임을 다시 켜면 파일이 처음부터 새로 쓰입니다
  if (file.size === f.size) {
    // 윈도우는 다른 프로그램이 열어 둔 파일의 새 크기를 늦게 알려 줄 수 있습니다. 한 번 열었다 닫으면 새 크기가 보입니다.
    if (file.size && now - f.poked > (f.live ? 300 : 1000) && Date.now() - file.lastModified < DAY) { f.poked = now; await file.slice(file.size - 1).text(); }
    return quiet(f, now);
  }
  const text = await file.slice(Math.max(f.size, file.size - MAX_READ), file.size).text();
  f.size = file.size;
  const lines = (f.rest + text).split('\n'); f.rest = lines.pop().slice(-8192);
  const newest = new Map();                                            // 밀린 줄은 세계마다 마지막 것만 씁니다
  for (const line of lines) { const m = parse(line); if (m) newest.set(m.w + (m.n ? 'n' : 'p'), m); }
  if (newest.size && !f.live) {                                        // 이름은 몇 초에 한 번만 적히므로, 처음에는 조금 앞에서 찾아옵니다
    const worlds = new Set([...newest.values()].map(m => m.w));
    for (const line of (await file.slice(Math.max(0, file.size - MAX_READ), file.size).text()).split('\n').reverse()) {
      if (!line.includes('"n":')) continue;
      const m = parse(line); if (m?.n && worlds.delete(m.w) && !newest.has(m.w + 'n')) newest.set(m.w + 'n', m);
      if (!worlds.size) break;
    }
  }
  if (newest.size) heard(f, now, [...newest.values()].map(m => ({ ...m, slow: 1 })));
}

async function read(f, now) {
  if (f.busy) return; f.busy = true;
  try { await (f.small ? readSmall : readLog)(f, now); }
  catch (e) {
    if (e?.name === 'NotFoundError' && !f.small) walked = -Infinity;   // 파일이 지워졌으면 다시 찾습니다
    trouble(e);                                                        // 읽는 사이에 바뀐 것은 다음 번에 다시 읽습니다
    quiet(f, now);
  } finally { f.busy = false; }
}
