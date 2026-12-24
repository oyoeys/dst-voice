// 누가 누구를 얼마나 크게 듣는지 정하는 계산. 화면이나 네트워크와 상관없는 부분만 모았습니다.

export const DEFAULTS = { min: 3, max: 35, ghosts: 'near', ghostsHear: false, echo: false };
export const FEED_LOST = 10_000;   // 이 시간(ms) 동안 위치가 안 오면 모두 들리게 합니다
export const HOLD = 20_000;        // 게임에서 안 보이는 사람의 마지막 위치를 이만큼 기억합니다 (동굴을 오가는 시간)

const num = (v, d) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const word = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');

export function cleanCfg(c) {
  const o = c && typeof c === 'object' ? c : {};
  const min = clamp(num(o.min, DEFAULTS.min), 0, 100);
  return { min, max: clamp(num(o.max, DEFAULTS.max), min + 1, 300), ghosts: o.ghosts === 'all' ? 'all' : 'near',
    ghostsHear: o.ghostsHear === true, echo: o.echo === true };
}

// 게임 로그 한 줄(또는 친구가 보내 준 같은 내용)을 믿을 수 있는 모양으로 바꿉니다
export function cleanMsg(m) {
  if (!m || typeof m !== 'object' || m.v !== 1) return null;
  const w = word(m.w, 40); if (!w) return null;
  if (Array.isArray(m.p)) {
    const p = [];
    for (const a of m.p.slice(0, 64)) {
      if (!Array.isArray(a)) continue;
      const id = word(a[0], 40), x = num(a[1], null), z = num(a[2], null);
      if (id && x !== null && z !== null) p.push([id, x, z, a[3] === 1 ? 1 : 0]);
    }
    return { v: 1, w, c: m.c === 1 ? 1 : 0, p };
  }
  if (Array.isArray(m.n)) {
    const n = [];
    for (const a of m.n.slice(0, 64)) {
      if (Array.isArray(a) && word(a[0], 40) && typeof a[1] === 'string' && /^[0-9a-f]*$/.test(a[1])) n.push([a[0].slice(0, 40), a[1].slice(0, 400)]);
    }
    return { v: 1, w, n };
  }
  return null;
}

export function unhex(h) {
  const b = new Uint8Array(h.length >> 1);
  for (let i = 0; i < b.length; i++) b[i] = parseInt(h.substr(i * 2, 2), 16);
  return new TextDecoder().decode(b);
}

// 게임 속 사람들의 위치
export class Places {
  constructor() { this.who = new Map(); this.names = new Map(); this.last = new Map(); this.heard = -Infinity; }

  take(m, now) {
    this.heard = now;
    const kept = this.last.get(m.w) || {};
    if (m.n) {
      kept.n = m;
      for (const [id, h] of m.n) this.names.set(id, unhex(h) || id);
    } else {
      kept.p = m;
      const here = new Set();
      for (const [id, x, z, g] of m.p) { here.add(id); this.who.set(id, { w: m.w, c: m.c, x, z, g: g === 1, gone: 0 }); }
      for (const [id, q] of this.who) if (q.w === m.w && !here.has(id) && !q.gone) q.gone = now;
    }
    this.last.set(m.w, kept);
  }

  alive(now) { return now - this.heard < FEED_LOST; }

  at(id, now) {
    if (!id || !this.alive(now)) return null;
    const q = this.who.get(id);
    return !q || (q.gone && now - q.gone > HOLD) ? null : q;
  }

  // 지금 게임 안에 있는 사람들
  online(now) { return this.alive(now) ? [...this.who.keys()].filter(id => this.at(id, now)) : []; }

  // 늦게 들어온 친구에게 한 번에 보내 줄 내용
  snapshot() { return [...this.last.values()].flatMap(k => [k.n, k.p].filter(Boolean)); }
}

// me가 other의 목소리를 듣는 크기(0~1)와 그 이유
export function hear(me, other, cfg) {
  if (!me || !other) return { gain: 1, why: 'free' };
  if (me.g !== other.g && !(me.g && cfg.ghostsHear)) return { gain: 0, why: other.g ? 'ghost' : 'alive' };
  if (me.g && other.g && cfg.ghosts === 'all') return { gain: 1, why: 'ghosts' };
  if (me.w !== other.w) return { gain: 0, why: other.c && !me.c ? 'cave' : me.c && !other.c ? 'surface' : 'elsewhere' };
  const d = Math.hypot(me.x - other.x, me.z - other.z);
  const gain = d <= cfg.min ? 1 : d >= cfg.max ? 0 : 1 - (d - cfg.min) / (cfg.max - cfg.min);
  return { gain, d, why: gain > 0 ? 'near' : 'far' };
}

// 게임의 기본 카메라 방향(45도)에서 본 화면 위치: [오른쪽, 아래쪽]
const S = Math.SQRT1_2;
export const onScreen = (me, other) => { const dx = other.x - me.x, dz = other.z - me.z; return [(dz - dx) * S, (dx + dz) * S]; };
