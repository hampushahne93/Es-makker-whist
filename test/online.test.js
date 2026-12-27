// Spelar ett helt parti över nätet: tre personer, en hoppar in mitt i, en tappar kontakten.
import assert from 'assert'; import { spawn } from 'child_process'; import WebSocket from 'ws'; import { BIDS, callable, suit } from '../server/rules.js';
const srv = spawn('node', ['server/index.js'], { env: { ...process.env, PORT: 3999, FAST: 60 }, stdio: 'inherit' }); await new Promise(r => setTimeout(r, 700));
const seenPhases = new Set(), kinds = new Set();
const mk = name => new Promise(res => { const ws = new WebSocket('ws://localhost:3999/ws'), c = { name, ws, S: null }; c.send = o => ws.send(JSON.stringify(o)); ws.on('open', () => res(c));
  ws.on('message', d => { const m = JSON.parse(d); if (m.t === 'you') Object.assign(c, { token: m.token, code: m.code }); if (m.t === 'error') c.err = m; if (m.t !== 'state') return; c.S = m; seenPhases.add(m.phase); if (m.high) kinds.add(BIDS[m.high.bid].k);
    assert.equal(m.hand.length, m.seats[m.me].count); assert(!('hand' in m.seats[0]), 'andras kort läcker inte'); if (m.called != null && !m.shown && m.sides && !m.hand.includes(m.called) && m.phase === 'play') assert(m.sides.includes(null), 'makkern är hemlig');
    if (m.phase === 'score') c.send({ t: 'ready' }); if (m.turn !== m.me) return;
    if (m.phase === 'bid') { c.send({ t: 'bid', bid: -5 }); c.send({ t: 'bid', bid: m.min < 5 && Math.random() < .8 ? m.min + (Math.random() * 3 | 0) : null }); }
    else if (m.phase === 'call') { const k = BIDS[m.high.bid].k, t = k === 'alm' ? 1 : k === 'gode' ? 2 : null; c.send({ t: 'call', suit: 1, card: 3 }); c.send({ t: 'call', suit: 1, card: callable(m.hand, k, t)[0] }); }
    else if (m.phase === 'trump') c.send({ t: 'trump', suit: (suit(m.called) + 1) % 4 }); else if (m.phase === 'flip') c.send({ t: 'flip', take: Math.random() < .5 });
    else if (m.phase === 'swap') c.send({ t: 'swap', cards: m.must || Math.random() < .5 ? m.hand.filter(x => x !== m.called).slice(0, 3) : [] }); else if (m.phase === 'play') { assert(m.legal.length); c.send({ t: 'play', card: m.legal[Math.random() * m.legal.length | 0] }); } }); });
const until = async (f, ms = 60000) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) throw Error('timeout ' + f); await new Promise(r => setTimeout(r, 5)); } };
try {
  const a = await mk('Hampus'); a.send({ t: 'create', name: 'Hampus', char: 'm1', level: 'normal', rounds: 16 }); await until(() => a.S);
  const b = await mk('Kalle'); b.send({ t: 'join', name: 'Kalle', char: 'm3', code: a.code.toLowerCase() }); await until(() => a.S.seats.length === 2);
  const x = await mk('Fel'); x.send({ t: 'join', name: 'x', code: 'NOPE1' }); await until(() => x.err); x.ws.close();
  b.send({ t: 'start' }); await new Promise(r => setTimeout(r, 50)); assert.equal(a.S.phase, 'lobby', 'bara värden startar'); a.send({ t: 'start' }); await until(() => a.S.round === 2 && a.S.phase === 'play');
  const e = await mk('Lisa'); e.send({ t: 'join', name: 'Lisa', char: 'f1', code: a.code }); await until(() => e.S); assert(e.S.me >= 2, 'tog över en bot'); console.log('Lisa hoppade in i giv', e.S.round + 1);
  const f = await mk('Olle'); f.send({ t: 'join', name: 'Olle', char: 'm4', code: a.code }); await until(() => f.S); const g = await mk('Pia'); g.send({ t: 'join', name: 'Pia', char: 'f4', code: a.code }); await until(() => g.err); assert(/fullt/.test(g.err.msg));
  b.ws.close(); await until(() => a.S.seats[1].bot); const b2 = await mk('Kalle'); b2.send({ t: 'join', name: 'Kalle', char: 'm3', code: a.code, token: b.token }); await until(() => b2.S); assert.equal(b2.S.me, 1, 'fick tillbaka sin plats');
  await until(() => a.S.phase === 'end', 120000); assert.equal(a.S.history.length, 16); assert.equal(a.S.seats.reduce((q, s) => q + s.score, 0), 0); console.log('helt parti klart:', a.S.seats.map(z => z.name + ' ' + z.score).join(', ')); console.log('faser', [...seenPhases].join(' '), '| bud', [...kinds].join(' '));
  a.send({ t: 'start' }); await until(() => a.S.round === 0 && a.S.phase !== 'end'); console.log('nytt parti ok');
} finally { srv.kill(); } process.exit(0);
