import { getRelaySockets, joinRoom } from 'trystero';
import config from './config.js';
import { cleanCfg, cleanMsg, ears, hear, loud, onScreen, Places, side } from './logic.js';
import { paint } from './fire.js';

const APP = 'oyoeys.campfire-voice.1', VERSION = '1.3.0';
const $ = id => document.getElementById(id);
const query = new URLSearchParams(location.search);
const testing = location.hostname === 'localhost';
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem('campfire.' + k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem('campfire.' + k, JSON.stringify(v)); } catch { /* 저장이 막힌 브라우저 */ } },
};

// ---------------------------------------------------------------- 상태
const places = new Places();
const peers = new Map();                                       // 연결된 친구들
let cfg = cleanCfg(store.get('cfg'));
let me = { k: store.get('me') || null, name: store.get('name') || '', muted: false, mic: false, moving: false };
let sides = store.get('sides') !== false, earsAt = [], pressed = null;
let room = null, send = {}, ctx = null, master = null, cave = null, meter = null, mic = null, order = 0;
let feed = { from: null, folder: false, files: -1, live: 0, was: false, mod: '', lag: 0 }, notice = '';

// ---------------------------------------------------------------- 방 번호
const LETTERS = 'abcdefghjkmnpqrstuvwxyz23456789';
const newCode = () => Array.from(crypto.getRandomValues(new Uint32Array(12)), n => LETTERS[n % LETTERS.length]).join('');
const hashCode = () => { const h = location.hash.slice(1).toLowerCase(); return /^[a-z0-9]{8,40}$/.test(h) ? h : ''; };
const invited = !!hashCode();
let code = hashCode() || store.get('room') || newCode();
const known = invited || !!store.get('room');

// ---------------------------------------------------------------- 소리
const WANT = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };

async function openMic(id) {
  if (query.has('tone')) {                                     // 마이크 대신 시험용 소리: ?tone=440
    const o = ctx.createOscillator(), v = ctx.createGain(), d = ctx.createMediaStreamDestination();
    o.frequency.value = +query.get('tone') || 440; v.gain.value = .25; o.connect(v).connect(d); o.start(); return d.stream;
  }
  if (!navigator.mediaDevices?.getUserMedia) throw new DOMException('', 'NoBrowser');
  try { return await navigator.mediaDevices.getUserMedia({ audio: id ? { ...WANT, deviceId: { exact: id } } : WANT }); }
  catch (e) { if (id && e.name !== 'NotAllowedError') return navigator.mediaDevices.getUserMedia({ audio: WANT }); throw e; }
}

const micTrouble = e => ({
  NotAllowedError: '마이크가 막혀 있습니다. 주소창 왼쪽 아이콘을 눌러 마이크를 허용한 뒤 다시 눌러 주세요.',
  NotFoundError: '마이크를 찾지 못했습니다. 마이크를 꽂고 다시 누르거나, 듣기만 할 수 있습니다.',
  NotReadableError: '다른 프로그램이 마이크를 쓰고 있습니다. 그 프로그램을 끄고 다시 눌러 주세요.',
  NoBrowser: '이 브라우저에서는 마이크를 쓸 수 없습니다. 크롬이나 엣지에서 이 주소를 열어 주세요.',
}[e.name] || `마이크를 켜지 못했습니다. (${e.name})`);

function buildAudio() {
  master = ctx.createDynamicsCompressor();                     // 여럿이 한꺼번에 말해도 찢어지지 않게 합니다
  master.threshold.value = -6; master.knee.value = 6; master.ratio.value = 12; master.attack.value = .003; master.release.value = .15;
  meter = ctx.createAnalyser(); meter.fftSize = 2048;
  master.connect(meter); meter.connect(ctx.destination);
  const split = ctx.createChannelSplitter(2); master.connect(split);                              // 시험용: 양쪽 귀를 따로 잽니다
  earsAt = [0, 1].map(i => { const a = ctx.createAnalyser(); a.fftSize = 2048; split.connect(a, i); return a; });
  cave = ctx.createConvolver();                                // 동굴 울림
  const n = Math.floor(ctx.sampleRate * 1.6), b = ctx.createBuffer(2, n, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = b.getChannelData(c); let low = 0;
    for (let i = 0; i < n; i++) { low += ((Math.random() * 2 - 1) - low) * .35; d[i] = low * Math.pow(1 - i / n, 3.2); }
  }
  cave.buffer = b; cave.connect(master);
}

