/* Shared by /piano and /harmonium: finds finger taps anywhere in view, and works out which tune is being played. */

/* ---------- fingers ---------- */
const MCP = { 4: 2, 8: 5, 12: 9, 16: 13, 20: 17 };
const OFFSET = { 4: -2, 8: -1, 12: 0, 16: 1, 20: 2 };        // steps away from the middle finger
export const FINGER = { 4: 'thumb', 8: 'index', 12: 'middle', 16: 'ring', 20: 'pinky' };
const ON = .15, OFF = .07, HAND_ON = .34;                     // in hand sizes, so distance from the camera doesn't matter

/* opts: aspect() width/height of the view, count() how many notes, thumbs(), span [left, right] of the view that covers the scale, down(id, step), up(id) */
export function createHands(opts) {
  let tracks = [], nextId = 1;
  const lift = (tr, f) => { if (f.down) { f.down = false; opts.up(f.id); } };

  /* match hands frame to frame by where they are, since left/right labels can flicker */
  function match(hands, t) {
    const free = [...tracks], out = [];
    for (const h of hands) {
      let best = null, bd = .3;
      for (const tr of free) { const d = Math.hypot(tr.c.x - h.pts[9].x, tr.c.y - h.pts[9].y); if (d < bd) { bd = d; best = tr; } }
      if (best) free.splice(free.indexOf(best), 1); else tracks.push(best = { id: nextId++, fingers: {}, c: h.pts[9], base: null, votes: 0, born: t, hand: null, dir: 1, lastTap: -9, taps: 0 });
      best.votes = best.votes * .95 + (h.label === 'Right' ? 1 : h.label === 'Left' ? -1 : 0);
      best.pts = h.pts; best.seen = t; out.push(best);
    }
    for (const tr of free) if (t - tr.seen > .25) { Object.values(tr.fingers).forEach(f => lift(tr, f)); if (tr.hand) lift(tr, tr.hand); tracks.splice(tracks.indexOf(tr), 1); }
    return out;
  }

  function play(tr, t) {
    const A = opts.aspect(), P = tr.pts, d = (a, b) => Math.hypot((P[a].x - P[b].x) * A, P[a].y - P[b].y);
    const dt = Math.min(.12, Math.max(.001, t - (tr.t ?? t - .033))); tr.t = t;
    const raw = Math.max(d(0, 9), d(0, 5), d(5, 17) * 1.35, .03);
    tr.size = tr.size ? tr.size + (raw - tr.size) * Math.min(1, dt * 5) : raw;
    tr.c = P[9];
    const spread = P[17].x - P[5].x; if (Math.abs(spread) * A > tr.size * .15) tr.dir = Math.sign(spread);   // which way the fingers run
    const tips = opts.thumbs() ? [4, 8, 12, 16, 20] : [8, 12, 16, 20], state = tips.map(tip => tr.fingers[tip] ||= { id: `air${tr.id}-${tip}`, tip, down: false, s: null, rest: 0, peak: 0 });
    for (const k in tr.fingers) if (!tips.includes(+k)) { lift(tr, tr.fingers[k]); delete tr.fingers[k]; }

    /* the hand's place picks the group of notes, each finger owns one of them. held still while anything is down */
    const lo = opts.thumbs() ? 2 : (tr.dir > 0 ? 1 : 2), hi = opts.count() - 1 - (opts.thumbs() ? 2 : (tr.dir > 0 ? 2 : 1));
    const [L, R] = opts.span, want = lo + Math.max(0, Math.min(1, (tr.c.x - L) / (R - L))) * (hi - lo);
    const busy = state.some(f => f.down) || tr.hand?.down || t - tr.lastTap < .12;
    if (tr.base === null || tr.base > hi || tr.base < lo || (!busy && Math.abs(want - tr.base) > .68)) tr.base = Math.round(want);
    for (const f of state) f.step = tr.base + OFFSET[f.tip] * tr.dir;

    /* a tap is one fingertip dropping compared to its own knuckle, so moving the whole hand around doesn't count */
    const fresh = [];
    for (const f of state) {
      const s = (P[f.tip].y - P[MCP[f.tip]].y) / tr.size, prev = f.s ?? s;
      f.s = prev + (s - prev) * (1 - Math.exp(-dt * 45)); f.v = (f.s - prev) / dt;
      if (f.rest0 === undefined) { f.rest = f.s; f.rest0 = 1; }
      f.d = f.s - f.rest;
      if (f.down || f.shadow) {
        f.peak = Math.max(f.peak, f.d); f.rest += .03 * dt;
        if (f.d < OFF || f.d < f.peak * .5) { lift(tr, f); f.shadow = false; f.rest = Math.min(f.s, f.rest + f.d * .8); f.wait = t + .05; }
      } else {
        f.rest += f.d * Math.min(1, dt * (f.d < 0 ? 14 : 1.6));
        if (f.d > ON * (f.tip === 4 ? 1.25 : 1) && f.v > .5 && t > (f.wait || 0)) fresh.push(f);
      }
    }
    const most = Math.max(...state.map(f => f.d));
    fresh.sort((a, b) => b.d - a.d);
    for (const f of fresh) {
      if (t - tr.lastTap > .09) tr.taps = 0;
      const recent = state.filter(o => o !== f && o.down && t - o.at < .16);
      const dragged = f.d < most * .72 || recent.some(o => f.d < o.peak * .72);       // neighbours get pulled along by the real one
      f.peak = f.d;
      if (dragged || tr.taps >= 2) { f.shadow = true; continue; }
      if (tr.hand?.down) { lift(tr, tr.hand); tr.hand.rest = tr.hand.y; }
      f.down = true; f.at = t; tr.taps++; tr.lastTap = t; opts.down(f.id, f.step);
    }

    /* poking with the whole hand works too: it plays the finger that is stretched out most */
    const hd = tr.hand ||= { id: `air${tr.id}-hand`, down: false, rest: tr.c.y, y: tr.c.y, peak: 0 };
    const y0 = hd.y; hd.y += (tr.c.y - hd.y) * (1 - Math.exp(-dt * 40)); const hv = (hd.y - y0) / dt / tr.size, drop = (hd.y - hd.rest) / tr.size;
    if (hd.down) { hd.peak = Math.max(hd.peak, drop); hd.rest += .03 * tr.size * dt; if (drop < hd.peak * .6 || t - hd.at > 2.5) { lift(tr, hd); hd.rest = hd.y; } }
    else {
      hd.rest += (hd.y - hd.rest) * Math.min(1, dt * (drop < 0 ? 14 : 3));
      if (drop > HAND_ON && hv > 3 && t - tr.born > .3 && t - tr.lastTap > .2 && !state.some(f => f.down)) {
        const lead = state.map(f => [d(f.tip, MCP[f.tip]) + (f.tip === 8 ? .1 * tr.size : 0), f]).sort((a, b) => b[0] - a[0])[0][1];
        hd.down = true; hd.at = t; hd.peak = drop; hd.lead = lead.tip; tr.lastTap = t; opts.down(hd.id, lead.step);
      }
    }
    return state.map(f => ({ x: P[f.tip].x, y: P[f.tip].y, step: f.step, down: f.down || (hd.down && hd.lead === f.tip), tip: f.tip, id: hd.down && hd.lead === f.tip ? hd.id : f.id }));
  }

  return { match, play, stop(tr) { Object.values(tr.fingers).forEach(f => lift(tr, f)); if (tr.hand) lift(tr, tr.hand); }, reset() { tracks.forEach(tr => this.stop(tr)); tracks = []; } };
}

