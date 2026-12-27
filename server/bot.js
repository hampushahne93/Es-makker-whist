// Bottarna ser bara det som en spelare vid bordet kan se. De tänker sig möjliga händer hos de andra,
// spelar klart given många gånger och väljer det som går bäst i snitt.
import { BIDS, JOKER, KLOVER, N, base, callable, card, legalCards, lowRank, makeDeck, rank, shuffle, strength, suit, trickWinner } from './rules.js';
const LEVEL = { easy: { sims: 8, ms: 25, slip: .2, bid: 24 }, normal: { sims: 80, ms: 110, slip: .03, bid: 110 }, hard: { sims: 500, ms: 220, slip: 0, bid: 300 } };
const lv = l => LEVEL[l] ?? LEVEL.normal;

const suitVal = (h, s) => { let v = 0; for (const c of h) if (suit(c) === s) v += 2.4 + Math.max(0, rank(c) - 8) * .45; return v; };
export function bestTrump(h, not = -1) { let b = -1, bv = -1; for (let s = 0; s < 4; s++) { if (s === not) continue; const v = suitVal(h, s); if (v > bv) { bv = v; b = s; } } return b; }
function pickCall(h, kind, trump) {
  const L = callable(h, kind, trump); let b = L[0], bv = -99;
  for (const c of L) { const s = suit(c), n = h.filter(x => suit(x) === s).length; let v = h.includes(c) ? -20 : -n * .6; if (n === 0) v -= 1; if (rank(c) === 14 && h.includes(card(s, 13))) v += 1.6; if (s === trump) v += .8; if (v > bv) { bv = v; b = c; } } return b;
}
function keepVal(c, h, trump, called, low) {
  if (c === called) return 99;
  if (low) { if (c > 51) return 8; let under = 0; for (const x of h) if (suit(x) === suit(c) && lowRank(x) < lowRank(c)) under++; return 14 - lowRank(c) + under * 2.2; }
  if (c > 51) return 18; const s = suit(c), r = rank(c), n = h.filter(x => suit(x) === s).length;
  if (s === trump) return 16 + r; if (r === 14) return 22; if (r === 13) return n > 1 ? 15 : 9; if (r === 12) return n > 2 ? 10 : 6; return r * .35 + n * .7;
}
const worst = (h, trump, called, low) => h.map(c => [keepVal(c, h, trump, called, low), c]).sort((a, b) => a[0] - b[0]).slice(0, 3);
const swapped = (h, cat, trump, called, low) => { const out = worst(h, trump, called, low).map(x => x[1]); return h.filter(c => !out.includes(c)).concat(cat); };

// ---- snabbt, vettigt spel i provspelen
function policy(L, trick, me, side, x) {
  const n = L.length; if (n === 1) return L[0]; const low = x.sol, R = low ? lowRank : rank, trump = x.trump, last = trick.length === N - 1;
  if (!trick.length) {
    if (low) { let b = L[0], bv = 99; for (const c of L) { const v = c > 51 ? 50 : R(c); if (v < bv) { bv = v; b = c; } } return b; }
    let b = L[0], bv = -99; for (const c of L) { let v; const s = suit(c), r = rank(c); if (s === JOKER) v = 11; else if (s === trump) v = side[me] ? (r >= 12 ? 16 + r * .1 : 8) : (r === 14 ? 9 : 1); else v = r === 14 ? 14 : r === 13 ? 6 : 5 - r * .2; if (v > bv) { bv = v; b = c; } } return b;
  }
  const led = suit(trick[0].card), joker = led === JOKER; let top = joker ? 999 : 0, w = trick[0].seat; if (!joker) for (const t of trick) { const s = strength(t.card, led, trump, low); if (s > top) { top = s; w = t.seat; } }
  let wl = null, wls = 1e9, wh = null, whs = -1, ll = null, llv = 1e9, lh = null, lhv = -1;
  for (const c of L) { const s = joker ? 0 : strength(c, led, trump, low), v = c > 51 ? (low ? 5 : 15.5) : R(c) + (trump === suit(c) ? 14 : 0); if (s > top) { if (s < wls) { wls = s; wl = c; } if (s > whs) { whs = s; wh = c; } } else { if (v < llv) { llv = v; ll = c; } if (v > lhv) { lhv = v; lh = c; } } }
  if (low) {
    if (me === x.decl) return lh ?? (last ? wh : wl);
    const played = trick.some(t => t.seat === x.decl); if (played && w === x.decl) return lh ?? wl; return played ? wh ?? lh : ll ?? wl;
  }
  const mate = side[w] === side[me]; if (wl == null) return ll; if (mate && (last || top % 100 >= 12 || top > 100)) return ll ?? wl;
  if (last || wls > 100) return wl; return whs >= 13 ? wh : ll ?? wl;
}
function playout(H, trick, turn, side, tricks, x, first, forced) {
  const T = tricks.slice(); trick = trick.slice();
  while (true) {
    const h = H[turn]; if (!h.length) return T; let c;
    if (forced != null) { c = forced; forced = null; } else c = policy(legalCards(h, trick, x.called, first), trick, turn, side, x);
    h.splice(h.indexOf(c), 1); trick.push({ seat: turn, card: c });
    if (trick.length === N) { turn = trickWinner(trick, x.trump, x.sol); T[turn]++; trick = []; first = false; if (x.sol && turn === x.decl && T[turn] > x.max) return T; } else turn = (turn + 1) % N;
  }
}
const sum = (T, side) => T[0] * side[0] + T[1] * side[1] + T[2] * side[2] + T[3] * side[3];