function listenTo(stream) {
  const an = ctx.createAnalyser(); an.fftSize = 1024;
  ctx.createMediaStreamSource(stream).connect(an); return an;
}

const box = new Float32Array(2048);
function level(an) {
  if (!an) return 0;
  const n = an.fftSize, b = box.subarray(0, n); an.getFloatTimeDomainData(b);
  let s = 0; for (let i = 0; i < n; i++) s += b[i] * b[i]; return Math.sqrt(s / n);
}

function hearPeer(p, stream) {
  mutePeer(p);
  const el = new Audio(); el.srcObject = stream; el.muted = true; el.play().catch(() => {});       // 크롬은 이게 있어야 소리가 흐릅니다
  const src = ctx.createMediaStreamSource(stream), an = ctx.createAnalyser();
  const own = ctx.createGain(), far = ctx.createGain(), wet = ctx.createGain(), left = ctx.createGain(), right = ctx.createGain(), both = ctx.createChannelMerger(2);
  for (const g of [left, right]) { g.channelCount = 1; g.channelCountMode = 'explicit'; }
  an.fftSize = 1024; own.gain.value = p.vol; far.gain.value = 0; wet.gain.value = 0;
  src.connect(an); src.connect(own); own.connect(far); far.connect(left); far.connect(right); left.connect(both, 0, 0); right.connect(both, 0, 1); both.connect(master); far.connect(wet); wet.connect(cave);
  Object.assign(p, { stream, el, src, an, own, far, wet, left, right, both }); apply();
}

function mutePeer(p) {
  for (const k of ['src', 'own', 'far', 'wet', 'left', 'right', 'both']) { try { p[k]?.disconnect(); } catch { /* 이미 끊김 */ } }
  if (p.el) { p.el.srcObject = null; } p.src = p.an = p.own = p.far = p.wet = p.left = p.right = p.both = p.el = null;
}

// 지금 위치와 설정대로 친구마다 음량을 맞춥니다
function apply() {
  const now = performance.now(), mine = places.at(me.k, now), t = ctx ? ctx.currentTime : 0;
  for (const p of peers.values()) {
    const his = places.at(p.k, now);
    p.pos = his; p.heard = hear(mine, his, cfg); p.pan = p.heard.d === undefined ? 0 : side(mine, his);
    if (p.far) {
      const [l, r] = ears(sides ? p.pan : 0);
      p.left.gain.setTargetAtTime(l, t, .08); p.right.gain.setTargetAtTime(r, t, .08);
      p.far.gain.setTargetAtTime(loud(p.heard.gain), t, .1);
      p.wet.gain.setTargetAtTime(cfg.echo && mine && his && mine.c && his.c ? .5 : 0, t, .2);
    }
  }
  me.pos = mine;
  const moving = !!mine?.gone;                                 // 동굴을 오가는 동안에는 마이크를 강제로 끕니다
  if (moving !== me.moving) { me.moving = moving; gate(); render(); }
}
function gate() { mic?.getAudioTracks().forEach(t => { t.enabled = !me.muted && !me.moving; }); }

// ---------------------------------------------------------------- 친구들과 연결
const label = p => (p.k && places.names.get(p.k)) || p.name || `친구 ${p.n}`;
const hello = () => ({ k: me.k, name: me.name, m: me.muted, q: !me.mic });
const tell = (what, data, to) => { if (room && (to || peers.size)) send[what].send(data, to ? { target: to } : undefined).catch(() => {}); };