/* ---------- tunes. all old and traditional. [semitones from home, beats] ---------- */
const T = (n, b) => { const N = n.trim().split(/\s+/).map(Number), B = b.trim().split(/\s+/).map(Number); return { n: N, b: B }; };
const tw = '0 0 7 7 9 9 7 5 5 4 4 2 2 0', twb = '1 1 1 1 1 1 2 1 1 1 1 1 1 2';
const jb = '4 4 4 4 4 4 4 7 0 2 4 5 5 5 5 5 4 4 4 4', jbb = '1 1 2 1 1 2 1 1 1.5 .5 4 1 1 1.5 .5 1 1 1 .5 .5';
const od = '4 4 5 7 7 5 4 2 0 0 2 4', odb = '1 1 1 1 1 1 1 1 1 1 1 1';
export const TUNES = {
  'jingle bells': T(`${jb} 4 2 2 4 2 7 ${jb} 7 7 5 2 0`, `${jbb} 1 1 1 1 2 2 ${jbb} 1 1 1 1 4`),
  'silent night': T('7 9 7 4 7 9 7 4 14 14 11 12 12 7 9 9 12 11 9 7 9 7 4 9 9 12 11 9 7 9 7 4 14 14 17 14 11 12 16 12 7 4 7 5 2 0', '1.5 .5 1 3 1.5 .5 1 3 2 1 3 2 1 3 2 1 1.5 .5 1 1.5 .5 1 3 2 1 1.5 .5 1 1.5 .5 1 3 2 1 1.5 .5 1 3 3 1 1 1 1.5 .5 1 3'),
  'twinkle twinkle': T(`${tw} 7 7 5 5 4 4 2 7 7 5 5 4 4 2 ${tw}`, `${twb} ${twb} ${twb}`),
  'happy birthday': T('-5 -5 -3 -5 0 -1 -5 -5 -3 -5 2 0 -5 -5 7 4 0 -1 -3 5 5 4 0 2 0', '.75 .25 1 1 1 2 .75 .25 1 1 1 2 .75 .25 1 1 1 1 2 .75 .25 1 1 1 2'),
  'ode to joy': T(`${od} 4 2 2 ${od} 2 0 0`, `${odb} 1.5 .5 2 ${odb} 1.5 .5 2`),
  'frere jacques': T('0 2 4 0 0 2 4 0 4 5 7 4 5 7 7 9 7 5 4 0 7 9 7 5 4 0 0 -5 0 0 -5 0', '1 1 1 1 1 1 1 1 1 1 2 1 1 2 .5 .5 .5 .5 1 1 .5 .5 .5 .5 1 1 1 1 2 1 1 2'),
  'auld lang syne': T('-5 0 0 0 4 2 0 2 4 0 0 4 7 9 9 7 4 4 0 2 0 2 4 0 -3 -3 -5 0', '1 1.5 .5 1 1 1.5 .5 1 1 1.5 .5 1 1 3 1 1.5 .5 1 1 1.5 .5 1 1 1.5 .5 1 1 3'),
  'amazing grace': T('-5 0 4 0 4 2 0 -3 -5 -5 0 4 0 4 2 7 4 7 4 7 4 0 -5 -3 0 0 -3 -5 -5 0 4 0 4 2 0', '1 2 .5 .5 2 1 2 1 2 1 2 .5 .5 2 1 5 1 1.5 .5 .5 .5 2 1 1.5 .5 .5 .5 2 1 2 .5 .5 2 1 5'),
  'when the saints': T('0 4 5 7 0 4 5 7 0 4 5 7 4 0 4 2 4 4 2 0 0 4 7 7 5 4 5 7 4 0 2 0', '1 1 1 5 1 1 1 5 1 1 1 2 2 2 2 4 1 1 1 3 1 2 1 1 4 1 1 2 2 2 2 4'),
  'oh susanna': T('0 2 4 7 7 9 7 4 0 2 4 4 2 0 2 0 2 4 7 7 9 7 4 0 2 4 4 2 2 0', '.5 .5 1 1 1.5 .5 1 1 1.5 .5 1 1 1 1 3 .5 .5 1 1 1.5 .5 1 1 1.5 .5 1 1 1 1 4'),
  'greensleeves': T('0 3 5 7 8 7 5 2 -2 0 2 3 0 0 -1 0 2 -1 -5', '1 2 1 1.5 .5 1 2 1 1.5 .5 1 2 1 1.5 .5 1 2 1 3'),
  'fur elise': T('4 3 4 3 4 -1 2 0 -3 -12 -8 -3 -1 -8 -4 -1 0 -8 4 3 4 3 4 -1 2 0 -3 -12 -8 -3 -1 -8 0 -1 -3', '.5 .5 .5 .5 .5 .5 .5 .5 1 .5 .5 .5 1 .5 .5 .5 1 .5 .5 .5 .5 .5 .5 .5 .5 .5 1 .5 .5 .5 1 .5 .5 .5 2'),
  'jana gana mana': T('0 2 4 4 4 4 4 4 4 4 4 2 4 5 4 4 4 2 2 2 -1 2 0', '1 1 1 1 1 1 1 1 2 1 1 1 1 3 2 1 1 2 1 1 1 1 4'),
};

