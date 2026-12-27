import { randomBytes } from 'crypto';
import { BIDS, KLOVER, N, callable, legalCards, makeDeck, score, shuffle, sortHand, suit, trickWinner } from './rules.js';
import { bestTrump, botBid, botCall, botPlay, botSwap, wantFlip } from './bot.js';

export const CHARS = ['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'f1', 'f2', 'f3', 'f4', 'f5', 'f6'];
const BOTS = { m1: 'Robban', m2: 'Göran', m3: 'Malik', m4: 'Lennart', m5: 'Micke', m6: 'Sam', f1: 'Sanna', f2: 'Jessica', f3: 'Tove', f4: 'Annika', f5: 'Linnea', f6: 'Nadia' };
const FAST = +process.env.FAST || 1; const T = ms => ms / FAST;
const pick = a => a[Math.floor(Math.random() * a.length)];
const ACT = ['bid', 'call', 'trump', 'flip', 'swap', 'play'], LENGTHS = [4, 8, 16];
const id = () => randomBytes(12).toString('hex');

export class Room {
  constructor(code, opts, onEmpty) {
    Object.assign(this, { code, onEmpty, solo: !!opts.solo, rounds: LENGTHS.includes(opts.rounds) ? opts.rounds : 8, trump: null, level: ['easy', 'normal', 'hard'].includes(opts.level) ? opts.level : 'normal', size: N });
    this.seats = []; this.waiting = []; this.phase = 'lobby'; this.host = null; this.history = []; this.timers = {}; this.seq = 0; this.touch();
  }
  touch() { this.last = Date.now(); }
  humans() { return this.seats.filter(s => !s.bot && s.ws); }
  later(name, ms, fn) { clearTimeout(this.timers[name]); this.timers[name] = setTimeout(() => { try { fn(); } catch (e) { console.error(e); } }, ms); }
  stop() { for (const k in this.timers) clearTimeout(this.timers[k]); }

  newBot() {
    const used = new Set(this.seats.map(s => s.char)), ch = pick(CHARS.filter(c => !used.has(c))) ?? pick(CHARS);
    return { token: id(), pid: id().slice(0, 8), name: BOTS[ch], char: ch, bot: true, score: 0, hand: [], tricks: 0, voids: 0, gone: [] };
  }
  // En ny spelare: egen gammal plats → ledig plats → ta över en bot → ny stol nästa omgång
  join(ws, { name, char, token }) {
    this.touch(); let p = [...this.seats, ...this.waiting].find(s => s.token === token && !s.kicked);
    if (p) { if (p.ws && p.ws !== ws) { p.ws.room = null; p.ws.close(4001, 'annan flik'); } p.ws = ws; p.bot = false; p.name = name; if (this.phase === 'lobby') p.char = char; clearTimeout(p.grace); }
    else {
      p = { token: id(), pid: id().slice(0, 8), name, char, bot: false, ws, score: 0, hand: [], tricks: 0, voids: 0, gone: [] };
      const bot = this.seats.findIndex(s => s.bot);
      if (this.phase === 'lobby') { if (this.seats.length >= N) return null; this.seats.push(p); }
      else if (bot >= 0) { const b = this.seats[bot]; const { score, hand, tricks, voids, gone } = b; Object.assign(p, { score, hand, tricks, voids, gone, took: b.name }); this.seats[bot] = p; }
      else return null;
    }
    if (!this.host || !this.humanById(this.host)) this.host = p.pid;
    ws.room = this; ws.player = p; this.send(p, { t: 'you', token: p.token, pid: p.pid, code: this.code });
    this.push({ k: 'join', name: p.name, took: p.took }); p.took = null;
    const i = this.seats.indexOf(p); if (i >= 0 && i === this.turn && ACT.includes(this.phase)) this.askTurn();
    return p;
  }
  humanById(pid) { return [...this.seats, ...this.waiting].find(s => s.pid === pid && !s.bot && s.ws); }
  leave(p, forGood) {
    p.ws = null; this.touch();
    const w = this.waiting.indexOf(p); if (w >= 0) this.waiting.splice(w, 1);
    else if (this.phase === 'lobby') { const go = () => { const i = this.seats.indexOf(p); if (i >= 0 && !p.ws) { this.seats.splice(i, 1); this.fixHost(); this.push(); } }; if (forGood) go(); else p.grace = setTimeout(go, T(20000)); }
    else if (forGood) this.toBot(p); else p.grace = setTimeout(() => { if (!p.ws) this.toBot(p); }, T(25000));
    this.fixHost(); this.push({ k: 'leave', name: p.name });
    if (!this.humans().length && !this.waiting.some(x => x.ws)) this.later('empty', T(forGood && this.solo ? 1000 : 10 * 60000), () => { if (!this.humans().length) { this.stop(); this.onEmpty(this); } });
  }
  toBot(p) { const i = this.seats.indexOf(p); if (i < 0) return; p.bot = true; if (i === this.turn && ACT.includes(this.phase)) this.askTurn(); else this.push(); this.fixHost(); }
  fixHost() { if (!this.humanById(this.host)) this.host = this.humans()[0]?.pid ?? null; }

  start(pid) {
    if (pid !== this.host || !['lobby', 'end'].includes(this.phase)) return;
    this.seats = this.seats.filter(s => s.bot || s.ws); while (this.seats.length < N) this.seats.push(this.newBot());
    for (const s of this.seats) s.score = 0;
    this.history = []; this.round = 0; this.dealer = Math.floor(Math.random() * N); this.newDeal();
  }
  config(pid, { level, rounds }) {
    if (pid !== this.host || this.phase !== 'lobby') return;
    if (['easy', 'normal', 'hard'].includes(level)) this.level = level; if (LENGTHS.includes(rounds)) this.rounds = rounds; this.push();
  }
  nextRound() {
    this.stop(); this.round++; if (this.round >= this.rounds) { this.phase = 'end'; this.turn = null; return this.push({ k: 'end' }); }
    this.dealer = (this.dealer + 1) % N; this.newDeal();
  }
  newDeal() {
    this.stop(); const d = shuffle(makeDeck());
    this.seats.forEach((s, i) => { s.hand = sortHand(d.slice(i * 13, i * 13 + 13)); Object.assign(s, { tricks: 0, voids: 0, ready: false, gone: [], got: null }); });
    Object.assign(this, { cat: d.slice(52), flipped: 0, swapper: null, trick: [], played: [], trickNo: 0, trump: null, called: null, contract: null, high: null, decl: null, partner: null, shown: false, said: [null, null, null, null], phase: 'deal', turn: null, leader: null });
    this.push({ k: 'deal' }); this.later('go', T(3300), () => { this.phase = 'bid'; this.queue = [1, 2, 3, 0].map(k => (this.dealer + k) % N); this.champ = null; this.turn = this.queue.shift(); this.askTurn(); });
  }
  get low() { return !!this.contract?.sol; }
  minBid() { return this.high ? this.high.bid + 1 : 0; }
  auto(i) {
    const s = this.seats[i], hand = s.hand, kind = this.contract?.k;
    switch (this.phase) {
      case 'bid': return this.doBid(i, botBid({ me: i, hand, dealer: this.dealer }, this.minBid(), this.level));
      case 'call': { const c = botCall({ hand, kind }); return this.doCall(i, c.trump, c.card); }
      case 'trump': return this.doTrump(i, bestTrump(hand, suit(this.called)));
      case 'flip': return this.doFlip(i, wantFlip(hand, suit(this.cat[this.flipped - 1]), this.flipped - 1));
      case 'swap': return this.doSwap(i, botSwap({ hand, trump: this.trump, called: this.called, low: this.low, must: this.mustSwap() }));
      case 'play': return this.doPlay(i, botPlay({ me: i, hand, counts: this.seats.map(q => q.hand.length), trick: this.trick, played: this.played, voids: this.seats.map(q => q.voids), tricks: this.seats.map(q => q.tricks), first: this.trickNo === 0, bid: this.contract, decl: this.decl, partner: this.shown ? this.partner : null, trump: this.trump, called: this.called, open: this.isOpen() && i !== this.decl ? this.seats[this.decl].hand : null, gone: s.gone }, this.level));
    }
  }
  askTurn() {
    const s = this.seats[this.turn], me = this.turn, ph = this.phase; this.deadline = null; clearTimeout(this.timers.turn); const auto = () => this.auto(me);
    if (s.bot) this.later('turn', T(ph === 'play' ? 750 + Math.random() * 800 : ph === 'flip' ? 1500 : 1000 + Math.random() * 900), auto);
    else if (!this.solo) { const ms = s.ws ? 60000 : 9000; this.deadline = Date.now() + ms; this.later('turn', T(ms), auto); }
    this.push();
  }
  quiet(ph = 'lead') { this.turn = null; this.deadline = null; clearTimeout(this.timers.turn); this.phase = ph; this.touch(); }
  to(ms, phase, seat) { this.later('go', T(ms), () => { this.phase = phase; this.turn = seat; this.askTurn(); }); }

  // Budgivning två och två: den som har budet mot nästa i tur, tills en av dem passar
  doBid(i, b) {
    if (this.phase !== 'bid' || i !== this.turn) return; if (b != null && (!Number.isInteger(b) || b < this.minBid() || b >= BIDS.length)) return;
    this.touch(); const ev = { k: 'bid', seat: i, bid: b }; let next;
    if (b == null) { this.said[i] = -1; if (i === this.champ) { this.champ = this.rival; } this.rival = null; next = this.queue.shift(); if (this.champ != null) this.rival = next ?? null; }
    else {
      this.said[i] = b; this.high = { seat: i, bid: b };
      if (this.champ == null) { this.champ = i; this.rival = this.queue.shift() ?? null; next = this.rival; } else next = i === this.champ ? this.rival : this.champ;
    }
    if (next != null) { this.turn = next; this.push(ev, true); return this.askTurn(); }
    if (!this.high) { this.quiet(); this.push({ ...ev, allPass: true }); return this.later('go', T(2200), () => this.newDeal()); }
    this.decl = this.high.seat; this.contract = BIDS[this.high.bid]; this.quiet(); if (this.low) for (const s of this.seats) sortHand(s.hand, true); this.push({ ...ev, won: this.decl });
    if (this.contract.sol) this.toSwap(this.decl, 1900); else this.to(1700, 'call', this.decl);
  }
  doCall(i, trump, c) {
    if (this.phase !== 'call' || i !== this.turn) return; const k = this.contract.k; trump = k === 'alm' ? trump : k === 'gode' ? KLOVER : null;
    if (k === 'alm' && ![0, 1, 2, 3].includes(trump)) return; if (!callable(this.seats[i].hand, k, trump).includes(c)) return;
    this.called = c; this.trump = trump; this.quiet(); this.push({ k: 'call', seat: i, card: c, trump });
    if (k === 'halve') return this.to(1700, 'trump', this.holder() ?? i);
    if (k === 'vip') return this.later('go', T(1600), () => this.flip()); this.toSwap(i, 1900);
  }
  holder() { const i = this.seats.findIndex(s => s.hand.includes(this.called)); return i < 0 ? null : i; }
  doTrump(i, s) {
    if (this.phase !== 'trump' || i !== this.turn || ![0, 1, 2, 3].includes(s) || s === suit(this.called)) return;
    this.trump = s; if (i !== this.decl) { this.partner = i; this.shown = true; } this.quiet(); this.push({ k: 'trump', seat: i, suit: s }); this.toSwap(i, 1900);
  }
  // Vip: vänd ett kort i taget ur katten
  flip() {
    this.flipped++; const c = this.cat[this.flipped - 1], last = this.flipped === 3; this.quiet(); this.push({ k: 'flip', card: c });
    if (last) return this.later('go', T(1500), () => this.setVip()); if (c > 51) return this.later('go', T(1700), () => this.flip()); this.to(700, 'flip', this.decl);
  }
  setVip() { const c = this.cat[this.flipped - 1]; this.trump = c > 51 ? null : suit(c); this.quiet(); this.push({ k: 'trump', seat: this.decl, suit: this.trump }); this.toSwap(this.decl, 1700); }
  doFlip(i, take) { if (this.phase !== 'flip' || i !== this.turn || typeof take !== 'boolean') return; take ? this.setVip() : this.flip(); }
  // Byta alla tre kort mot katten, eller inga. Tackar man nej går frågan vidare.
  toSwap(first, ms) { this.swapQ = [0, 1, 2, 3].map(k => (first + k) % N); this.to(ms, 'swap', this.swapQ.shift()); }
  mustSwap() { return this.contract?.k === 'vip' && this.turn === this.decl; }
  doSwap(i, cs) {
    if (this.phase !== 'swap' || i !== this.turn || !Array.isArray(cs)) return; const s = this.seats[i];
    if (!cs.length) { if (this.mustSwap()) return; const next = this.swapQ.shift(); if (next != null) { this.turn = next; this.push({ k: 'noswap', seat: i }, true); return this.askTurn(); } this.quiet(); this.push({ k: 'noswap', seat: i }); return this.startPlay(1000); }
    if (cs.length !== 3 || new Set(cs).size !== 3 || !cs.every(c => s.hand.includes(c) && c !== this.called)) return;
    s.got = this.cat; s.gone = cs; s.hand = sortHand(s.hand.filter(c => !cs.includes(c)).concat(this.cat), this.low); this.cat = cs; this.flipped = 0; this.swapper = i; this.quiet(); this.push({ k: 'swap', seat: i }); this.startPlay(2300);
  }
  startPlay(ms) { if (!this.low) this.partner = this.holder(); this.later('go', T(ms), () => { for (const s of this.seats) s.got = null; this.phase = 'play'; this.leader = this.turn = (this.dealer + 1) % N; this.askTurn(); }); }
  isOpen() { return !!this.contract?.open && this.trickNo > 0; }
  legal(i) { return legalCards(this.seats[i].hand, this.trick, this.called, this.trickNo === 0); }
  doPlay(i, c) {
    if (this.phase !== 'play' || i !== this.turn || !this.legal(i).includes(c)) return;
    this.touch(); const s = this.seats[i]; if (this.trick.length) { const led = suit(this.trick[0].card); if (led < 4 && suit(c) !== led) s.voids |= 1 << led; }
    s.hand.splice(s.hand.indexOf(c), 1); this.trick.push({ seat: i, card: c }); const ev = { k: 'play', seat: i, card: c }; if (c === this.called && !this.shown) { this.shown = true; ev.mate = true; }
    if (this.trick.length < N) { this.turn = (i + 1) % N; this.push(ev, true); return this.askTurn(); }
    const w = trickWinner(this.trick, this.trump, this.low); this.quiet('trick'); this.push(ev);
    this.later('go', T(1500), () => {
      this.seats[w].tricks++; this.trickNo++; this.played.push(...this.trick.map(t => t.card)); this.trick = []; this.leader = w; this.push({ k: 'trick', seat: w });
      const lost = this.low && this.seats[this.decl].tricks > this.contract.max;
      this.later('go', T(1000), () => { if (this.seats[0].hand.length && !lost) { this.phase = 'play'; this.turn = w; this.askTurn(); } else this.endRound(); });
    });
  }
  endRound() {
    const d = this.decl, p = this.low || this.partner === d ? null : this.partner, tricks = this.seats[d].tricks + (p != null ? this.seats[p].tricks : 0), pts = score(this.contract, d, p, tricks);
    this.shown = true; this.seats.forEach((s, i) => s.score += pts[i]); this.history.push({ bid: this.high.bid, decl: d, partner: p, trump: this.trump, tricks, pts, made: pts[d] > 0 }); this.phase = 'score'; this.push({ k: 'score' });
    this.later('go', T(this.solo ? 30 * 60000 : 25000), () => this.nextRound());
  }
  ready(p) { if (this.phase !== 'score' || this.seats.indexOf(p) < 0) return; p.ready = true; if (this.seats.every(s => s.bot || !s.ws || s.ready)) this.nextRound(); else this.push(); }
  toLobby(pid) { if (pid !== this.host || this.phase !== 'end') return; this.stop(); this.seats = this.seats.filter(s => !s.bot && s.ws); this.phase = 'lobby'; this.push(); }

  // Vad den här spelaren vet om lagen: 1 = budets sida, 0 = motståndare, null = vet inte
  sides(i) {
    if (this.decl == null) return null; if (this.low) return this.seats.map((_, k) => +(k === this.decl)); if (this.called == null) return this.seats.map((_, k) => k === this.decl ? 1 : null);
    const h = this.shown ? this.partner : i >= 0 && this.seats[i].hand.includes(this.called) ? i : null; if (this.shown || h != null) return this.seats.map((_, k) => +(k === this.decl || k === h));
    return this.seats.map((_, k) => k === this.decl ? 1 : i !== this.decl && k === i && this.phase !== 'swap' ? 0 : null);
  }
  handle(p, m) {
    const i = this.seats.indexOf(p);
    switch (m.t) {
      case 'config': return this.config(p.pid, m);
      case 'start': return this.start(p.pid);
      case 'lobby': return this.toLobby(p.pid);
      case 'bid': return i >= 0 && this.doBid(i, m.bid ?? null);
      case 'call': return i >= 0 && this.doCall(i, m.suit, m.card);
      case 'trump': return i >= 0 && this.doTrump(i, m.suit);
      case 'flip': return i >= 0 && this.doFlip(i, m.take);
      case 'swap': return i >= 0 && this.doSwap(i, m.cards);
      case 'play': return i >= 0 && this.doPlay(i, m.card);
      case 'ready': return this.ready(p);
      case 'say': { const now = Date.now(); if (now - (p.said || 0) < 500) return; p.said = now; const text = String(m.text || '').replace(/\s+/g, ' ').trim().slice(0, 140); if (text) for (const q of [...this.seats, ...this.waiting]) this.send(q, { t: 'say', pid: p.pid, name: p.name, text }); return; }
      case 'leave': { const ws = p.ws; if (ws) ws.room = null; return this.leave(p, true); }
    }
  }
  send(p, o) { if (p.ws?.readyState === 1) p.ws.send(JSON.stringify(o)); }
  push(ev, partial) {
    this.seq++; const live = !['lobby', 'end'].includes(this.phase), base = {
      t: 'state', seq: this.seq, ev: ev ?? null, code: this.code, solo: this.solo, phase: this.phase, host: this.host, size: N, level: this.level, trump: this.trump ?? null, round: this.round ?? 0, rounds: this.rounds,
      dealer: this.dealer, turn: partial ? null : this.turn, leader: this.leader, trick: this.trick ?? [], trickNo: this.trickNo ?? 0, left: this.deadline ? this.deadline - Date.now() : null, history: this.history,
      high: this.high ?? null, said: this.said ?? [], decl: this.decl ?? null, called: this.called ?? null, shown: !!this.shown, swapper: this.swapper ?? null, cat: live && this.cat ? this.cat.map((c, k) => k < this.flipped || this.phase === 'score' ? c : null) : [],
      open: live && this.isOpen() ? this.seats[this.decl].hand : null,
      seats: this.seats.map(s => ({ pid: s.pid, name: s.name, char: s.char, bot: s.bot, on: !!s.ws || s.bot, tricks: s.tricks, score: s.score, count: s.hand.length, ready: !!s.ready })), waiting: []
    };
    for (const p of this.seats) if (p.ws) {
      const i = this.seats.indexOf(p), mine = i === this.turn && !partial, ph = this.phase;
      this.send(p, { ...base, me: i, hand: p.hand, got: p.got ?? null, sides: live ? this.sides(i) : null, legal: mine && ph === 'play' ? this.legal(i) : [], min: mine && ph === 'bid' ? this.minBid() : null, must: mine && ph === 'swap' ? this.mustSwap() : false });
    }
  }
}
