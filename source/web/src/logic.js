// 누가 누구를 얼마나 크게 듣는지 정하는 계산. 화면이나 네트워크와 상관없는 부분만 모았습니다.

export const DEFAULTS = { min: 3, max: 35, ghosts: 'near', ghostsHear: false, echo: false };
export const FEED_LOST = 10_000;   // 이 시간(ms) 동안 위치가 안 오면 모두 들리게 합니다
export const LOG_LOST = 90_000;    // 로그로 받을 때는 한참 늦게 올 수 있어서 더 기다립니다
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
  const more = {};                                              // 모드 1.1.0부터: r 켠 시각, s 순서, t 적은 시각. slow는 로그에서 읽었다는 표시
  for (const k of ['r', 's', 't']) if (Number.isSafeInteger(m[k]) && m[k] >= 0) more[k] = m[k];
  if (m.slow === 1) more.slow = 1;
  if (Array.isArray(m.p)) {
    const p = [];
    for (const a of m.p.slice(0, 64)) {
      if (!Array.isArray(a)) continue;
      const id = word(a[0], 40), x = num(a[1], null), z = num(a[2], null);
      if (id && x !== null && z !== null) p.push([id, x, z, a[3] === 1 ? 1 : 0]);
    }
    return { v: 1, w, c: m.c === 1 ? 1 : 0, p, ...more };
  }
  if (Array.isArray(m.n)) {
    const n = [];
    for (const a of m.n.slice(0, 64)) {
      if (Array.isArray(a) && word(a[0], 40) && typeof a[1] === 'string' && /^[0-9a-f]*$/.test(a[1])) n.push([a[0].slice(0, 40), a[1].slice(0, 400)]);
    }
    return { v: 1, w, n, ...more, ...(word(m.m, 12) ? { m: word(m.m, 12) } : {}) };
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
  constructor() { this.who = new Map(); this.names = new Map(); this.last = new Map(); this.heard = this.until = -Infinity; this.slow = false; }

  // 새 소식이면 true. 이미 받았거나 더 오래된 것이면 버리고 false
  take(m, now) {
    const kept = this.last.get(m.w) || {}, old = m.n ? kept.n : kept.p;
    if (old?.r !== undefined && m.r !== undefined && (m.r < old.r || (m.r === old.r && m.s <= old.s))) return false;
    this.until = now + (m.slow ? LOG_LOST : FEED_LOST); this.slow = m.slow === 1;
    if (m.p) this.heard = now;
    if (m.n) {
      kept.n = m;
      for (const [id, h] of m.n) this.names.set(id, unhex(h) || id);
    } else {
      kept.p = m; kept.at = now;
      const here = new Set();
      for (const [id, x, z, g] of m.p) { here.add(id); this.who.set(id, { w: m.w, c: m.c, x, z, g: g === 1, gone: 0 }); }
      for (const [id, q] of this.who) if (q.w === m.w && !here.has(id) && !q.gone) q.gone = now;
    }
    this.last.set(m.w, kept);
    return true;
  }

  alive(now) { return now < this.until; }
  age(now) { return now - this.heard; }                       // 마지막 위치를 받은 지 얼마나 됐는지

  // 사람이 있는 세계는 적어도 1초에 한 번 소식이 옵니다. 조용해진 세계는 닫힌 것으로 봅니다
  open(w, now) { const k = this.last.get(w); return !!k?.p && now - k.at <= (k.p.slow ? LOG_LOST : HOLD); }

  at(id, now) {
    if (!id || !this.alive(now)) return null;
    const q = this.who.get(id);
    return !q || (q.gone && now - q.gone > HOLD) || !this.open(q.w, now) ? null : q;
  }

  // 지금 게임 안에 있는 사람들
  online(now) { return this.alive(now) ? [...this.who.keys()].filter(id => this.at(id, now)) : []; }

  // 늦게 들어온 친구에게 한 번에 보내 줄 내용
  snapshot(now) { return [...this.last].filter(([w]) => this.open(w, now)).flatMap(([, k]) => [k.n, k.p].filter(Boolean)); }
}

// 화면의 %를 실제 소리에 곱할 값으로. 귀는 소리가 웬만큼 줄어야 작아졌다고 느끼므로, %를 그대로 곱하면 멀어져도 티가 잘 안 납니다.
export const loud = gain => gain * gain;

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