function join() {
  const relays = testing && query.get('relay') ? [query.get('relay')] : config.relays;
  room = joinRoom({
    appId: APP, password: code, identity: 'none',
    relayConfig: { ...(relays.length ? { urls: relays } : { redundancy: 8 }), warnOnRelayFailure: false },
    ...(config.turn.length ? { turnConfig: config.turn } : {}),
  }, code);
  for (const k of ['me', 'pos', 'cfg']) send[k] = room.makeAction(k);

  room.onPeerJoin(({ peerId: id }) => {
    peers.set(id, { id, n: ++order, k: null, name: '', muted: false, quiet: false, vol: 1, heard: { gain: 1, why: 'free' }, level: 0, talk: 0, a: 0 });
    if (mic) room.addStream(mic, { target: id }).catch(() => {});
    tell('me', hello(), id);
    if (host()) { const s = places.snapshot(performance.now()); if (s.length) tell('pos', s, id); sendCfg(id); }
    notice = ''; apply(); render();
  });
  room.onPeerLeave(({ peerId: id }) => {
    const p = peers.get(id); if (!p) return;
    mutePeer(p); peers.delete(id); if (feed.from === id) feed.from = null; apply(); render();
  });
  room.onPeerStream((stream, { peerId: id }) => { const p = peers.get(id); if (p) { hearPeer(p, stream); render(); } });
  room.onError(e => {
    if (e.code === 'peer-connect-failed') notice = '친구 한 명과 직접 연결이 안 됩니다. 그 친구의 인터넷에서는 중계 서버가 필요할 수 있습니다.';
    else if (e.code === 'relay-failed') notice = '친구를 찾아 주는 서버에 연결하지 못했습니다. 인터넷 연결을 확인해 주세요.';
    else return;
    render();
  });

  send.me.onMessage((d, { peerId: id }) => {
    const p = peers.get(id); if (!p || !d || typeof d !== 'object') return;
    p.k = typeof d.k === 'string' ? d.k.slice(0, 40) : null; p.name = typeof d.name === 'string' ? d.name.slice(0, 60) : '';
    p.muted = d.m === true; p.quiet = d.q === true;
    const v = p.k && store.get('vol.' + p.k); if (typeof v === 'number') setVolume(p, v);
    apply(); render();
  });
  send.cfg.onMessage((d, { peerId: id }) => { const p = peers.get(id); if (p && d && typeof d === 'object') { p.cfg = cleanCfg(d); obey(); } });
  send.pos.onMessage((d, { peerId: id }) => {
    if (!Array.isArray(d) || !peers.has(id)) return;
    take(d.slice(0, 16).map(cleanMsg).filter(Boolean), id);
  });
}

function take(msgs, from) {
  const now = performance.now(), fresh = !places.alive(now), before = places.names.size;
  msgs = msgs.filter(m => places.take(m, now)); if (!msgs.length) return;                 // 이미 받은 위치는 버립니다
  if (from === 'me') tell('pos', msgs);
  for (const m of msgs) { if (m.n) feed.mod = m.m || '1.0.0'; if (from === 'me' && m.t) feed.lag = Math.max(0, Date.now() / 1000 - m.t); }
  const changed = fresh || feed.from !== from || places.names.size !== before || msgs.some(m => m.n);
  const took = feed.from !== from; feed.from = from; feed.was = true;
  if (took) { if (from === 'me') sendCfg(); else obey(); }
  if (me.k && places.names.get(me.k) && places.names.get(me.k) !== me.name) { me.name = places.names.get(me.k); store.set('name', me.name); tell('me', hello()); }
  apply(); ingame(); if (changed) render();
}

// 게임 안에서 마이크 키(V)를 누르면 모드가 누른 횟수를 적어 줍니다. 세계가 바뀌면 처음부터 다시 셉니다
function ingame() {
  const q = me.k && places.who.get(me.k); if (!q || q.gone || q.run === undefined) return;
  const from = `${me.k} ${q.w} ${q.run}`, more = pressed?.from === from ? q.keys - pressed.keys : 0;
  pressed = { from, keys: q.keys };
  if (more > 0 && more % 2) toggleMute();
}

function setVolume(p, v) { p.vol = v; if (p.own) p.own.gain.setTargetAtTime(v, ctx.currentTime, .03); }
function saveCfg() { store.set('cfg', cfg); }

// 방장은 세계를 열고 게임 폴더를 연결해서 위치를 보내는 사람입니다. 방 설정은 방장 것만 따릅니다
const host = () => feed.from === 'me';
const sendCfg = to => tell('cfg', { ...cfg, ts: Date.now() }, to);
function obey() {
  const theirs = peers.get(feed.from)?.cfg; if (!theirs || JSON.stringify(theirs) === JSON.stringify(cfg)) return;
  cfg = theirs; saveCfg(); showCfg(); apply(); render();
}

