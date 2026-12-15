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

function wordScore(w, p) {
  if (w === p) return 0;
  if (p.length >= 4 && lev(w, p) <= 1) return 1;
  if (p.length >= 6 && lev(w, p) <= 2) return 2;
  return 9;
}
// Spelling variants speech-to-text gives for the same name.
const CANON = { mohd: 'mohammed', md: 'mohammed', mohamed: 'mohammed', mohammad: 'mohammed', muhammad: 'mohammed',
  muhammed: 'mohammed', mohamad: 'mohammed', mohammod: 'mohammed' };
const canon = (w) => CANON[w] || w;
const splitName = (n) => String(n || '').toLowerCase().replace(/[^\p{L}\p{M}\p{N} ]/gu, ' ').split(/\s+/).filter(Boolean).map(canon);
// A player can be called by full name or by any nickname ("alias", comma separated).
function nameKeys(c) {
  const keys = [splitName(c.name)];
  for (const a of String(c.alias || '').split(',')) { const k = splitName(a); if (k.length) keys.push(k); }
  return keys;
}

// Which player is named starting at words[i]? Full multi-word names win over single words,
// so "mohammed ibrahim" is one player, not two. Returns {id, len} | {ambiguous:[ids], len:1} | null.
function matchAt(words, i, cands) {
  const W = words.map(canon);
  let best = null;
  for (const c of cands || []) for (const k of nameKeys(c)) {
    if (k.length < 2 || i + k.length > W.length) continue;
    let ok = true;
    for (let j = 0; j < k.length; j++) if (wordScore(W[i + j], k[j]) > 2) { ok = false; break; }
    if (ok && (!best || k.length > best.len)) best = { id: c.id, len: k.length };
  }
  if (best) return best;
  // Single word: a player whose whole name (or nickname) is this word beats one where it is only part of the name.
  let bs = 99, ids = [];
  for (const c of cands || []) for (const k of nameKeys(c)) for (const p of k) {
    const w = wordScore(W[i], p); if (w === 9) continue;
    const sc = w * 2 + (k.length > 1 ? 1 : 0);
    if (sc < bs) { bs = sc; ids = [c.id]; } else if (sc === bs && !ids.includes(c.id)) ids.push(c.id);
  }
  if (ids.length === 1) return { id: ids[0], len: 1 };
  if (ids.length > 1) return { ambiguous: ids, len: 1 };
  return null;
}
function matchWord(w, cands) { const m = matchAt([w], 0, cands); return m && m.id ? m.id : null; }
// All players named in the sentence, in the order spoken (ambiguous single words are skipped).
function matchPlayers(words, cands) {
  const out = [];
  for (let i = 0; i < words.length;) {
    const m = matchAt(words, i, cands);
    if (m && m.id && !out.includes(m.id)) out.push(m.id);
    i += m ? m.len : 1;
  }
  return out;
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

  // "Kumar Ravi batting, Surendran bowling": batters come from the batting team, bowler from the fielding team
  const batKw = has(/ (batting|batsman|batsmen|batter|batters|coming in|new bat|opening|openers|பேட்டிங்) /);
  const bowlKw = has(/ (bowling|bowler|bowls|bowl|பவுலிங்) /);
  if (batKw || bowlKw) {
    const batters = batKw ? matchPlayers(words, ctx.batters).slice(0, 2) : [];
    const bowler = bowlKw ? (matchPlayers(words, ctx.bowlers)[0] || null) : null;
    if (!batters.length && !bowler) return { type: 'unknown-player', role: bowlKw ? 'bowler' : 'batter' };
    return { type: 'setup', batters, bowler };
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

// ---------- match setup by voice ----------
// "Team A Kumar Ravi Arun, team B Surendran Karthi Vijay, 6 overs, team B batting first, start"
const TEAM_A = new Set(['a', 'one', '1', 'won', 'ae', 'ay', 'ஒன்னு']);
const TEAM_B = new Set(['b', 'two', '2', 'to', 'too', 'bee', 'be', 'ரெண்டு']);
const OVERNUM = { ...NUM, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20,
  ezhu: 7, ettu: 8, onbadhu: 9, pathu: 10 };
const FILLER = new Set(['and', 'with', 'vs', 'versus', 'is', 'are', 'in', 'the', 'players', 'player', 'team', 'teams',
  'over', 'overs', 'batting', 'bat', 'first', 'start', 'match', 'lets', 'let', 's', 'play', 'name', 'side', 'pannu',
  'okay', 'ok', 'then', 'also', 'um', 'uh', 'second', 'random', 'shuffle', 'mix', 'begin', 'now', 'set', 'of', 'for']);

function parseSetup(raw, players, teamNames = []) {
  const clean = String(raw).toLowerCase().replace(/[^\p{L}\p{M}\p{N} ]/gu, ' ').replace(/\s+/g, ' ').trim();
  const r = { teams: [null, null], overs: null, first: null, start: false, shuffle: false, add: null, unknown: [], ambiguous: [] };
  if (!clean) return r;
  const words = clean.split(' ');

  const add = clean.match(/(?:add|new) player (.+)/);
  if (add) { r.add = add[1].replace(/\b\w/g, (c) => c.toUpperCase()); return r; }
  if (/\b(random|shuffle|mix)\b/.test(clean)) r.shuffle = true;
  if (/\b(start|begin|aarambi\w*|lets play)\b/.test(clean)) r.start = true;
  const ov = clean.match(/\b(\d+|[a-z]+) overs?\b/);
  if (ov) { const n = /^\d+$/.test(ov[1]) ? +ov[1] : OVERNUM[ov[1]]; if (n > 0 && n <= 50) r.overs = n; }

  const custom = teamNames.map((n) => {
    const w = String(n || '').toLowerCase().trim().split(/\s+/)[0];
    return w && w !== 'team' ? w : null;
  });
  let curTeam = null, markerAt = -9, namedSinceMarker = 0;
  for (let i = 0; i < words.length; i++) {
    const w = words[i], nx = words[i + 1];
    let k = null, skip = 0;
    if (w === 'team' && TEAM_A.has(nx)) { k = 0; skip = 1; }
    else if (w === 'team' && TEAM_B.has(nx)) { k = 1; skip = 1; }
    else if ((w === 'first' || w === '1st') && nx === 'team') { k = 0; skip = 1; }
    else if ((w === 'second' || w === '2nd') && nx === 'team') { k = 1; skip = 1; }
    else if (custom[0] && w === custom[0]) k = 0;
    else if (custom[1] && w === custom[1]) k = 1;
    if (k !== null) {
      curTeam = k; markerAt = i + skip; namedSinceMarker = 0;
      if (!r.teams[k]) r.teams[k] = [];
      i += skip; continue;
    }
    if (w === 'batting' || w === 'bat') {
      if (curTeam !== null && namedSinceMarker === 0 && i - markerAt <= 2) r.first = curTeam;
      curTeam = null; continue;
    }
    const m = matchAt(words, i, players);
    if (m && m.ambiguous) { if (curTeam !== null) r.ambiguous.push({ word: w, ids: m.ambiguous }); continue; }
    if (m) {
      if (curTeam !== null) {
        for (const t of r.teams) if (t && t.includes(m.id)) t.splice(t.indexOf(m.id), 1);
        r.teams[curTeam].push(m.id); namedSinceMarker++;
      }
      i += m.len - 1;
      continue;
    }
    if (!FILLER.has(w) && !(w in OVERNUM) && !/^\d+$/.test(w) && w.length > 2 && !TEAM_A.has(w) && !TEAM_B.has(w)) r.unknown.push(w);
  }
  return r;
}

if (typeof module !== 'undefined') module.exports = { parseCommand, matchPlayer, matchPlayers, parseSetup };
