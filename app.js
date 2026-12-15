'use strict';
const KEY = 'weekly-cricket-v1';
const db = (() => { try { return JSON.parse(localStorage.getItem(KEY)); } catch (e) { return null; } })()
  || { players: [], history: [], current: null, settings: { lang: 'en-IN', speak: true } };
const save = () => localStorage.setItem(KEY, JSON.stringify(db));
const uid = () => Math.random().toString(36).slice(2, 10);
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pname = (id) => (db.players.find((p) => p.id === id) || { name: '?' }).name;
const cand = (id) => { const p = db.players.find((x) => x.id === id) || { name: '?' }; return { id, name: p.name, alias: p.alias || '' }; };
const ovs = (l) => `${Math.floor(l / 6)}.${l % 6}`;
const cap = (s) => s[0].toUpperCase() + s.slice(1);

let view = 'match';      // match | players | history | card
let cardId = null;       // match id shown in scorecard view
let draft = null;        // new-match form state
let sheetFns = [];

// ---------- scoring engine ----------
const newInn = (bat) => ({ bat, balls: [], striker: null, nonStriker: null, bowler: null, lastBowler: null });
const cur = () => db.current.innings[db.current.innings.length - 1];

function stats(inn) {
  let runs = 0, wkts = 0, legal = 0;
  const ext = { wd: 0, nb: 0, b: 0, lb: 0 }, bat = {}, bowl = {}, order = [], border = [];
  const B = (id) => { if (!id) return null; if (!bat[id]) { bat[id] = { r: 0, b: 0, f: 0, s: 0, out: null }; order.push(id); } return bat[id]; };
  const W = (id) => { if (!bowl[id]) { bowl[id] = { balls: 0, r: 0, w: 0 }; border.push(id); } return bowl[id]; };
  for (const x of inn.balls) {
    runs += x.bat + x.ext;
    if (x.et) ext[x.et] += x.ext;
    const s = B(x.striker); B(x.nonStriker);
    if (x.et !== 'wd') s.b++;
    s.r += x.bat; if (x.bat === 4) s.f++; if (x.bat === 6) s.s++;
    const bw = W(x.bowler);
    if (x.legal) { legal++; bw.balls++; }
    bw.r += x.bat + (x.et === 'wd' || x.et === 'nb' ? x.ext : 0);
    if (x.wk) { wkts++; B(x.wk.out).out = x.wk; if (x.wk.kind !== 'run out') bw.w++; }
  }
  B(inn.striker); B(inn.nonStriker);
  return { runs, wkts, legal, ext, bat, bowl, order, border };
}

function ballLabel(b) {
  if (b.wk) return 'W' + (b.bat ? '+' + b.bat : '');
  if (b.et === 'wd') return (b.ext > 1 ? b.ext - 1 : '') + 'Wd';
  if (b.et === 'nb') return (b.bat || '') + 'Nb';
  if (b.et === 'b') return b.ext + 'B';
  if (b.et === 'lb') return b.ext + 'LB';
  return b.bat === 0 ? '•' : String(b.bat);
}
function ballWords(b) {
  if (b.wk) return b.wk.kind === 'out' ? 'Out' : cap(b.wk.kind);
  if (b.et === 'wd') return 'Wide' + (b.ext > 1 ? ' plus ' + (b.ext - 1) : '');
  if (b.et === 'nb') return 'No ball' + (b.bat ? ' plus ' + b.bat : '');
  if (b.et === 'b') return b.ext + ' bye';
  if (b.et === 'lb') return b.ext + ' leg bye';
  return ['Dot', 'One', 'Two', 'Three', 'Four', 'Five', 'Six'][b.bat] || String(b.bat);
}

function ball(o) {
  const m = db.current; if (!m || m.done) return false;
  const inn = cur();
  if (!inn.striker || !inn.nonStriker) { toast('First rendu batters select pannunga'); say('Select batters'); return false; }
  if (!inn.bowler) { toast('Bowler select pannunga'); say('Select bowler'); return false; }
  const b = { bat: o.bat || 0, ext: o.ext || 0, et: o.et || null, wk: o.wk ? { ...o.wk } : null };
  b.legal = b.et !== 'wd' && b.et !== 'nb';
  b.striker = inn.striker; b.nonStriker = inn.nonStriker; b.bowler = inn.bowler;
  b.prev = { s: inn.striker, n: inn.nonStriker, b: inn.bowler, lb: inn.lastBowler };
  if (b.wk) { b.wk.out = b.wk.out || inn.striker; b.wk.by = inn.bowler; }
  inn.balls.push(b);

  const ran = b.et === 'wd' ? b.ext - 1 : (b.et === 'b' || b.et === 'lb') ? b.ext : b.bat;
  if (ran % 2) [inn.striker, inn.nonStriker] = [inn.nonStriker, inn.striker];
  if (b.wk) { if (inn.striker === b.wk.out) inn.striker = null; else if (inn.nonStriker === b.wk.out) inn.nonStriker = null; }

  const st = stats(inn);
  let spoken = ballWords(b), overDone = false;
  if (b.legal && st.legal % 6 === 0) {
    [inn.striker, inn.nonStriker] = [inn.nonStriker, inn.striker];
    inn.lastBowler = inn.bowler; inn.bowler = null; overDone = true;
  }
  const maxW = m.teams[inn.bat].players.length - 1;
  const chase = m.innings.length === 2 ? stats(m.innings[0]).runs + 1 : null;
  if (st.wkts >= maxW || st.legal >= m.overs * 6 || (chase && st.runs >= chase)) {
    spoken += '. ' + endInnings();
  } else if (overDone) {
    spoken += `. Over complete. ${st.runs} for ${st.wkts}`;
  }
  save(); render();
  say(spoken);
  return b;
}

