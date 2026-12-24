// 시험용 만남 서버 (Nostr 흉내): node relay.mjs 포트
import { createRequire } from 'node:module';
const { WebSocketServer } = createRequire(new URL('../web/', import.meta.url))('ws');
const wss = new WebSocketServer({ port: +process.argv[2], host: '127.0.0.1' }), subs = new Map(), kept = [];
const fits = (f, e) => (!f.kinds || f.kinds.includes(e.kind)) && (!f.since || e.created_at >= f.since) && (!f['#x'] || e.tags.some(t => t[0] === 'x' && f['#x'].includes(t[1])));
wss.on('connection', ws => {
  subs.set(ws, new Map()); ws.on('close', () => subs.delete(ws));
  ws.on('message', raw => {
    const [type, a, ...rest] = JSON.parse(raw);
    if (type === 'REQ') { subs.get(ws).set(a, rest); for (const e of kept) if (rest.some(f => fits(f, e))) ws.send(JSON.stringify(['EVENT', a, e])); ws.send(JSON.stringify(['EOSE', a])); }
    if (type === 'CLOSE') subs.get(ws)?.delete(a);
    if (type === 'EVENT') { ws.send(JSON.stringify(['OK', a.id, true, ''])); for (const [w, m] of subs) for (const [id, fs] of m) if (fs.some(f => fits(f, a))) w.send(JSON.stringify(['EVENT', id, a])); }
  });
});
console.log('relay on', process.argv[2]);