// ---------------------------------------------------------------- 게임 폴더
const disk = fn => new Promise((ok, no) => {
  const q = indexedDB.open('campfire', 1);
  q.onupgradeneeded = () => q.result.createObjectStore('h'); q.onerror = () => no(q.error);
  q.onsuccess = () => { const t = q.result.transaction('h', 'readwrite'), r = fn(t.objectStore('h')); t.oncomplete = () => { q.result.close(); ok(r?.result); }; t.onerror = () => no(t.error); };
});
let saved = null, worker = null;
const canPick = 'showDirectoryPicker' in window;

function follow(handle) {
  worker?.terminate();
  worker = new Worker(READER);                                 // build.mjs 가 reader.js 주소를 넣어 줍니다
  worker.onmessage = ({ data }) => {
    if (data.msgs) take(data.msgs, 'me');
    if ('files' in data) { feed.files = data.files; feed.live = data.live.length; render(); }
    if (data.lost) { stopFollow(); notice = '게임 폴더를 볼 수 있는 허락이 풀렸습니다. 다시 연결해 주세요.'; render(); }
  };
  worker.postMessage({ root: handle });
  feed.folder = true; feed.files = -1; feed.live = 0; saved = handle; disk(s => s.put(handle, 'dir')).catch(() => {}); render();
}
function stopFollow() { worker?.terminate(); worker = null; feed.folder = false; feed.files = -1; feed.live = 0; if (feed.from === 'me') feed.from = null; render(); }

async function pick() {
  try { follow(await window.showDirectoryPicker({ id: 'dst', startIn: 'documents', mode: 'read' })); }
  catch (e) { if (e.name !== 'AbortError') { notice = `폴더를 열지 못했습니다. (${e.name})`; render(); } }
}
async function again() {
  try { if (await saved.requestPermission({ mode: 'read' }) === 'granted') follow(saved); } catch { saved = null; render(); }
}

// ---------------------------------------------------------------- 화면
const tiles = (d, pan = 0) => (d < 2 ? '바로 옆' : `약 ${Math.max(1, Math.round(d / 4))}칸${pan < -.25 ? ' 왼쪽' : pan > .25 ? ' 오른쪽' : ''}`);   // 타일 한 칸은 4
const WHY = {
  near: p => `들림 ${Math.max(1, Math.round(p.heard.gain * 100))}%, ${tiles(p.heard.d, p.pan)}`, moving: () => '동굴을 오가는 중이라 안 들림', away: () => '내가 동굴을 오가는 중이라 안 들림', far: p => `멀어서 안 들림, ${tiles(p.heard.d)}`, cave: () => '동굴에 있음', surface: () => '지상에 있음',
  elsewhere: () => '다른 세계에 있음', ghost: () => '유령이라 안 들림', alive: () => '살아 있어서 안 들림', ghosts: () => '유령끼리 들림',
  free: p => !places.alive(performance.now()) ? (feed.was ? '위치가 끊겨서 그냥 들림' : '들림') : !me.k ? '내 캐릭터를 안 골라서 그냥 들림' : p.k ? '게임에 없어서 그냥 들림' : '캐릭터를 안 골라서 그냥 들림',
};
const stateOf = p => (!p.far && !p.quiet ? '연결하는 중' : p.quiet ? '듣기만 하는 중' : p.muted ? '마이크 꺼짐' : WHY[p.heard.why](p));

function put(el, text) { if (el.textContent !== text) el.textContent = text; }
function show(el, on) { if (el.hidden === on) el.hidden = !on; }