function endInnings() {
  const m = db.current;
  if (m.innings.length === 1) {
    const t = stats(m.innings[0]).runs + 1;
    m.innings.push(newInn(1 - m.innings[0].bat));
    toast(`Innings over! Target ${t}`);
    return `Innings over. Target ${t}`;
  }
  m.done = true; m.result = resultText(m);
  toast('🏆 ' + m.result);
  return m.result;
}

function resultText(m) {
  const [a, b] = m.innings.map(stats);
  const t1 = m.teams[m.innings[0].bat], t2 = m.teams[m.innings[1].bat];
  if (b.runs > a.runs) { const w = t2.players.length - 1 - b.wkts; return `${t2.name} won by ${w} wicket${w === 1 ? '' : 's'}`; }
  if (a.runs > b.runs) { const r = a.runs - b.runs; return `${t1.name} won by ${r} run${r === 1 ? '' : 's'}`; }
  return 'Match tied';
}

function undo() {
  const m = db.current; if (!m) return;
  if (m.done) { m.done = false; m.result = null; }
  if (!cur().balls.length && m.innings.length > 1) m.innings.pop();
  const inn = cur();
  const b = inn.balls.pop();
  if (!b) { toast('Undo panna onnum illa'); return; }
  inn.striker = b.prev.s; inn.nonStriker = b.prev.n; inn.bowler = b.prev.b; inn.lastBowler = b.prev.lb;
  save(); render(); toast('↶ Undone: ' + ballWords(b)); say('Undone');
}

// ---------- speech ----------
function say(text) {
  if (!db.settings.speak || !window.speechSynthesis || !text) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text); u.lang = 'en-IN'; u.rate = 1.05;
  speechSynthesis.speak(u);
}
function scoreLine() {
  const m = db.current, inn = cur(), st = stats(inn);
  let s = `${m.teams[inn.bat].name}, ${st.runs} for ${st.wkts}, ${ovs(st.legal).replace('.', ' point ')} overs`;
  if (m.innings.length === 2) s += `. Need ${stats(m.innings[0]).runs + 1 - st.runs} from ${m.overs * 6 - st.legal} balls`;
  return s;
}

let rec = null;
function listen(onHeard = handleVoice) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) { toast('Indha browser la voice support illa. Android la Chrome use pannunga.'); return; }
  if (rec) { rec.stop(); return; }
  if (window.speechSynthesis) speechSynthesis.cancel();
  rec = new SR(); rec.lang = db.settings.lang; rec.interimResults = false; rec.maxAlternatives = 4;
  const btn = $('#micBtn'); if (btn) { btn.classList.add('live'); btn.textContent = '🔴 Listening… pesunga'; }
  rec.onresult = (e) => onHeard([...e.results[0]].map((a) => a.transcript));
  rec.onerror = (e) => {
    if (e.error === 'no-speech' || e.error === 'aborted') return;
    const msg = {
      network: '⚠️ Voice server reach aagala. Indha voice feature Google Chrome la mattum dhaan work aagum (Brave, Opera, Vivaldi la work aagaadhu). Internet / VPN check pannunga.<br>Illana keezha irukura box la keyboard 🎤 use pannunga.',
      'not-allowed': '⚠️ Mic permission illa. Address bar la 🔒 press panni Microphone → Allow pannunga.',
      'service-not-allowed': '⚠️ Indha browser voice allow pannala. Google Chrome use pannunga, illana keezha irukura box la keyboard 🎤 use pannunga.',
      'audio-capture': '⚠️ Mic kedaikkala. Bluetooth / mic connect aagirukka nu check pannunga.',
    }[e.error] || 'Mic error: ' + e.error;
    toast(msg, false, 9000);
  };
  rec.onend = () => { rec = null; const b = $('#micBtn'); if (b) { b.classList.remove('live'); b.textContent = '🎤 Tap & speak'; } };
  rec.start();
}

