// 게임 로그를 읽는 일꾼. 탭이 게임 뒤에 가려져 있어도 느려지지 않도록 화면과 따로 돕니다.
// 고른 폴더에서 게임 로그 파일만 찾아서, [CAMPFIRE] 로 시작하는 새 줄만 꺼냅니다.
import { cleanMsg } from './logic.js';

const TAG = '[CAMPFIRE]';
const WANT = /(^|_)(client|server)_log\.txt$/i;      // client_log.txt, master_server_log.txt, caves_server_log.txt, server_log.txt
const SKIP = /^(backup|saves?|client_save|client_temp|mod_config_data|cached_mod_manifests|motd_cache|cloudsaves|mods)$/i;
const EVERY = 100, MAX_READ = 256 * 1024, SLEEP_AFTER = 15_000;

let root = null, files = new Map(), timer = 0, count = 0, walked = -Infinity, walking = false, lost = false;

self.onmessage = ({ data }) => {
  if (data.root) { root = data.root; files = new Map(); walked = -Infinity; lost = false; clearInterval(timer); timer = setInterval(tick, EVERY); tick(); }
  if (data.stop) { clearInterval(timer); root = null; files = new Map(); }
};

async function find(dir, path, depth, seen) {
  for await (const [name, h] of dir.entries()) {
    if (h.kind === 'file') { if (WANT.test(name)) seen.set(path + name, h); }
    else if (depth < 5 && !SKIP.test(name)) await find(h, `${path}${name}/`, depth + 1, seen);
  }
}

async function walk() {
  if (walking) return; walking = true;
  try {
    const seen = new Map();
    if (root.kind === 'file') seen.set(root.name, root); else await find(root, '', 0, seen);
    for (const [path, h] of seen) if (!files.has(path)) files.set(path, { h, size: -1, rest: '', live: false, last: 0, busy: false });
    for (const path of files.keys()) if (!seen.has(path)) files.delete(path);
    tell();
  } catch (e) { trouble(e); }
  walked = performance.now(); walking = false;
}

function trouble(e) { if (e && e.name === 'NotAllowedError' && !lost) { lost = true; clearInterval(timer); postMessage({ lost: true }); } }
function tell() { postMessage({ files: files.size, live: [...files].filter(([, f]) => f.live).map(([p]) => p) }); }

function tick() {
  if (!root) return;
  count++;
  const now = performance.now(), live = [...files.values()].some(f => f.live);
  if (now - walked > (live ? 60_000 : 10_000)) walk();
  let i = 0;
  for (const f of files.values()) { if (f.live || (count + i) % 10 === 0) read(f, now); i++; }     // 조용한 파일은 1초에 한 번만
}

function parse(line) {
  const at = line.indexOf(TAG); if (at < 0) return null;
  try { return cleanMsg(JSON.parse(line.slice(at + TAG.length))); } catch { return null; /* 잘린 줄 */ }
}

async function read(f, now) {
  if (f.busy) return; f.busy = true;
  try {
    const file = await f.h.getFile();
    if (f.size < 0) { f.size = file.size; return; }                    // 처음 본 순간 뒤에 적힌 것만 읽습니다
    if (file.size < f.size) { f.size = 0; f.rest = ''; }               // 게임을 다시 켜면 파일이 처음부터 새로 쓰입니다
    if (file.size === f.size) { if (f.live && now - f.last > SLEEP_AFTER) { f.live = false; tell(); } return; }
    const text = await file.slice(Math.max(f.size, file.size - MAX_READ), file.size).text();
    f.size = file.size;
    const lines = (f.rest + text).split('\n'); f.rest = lines.pop().slice(-8192);
    const newest = new Map();                                          // 밀린 줄은 세계마다 마지막 것만 씁니다
    for (const line of lines) { const m = parse(line); if (m) newest.set(m.w + (m.n ? 'n' : 'p'), m); }
    if (newest.size && !f.live) {                                      // 이름은 몇 초에 한 번만 적히므로, 처음에는 조금 앞에서 찾아옵니다
      const worlds = new Set([...newest.values()].map(m => m.w));
      for (const line of (await file.slice(Math.max(0, file.size - MAX_READ), file.size).text()).split('\n').reverse()) {
        if (!line.includes('"n":')) continue;
        const m = parse(line); if (m?.n && worlds.delete(m.w) && !newest.has(m.w + 'n')) newest.set(m.w + 'n', m);
        if (!worlds.size) break;
      }
    }
    if (newest.size) { f.last = now; if (!f.live) { f.live = true; tell(); } postMessage({ msgs: [...newest.values()] }); }
  } catch (e) {
    if (e && e.name === 'NotFoundError') walked = -Infinity;           // 파일이 지워졌으면 다시 찾습니다
    trouble(e);
  } finally { f.busy = false; }
}