function render() {
  if (!room) return;
  const now = performance.now(), alive = places.alive(now), here = places.online(now);

  // 내 캐릭터
  const taken = new Map([...peers.values()].filter(p => p.k).map(p => [p.k, p]));
  const list = [...new Set([...here.filter(id => places.names.has(id)), ...(me.k ? [me.k] : [])])].map(id => ({ id, name: places.names.get(id) || (id === me.k ? me.name : id) }))
    .sort((a, b) => a.name.localeCompare(b.name, 'ko'));
  const want = JSON.stringify([list, [...taken.keys()], me.k]);
  const sel = $('who');
  if (sel.dataset.now !== want) {
    sel.dataset.now = want;
    sel.replaceChildren(new Option(list.length ? '골라 주세요' : '게임 위치가 연결되면 나옵니다', ''),
      ...list.map(o => { const e = new Option(taken.has(o.id) && o.id !== me.k ? `${o.name} (친구가 고름)` : o.name, o.id); e.disabled = taken.has(o.id) && o.id !== me.k; return e; }));
    sel.value = me.k || ''; sel.disabled = !list.length;
  }
  sel.classList.toggle('need', alive && !me.k);
  put($('whohint'), alive && !me.k ? '캐릭터를 골라야 거리별로 들립니다.' : me.k && alive && !here.includes(me.k) ? '아직 게임 안에 없어서 모두 들립니다.' : '');

  // 게임 위치
  const many = `${here.length}명`, from = feed.from === 'me' ? '내 게임에서 받는 중' : peers.has(feed.from) ? `${label(peers.get(feed.from))} 님이 보내는 중` : '받는 중';
  let text, a = '', b = '';
  const age = places.age(now);
  if (alive) { text = `${from}, ${many}${age > 3000 && Number.isFinite(age) ? ` (${Math.round(age / 1000)}초 전 위치)` : ''}`; if (feed.folder) b = '연결 끊기'; }
  else if (feed.folder && feed.files === 0) { text = '이 폴더에는 게임 로그가 없습니다. 문서 안의 Klei, 그 안의 DoNotStarveTogether 폴더를 골라 주세요.'; a = '다른 폴더 고르기'; }
  else if (feed.folder) { text = `${feed.was ? '위치가 끊겨서 지금은 모두 들립니다. ' : ''}모드를 켠 세계가 열리면 자동으로 시작됩니다.`; b = '연결 끊기'; }
  else if (!canPick) text = '세계를 연 사람 한 명만 연결하면 됩니다. 연결할 사람은 크롬이나 엣지로 들어와야 합니다.';
  else { text = `${feed.was ? '위치가 끊겨서 지금은 모두 들립니다. ' : ''}세계를 연 사람 한 명만 연결하면 됩니다. 문서 안의 Klei, 그 안의 DoNotStarveTogether 폴더를 고르세요.`; a = saved ? '지난번 폴더 다시 연결' : '게임 폴더 고르기'; b = saved ? '다른 폴더 고르기' : ''; }
  put($('gametext'), text); put($('gamea'), a); show($('gamea'), !!a); put($('gameb'), b); show($('gameb'), !!b);
  $('game').classList.toggle('on', alive); show($('getmod'), !alive); show($('oldmod'), alive && feed.from === 'me' && feed.mod === '1.0.0');

  // 방 설정은 방장만
  $('shared').disabled = !host();
  put($('cfghint'), host() ? '거리, 유령, 동굴 설정은 방에 있는 모두에게 똑같이 적용됩니다.' : peers.has(feed.from) ? `거리, 유령, 동굴 설정은 방장(${label(peers.get(feed.from))})만 바꿀 수 있습니다.` : '거리, 유령, 동굴 설정은 방장만 바꿀 수 있습니다. 방장의 게임 위치가 연결되면 열립니다.');

  // 친구들
  const ul = $('friends'), rows = new Map([...ul.children].map(li => [li.dataset.id, li]));
  for (const p of peers.values()) {
    let li = rows.get(p.id); rows.delete(p.id);
    if (!li) {
      li = $('row').content.firstElementChild.cloneNode(true); li.dataset.id = p.id;
      const r = li.querySelector('input');
      r.addEventListener('input', () => { setVolume(p, r.value / 100); put(li.querySelector('output'), `${r.value}%`); if (p.k) store.set('vol.' + p.k, p.vol); });
      ul.append(li);
    }
    const name = label(p), r = li.querySelector('input');
    put(li.querySelector('.name'), name); put(li.querySelector('.state'), stateOf(p)); r.setAttribute('aria-label', `${name} 음량`);
    if (document.activeElement !== r) { r.value = Math.round(p.vol * 100); put(li.querySelector('output'), `${r.value}%`); }
    li.classList.toggle('off', p.heard.gain === 0 || p.muted || p.quiet); li.classList.toggle('ghost', !!p.pos?.g);
  }
  for (const li of rows.values()) li.remove();
  show($('alone'), !peers.size);

  put($('notice'), notice); show($('notice'), !!notice);
  put($('mute'), !me.mic ? '듣기만 하는 중' : me.moving && !me.muted ? '동굴 오가는 중' : me.muted ? '마이크 켜기 (V)' : '마이크 끄기 (V)'); $('mute').disabled = !me.mic; $('mute').classList.toggle('muted', me.muted || me.moving);
  document.title = peers.size ? `${peers.size + 1}명 | 모닥불 음성` : '모닥불 음성';
}