function voiceCtx() {
  const m = db.current, inn = cur(), st = stats(inn);
  const P = (ids) => ids.map(cand);
  return {
    batters: P(m.teams[inn.bat].players.filter((id) => !(st.bat[id] && st.bat[id].out) && id !== inn.striker && id !== inn.nonStriker)),
    bowlers: P(m.teams[1 - inn.bat].players),
  };
}

function handleVoice(alts) {
  if (!db.current) return;
  const ctx = voiceCtx();
  for (const heard of alts) {
    const c = parseCommand(heard, ctx);
    if (!c || c.type === 'unknown-player') continue;
    runCommand(c, heard);
    return;
  }
  const c = parseCommand(alts[0] || '', ctx);
  const msg = c && c.type === 'unknown-player' ? `Player name puriyala` : 'Puriyala';
  toast(`🎤 "${alts[0] || ''}" → ${msg}. Thirumba sollunga.`);
  say('Sorry, say again');
}

function handleSetupVoice(alts) {
  if (db.current) return;
  if (!draft) draft = { a: 'Team A', b: 'Team B', overs: 6, side: {}, first: 0 };
  const players = db.players.map((p) => cand(p.id));
  let r = null, heard = alts[0] || '';
  for (const t of alts) {
    const x = parseSetup(t, players, [draft.a, draft.b]);
    if (x.add || x.shuffle || x.start || x.overs || x.first !== null || x.ambiguous.length || x.teams.some((t) => t && t.length)) { r = x; heard = t; break; }
  }
  if (!r) { toast(`🎤 "${esc(heard)}" → Puriyala. Eg: "Team A Kumar Ravi, Team B Arun Vijay, 6 overs, start"`); say('Sorry, say again'); return; }
  const done = [];
  if (r.add) {
    if (db.players.some((p) => p.name.toLowerCase() === r.add.toLowerCase())) done.push(r.add + ' already irukkaar');
    else { db.players.push({ id: uid(), name: r.add }); save(); done.push('Added ' + r.add); }
  }
  if (r.shuffle) { A.shuffle(); done.push('Random teams'); }
  r.teams.forEach((ids, k) => {
    if (!ids || !ids.length) return;
    for (const id of Object.keys(draft.side)) if (draft.side[id] === k) delete draft.side[id];
    for (const id of ids) draft.side[id] = k;
    done.push(`${k ? draft.b : draft.a}: ${ids.map(pname).join(', ')}`);
  });
  if (r.overs) { draft.overs = r.overs; done.push(r.overs + ' overs'); }
  if (r.first !== null) { draft.first = r.first; done.push(`${r.first ? draft.b : draft.a} batting first`); }
  const unknown = r.unknown.filter((w) => /^[a-z]+$/.test(w) && w.length > 2);
  render();
  let msg = `🎤 "${esc(heard)}"<br><b>${esc(done.join(' · ') || '-')}</b>`;
  if (unknown.length) msg += `<br>❓ Theriyala: ${esc(unknown.join(', '))}. "add player ${esc(unknown[0])}" sollunga`;
  for (const a of r.ambiguous) msg += `<br>❓ "${esc(a.word)}" yaaru? ${esc(a.ids.map(pname).join(' / '))}. Full name sollunga`;
  toast(msg);
  if (r.start) A.start(); else say(done.join('. '));
}

function runCommand(c, heard) {
  const inn = cur();
  const show = (txt, withUndo) => toast(`🎤 "${heard}" → <b>${esc(txt)}</b>`, withUndo);
  if (c.type === 'undo') return undo();
  if (c.type === 'swap') { A.swap(); return show('Strike swapped'); }
  if (c.type === 'score') { const s = scoreLine(); say(s); return show(s); }
  if (c.type === 'setup') {
    const done = [];
    if (c.bowler) { inn.bowler = c.bowler; done.push(pname(c.bowler) + ' bowling'); }
    for (const id of c.batters) {
      if (!inn.striker) inn.striker = id;
      else if (!inn.nonStriker) inn.nonStriker = id;
      else { toast('Rendu batters already irukanga. Name ah tap panni maathunga.'); break; }
      done.push(pname(id) + ' batting');
    }
    if (!done.length) return;
    save(); render(); say(done.join(', '));
    return show(done.join(', '));
  }
  if (c.type === 'ball') { const b = ball(c); if (b) show(ballWords(b), true); }
}