// ---- budet: provspela varje sorts bud med samma tänkta händer
// v = { me, hand, dealer }, min = lägsta tillåtna bud (index i BIDS)
export function botBid(v, min, level) {
  const L = lv(level), h = v.hand, me = v.me, U = makeDeck().filter(c => !h.includes(c)), lead = (v.dealer + 1) % N, R = { alm: [], vip: [], gode: [], halve: [], sans: [] }, sols = [0, 0], t0 = performance.now();
  const t = bestTrump(h), cAlm = pickCall(h, 'alm', t), cGode = pickCall(h, 'gode', KLOVER), cAny = pickCall(h, 'sans', null), cHalve = pickCall(h, 'halve', null);
  const danger = [0, 1, 2, 3].reduce((a, s) => { const q = h.filter(c => suit(c) === s).map(lowRank).sort((a, b) => a - b); return a + q.reduce((z, r, i) => z + Math.max(0, r - 3 - i * 2.6), 0); }, 0), trySol = danger < 26;
  let sims = 0; for (; sims < L.bid; sims++) {
    if (sims > 15 && performance.now() - t0 > L.ms * 1.6) break; shuffle(U); const D = []; let k = 0; for (let i = 0; i < N; i++) D.push(i === me ? h : U.slice(k, k += 13)); const cat = U.slice(39);
    const run = (kind, trump, called, who) => { const H = D.map(q => q.slice()); H[who] = swapped(H[who], cat, trump, called, false); const p = H.findIndex(q => q.includes(called)), side = [0, 0, 0, 0]; side[me] = 1; if (p >= 0) side[p] = 1; const T = playout(H, [], lead, side, [0, 0, 0, 0], { trump, called, decl: me }, true); R[kind].push([sum(T, side), p < 0 || p === me]); };
    run('alm', t, cAlm, me); if (t !== KLOVER || cGode !== cAlm) run('gode', KLOVER, cGode, me); else R.gode.push(R.alm.at(-1)); run('sans', null, cAny, me);
    { const q = D.findIndex(z => z.includes(cHalve)), who = q < 0 ? me : q; run('halve', bestTrump(D[who], suit(cHalve)), cHalve, who); }
    { let tr = null; for (let i = 0; i < 3; i++) { if (cat[i] > 51) { tr = null; continue; } tr = suit(cat[i]); if (i === 2 || wantFlip(h, tr, i)) break; } run('vip', tr, cAny, me); }
    if (trySol) for (const max of [1, 0]) { const H = D.map(q => q.slice()); H[me] = swapped(H[me], cat, null, null, true); const side = [0, 0, 0, 0]; side[me] = 1; if (playout(H, [], lead, side, [0, 0, 0, 0], { sol: true, trump: null, called: null, decl: me, max }, true)[me] <= max) sols[1 - max]++; }
  }
  let best = null, bv = level === 'easy' ? 0 : 2; const avg = {};
  for (let i = min; i < BIDS.length; i++) {
    const b = BIDS[i]; let e = 0;
    if (b.sol) { if (!trySol) continue; const p = sols[1 - b.max] / sims - (b.open ? .24 : .13); e = 3 * b.pay * (p - 2.3 * (1 - p)); }
    else { const m = base(b.n) * (b.k === 'alm' ? 1 : 2); for (const [T, alone] of R[b.k]) { const d = T - b.n - .35; e += (alone ? 3 : 1) * m * (d >= -.4 ? 1 + d : 1.35 * d); } e /= R[b.k].length; }
    if (e > bv) { bv = e; best = i; }
  }
  if (best != null && Math.random() < L.slip) return null; return best;
}
export const wantFlip = (h, s, i) => suitVal(h, s) >= [13, 10.5, 0][i];
// v = { hand, kind, trump, called, low }
export function botCall(v) { const trump = v.kind === 'alm' ? bestTrump(v.hand) : v.kind === 'gode' ? KLOVER : null; return { trump, card: pickCall(v.hand, v.kind, trump) }; }
export function botSwap(v) { const w = worst(v.hand, v.trump, v.called, v.low); return v.must || w.reduce((a, x) => a + x[0], 0) < (v.low ? 27 : 24) ? w.map(x => x[1]) : []; }