function showCfg() {
  $('max').value = cfg.max; $('min').value = cfg.min; $('ghosts').value = cfg.ghosts; $('ghostshear').checked = cfg.ghostsHear; $('echo').checked = cfg.echo; $('sides').checked = sides;
  put($('maxout'), `${cfg.max} (타일 약 ${Math.round(cfg.max / 4)}칸)`); put($('minout'), `${cfg.min}`);
}
function changeCfg(patch) { if (!host()) return showCfg(); cfg = cleanCfg({ ...cfg, ...patch }); saveCfg(); showCfg(); sendCfg(); apply(); render(); }

async function listMics() {
  try {
    const all = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput'), now = mic?.getAudioTracks()[0]?.getSettings?.().deviceId;
    $('mic').replaceChildren(...all.map((d, i) => new Option(d.label || `마이크 ${i + 1}`, d.deviceId))); if (now) $('mic').value = now;
    show($('microw'), all.length > 0 && !!mic);
  } catch { show($('microw'), false); }
}
async function changeMic(id) {
  try {
    const next = await openMic(id), a = mic.getAudioTracks()[0], b = next.getAudioTracks()[0];
    b.enabled = !me.muted && !me.moving; await room.replaceTrack(a, b);
    if (!mic.getTracks().includes(b)) { mic.removeTrack(a); mic.addTrack(b); } a.stop();
    me.an = listenTo(new MediaStream([b])); me.peak = 0; me.since = performance.now(); store.set('mic', id); notice = '';
  } catch (e) { notice = micTrouble(e); }
  listMics(); render();
}

async function enter(withMic) {
  const buttons = [$('enter'), $('listen')]; buttons.forEach(b => { b.disabled = true; }); show($('doorbad'), false);
  try {
    ctx = ctx || new AudioContext({ latencyHint: 'interactive' });
    const wake = ctx.resume();
    if (withMic) { mic = await openMic(store.get('mic')); me.mic = true; me.an = listenTo(mic); me.peak = 0; me.since = performance.now(); }
    await wake; if (!master) buildAudio();
  } catch (e) {
    put($('doorbad'), micTrouble(e)); show($('doorbad'), true); buttons.forEach(b => { b.disabled = false; }); return;
  }
  history.replaceState(null, '', `${location.pathname}${location.search}#${code}`); store.set('room', code);
  join(); showCfg(); listMics();
  show($('door'), false); show($('room'), true); document.body.classList.add('in'); render(); $('copy').focus({ preventScroll: true });
  if (saved && await saved.queryPermission({ mode: 'read' }).catch(() => '') === 'granted') follow(saved);
  setInterval(second, 1000);
}

function toggleMute() { if (!me.mic) return; me.muted = !me.muted; gate(); chime(!me.muted); tell('me', hello()); render(); }

function chime(on) {                                           // 게임 화면만 봐도 켜졌는지 꺼졌는지 귀로 알 수 있게. 나에게만 들립니다
  for (const [i, hz] of (on ? [520, 780] : [520, 350]).entries()) {
    const o = ctx.createOscillator(), v = ctx.createGain(), s = ctx.currentTime + i * .09;
    o.frequency.value = hz; v.gain.setValueAtTime(0, s); v.gain.linearRampToValueAtTime(.09, s + .012); v.gain.exponentialRampToValueAtTime(.0008, s + .11);
    o.connect(v).connect(ctx.destination); o.start(s); o.stop(s + .13);
  }
}

function second() {
  const alive = places.alive(performance.now());
  if (!alive && feed.from) feed.from = null;
  if (me.mic && !me.muted && !me.moving && !document.hidden && me.peak < .0004 && performance.now() - me.since > 12_000 && !notice) notice = '마이크에서 소리가 안 들어옵니다. 아래 방 설정에서 다른 마이크를 골라 보세요.';
  else if (me.peak >= .0004 && notice.startsWith('마이크에서')) notice = '';
  apply(); render();
}