// ---------- UI helpers ----------
let toastT;
function toast(html, withUndo, ms) {
  const t = $('#toast');
  t.innerHTML = `<span>${html}</span>` + (withUndo ? '<button onclick="A.undo()">Undo</button>' : '');
  t.classList.add('show'); clearTimeout(toastT);
  toastT = setTimeout(() => t.classList.remove('show'), ms || (withUndo ? 4500 : 3000));
}
function sheet(title, opts) {
  sheetFns = opts.map((o) => o.fn);
  $('#sheet').innerHTML = `<h3>${esc(title)}</h3><div class="opts">${opts.map((o, i) => `<button onclick="A.sheetPick(${i})">${esc(o.label)}</button>`).join('')}</div>`;
  $('#sheetBg').classList.add('show');
}

// ---------- views ----------
function render() {
  const tab = view === 'card' ? (cardId ? 'history' : 'match') : view;
  document.querySelectorAll('nav button').forEach((b) => b.classList.toggle('on', b.dataset.v === tab));
  const app = $('#app');
  if (view === 'players') app.innerHTML = vPlayers();
  else if (view === 'history') app.innerHTML = vHistory();
  else if (view === 'card') app.innerHTML = vCard(cardId ? db.history.find((m) => m.id === cardId) : db.current);
  else app.innerHTML = db.current ? vScore() : vNew();
}

// Mic button plus a text box: if browser voice fails, the phone keyboard's own mic (Gboard / iPhone dictation) still works.
function micBox(kind) {
  return `<button id="micBtn" onclick="A.${kind === 'setup' ? 'listenSetup' : 'listen'}()">🎤 Tap &amp; speak</button>
  <form class="cmd" onsubmit="A.typed(event,'${kind}')"><input name="c" placeholder="Illana inga type / keyboard 🎤 la pesunga" autocomplete="off" enterkeyhint="go"><button class="btn sec">Go</button></form>`;
}

function vPlayers() {
  const s = db.settings;
  return `<section class="card"><h2>Players (${db.players.length})</h2>
  <form onsubmit="A.addPlayer(event)"><input id="pn" placeholder="Player name" autocomplete="off"><button class="btn">Add</button></form>
  <p class="hint">🎤✏️ press panni nickname podunga (eg: Mohammed Ibrahim → <code>Ibu, Ibrahim</code>). Voice la nickname sonna kooda andha player ah purinjukkum.</p>
  <ul class="list">${db.players.map((p) => `<li><span>${esc(p.name)}${p.alias ? `<br><small class="muted">🎤 ${esc(p.alias)}</small>` : ''}</span><span><button class="x" title="Nickname" onclick="A.alias('${p.id}')">🎤✏️</button><button class="x" onclick="A.delPlayer('${p.id}')">✕</button></span></li>`).join('') || '<li class="muted">Innum players add pannala</li>'}</ul></section>
  <section class="card"><h2>Settings</h2>
  <label>Voice language<select onchange="A.set('lang',this.value)">
    <option value="en-IN" ${s.lang === 'en-IN' ? 'selected' : ''}>English (India), recommended for Tanglish</option>
    <option value="ta-IN" ${s.lang === 'ta-IN' ? 'selected' : ''}>Tamil (experimental)</option></select></label>
  <label>App score ah thirumba pesanuma?<select onchange="A.set('speak',this.value==='1')">
    <option value="1" ${s.speak ? 'selected' : ''}>Yes, speak every ball</option><option value="0" ${!s.speak ? 'selected' : ''}>No</option></select></label>
  <div class="links"><button class="btn sec" onclick="A.exportData()">⬇ Backup</button><button class="btn sec" onclick="A.importData()">⬆ Restore</button></div>
  <p class="hint">Data indha phone la mattum save aagum. Weekly backup eduthu WhatsApp la vechukonga.</p></section>`;
}

function vNew() {
  if (!draft) draft = { a: 'Team A', b: 'Team B', overs: 6, side: {}, first: 0 };
  if (db.players.length < 4) return `<section class="card"><h2>New match</h2><p>Minimum 4 players venum.</p><button class="btn big" onclick="A.go('players')">➕ Add players</button>
  ${micBox('setup')}<p class="hint">Voice la: <code>add player Kumar</code></p></section>`;
  const cnt = (k) => Object.values(draft.side).filter((v) => v === k).length;
  const chip = (p) => { const s = draft.side[p.id]; return `<button class="chip ${s === 0 ? 'ta' : s === 1 ? 'tb' : ''}" onclick="A.cycle('${p.id}')">${esc(p.name)}</button>`; };
  return `${micBox('setup')}
  <section class="card help"><b>Voice la match set pannunga:</b><br>
  <code>Team A Kumar Ravi Arun</code> · <code>Team B Surendran Karthi Vijay</code> · <code>6 overs</code> · <code>Team B batting first</code> · <code>random teams</code> · <code>add player Dinesh</code> · <code>start</code><br>
  Ellaam ore sentence la kooda sollalam.</section>
  <section class="card"><h2>New match</h2>
  <div class="row"><label>Team 1<input value="${esc(draft.a)}" onchange="draft.a=this.value;A.r()"></label>
  <label>Team 2<input value="${esc(draft.b)}" onchange="draft.b=this.value;A.r()"></label></div>
  <label>Overs<input type="number" inputmode="numeric" min="1" max="50" value="${draft.overs}" onchange="draft.overs=+this.value"></label>
  <p class="hint">Player ah tap pannunga: 1st tap → Team 1, 2nd → Team 2, 3rd → remove</p>
  <div class="chips">${db.players.map(chip).join('')}</div>
  <p class="muted"><span class="dot ta"></span>${esc(draft.a)}: ${cnt(0)} &nbsp; <span class="dot tb"></span>${esc(draft.b)}: ${cnt(1)}</p>
  <button class="btn sec" onclick="A.shuffle()">🎲 Random teams (ellarum)</button>
  <label style="margin-top:12px">Batting first<select onchange="draft.first=+this.value">
    <option value="0">${esc(draft.a)}</option><option value="1" ${draft.first ? 'selected' : ''}>${esc(draft.b)}</option></select></label>
  <button class="btn big" onclick="A.start()">▶ Start match</button></section>`;
}