/* reads notes the ways people write them: numbers (1 1 5 5), sargam (sa re ga, sa' for the high one, ni. for a low one)
   or letters (C D E, F#, Bb, C5). each line, or anything between commas, can end in x2. lyrics are skipped */
const LETTER = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };
const UNIT = "(?:sa|re|ga|ma|pa|dha|ni)['.]*|[A-Ga-g][#♯b♭]?[2-7]?|\\d";
export function readTune(text, nums, sargam) {
  const out = [];
  for (const line of text.replace(/[’‘`]/g, "'").split(/[\n,|]+/)) {
    const rep = line.match(/[x×]\s*(\d)\s*$/i), body = rep ? line.slice(0, rep.index) : line, part = [];
    for (const word of body.split(/[\s\-–—()]+/)) {
      const low = /^(sa|re|ga|ma|pa|dha|ni)/i.test(word) ? word.toLowerCase() : word;
      if (!low || !new RegExp(`^(?:${UNIT})+$`).test(low)) continue;
      for (const u of low.match(new RegExp(UNIT, 'g'))) {
        const sar = u.match(/^(sa|re|ga|ma|pa|dha|ni)(['.]*)$/);
        if (/^\d$/.test(u)) { if (nums[+u - 1] !== undefined) part.push(nums[+u - 1]); }
        else if (sar) part.push(sargam[sar[1]] + 12 * ((sar[2].match(/'/g) || []).length - (sar[2].match(/\./g) || []).length));
        else {
          const pc = LETTER[u[0].toLowerCase()] + (/[#♯]/.test(u) ? 1 : /.[b♭]/.test(u) ? -1 : 0), oct = u.match(/\d$/);
          let m = 60 + pc; const prev = part.at(-1) ?? out.at(-1);
          if (oct) m = 12 * (+oct[0] + 1) + pc; else if (prev !== undefined) m += 12 * Math.round((prev - m) / 12);      // no octave given: stay close to the last note
          part.push(m);
        }
      }
    }
    for (let i = 0; i < (rep ? +rep[1] : 1); i++) out.push(...part);
  }
  return out.filter(m => m >= 41 && m <= 91);
}

/* how well the last few taps fit the start of a tune: do the ups and downs agree, and does the rhythm */
export function fit(taps, tune) {
  const n = taps.length; if (n > tune.n.length || n < 2) return 0;
  let shape = 0; const logs = [];
  for (let i = 1; i < n; i++) {
    const a = taps[i].midi - taps[i - 1].midi, b = tune.n[i] - tune.n[i - 1];
    shape += Math.sign(a) === Math.sign(b) ? 1 - Math.min(.3, Math.abs(a - b) * .04) : (a === 0 || b === 0) ? .25 : 0;
    if (tune.b) logs.push(Math.log2((taps[i].t - taps[i - 1].t) / tune.b[i - 1]));
  }
  shape /= n - 1; if (!tune.b) return shape * .95;
  const mean = logs.reduce((s, x) => s + x, 0) / logs.length, off = logs.reduce((s, x) => s + Math.abs(x - mean), 0) / logs.length;
  return .55 * shape + .45 * Math.exp(-off * 2);
}

/* mode: 'auto' listens and joins in, 'free' never does, or the name of a tune to follow from the first tap */
export function createTuner({ centre, range, mine }) {
  let mode = 'auto', taps = [], on = null, pos = 0, last = -9;
  let key = null;                                             // when it joins in, stay in the key already being played
  const place = tu => tu.fixed ? 0 : key !== null ? key : centre - Math.round((Math.min(...tu.n) + Math.max(...tu.n)) / 2);
  const all = () => { return { ...TUNES, ...mine() }; };
  return {
    get playing() { return on; },
    get next() { const tu = on && all()[on]; return tu ? tu.n[pos % tu.n.length] + place(tu) : null; },
    set(m) { mode = m; key = null; taps = []; pos = 0; on = m === 'auto' || m === 'free' ? null : m; },
    idle(t) { if (t - last > 3) { taps = []; if (mode === 'auto') on = null; if (pos && t - last > 4) pos = 0; } },
    /* give it the note the finger would play, get back the note that should sound (null = same tap, ignore) */
    tap(midi, t) {
      this.idle(t);
      const tu = on && all()[on];
      if (tu) {
        if (t - last < .085) return null;
        last = t; const note = tu.n[pos] + place(tu); pos++;
        if (pos >= tu.n.length) { pos = 0; if (mode === 'auto') { on = null; taps = []; } }
        return note;
      }
      const chord = t - last < .085; last = t;
      if (mode !== 'auto' || chord) return midi;
      taps.push({ midi, t }); if (taps.length > 12) taps.shift();
      let best = [0], second = 0;
      for (const [name, tune] of Object.entries(all())) {
        let top = [0];
        for (let len = 5; len <= taps.length; len++) { const s = fit(taps.slice(-len), tune) + Math.min(.05, (len - 5) * .01); if (s > top[0]) top = [s, name, len]; }
        if (top[0] > best[0]) { second = best[0]; best = top; } else second = Math.max(second, top[0]);
      }
      if (best[0] > Math.max(.84, .92 - (best[2] - 5) * .03) && best[0] - second > .07) {
        on = best[1]; const tu = all()[on], len = best[2], gaps = taps.slice(-len).map((x, i) => x.midi - tu.n[i]).sort((a, b) => a - b);
        key = Math.max(range[0] - Math.min(...tu.n), Math.min(range[1] - Math.max(...tu.n), gaps[len >> 1])); pos = len % tu.n.length;
      }
      return midi;
    },
  };
}

/* ---------- the songbook: pick a tune, add your own by typing or recording. both instruments share it, saved in this browser ---------- */
export function songbook({ centre, range, parse, reset, example, oldKey }) {
  const $ = id => document.getElementById(id), KEY = 'air-tunes', NOTE = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  let book = {}, editing = null, rec = null, beats = null;
  try { book = JSON.parse(localStorage.getItem(KEY)) || {}; const old = localStorage.getItem(oldKey); if (old) { const n = parse(old); if (n.length && !book['my tune']) book['my tune'] = { text: old, n, b: null }; localStorage.removeItem(oldKey); store(); } } catch (e) {}
  function store() { try { localStorage.setItem(KEY, JSON.stringify(book)); return true; } catch (e) { return false; } }
  const tuner = createTuner({ centre, range, mine: () => Object.fromEntries(Object.entries(book).filter(([, t]) => t.n.length > 3).map(([k, t]) => [k, { n: t.n, b: t.b, fixed: true }])) });
  $('tunebox').innerHTML = `<label for="tune">tune <select id="tune"></select></label> <button id="edit" type="button" hidden>edit</button>
    <div id="add" hidden><input id="tname" type="text" maxlength="40" placeholder="name of the song" aria-label="name of the song" autocomplete="off">
    <textarea id="mine" rows="4" spellcheck="false" autocapitalize="off" aria-label="notes"></textarea>
    <div><button id="save" type="button">save</button> <button id="rec" type="button">record it instead</button> <button id="del" type="button">delete</button> <button id="shut" type="button">close</button></div><span id="count" role="status"></span></div>`;
  $('mine').placeholder = example;
  function list(pick) {
    const sel = $('tune'), group = (name, keys) => { if (!keys.length) return; const g = document.createElement('optgroup'); g.label = name; keys.forEach(k => g.append(new Option(k, k))); sel.append(g); };
    sel.replaceChildren(new Option('figure it out', 'auto'), new Option('just my fingers', 'free'), new Option('+ add a song', 'add'));
    group('mine', Object.keys(book)); group('classics', Object.keys(TUNES).filter(k => !book[k]).sort());
    sel.value = pick; use();
  }
  function use() { const v = $('tune').value; reset(); $('edit').hidden = !book[v]; tuner.set(v === 'add' ? 'free' : v); if (v === 'add') open(null); else shut(); }
  function open(name) { editing = name; beats = name ? book[name].b : null; $('tname').value = name || ''; $('mine').value = name ? book[name].text : ''; $('del').hidden = !name; $('add').hidden = false; document.body.classList.add('adding'); count(); $('tname').focus(); }
  function shut() { stopRec(); $('add').hidden = true; document.body.classList.remove('adding'); if ($('tune').value === 'add') { $('tune').value = 'auto'; tuner.set('auto'); } }
  function count(msg) { const n = parse($('mine').value).length; $('count').textContent = msg || (n ? n + ' notes' : ''); }
  function stopRec() {
    if (!rec) return; const r = rec; rec = null; $('rec').textContent = 'record it instead'; if (!r.length) return count();
    $('mine').value = r.map(x => NOTE[x.m % 12] + (Math.floor(x.m / 12) - 1)).join(' '); beats = r.map((x, i) => i < r.length - 1 ? +Math.max(.05, r[i + 1].t - x.t).toFixed(3) : 1); count();
  }
  $('tune').addEventListener('change', () => { use(); if ($('add').hidden) $('tune').blur(); });
  $('edit').onclick = () => open($('tune').value); $('shut').onclick = () => { shut(); $('shut').blur(); };
  $('mine').addEventListener('input', () => { beats = null; count(); });
  $('rec').onclick = () => { $('rec').blur(); if (rec) return stopRec(); rec = []; tuner.set('free'); $('rec').textContent = 'stop'; $('count').textContent = 'play it once, then hit stop'; };
  $('save').onclick = () => {
    stopRec(); const n = parse($('mine').value); let name = $('tname').value.trim().toLowerCase(); if (['auto', 'free', 'add'].includes(name)) name += ' song';
    if (!name) { count('give it a name'); return $('tname').focus(); } if (n.length < 4) return count('needs at least 4 notes');
    if (editing && editing !== name) delete book[editing]; book[name] = { text: $('mine').value, n, b: beats && beats.length === n.length ? beats : null };
    const kept = store(); list(name); $('save').blur(); if (!kept) alertLine = "couldn't save it here, so it goes away when you close the page";
  };
  $('del').onclick = () => { delete book[editing]; store(); list('auto'); };
  let alertLine = '';
  list('auto');
  return { tuner, heard(m) { if (rec) { const t = performance.now() / 1000; rec.push({ m, t }); $('count').textContent = rec.length + ' notes, hit stop when done'; } },
    get text() { return alertLine || ($('tune').value === 'auto' && tuner.playing ? 'sounds like ' + tuner.playing : ''); } };
}