// ---------------------------------------------------------------- 연결 점검
const wire = new Map();                                        // ?check 를 붙이면 만남 서버와 주고받은 것을 셉니다
if (query.has('check')) {
  const Real = window.WebSocket;
  window.WebSocket = class extends Real {
    constructor(...a) {
      super(...a); const w = { open: 0, close: '', sent: 0, got: 0, ok: 0, no: '' }; wire.set(String(a[0]), w);
      this.addEventListener('open', () => { w.open++; }); this.addEventListener('close', e => { w.close = String(e.code); });
      this.addEventListener('message', e => { try { const m = JSON.parse(e.data); if (m[0] === 'EVENT') w.got++; else if (m[0] === 'OK') { if (m[2]) w.ok++; else w.no = String(m[3]).slice(0, 60); } else if (m[0] === 'NOTICE' || m[0] === 'CLOSED') w.no = String(m[m.length - 1]).slice(0, 60); } catch { /* 다른 형식 */ } });
    }
    send(d) { const w = wire.get(this.url) || wire.get(this.url.replace(/\/$/, '')); if (w && String(d).startsWith('["EVENT"')) w.sent++; super.send(d); }
  };
}
async function probe() {                                       // 이 인터넷에서 친구와 직접 연결할 수 있는지
  const kinds = new Set(); let pc;
  try {
    pc = new RTCPeerConnection({ iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }, ...config.turn] }); pc.createDataChannel('x');
    const done = new Promise(ok => { pc.onicecandidate = e => { if (!e.candidate) ok(); else if (e.candidate.type) kinds.add(e.candidate.type); }; setTimeout(ok, 5000); });
    await pc.setLocalDescription(await pc.createOffer()); await done;
  } catch (e) { kinds.add(e.name); } finally { pc?.close(); }
  return [...kinds];
}
function report() {                                            // 거리가 어떻게 계산되고 있는지 한눈에 보이게
  const now = performance.now(), sec = n => `${n.toFixed(1)}초`;
  return [`페이지 ${VERSION}, 모드 ${feed.mod || '모름'}`,
    places.alive(now) ? `위치: ${feed.from === 'me' ? '내 컴퓨터에서' : '친구에게서'} ${places.slow ? '로그로' : '작은 파일로'} 받는 중, 마지막 소식 ${sec(places.age(now) / 1000)} 전${feed.from === 'me' && feed.lag > 2 ? `, 게임보다 ${sec(feed.lag)} 늦음` : ''}` : '위치: 받는 것 없음',
    ...[...peers.values()].map(p => `${label(p)}: ${stateOf(p)}${p.heard.d === undefined ? '' : ` (거리 ${p.heard.d.toFixed(1)}, 소리 ${Math.round(loud(p.heard.gain) * 100)}%)`}`)];
}
async function checkup() {
  const out = $('checkout'); put(out, '점검하는 중입니다.');
  const kinds = await probe(), all = Object.values(getRelaySockets()), open = all.filter(w => w.readyState === 1).length;
  const direct = kinds.includes('relay') || kinds.includes('srflx') ? '직접 연결할 수 있는 인터넷입니다.' : '이 인터넷에서는 친구와 직접 연결이 안 될 수 있습니다.';
  put(out, `${report().join('\n')}\n친구를 찾아 주는 서버 ${all.length}곳 중 ${open}곳에 연결됨. ${open ? '' : '인터넷이나 방화벽이 막고 있을 수 있습니다. '}${direct} (${kinds.join(', ') || '없음'})`);
  if (query.has('check')) out.append(document.createElement('br'), [...wire].map(([u, w]) => `${u.replace('wss://', '')} 열림${w.open} 보냄${w.sent} 받아줌${w.ok} 받음${w.got} ${w.close && '끊김' + w.close} ${w.no}`).join(' | '));
}