function vScore() {
  const m = db.current, inn = cur(), st = stats(inn), bt = m.teams[inn.bat];
  let target = '';
  if (m.innings.length === 2) {
    const t = stats(m.innings[0]).runs + 1;
    target = `<div class="target">Target ${t} · Need ${Math.max(0, t - st.runs)} off ${m.overs * 6 - st.legal} balls</div>`;
  }
  const crr = st.legal ? (st.runs * 6 / st.legal).toFixed(2) : '0.00';
  const batRow = (id, slot, on) => id
    ? `<div class="bat ${on ? 'on' : ''}" onclick="A.pick('${slot}')"><span>${on ? '🏏 ' : ''}${esc(pname(id))}</span><b>${st.bat[id].r}</b><small>(${st.bat[id].b})</small></div>`
    : `<div class="bat empty" onclick="A.pick('${slot}')">+ Select batter</div>`;
  const bw = inn.bowler && st.bowl[inn.bowler];
  const bowlRow = inn.bowler
    ? `<div class="bowl" onclick="A.pick('bowler')"><span>⚾ ${esc(pname(inn.bowler))}</span><small>${bw ? `${ovs(bw.balls)}-${bw.r}-${bw.w}` : '0.0-0-0'}</small></div>`
    : `<div class="bowl empty" onclick="A.pick('bowler')">+ Select bowler</div>`;
  let start = 0, l = 0;
  inn.balls.forEach((b, i) => { if (b.legal) { l++; if (l % 6 === 0) start = i + 1; } });
  const over = inn.balls.slice(start).map((b) => `<div class="b ${b.wk ? 'w' : b.et ? 'x' : b.bat === 4 ? 'f' : b.bat === 6 ? 's' : ''}">${ballLabel(b)}</div>`).join('') || '<span class="muted">New over</span>';

  const head = `<section class="card score"><div class="team">${esc(bt.name)} batting · ${m.innings.length === 1 ? '1st' : '2nd'} innings · ${m.overs} ov</div>
    <div class="big">${st.runs}/${st.wkts}</div><div class="ov">Overs ${ovs(st.legal)} · CRR ${crr}</div>${target}</section>`;

  if (m.done) return `<div class="result">🏆 ${esc(m.result)}</div>${head}
    <div class="links"><button class="btn" onclick="A.card()">📋 Scorecard</button><button class="btn" onclick="A.share()">📤 Share</button></div>
    <div class="links"><button class="btn sec" onclick="A.undo()">↶ Undo last ball</button><button class="btn" onclick="A.finish()">✅ Save &amp; new match</button></div>`;

  return `${head}<section class="card">
    ${batRow(inn.striker, 'striker', true)}${batRow(inn.nonStriker, 'nonStriker', false)}${bowlRow}
    <div class="over">${over}</div></section>
    ${micBox('score')}
    <div class="pad">
      ${[0, 1, 2, 3].map((r) => `<button class="k" onclick="A.run(${r})">${r === 0 ? '•' : r}</button>`).join('')}
      <button class="k r4" onclick="A.run(4)">4</button><button class="k r6" onclick="A.run(6)">6</button>
      <button class="k ex" onclick="A.extra('wd')">Wide</button><button class="k ex" onclick="A.extra('nb')">No ball</button>
      <button class="k ex" onclick="A.extra('b')">Bye</button><button class="k ex" onclick="A.extra('lb')">Leg bye</button>
      <button class="k sm" onclick="A.swap()">⇄ Swap</button><button class="k sm" onclick="A.undo()">↶ Undo</button>
      <button class="k out" onclick="A.out()">OUT</button>
    </div>
    <div class="links"><button class="btn sec" onclick="A.card()">📋 Scorecard</button><button class="btn sec" onclick="A.share()">📤 Share</button><button class="btn sec" onclick="A.endInn()">⏹ End innings</button><button class="btn sec" onclick="A.abandon()">✕ Abandon</button></div>
    <section class="card help" style="margin-top:12px"><b>Voice commands:</b> <code>four</code> · <code>six</code> · <code>dot</code> · <code>single</code> / <code>two</code> · <code>wide</code> · <code>wide two</code> · <code>no ball four</code> · <code>leg bye one</code> · <code>bowled</code> / <code>caught</code> / <code>run out</code> · <code>Kumar Ravi batting, Surendran bowling</code> · <code>swap</code> · <code>undo</code> · <code>score</code><br>Tanglish um ok: <code>naalu</code>, <code>aaru</code>, <code>rendu</code>, <code>onnu</code></section>`;
}

