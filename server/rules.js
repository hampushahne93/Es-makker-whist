// Es-makker whist – regler. Ett kort är ett heltal: färg*13 + (valör-2). 52, 53 och 54 är jokrar.
export const N = 4, JOKER = 4;
export const suit = c => c > 51 ? JOKER : Math.floor(c / 13);
export const rank = c => c > 51 ? 0 : c % 13 + 2;
export const lowRank = c => rank(c) === 14 ? 1 : rank(c); // i sol är esset lägst
export const card = (s, r) => s * 13 + r - 2;
export const KLOVER = 2;

// Alla bud från svagast till starkast. Sol ligger över 9 men under 9 vip, ren sol över 10 men under 10 vip osv.
const SOLO = { 9: { k: 'sol', max: 1, pay: 50 }, 10: { k: 'rensol', max: 0, pay: 100 }, 11: { k: 'opensol', max: 1, pay: 150, open: true }, 12: { k: 'openren', max: 0, pay: 200, open: true } };
export const KINDS = ['alm', 'vip', 'gode', 'halve', 'sans'];
export const BIDS = [];
for (let n = 7; n <= 13; n++) for (const k of KINDS) { BIDS.push({ k, n }); if (k === 'alm' && SOLO[n]) BIDS.push({ ...SOLO[n], sol: true }); }
export const base = n => 10 * 2 ** (n - 7);

export const makeDeck = () => Array.from({ length: 55 }, (_, i) => i);
export function shuffle(a, rnd = Math.random) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
const ORDER = [0, 1, 3, 2, 4]; // varannan svart och röd i handen, jokrar längst till höger
export const sortHand = (h, low) => h.sort((a, b) => ORDER[suit(a)] - ORDER[suit(b)] || (low ? lowRank(a) - lowRank(b) : rank(a) - rank(b)) || a - b);

// Vilka kort får läggas. Det ropade kortet måste fram första gången dess färg spelas.
export function legalCards(hand, trick, called = null, first = false) {
  const mine = called != null && hand.includes(called);
  if (!trick.length) { let L = first ? hand.filter(c => c < 52) : hand; if (mine) L = L.filter(c => c === called || suit(c) !== suit(called)); return L.length ? L.slice() : hand.slice(); }
  const led = suit(trick[0].card); if (led === JOKER) return hand.slice();
  const same = hand.filter(c => suit(c) === led); if (mine && suit(called) === led) return [called];
  return same.length ? same : hand.slice();
}
export const strength = (c, led, trump, low) => c > 51 ? 0 : trump != null && suit(c) === trump ? 100 + rank(c) : suit(c) === led ? (low ? lowRank(c) : rank(c)) : 0;
// En utspelad joker tar alltid sticket. Annars högsta trumf, annars högsta kort i utspelad färg.
export function trickWinner(trick, trump = null, low = false) {
  const led = suit(trick[0].card); if (led === JOKER) return trick[0].seat; let b = trick[0], bs = strength(b.card, led, trump, low);
  for (const t of trick) { const s = strength(t.card, led, trump, low); if (s > bs) { b = t; bs = s; } } return b.seat;
}
// Kort som får ropas. Har man alla ess som går att ropa får man ropa en kung i stället.
export function callable(hand, kind, trump) {
  const S = [0, 1, 2, 3].filter(s => (kind !== 'alm' && kind !== 'gode') || s !== trump), A = S.map(s => card(s, 14)), K = S.map(s => card(s, 13)), free = L => L.filter(c => !hand.includes(c));
  if (!free(A).length) return free(K).length ? (kind === 'halve' ? free(K) : [...free(K), ...A]) : A;
  return kind === 'halve' ? free(A) : A; // ropar man ett eget ess spelar man ensam, men inte i halve
}
// Poäng per plats, summan är alltid noll. tricks = budsidans stick
export function score(bid, decl, partner, tricks) {
  const p = [0, 0, 0, 0];
  if (bid.sol) { const v = tricks <= bid.max ? bid.pay : -2 * bid.pay; for (let i = 0; i < N; i++) p[i] = i === decl ? 3 * v : -v; return p; }
  const d = tricks - bid.n, v = base(bid.n) * (bid.k === 'alm' ? 1 : 2) * (d >= 0 ? 1 + d : d), alone = partner == null || partner === decl;
  for (let i = 0; i < N; i++) p[i] = i === decl ? (alone ? 3 * v : v) : i === partner ? v : -v; return p;
}