// ---- kortspelet
function sample(v, U, x) {
  let best = null, bs = -1e9; const tries = v.first && !v.played.length ? 3 : 2;
  for (let a = 0; a < tries; a++) {
    shuffle(U); const H = []; let k = 0; for (let i = 0; i < N; i++) { if (i === v.me) H.push(v.hand); else if (v.open && i === x.decl) H.push(v.open); else H.push(U.slice(k, k += v.counts[i])); } const spare = U.slice(k); let bad = 0;
    const fixed = i => i === v.me || v.open && i === x.decl, ok = (i, c) => c > 51 || !(v.voids[i] & 1 << suit(c));
    for (let i = 0; i < N; i++) if (!fixed(i) && v.voids[i]) for (let q = 0; q < H[i].length; q++) { const c = H[i][q]; if (ok(i, c)) continue; let done = false; for (let z = 0; z < spare.length && !done; z++) if (ok(i, spare[z])) { H[i][q] = spare[z]; spare[z] = c; done = true; } for (let o = 0; o < N && !done; o++) if (o !== i && !fixed(o) && ok(o, c)) for (let z = 0; z < H[o].length; z++) if (ok(i, H[o][z])) { H[i][q] = H[o][z]; H[o][z] = c; done = true; break; } if (!done) bad++; }
    // vet alla vem makkern är ska det ropade kortet sitta där
    if (v.partner != null && v.partner !== v.me && U.includes(x.called) && !H[v.partner].includes(x.called)) { const z = Math.random() * H[v.partner].length | 0, was = H[v.partner][z]; for (const q of [...H.filter((_, i) => i !== v.me), spare]) { const j = q.indexOf(x.called); if (j >= 0) q[j] = was; } H[v.partner][z] = x.called; }
    let s = -bad * 50; if (v.me !== x.decl) for (const c of H[x.decl]) s += x.sol ? -lowRank(c) : x.trump != null && suit(c) === x.trump ? 3 : c > 51 || rank(c) > 12 ? 1 : 0; if (s > bs) { bs = s; best = H; }
  } return best;
}
// v = { me, hand, counts, trick, played, voids, tricks, first, bid, decl, partner (om känd), trump, called, open, gone }
export function botPlay(v, level) {
  const L = legalCards(v.hand, v.trick, v.called, v.first); if (L.length === 1) return L[0]; const b = v.bid, x = { sol: !!b.sol, max: b.max, trump: v.trump, called: v.called, decl: v.decl }, R = x.sol ? lowRank : rank, lvl = lv(level);
  const seen = new Set([...v.hand, ...v.played, ...v.trick.map(t => t.card), ...(v.open ?? []), ...(v.gone ?? [])]), U = makeDeck().filter(c => !seen.has(c));
  // likvärdiga grannkort behöver bara provas en gång
  const C = []; for (const c of L.slice().sort((a, b) => suit(a) - suit(b) || R(a) - R(b))) { const p = C.at(-1); if (p != null && suit(p) === suit(c) && (suit(c) === JOKER || c !== v.called && p !== v.called && !U.some(u => suit(u) === suit(c) && R(u) > R(p) && R(u) < R(c)))) continue; C.push(c); }
  const mySide = H => { const side = [0, 0, 0, 0]; side[x.decl] = 1; if (!x.sol) { const p = v.partner ?? H.findIndex(h => h.includes(x.called)); if (p >= 0) side[p] = 1; } return side; };
  if (C.length === 1) return C[0]; const sc = C.map(() => 0), t0 = performance.now();
  if (Math.random() < lvl.slip) { const H = sample(v, U, x); return policy(L, v.trick, v.me, mySide(H), x); }
  for (let i = 0; i < lvl.sims; i++) {
    if (i > 5 && performance.now() - t0 > lvl.ms) break; const D = sample(v, U, x), side = mySide(D);
    C.forEach((c, k) => { const T = playout(D.map(h => h.slice()), v.trick, v.me, side, v.tricks, x, v.first, c); let s; if (x.sol) s = (T[x.decl] <= x.max ? 1 : -1) - T[x.decl] * .15; else { const d = sum(T, side) - b.n; s = d >= 0 ? 1 + d : d; } sc[k] += side[v.me] ? s : -s; });
  }
  let m = 0; const cheap = c => c > 51 ? 9 : R(c) + (suit(c) === x.trump ? 14 : 0); for (let i = 1; i < C.length; i++) if (sc[i] > sc[m] + 1e-9 || Math.abs(sc[i] - sc[m]) < 1e-9 && cheap(C[i]) < cheap(C[m])) m = i; return C[m];
}