function howOut(o) {
  if (!o) return 'not out';
  const by = pname(o.by);
  return { bowled: `b ${by}`, caught: `c b ${by}`, lbw: `lbw b ${by}`, stumped: `st b ${by}`, 'run out': 'run out', 'hit wicket': `hit wkt b ${by}`, out: `out b ${by}` }[o.kind] || o.kind;
}

function vCard(m) {
  if (!m) { view = 'match'; return vScore(); }
  const inns = m.innings.map((inn) => {
    const st = stats(inn);
    const e = st.ext;
    return `<section class="card"><h2>${esc(m.teams[inn.bat].name)}: ${st.runs}/${st.wkts} <small class="muted">(${ovs(st.legal)} ov)</small></h2>
    <table><tr><th>Batter</th><th>R</th><th>B</th><th>4s</th><th>6s</th><th>SR</th></tr>
    ${st.order.map((id) => { const x = st.bat[id]; return `<tr><td>${esc(pname(id))}<small>${esc(howOut(x.out))}</small></td><td><b>${x.r}</b></td><td>${x.b}</td><td>${x.f}</td><td>${x.s}</td><td>${x.b ? (x.r * 100 / x.b).toFixed(0) : '-'}</td></tr>`; }).join('')}
    </table><p class="hint">Extras ${e.wd + e.nb + e.b + e.lb} (wd ${e.wd}, nb ${e.nb}, b ${e.b}, lb ${e.lb})</p>
    <table><tr><th>Bowler</th><th>O</th><th>R</th><th>W</th><th>Econ</th></tr>
    ${st.border.map((id) => { const x = st.bowl[id]; return `<tr><td>${esc(pname(id))}</td><td>${ovs(x.balls)}</td><td>${x.r}</td><td><b>${x.w}</b></td><td>${x.balls ? (x.r * 6 / x.balls).toFixed(1) : '-'}</td></tr>`; }).join('')}
    </table></section>`;
  }).join('');
  return `${m.result ? `<div class="result">🏆 ${esc(m.result)}</div>` : ''}
  <p class="muted">${esc(m.teams[0].name)} vs ${esc(m.teams[1].name)} · ${new Date(m.date).toLocaleDateString()} · ${m.overs} overs</p>
  ${inns}<div class="links"><button class="btn" onclick="A.share('${m.id}')">📤 Share</button><button class="btn sec" onclick="A.back()">← Back</button></div>`;
}

function vHistory() {
  const agg = {};
  for (const m of db.history) {
    const seen = new Set();
    for (const inn of m.innings) {
      const st = stats(inn);
      for (const id of st.order) {
        const a = agg[id] || (agg[id] = { m: 0, r: 0, hs: 0, w: 0, b: 0 });
        a.r += st.bat[id].r; a.b += st.bat[id].b; a.hs = Math.max(a.hs, st.bat[id].r); seen.add(id);
      }
      for (const id of st.border) { const a = agg[id] || (agg[id] = { m: 0, r: 0, hs: 0, w: 0, b: 0 }); a.w += st.bowl[id].w; seen.add(id); }
    }
    for (const t of m.teams) for (const id of t.players) { (agg[id] || (agg[id] = { m: 0, r: 0, hs: 0, w: 0, b: 0 })); seen.add(id); }
    seen.forEach((id) => agg[id].m++);
  }
  const ids = Object.keys(agg);
  const runs = ids.filter((id) => agg[id].r).sort((a, b) => agg[b].r - agg[a].r).slice(0, 10);
  const wk = ids.filter((id) => agg[id].w).sort((a, b) => agg[b].w - agg[a].w).slice(0, 10);
  return `<section class="card"><h2>🏆 Season leaderboard</h2>
  ${db.history.length ? `<h3>Top run scorers</h3><table><tr><th>Player</th><th>M</th><th>Runs</th><th>HS</th><th>SR</th></tr>
  ${runs.map((id) => { const a = agg[id]; return `<tr><td>${esc(pname(id))}</td><td>${a.m}</td><td><b>${a.r}</b></td><td>${a.hs}</td><td>${a.b ? (a.r * 100 / a.b).toFixed(0) : '-'}</td></tr>`; }).join('')}</table>
  <h3>Top wicket takers</h3><table><tr><th>Player</th><th>M</th><th>Wkts</th></tr>
  ${wk.map((id) => `<tr><td>${esc(pname(id))}</td><td>${agg[id].m}</td><td><b>${agg[id].w}</b></td></tr>`).join('') || '<tr><td class="muted">-</td></tr>'}</table>`
    : '<p class="muted">Match mudinjadhum "Save &amp; new match" press pannunga. Inga stats varum.</p>'}</section>
  <section class="card"><h2>Matches</h2><ul class="list">
  ${db.history.map((m) => `<li onclick="A.card('${m.id}')"><span>${new Date(m.date).toLocaleDateString()}: ${esc(m.teams[0].name)} vs ${esc(m.teams[1].name)}<br><small class="muted">${esc(m.result || '')}</small></span><span>›</span></li>`).join('') || '<li class="muted">Innum matches illa</li>'}
  </ul></section>`;
}

