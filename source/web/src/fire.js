// 모닥불 그림. 불빛이 닿는 데까지가 목소리가 들리는 거리입니다.
const still = matchMedia('(prefers-reduced-motion: reduce)');
const TAU = Math.PI * 2;
const mix = (a, b, k) => a + (b - a) * k;

function dice(n) { return () => { n = (n + 0x6D2B79F5) | 0; let t = Math.imul(n ^ (n >>> 15), 1 | n); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const roll = dice(11);
const GRASS = Array.from({ length: 170 }, () => { const r = Math.sqrt(roll()) * 1.12; return { a: roll() * TAU, r: Math.max(.13, r), s: .6 + roll() * .8, lean: roll() - .5, n: 2 + Math.floor(roll() * 2) }; });
const EDGE = Array.from({ length: 72 }, () => roll() - .5);

// 손으로 그린 듯한 동그라미
function blob(g, x, y, r, seed, wob = .07) {
  const d = dice(seed), n = 11, pts = Array.from({ length: n }, (_, i) => { const a = i / n * TAU, q = r * (1 + (d() - .5) * 2 * wob); return [x + Math.cos(a) * q, y + Math.sin(a) * q]; });
  g.beginPath();
  for (let i = 0; i < n; i++) { const p = pts[i], q = pts[(i + 1) % n], mx = (p[0] + q[0]) / 2, my = (p[1] + q[1]) / 2; if (!i) g.moveTo(mx, my); const w = pts[(i + 2) % n]; g.quadraticCurveTo(q[0], q[1], (q[0] + w[0]) / 2, (q[1] + w[1]) / 2); }
  g.closePath();
}
const seedOf = s => { let h = 7; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) | 0; return h; };

function words(g, text, x, y, size, color, alpha = 1) {
  g.save(); g.globalAlpha = alpha; g.font = `${size}px "Gowun Dodum", "Malgun Gothic", sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.lineJoin = 'round'; g.lineWidth = 5; g.strokeStyle = 'rgba(20,28,26,.85)'; g.strokeText(text, x, y); g.fillStyle = color; g.fillText(text, x, y); g.restore();
}

function flame(g, x, y, h, w, lean, color) {
  g.beginPath(); g.moveTo(x - w, y);
  g.bezierCurveTo(x - w * 1.25, y - h * .42, x - w * .25 + lean * .4, y - h * .55, x + lean, y - h);
  g.bezierCurveTo(x + w * .45 + lean * .4, y - h * .5, x + w * 1.3, y - h * .38, x + w, y);
  g.quadraticCurveTo(x, y + w * .55, x - w, y); g.fillStyle = color; g.fill();
}

function campfire(g, x, y, k, t, loud, lit) {
  g.save(); g.lineCap = 'round';
  for (const [a, b] of [[-1, 1], [1, -1]]) {
    g.strokeStyle = '#1b130d'; g.lineWidth = 11 * k; g.beginPath(); g.moveTo(x - 21 * k * a, y + 9 * k); g.lineTo(x + 19 * k * a, y - 2 * k * b * a + 2 * k); g.stroke();
    g.strokeStyle = lit ? '#6d4526' : '#4a3a2c'; g.lineWidth = 7 * k; g.stroke();
  }
  if (lit) {
    const s = still.matches ? 0 : t / 1000, n = Math.sin(s * 9.1) * .5 + Math.sin(s * 14.7 + 1) * .3, m = Math.sin(s * 6.3 + 2);
    const h = (40 + n * 4 + loud * 46) * k;
    flame(g, x, y + 2 * k, h, 16 * k, m * 4 * k, '#c9481f'); flame(g, x, y + 2 * k, h * .74, 11.5 * k, -m * 3 * k, '#f2a33a'); flame(g, x, y + 2 * k, h * .42, 6.5 * k, m * 2 * k, '#ffe6a6');
  } else {
    g.fillStyle = '#b4512b'; for (const [dx, dy, r] of [[-7, 1, 2.6], [2, 3, 3], [9, 0, 2.2]]) { g.beginPath(); g.arc(x + dx * k, y + dy * k, r * k, 0, TAU); g.fill(); }
    g.strokeStyle = 'rgba(163,179,167,.4)'; g.lineWidth = 2 * k; g.beginPath(); const s = still.matches ? 0 : t / 900;
    for (let i = 0; i <= 14; i++) { const py = y - (8 + i * 3.4) * k, px = x + Math.sin(i * .62 - s) * (1 + i * .42) * k; if (i) g.lineTo(px, py); else g.moveTo(px, py); } g.stroke();
  }
  g.restore();
}

const DEMO = { id: 'demo', demo: true, a: 1, heard: {}, level: 0 };

export function paint(cv, t, v) {
  const dpr = Math.min(2, devicePixelRatio || 1), W = cv.clientWidth, H = cv.clientHeight; if (!W || !H) return;
  if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
  const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
  const cx = W / 2, cy = H / 2, R = Math.min(W, H) / 2 * .92, k = Math.max(.72, Math.min(1.15, R / 250)), lit = !v.me.muted, s = still.matches ? 0 : t / 1000;
  const waver = still.matches ? 1 : 1 + Math.sin(s * 7.3) * .02 + Math.sin(s * 11.9) * .015, power = (lit ? 1 : .42) * waver;

  // 불빛
  const light = g.createRadialGradient(cx, cy, 0, cx, cy, R);
  light.addColorStop(0, `rgba(250,178,82,${.62 * power})`); light.addColorStop(.22, `rgba(214,133,56,${.44 * power})`); light.addColorStop(.6, `rgba(128,92,48,${.26 * power})`); light.addColorStop(1, 'rgba(60,62,46,0)');
  g.fillStyle = light; g.beginPath(); g.arc(cx, cy, R, 0, TAU); g.fill();

  // 불빛에 드러나는 풀
  g.lineCap = 'round';
  for (const b of GRASS) {
    const glow = Math.max(0, 1 - b.r), x = cx + Math.cos(b.a) * b.r * R, y = cy + Math.sin(b.a) * b.r * R;
    g.strokeStyle = `rgba(${mix(70, 38, glow)},${mix(90, 30, glow)},${mix(78, 16, glow)},${mix(.5, .62, glow)})`; g.lineWidth = 1.7 * k;
    for (let i = 0; i < b.n; i++) { const o = (i - (b.n - 1) / 2) * 5 * b.s * k; g.beginPath(); g.moveTo(x + o * .4, y); g.quadraticCurveTo(x + o * .7, y - 6 * b.s * k, x + o * 1.5 + b.lean * 5 * k, y - 11 * b.s * k); g.stroke(); }
  }

  // 들리는 거리의 끝
  g.strokeStyle = 'rgba(163,179,167,.42)'; g.lineWidth = 1.6; g.setLineDash([7, 8]); g.beginPath();
  EDGE.forEach((e, i) => { const a = i / EDGE.length * TAU, q = R + e * 3; if (i) g.lineTo(cx + Math.cos(a) * q, cy + Math.sin(a) * q); else g.moveTo(cx + Math.cos(a) * q, cy + Math.sin(a) * q); });
  g.closePath(); g.stroke(); g.setLineDash([]);

  // 친구들
  let list = v.peers;
  if (!v.inside) {                                             // 들어오기 전: 멀어질수록 작게 들린다는 걸 보여 줍니다
    const q = still.matches ? .45 : .62 - Math.cos(s * .55) * .5, gain = Math.max(0, Math.min(1, 1 - (q - .09) / .91));
    DEMO.x = Math.cos(-.55) * q * R; DEMO.y = Math.sin(-.55) * q * R; DEMO.heard = { gain }; DEMO.sx = DEMO.x; DEMO.sy = DEMO.y; DEMO.text = gain > 0 ? `들림 ${Math.round(gain * 100)}%` : '안 들림'; list = [DEMO];
  }
  const seated = list.filter(p => !p.demo && p.heard.gain > 0 && p.heard.d === undefined), spots = [], size = 19 * k;
  for (const p of list) {
    p.want = null;
    if (p.demo) p.want = [p.x, p.y];
    else if (p.heard.d !== undefined && p.heard.gain > 0) { const o = v.onScreen(v.me.pos, p.pos), u = R / v.cfg.max; p.want = [o[0] * u, o[1] * u]; }
    else if (p.heard.gain > 0) { const i = seated.indexOf(p), a = -Math.PI / 2 + (i + .5) / Math.max(1, seated.length) * TAU; p.want = [Math.cos(a) * R * .44, Math.sin(a) * R * .44]; }
    if (p.want && !p.demo) spots.push(p);
  }
  // 바로 옆에 있어도 불이나 다른 친구를 가리지 않게 조금 벌려 놓습니다
  for (let pass = 0; pass < 6 && spots.length; pass++) {
    for (const p of spots) { const w = p.want, q = Math.hypot(w[0], w[1]), near = size * 3.6; if (q < near) { const a = q > 1 ? Math.atan2(w[1], w[0]) : (p.n || 0) * 2.4; w[0] = Math.cos(a) * near; w[1] = Math.sin(a) * near; } }
    for (let i = 0; i < spots.length; i++) for (let j = i + 1; j < spots.length; j++) {
      const a = spots[i].want, b = spots[j].want, dx = b[0] - a[0], dy = b[1] - a[1], q = Math.hypot(dx, dy), gap = size * 3.1; if (q >= gap) continue;
      const t2 = q > 1 ? Math.atan2(dy, dx) : (i + 1) * 1.9, m = (gap - q) / 2; a[0] -= Math.cos(t2) * m; a[1] -= Math.sin(t2) * m; b[0] += Math.cos(t2) * m; b[1] += Math.sin(t2) * m;
    }
  }
  for (const p of list) {
    const want = p.want;
    if (want) { if (p.sx === undefined || !(p.a > .02)) { p.sx = want[0]; p.sy = want[1]; } const f = still.matches ? 1 : .16; p.sx = mix(p.sx, want[0], f); p.sy = mix(p.sy, want[1], f); }
    p.a = p.demo ? 1 : mix(p.a || 0, want ? 1 : 0, .14);
    if (!(p.a > .02)) continue;
    const gain = p.heard.gain, x = cx + p.sx, bob = p.pos?.g && !still.matches ? Math.sin(s * 2.1 + p.n) * 4 : 0, y = cy + p.sy + bob, r = size, dim = mix(.5, 1, gain);
    g.save(); g.globalAlpha = p.a;
    if (t - p.talk < 700 && !p.demo) for (let i = 0; i < 2; i++) { const q = still.matches ? .4 + i * .3 : ((t / 700 + i * .5) % 1); g.strokeStyle = `rgba(255,217,138,${(1 - q) * .85})`; g.lineWidth = 2.4; blob(g, x, y, r + 5 + q * 17 * k, seedOf(p.id) + i, .05); g.stroke(); }
    const ghost = !!p.pos?.g, c = ghost ? [159, 208, 220] : [239, 230, 207];
    blob(g, x, y, r, seedOf(p.id)); const dark = ghost ? [34, 58, 66] : [96, 62, 30]; g.fillStyle = `rgb(${c.map((n, i) => Math.round(n * dim + dark[i] * (1 - dim))).join(',')})`; g.fill(); g.lineWidth = 3; g.strokeStyle = '#17120d'; g.stroke();
    const name = p.demo ? '친구' : v.label(p);
    g.fillStyle = '#201811'; g.font = `${Math.round(19 * k)}px "Gowun Dodum", "Malgun Gothic", sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(/^친구 \d+$/.test(name) ? String(p.n) : [...name][0] || '?', x, y + 1);
    g.restore();
    words(g, name, x, y + r + 14 * k, Math.round(16 * k), ghost ? '#c3e3ec' : '#efe6cf', p.a * mix(.65, 1, gain));
    if (p.demo) words(g, p.text, x, y + r + 34 * k, Math.round(14.5 * k), '#ffd98a', .95);
  }

  campfire(g, cx, cy, k * 1.05, t, Math.min(1, (v.me.level || 0) * 7), lit);
  words(g, v.name, cx, cy + 34 * k, Math.round(17 * k), '#ffe6b0');
}