// ---------------------------------------------------------------- 시작
$('enter').addEventListener('click', () => enter(true));
$('listen').addEventListener('click', () => enter(false));
$('fresh').addEventListener('click', () => { code = newCode(); put($('doorroom'), '들어가면 새 방이 만들어집니다.'); show($('fresh'), false); });
$('mute').addEventListener('click', toggleMute);
$('copy').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(location.href.replace(location.search, '')); put($('copy'), '복사했습니다'); }
  catch { put($('copy'), '주소창의 주소를 복사해 주세요'); }
  setTimeout(() => put($('copy'), '방 링크 복사'), 2000);
});
$('who').addEventListener('change', e => { me.k = e.target.value || null; me.name = me.k ? places.names.get(me.k) || me.name : ''; store.set('me', me.k); store.set('name', me.name); tell('me', hello()); apply(); render(); });
$('gamea').addEventListener('click', () => (saved && !feed.folder ? again() : pick()));
$('gameb').addEventListener('click', () => (feed.folder ? stopFollow() : pick()));
$('max').addEventListener('input', e => changeCfg({ max: +e.target.value }));
$('min').addEventListener('input', e => changeCfg({ min: +e.target.value }));
$('ghosts').addEventListener('change', e => changeCfg({ ghosts: e.target.value }));
$('ghostshear').addEventListener('change', e => changeCfg({ ghostsHear: e.target.checked }));
$('echo').addEventListener('change', e => changeCfg({ echo: e.target.checked }));
$('sides').addEventListener('change', e => { sides = e.target.checked; store.set('sides', sides); apply(); });
$('mic').addEventListener('change', e => changeMic(e.target.value));
$('check').addEventListener('click', checkup);
addEventListener('keydown', e => { if (room && e.code === 'KeyV' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey && document.activeElement?.tagName !== 'SELECT') toggleMute(); });
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', async e => {                          // 폴더를 끌어다 놓아도 됩니다
  e.preventDefault(); const it = e.dataTransfer?.items?.[0]; if (!room || !it?.getAsFileSystemHandle) return;
  const h = await it.getAsFileSystemHandle(); if (h) follow(h);
});
addEventListener('pagehide', () => { room?.leave().catch(() => {}); });
navigator.mediaDevices?.addEventListener?.('devicechange', listMics);
put($('doorroom'), invited ? '친구가 보낸 방으로 들어갑니다.' : known ? '지난번에 쓰던 방으로 들어갑니다.' : '들어가면 새 방이 만들어집니다.');
show($('fresh'), known && !invited);
if (canPick) disk(s => s.get('dir')).then(h => { saved = h || null; }).catch(() => {});

function frame(t) {
  requestAnimationFrame(frame);
  if (me.an) { me.level = me.muted || me.moving ? 0 : level(me.an); me.peak = Math.max(me.peak || 0, me.level); }
  for (const p of peers.values()) {
    p.level = p.an && p.heard.gain > 0 && !p.muted ? level(p.an) : 0;
    if (p.level > .012) p.talk = t;
    const talking = t - p.talk < 260; if (talking !== p.talking) { p.talking = talking; $('friends').querySelector(`[data-id="${CSS.escape(p.id)}"]`)?.classList.toggle('talking', talking); }
  }
  paint($('map'), t, { inside: !!room, me, peers: [...peers.values()], cfg, label, name: me.name || '나', onScreen: (a, b) => onScreen(a, b, a.look) });
}
requestAnimationFrame(frame);

// 문제가 생겼을 때 개발자 도구에서 campfire.state() 로 볼 수 있습니다
window.campfire = {
  state: () => ({ code, me: { k: me.k, name: me.name, muted: me.muted, mic: me.mic, moving: me.moving, open: !!mic?.getAudioTracks().every(t => t.enabled), look: me.pos?.look, level: me.level }, cfg, feed: { ...feed, alive: places.alive(performance.now()), slow: places.slow, age: places.age(performance.now()) }, notice, out: level(meter),
    peers: [...peers.values()].map(p => ({ name: label(p), k: p.k, why: p.heard.why, gain: p.heard.gain, d: p.heard.d, pan: p.pan, now: p.far?.gain.value ?? null, wet: p.wet?.gain.value ?? null, vol: p.vol, state: stateOf(p),
      link: room?.getPeers()[p.id]?.connection?.connectionState })) }),
  // 시험용: 지금 스피커로 나가는 소리에 이 높이(Hz)의 음이 얼마나 들어 있는지
  ears: hz => earsAt.map(a => window.campfire.tone(hz, a)),
  tone(hz, at = meter) {
    if (!at) return 0; const n = at.fftSize, b = new Float32Array(n); at.getFloatTimeDomainData(b);
    let re = 0, im = 0; for (let i = 0; i < n; i++) { const w = .5 - .5 * Math.cos(2 * Math.PI * i / n), a = 2 * Math.PI * hz * i / ctx.sampleRate; re += b[i] * w * Math.cos(a); im += b[i] * w * Math.sin(a); }
    return Math.hypot(re, im) * 4 / n;
  },
};
