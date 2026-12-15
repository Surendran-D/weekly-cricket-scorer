'use strict';
// Voice command parser: turns a spoken sentence into a scoring action.
// Pure function, no DOM: parseCommand(text, {batters, bowlers}) -> action | null

const NUM = {
  zero: 0, dot: 0, nil: 0, nothing: 0, '0': 0,
  one: 1, single: 1, won: 1, onnu: 1, ondru: 1, '1': 1,
  two: 2, double: 2, rendu: 2, too: 2, to: 2, '2': 2,
  three: 3, triple: 3, moonu: 3, munu: 3, '3': 3,
  four: 4, for: 4, fore: 4, boundary: 4, naalu: 4, nalu: 4, '4': 4,
  five: 5, anju: 5, '5': 5,
  six: 6, sixer: 6, sixes: 6, maximum: 6, aaru: 6, aru: 6, '6': 6,
  // Tamil script (when language is ta-IN)
  'பூஜ்யம்': 0, 'டாட்': 0, 'ஒன்னு': 1, 'ஒன்று': 1, 'சிங்கிள்': 1, 'ரெண்டு': 2, 'இரண்டு': 2,
  'மூணு': 3, 'மூன்று': 3, 'நாலு': 4, 'நான்கு': 4, 'ஃபோர்': 4, 'போர்': 4, 'அஞ்சு': 5, 'ஐந்து': 5,
  'ஆறு': 6, 'சிக்ஸ்': 6, 'சிக்சர்': 6,
};

function lev(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}

// Find the player whose name best matches a word in the sentence.
function matchPlayer(words, cands) {
  let best = null, bestScore = 9;
  for (const c of cands || []) {
    const parts = c.name.toLowerCase().split(/\s+/).filter(Boolean);
    for (const p of parts) for (const w of words) {
      let s = 9;
      if (w === p) s = 0;
      else if (p.length >= 4 && lev(w, p) <= 1) s = 1;
      else if (p.length >= 6 && lev(w, p) <= 2) s = 2;
      if (s < bestScore) { bestScore = s; best = c.id; }
    }
  }
  return best;
}

function parseCommand(raw, ctx = {}) {
  const clean = String(raw).toLowerCase().replace(/[^\p{L}\p{M}\p{N} ]/gu, ' ').replace(/\s+/g, ' ').trim();
  if (!clean) return null;
  const t = ' ' + clean + ' ';
  const words = clean.split(' ');
  const has = (re) => re.test(t);

  if (has(/ (undo|cancel|wrong|thappu|delete|remove|அன்டூ) /)) return { type: 'undo' };
  if (has(/ (score|evlo|evvalavu|ஸ்கோர்) /)) return { type: 'score' };
  if (has(/ (swap|strike change|change strike|rotate strike) /)) return { type: 'swap' };

  if (has(/ (bowling|bowler|bowls|bowl|பவுலிங்) /)) {
    const id = matchPlayer(words, ctx.bowlers);
    return id ? { type: 'bowler', id } : { type: 'unknown-player', role: 'bowler' };
  }
  if (has(/ (batting|batsman|batter|coming in|new bat|பேட்டிங்) /)) {
    const id = matchPlayer(words, ctx.batters);
    return id ? { type: 'batter', id } : { type: 'unknown-player', role: 'batter' };
  }

  let n = null;
  for (const w of words) if (w in NUM) { n = NUM[w]; break; }

  // Wickets first ("caught by" must not become a bye)
  let kind = null;
  if (has(/ run ?out /)) kind = 'run out';
  else if (has(/ stump/)) kind = 'stumped';
  else if (has(/ (lbw|l b w|leg before|elbow) /)) kind = 'lbw';
  else if (has(/ hit wicket /)) kind = 'hit wicket';
  else if (has(/ (bowled|bold|clean bowled) /)) kind = 'bowled';
  else if (has(/ (caught|catch|cought|court|கேட்ச்) /)) kind = 'caught';
  else if (has(/ (out|wicket|aut|அவுட்|விக்கெட்) /)) kind = 'out';
  if (kind) return { type: 'ball', bat: kind === 'run out' ? (n || 0) : 0, ext: 0, et: null, wk: { kind } };

  if (has(/ (wide|wides|white|why d|வைட்) /)) return { type: 'ball', bat: 0, ext: 1 + (n || 0), et: 'wd' };
  if (has(/ (no ball|noball|know ball|no bal|nobal|நோ பால்) /)) return { type: 'ball', bat: n || 0, ext: 1, et: 'nb' };
  if (has(/ (leg bye|leg by|leg bi|legbye|leg buy) /)) return { type: 'ball', bat: 0, ext: n || 1, et: 'lb' };
  if (has(/ (bye|by|bai|buy) /)) return { type: 'ball', bat: 0, ext: n || 1, et: 'b' };

  if (n !== null) return { type: 'ball', bat: n, ext: 0, et: null };
  return null;
}

if (typeof module !== 'undefined') module.exports = { parseCommand, matchPlayer };
