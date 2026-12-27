import assert from 'assert'; import * as R from '../server/rules.js'; import { Room } from '../server/room.js';
const c = R.card, J = 52, idx = (k, n) => R.BIDS.findIndex(b => b.k === k && (n == null || b.n === n));
assert.equal(R.makeDeck().length, 55);
// budordning
assert(idx('alm', 7) === 0 && idx('vip', 7) < idx('gode', 7) && idx('gode', 7) < idx('halve', 7) && idx('halve', 7) < idx('alm', 8));
assert(idx('alm', 9) < idx('sol') && idx('sol') < idx('vip', 9)); assert(idx('alm', 10) < idx('rensol') && idx('rensol') < idx('vip', 10)); assert(idx('alm', 12) < idx('openren') && idx('openren') < idx('vip', 12));
// stick
const tr = (...x) => x.map((card, seat) => ({ seat, card }));
assert.equal(R.trickWinner(tr(c(1, 5), c(1, 9), c(0, 14), c(1, 7))), 1); assert.equal(R.trickWinner(tr(c(1, 5), c(1, 9), c(0, 2), c(1, 14)), 0), 2);
assert.equal(R.trickWinner(tr(J, J + 1, c(0, 14), c(1, 14)), 0), 0, 'utspelad joker vinner'); assert.equal(R.trickWinner(tr(c(1, 2), J, J + 1, J + 2)), 0, 'joker är annars värdelös');
assert.equal(R.trickWinner(tr(c(1, 14), c(1, 2), c(0, 9), c(3, 9)), null, true), 1, 'ess lågt i sol');
// lägga kort
assert.deepEqual(R.legalCards([c(1, 3), c(1, 14), c(0, 5)], tr(c(1, 9)), c(1, 14)), [c(1, 14)], 'ropat ess måste fram');
assert.deepEqual(R.legalCards([c(1, 3), c(1, 14), c(0, 5)], [], c(1, 14)), [c(1, 14), c(0, 5)]); assert.deepEqual(R.legalCards([J, c(0, 5)], [], null, true), [c(0, 5)], 'joker får inte börja givet');
assert.deepEqual(R.legalCards([J, c(0, 5)], tr(c(0, 9))), [c(0, 5)]); assert.equal(R.legalCards([J, c(0, 5)], tr(J + 1)).length, 2);
// ropa
assert.deepEqual(R.callable([c(0, 14)], 'alm', 1), [c(0, 14), c(2, 14), c(3, 14)]); assert.deepEqual(R.callable([c(0, 14)], 'halve', null), [c(1, 14), c(2, 14), c(3, 14)]);
assert(R.callable([c(0, 14), c(2, 14), c(3, 14)], 'alm', 1).includes(c(0, 13)));
// poäng
const B = (k, n) => R.BIDS[idx(k, n)];
assert.deepEqual(R.score(B('alm', 8), 0, 2, 10), [60, -60, 60, -60]); assert.deepEqual(R.score(B('halve', 8), 0, 2, 8), [40, -40, 40, -40]); assert.deepEqual(R.score(B('alm', 9), 1, 3, 7), [80, -80, 80, -80]);
assert.deepEqual(R.score(B('alm', 7), 0, null, 7), [30, -10, -10, -10]); assert.deepEqual(R.score(B('sol'), 1, null, 1), [-50, 150, -50, -50]); assert.deepEqual(R.score(B('rensol'), 1, null, 1), [200, -600, 200, 200]); assert.equal(R.base(13), 640);
// bottar mot varandra: hela rummet körs utan väntetider
const G = +process.argv[2] || 30;
for (const level of ['easy', 'normal', 'hard']) {
  const r = new Room('TEST1', { solo: true, level, rounds: 16 }, () => {}), stat = {}; let pass = 0, deals = 0, max = 0; r.push = ev => { if (ev?.allPass) pass++; if (ev?.k === 'score') { const h = r.history.at(-1), k = R.BIDS[h.bid].k + (process.argv[3] ? R.BIDS[h.bid].n ?? '' : ''); (stat[k] ??= [0, 0])[0]++; if (h.made) stat[k][1]++; assert.equal(h.pts.reduce((a, b) => a + b), 0); if (!r.low) { assert.equal(r.seats.reduce((a, s) => a + s.tricks, 0), 13); } if (r.contract.n >= 11) stat.hog = (stat.hog || 0) + 1; } };
  const Q = []; r.later = (n, ms, fn) => { Q.push(fn); }; r.stop = () => {}; r.host = 'x'; r.start('x'); r.rounds = 1e9; let g = 0;
  while (deals < (level === 'hard' ? Math.ceil(G / 2) : G)) { const f = Q.shift(); assert(f, 'spelet stannade i ' + r.phase); if (r.phase === 'score') { deals++; } const t = performance.now(); f(); max = Math.max(max, performance.now() - t); if (++g > 1e6) throw Error('slinga'); const all = [...r.seats.flatMap(s => s.hand), ...r.cat, ...r.played, ...r.trick.map(t => t.card)]; assert.equal(new Set(all).size, 55); assert.equal(all.length, 55); }
  console.log(level.padEnd(7), 'omgivningar', pass, Object.entries(stat).map(([k, v]) => Array.isArray(v) ? `${k} ${v[1]}/${v[0]}` : `${k} ${v}`).join('  '), 'längsta tanke', max.toFixed(0) + ' ms');
}
console.log('regler ok');