function shareText(m) {
  const lines = [`🏏 ${m.teams[0].name} vs ${m.teams[1].name} (${m.overs} overs), ${new Date(m.date).toLocaleDateString()}`];
  for (const inn of m.innings) {
    const st = stats(inn);
    lines.push('', `*${m.teams[inn.bat].name} ${st.runs}/${st.wkts}* (${ovs(st.legal)} ov)`);
    const top = [...st.order].sort((a, b) => st.bat[b].r - st.bat[a].r).slice(0, 3);
    lines.push('🏏 ' + top.map((id) => `${pname(id)} ${st.bat[id].r}${st.bat[id].out ? '' : '*'}(${st.bat[id].b})`).join(', '));
    const tb = [...st.border].sort((a, b) => st.bowl[b].w - st.bowl[a].w || st.bowl[a].r - st.bowl[b].r).slice(0, 2);
    if (tb.length) lines.push('⚾ ' + tb.map((id) => `${pname(id)} ${st.bowl[id].w}/${st.bowl[id].r}`).join(', '));
  }
  if (m.result) lines.push('', '🏆 ' + m.result);
  return lines.join('\n');
}

// ---------- actions ----------
const A = window.A = {
  r: render,
  go(v) { view = v; cardId = null; render(); scrollTo(0, 0); },
  listen: () => listen(handleVoice),
  listenSetup: () => listen(handleSetupVoice),
  addPlayer(e) {
    e.preventDefault();
    const name = $('#pn').value.trim(); if (!name) return;
    if (db.players.some((p) => p.name.toLowerCase() === name.toLowerCase())) return toast('Indha name already irukku');
    db.players.push({ id: uid(), name }); save(); render(); $('#pn').focus();
  },
  delPlayer(id) {
    if (db.current && db.current.teams.some((t) => t.players.includes(id))) return toast('Current match la vilayaduraanga. Remove panna mudiyaadhu.');
    if (!confirm(`Remove ${pname(id)}? Old match la name "?" nu varum.`)) return;
    db.players = db.players.filter((p) => p.id !== id); save(); render();
  },
  set(k, v) { db.settings[k] = v; save(); },
  alias(id) {
    const p = db.players.find((x) => x.id === id);
    const v = prompt(`${p.name}: voice la vera enna per la kooptuveenga? (comma separate pannunga, eg: Ibu, Ibrahim)`, p.alias || '');
    if (v === null) return;
    p.alias = v.split(',').map((x) => x.trim()).filter(Boolean).join(', '); save(); render();
  },
  cycle(id) { const s = draft.side[id]; if (s === undefined) draft.side[id] = 0; else if (s === 0) draft.side[id] = 1; else delete draft.side[id]; render(); },
  shuffle() {
    const ids = db.players.map((p) => p.id).sort(() => Math.random() - 0.5);
    draft.side = {}; ids.forEach((id, i) => { draft.side[id] = i % 2; }); render();
  },
  start() {
    const t = (k) => Object.keys(draft.side).filter((id) => draft.side[id] === k);
    if (t(0).length < 2 || t(1).length < 2) return toast('Each team ku minimum 2 players venum');
    db.current = { id: uid(), date: new Date().toISOString(), overs: Math.max(1, draft.overs | 0),
      teams: [{ name: draft.a.trim() || 'Team A', players: t(0) }, { name: draft.b.trim() || 'Team B', players: t(1) }],
      innings: [newInn(draft.first)], done: false, result: null };
    draft = null; save(); render();
    toast('Match start! Sollunga: "Kumar Ravi batting, Surendran bowling"');
    say('Match started. Tell batters and bowler');
  },
  pick(slot) {
    const m = db.current, inn = cur(), st = stats(inn);
    if (slot === 'bowler') {
      return sheet('Bowler?', m.teams[1 - inn.bat].players.map((id) => ({
        label: pname(id) + (id === inn.lastBowler ? ' (last over)' : ''), fn: () => { inn.bowler = id; save(); render(); } })));
    }
    const avail = m.teams[inn.bat].players.filter((id) => !(st.bat[id] && st.bat[id].out) && id !== inn.striker && id !== inn.nonStriker);
    if (!avail.length) return toast('Vera batters illa');
    sheet(slot === 'striker' ? 'Striker (on strike)?' : 'Non-striker?', avail.map((id) => ({ label: pname(id), fn: () => { inn[slot] = id; save(); render(); } })));
  },
  run(r) { ball({ bat: r }); },
  extra(et) {
    const opts = et === 'wd' ? [0, 1, 2, 3, 4].map((r) => ({ label: r ? `Wide + ${r} run` : 'Wide', fn: () => ball({ ext: 1 + r, et }) }))
      : et === 'nb' ? [0, 1, 2, 3, 4, 6].map((r) => ({ label: r ? `No ball + ${r}` : 'No ball', fn: () => ball({ bat: r, ext: 1, et }) }))
        : [1, 2, 3, 4].map((r) => ({ label: `${r} ${et === 'b' ? 'bye' : 'leg bye'}`, fn: () => ball({ ext: r, et }) }));
    sheet({ wd: 'Wide', nb: 'No ball (runs off bat)', b: 'Byes', lb: 'Leg byes' }[et], opts);
  },
  out() {
    const inn = cur();
    if (!inn.striker || !inn.nonStriker || !inn.bowler) return ball({});
    sheet('How out?', ['bowled', 'caught', 'lbw', 'stumped', 'run out', 'hit wicket'].map((k) => ({
      label: cap(k), fn: () => k !== 'run out' ? ball({ wk: { kind: k } })
        : sheet('Yaar out?', [inn.striker, inn.nonStriker].map((id) => ({
          label: pname(id), fn: () => sheet('Runs completed?', [0, 1, 2, 3].map((r) => ({ label: String(r), fn: () => ball({ bat: r, wk: { kind: 'run out', out: id } }) }))) }))) })));
  },
  swap() { const inn = cur(); [inn.striker, inn.nonStriker] = [inn.nonStriker, inn.striker]; save(); render(); },
  undo,
  endInn() { if (confirm('Indha innings ah end pannanuma?')) { say(endInnings()); save(); render(); } },
  abandon() { if (confirm('Match ah delete pannanuma? Save aagaadhu.')) { db.current = null; save(); render(); } },
  finish() { db.history.unshift(db.current); db.current = null; save(); view = 'history'; render(); toast('Match saved ✅'); },
  card(id) { cardId = id || null; view = 'card'; render(); scrollTo(0, 0); },
  back() { view = cardId ? 'history' : 'match'; cardId = null; render(); },
  async share(id) {
    const m = id ? (db.history.find((x) => x.id === id) || db.current) : db.current;
    const text = shareText(m);
    try {
      if (navigator.share) await navigator.share({ text });
      else { await navigator.clipboard.writeText(text); toast('Copied! WhatsApp la paste pannunga'); }
    } catch (e) { /* user closed share sheet */ }
  },
  exportData() {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(db)], { type: 'application/json' }));
    a.download = `cricket-backup-${new Date().toISOString().slice(0, 10)}.json`; a.click();
  },
  importData() {
    const i = document.createElement('input'); i.type = 'file'; i.accept = 'application/json,.json';
    i.onchange = async () => {
      try {
        const d = JSON.parse(await i.files[0].text());
        if (!Array.isArray(d.players) || !Array.isArray(d.history)) throw new Error('bad file');
        if (!confirm('Current data ellam indha backup aala replace aagum. OK?')) return;
        localStorage.setItem(KEY, JSON.stringify(d)); location.reload();
      } catch (e) { toast('Backup file thappu'); }
    };
    i.click();
  },
  closeSheet() { $('#sheetBg').classList.remove('show'); },
  sheetPick(i) { const f = sheetFns[i]; A.closeSheet(); f(); },
  typed(e, kind) {
    e.preventDefault();
    const v = e.target.c.value.trim(); if (!v) return;
    (kind === 'setup' ? handleSetupVoice : handleVoice)([v]);
    const f = document.querySelector('form.cmd input'); if (f) { f.value = ''; }
  },
  _voice: handleVoice,
  _setupVoice: handleSetupVoice,
};

render();
