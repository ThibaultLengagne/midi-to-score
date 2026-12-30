// MIDI (parsed by @tonejs/midi) -> ABC notation (rendered by abcjs).
//
// Pipeline: pick tracks -> find the beat grid (also for files whose ticks do not follow the PPQ)
// -> time signature and pickup -> key -> staves (piano hands paired on one grand staff)
// -> ornaments (grace notes, mordents) -> quantize -> bars -> ABC text.
(function (root) {
  const MAJOR_FIFTHS = { C: 0, G: 1, D: 2, A: 3, E: 4, B: 5, 'F#': 6, 'C#': 7, F: -1, Bb: -2, Eb: -3, Ab: -4, Db: -5, Gb: -6, Cb: -7 };
  const MINOR_FIFTHS = { A: 0, E: 1, B: 2, 'F#': 3, 'C#': 4, 'G#': 5, 'D#': 6, 'A#': 7, D: -1, G: -2, C: -3, F: -4, Bb: -5, Eb: -6, Ab: -7 };
  const MAJOR_BY_FIFTHS = { 0: 'C', 1: 'G', 2: 'D', 3: 'A', 4: 'E', 5: 'B', 6: 'F#', 7: 'C#', '-1': 'F', '-2': 'Bb', '-3': 'Eb', '-4': 'Ab', '-5': 'Db', '-6': 'Gb', '-7': 'Cb' };
  const MINOR_BY_FIFTHS = { 0: 'A', 1: 'E', 2: 'B', 3: 'F#', 4: 'C#', 5: 'G#', 6: 'D#', 7: 'A#', '-1': 'D', '-2': 'G', '-3': 'C', '-4': 'F', '-5': 'Bb', '-6': 'Eb', '-7': 'Ab' };
  const SHARP_NAMES = [['C', 0], ['C', 1], ['D', 0], ['D', 1], ['E', 0], ['F', 0], ['F', 1], ['G', 0], ['G', 1], ['A', 0], ['A', 1], ['B', 0]];
  const FLAT_NAMES = [['C', 0], ['D', -1], ['D', 0], ['E', -1], ['E', 0], ['F', 0], ['G', -1], ['G', 0], ['A', -1], ['A', 0], ['B', -1], ['B', 0]];
  // Krumhansl-Kessler key profiles, index 0 = tonic.
  const KK_MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
  const KK_MINOR = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
  const PC_OF = { C: 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4, F: 5, 'F#': 6, Gb: 6, G: 7, 'G#': 8, Ab: 8, A: 9, 'A#': 10, Bb: 10, B: 11, Cb: 11 };

  // Common orchestra instruments. program: General MIDI program (0-based) for playback.
  // transpose: semitones the part is written above the sounding pitch (B♭ clarinet +2, horn in F +7...).
  // grand: two staves (keyboards, harp).
  const INSTRUMENTS = [
    { id: 'piano', name: 'Piano', group: 'Keyboards & harp', program: 0, grand: true },
    { id: 'harpsichord', name: 'Harpsichord', group: 'Keyboards & harp', program: 6, grand: true },
    { id: 'celesta', name: 'Celesta', group: 'Keyboards & harp', program: 8, grand: true, transpose: -12 },
    { id: 'organ', name: 'Organ', group: 'Keyboards & harp', program: 19, grand: true },
    { id: 'harp', name: 'Harp', group: 'Keyboards & harp', program: 46, grand: true },
    { id: 'piccolo', name: 'Piccolo', group: 'Woodwinds', program: 72, clef: 'treble', transpose: -12 },
    { id: 'flute', name: 'Flute', group: 'Woodwinds', program: 73, clef: 'treble' },
    { id: 'oboe', name: 'Oboe', group: 'Woodwinds', program: 68, clef: 'treble' },
    { id: 'english-horn', name: 'English horn', group: 'Woodwinds', program: 69, clef: 'treble', transpose: 7 },
    { id: 'clarinet-bb', name: 'Clarinet in B♭', group: 'Woodwinds', program: 71, clef: 'treble', transpose: 2 },
    { id: 'clarinet-a', name: 'Clarinet in A', group: 'Woodwinds', program: 71, clef: 'treble', transpose: 3 },
    { id: 'bass-clarinet', name: 'Bass clarinet in B♭', group: 'Woodwinds', program: 71, clef: 'treble', transpose: 14 },
    { id: 'bassoon', name: 'Bassoon', group: 'Woodwinds', program: 70, clef: 'bass' },
    { id: 'contrabassoon', name: 'Contrabassoon', group: 'Woodwinds', program: 70, clef: 'bass', transpose: 12 },
    { id: 'alto-sax', name: 'Alto saxophone', group: 'Woodwinds', program: 65, clef: 'treble', transpose: 9 },
    { id: 'tenor-sax', name: 'Tenor saxophone', group: 'Woodwinds', program: 66, clef: 'treble', transpose: 14 },
    { id: 'horn', name: 'Horn in F', group: 'Brass', program: 60, clef: 'treble', transpose: 7 },
    { id: 'trumpet-bb', name: 'Trumpet in B♭', group: 'Brass', program: 56, clef: 'treble', transpose: 2 },
    { id: 'trumpet-c', name: 'Trumpet in C', group: 'Brass', program: 56, clef: 'treble' },
    { id: 'trombone', name: 'Trombone', group: 'Brass', program: 57, clef: 'bass' },
    { id: 'bass-trombone', name: 'Bass trombone', group: 'Brass', program: 57, clef: 'bass' },
    { id: 'tuba', name: 'Tuba', group: 'Brass', program: 58, clef: 'bass' },
    { id: 'timpani', name: 'Timpani', group: 'Percussion', program: 47, clef: 'bass' },
    { id: 'glockenspiel', name: 'Glockenspiel', group: 'Percussion', program: 9, clef: 'treble', transpose: -24 },
    { id: 'xylophone', name: 'Xylophone', group: 'Percussion', program: 13, clef: 'treble', transpose: -12 },
    { id: 'vibraphone', name: 'Vibraphone', group: 'Percussion', program: 11, clef: 'treble' },
    { id: 'marimba', name: 'Marimba', group: 'Percussion', program: 12, grand: true },
    { id: 'tubular-bells', name: 'Tubular bells', group: 'Percussion', program: 14, clef: 'treble' },
    { id: 'violin', name: 'Violin', group: 'Strings', program: 40, clef: 'treble' },
    { id: 'viola', name: 'Viola', group: 'Strings', program: 41, clef: 'alto' },
    { id: 'cello', name: 'Cello', group: 'Strings', program: 42, clef: 'bass' },
    { id: 'double-bass', name: 'Double bass', group: 'Strings', program: 43, clef: 'bass', transpose: 12 },
    { id: 'guitar', name: 'Guitar', group: 'Strings', program: 24, clef: 'treble', transpose: 12 },
    { id: 'soprano', name: 'Soprano', group: 'Voices', program: 52, clef: 'treble' },
    { id: 'alto', name: 'Alto', group: 'Voices', program: 52, clef: 'treble' },
    { id: 'tenor', name: 'Tenor', group: 'Voices', program: 52, clef: 'treble-8' },
    { id: 'bass-voice', name: 'Bass', group: 'Voices', program: 52, clef: 'bass' },
  ];
  const INSTRUMENT_BY_ID = Object.fromEntries(INSTRUMENTS.map(i => [i.id, i]));
  // Key signature of a part written `t` semitones above the concert key.
  function transposeFifths(fifths, t) {
    let f = fifths + mod(7 * t, 12);
    while (f > 6) f -= 12;
    while (f < -6) f += 12;
    return f;
  }

  const RH_RE = /(right|droite|rechte|destra|derecha|\br\.?\s?h\b|upper|treble|main\s*d)/i;
  const LH_RE = /(left|gauche|linke|sinistra|izquierda|\bl\.?\s?h\b|lower|main\s*g)/i;

  const avg = a => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
  const clean = s => String(s || '').replace(/["\n\r%]/g, '').trim();
  const mod = (a, n) => ((a % n) + n) % n;

  // ---------- key ----------
  function keyFromName(str) {
    const m = /^([A-G][b#]?)(m|min|minor)?$/i.exec(String(str || '').trim());
    if (!m) return null;
    const name = m[1][0].toUpperCase() + m[1].slice(1);
    const minor = !!m[2];
    const f = (minor ? MINOR_FIFTHS : MAJOR_FIFTHS)[name];
    return f === undefined ? null : { fifths: f, minor };
  }
  function keyFromFifths(fifths, minor) {
    const map = { C: 0, D: 0, E: 0, F: 0, G: 0, A: 0, B: 0 };
    if (fifths > 0) 'FCGDAEB'.slice(0, fifths).split('').forEach(l => (map[l] = 1));
    if (fifths < 0) 'BEADGCF'.slice(0, -fifths).split('').forEach(l => (map[l] = -1));
    const name = (minor ? MINOR_BY_FIFTHS : MAJOR_BY_FIFTHS)[fifths];
    return { abc: name + (minor ? 'm' : ''), label: name + (minor ? ' minor' : ' major'), fifths, minor, map };
  }
  // tonicHints: pitch classes of the opening and closing bass notes (a tonic there is likely).
  function detectKey(notes, tonicHints = []) {
    const hist = new Array(12).fill(0);
    notes.forEach(n => (hist[mod(n.midi, 12)] += Math.min(n.durationTicks, 4 * 1e6)));
    const corr = (profile, tonic) => {
      const x = hist.map((_, i) => hist[mod(i + tonic, 12)]);
      const mx = avg(x), my = avg(profile);
      let num = 0, dx = 0, dy = 0;
      for (let i = 0; i < 12; i++) { num += (x[i] - mx) * (profile[i] - my); dx += (x[i] - mx) ** 2; dy += (profile[i] - my) ** 2; }
      return num / Math.sqrt(dx * dy || 1);
    };
    let best = { r: -2, fifths: 0, minor: false };
    for (let t = 0; t < 12; t++) {
      [[KK_MAJOR, false], [KK_MINOR, true]].forEach(([p, minor]) => {
        const r = corr(p, t) + 0.08 * tonicHints.filter(pc => pc === t).length;
        if (r > best.r) {
          // fifths of tonic t: major tonic pc -> fifths; minor: relative major = t+3
          const majPc = minor ? mod(t + 3, 12) : t;
          let fifths = mod(majPc * 7, 12); if (fifths > 6) fifths -= 12; // prefer -5..6 (Gb over F#)
          best = { r, fifths, minor };
        }
      });
    }
    return best;
  }

  // ---------- beat grid ----------
  // Grid: tick(i) = t0 + i * u where u is a 16th note.
  function fitFraction(onsets, t0, u, tol = 0.12) {
    let ok = 0;
    onsets.forEach(t => { const x = (t - t0) / u; if (Math.abs(x - Math.round(x)) <= tol) ok++; });
    return ok / onsets.length;
  }
  function refineGrid(onsets, t0, u) {
    // Least squares on growing windows, so a slightly wrong step does not drift.
    for (const share of [0.05, 0.15, 0.4, 1, 1]) {
      const sub = onsets.slice(0, Math.max(8, Math.ceil(onsets.length * share)));
      const pts = [];
      sub.forEach(t => { const x = (t - t0) / u, i = Math.round(x); if (Math.abs(x - i) < 0.25) pts.push([i, t]); });
      if (pts.length < 4) break;
      const mi = avg(pts.map(p => p[0])), mt = avg(pts.map(p => p[1]));
      let num = 0, den = 0;
      pts.forEach(([i, t]) => { num += (i - mi) * (t - mt); den += (i - mi) ** 2; });
      if (!den) break;
      u = num / den; t0 = mt - u * mi;
    }
    return { t0, u };
  }
  function detectGrid(onsets, midi) {
    const ppq = midi.header.ppq;
    const first = onsets[0];
    if (fitFraction(onsets, 0, ppq / 4) >= 0.85) return { t0: 0, u: ppq / 4, fromPpq: true };
    // Dominant inter-onset interval.
    const iois = [];
    for (let i = 1; i < onsets.length; i++) { const d = onsets[i] - onsets[i - 1]; if (d > ppq / 64) iois.push(d); }
    iois.sort((a, b) => a - b);
    let bestCount = 0, base = ppq / 4;
    for (let i = 0, j = 0; i < iois.length; i++) {
      while (iois[j] < iois[i] * 0.96) j++;
      let k = i; while (k + 1 < iois.length && iois[k + 1] <= iois[i] * 1.04) k++;
      // window [j..k] around iois[i]
      const count = k - j + 1;
      if (count > bestCount) { bestCount = count; base = avg(iois.slice(j, k + 1)); }
    }
    const secPerTick = midi.header.ticksToSeconds(ppq) / ppq || 0.5 / ppq;
    const cands = [];
    for (const k of [0.5, 1, 1.5, 2, 3, 4, 6, 8]) {
      const q = base * k; // candidate quarter note in ticks
      const bpm = 60 / (q * secPerTick);
      if (bpm < 35 || bpm > 220) continue;
      const g = refineGrid(onsets, first, q / 4);
      cands.push({ ...g, score: fitFraction(onsets, g.t0, g.u), bpm });
    }
    if (!cands.length) return { t0: 0, u: ppq / 4, fromPpq: true };
    const top = Math.max(...cands.map(c => c.score));
    // Coarsest grid that fits about as well as the best one.
    const ok = cands.filter(c => c.score >= top - 0.03).sort((a, b) => b.u - a.u);
    return { t0: ok[0].t0, u: ok[0].u, fromPpq: false };
  }

  // ---------- meter and pickup ----------
  // notes: [{midi, p (16th position), d (16ths)}]. Returns {beats, phase} where phase = position of a downbeat.
  function detectMeter(notes, forcedBeats16) {
    const weights = notes.map(n => Math.min(n.d, 8) / 4 + (n.midi < 55 ? 0.75 : 0) + 0.25);
    const choices = forcedBeats16 ? [forcedBeats16] : [8, 12, 16];
    let best = null;
    choices.forEach(len => {
      const acc = new Array(len).fill(0);
      notes.forEach((n, i) => (acc[mod(n.p, len)] += weights[i]));
      let phase = 0;
      for (let p = 0; p < len; p++) if (acc[p] > acc[phase]) phase = p;
      const others = [];
      for (let b = 4; b < len; b += 4) others.push(acc[mod(phase + b, len)]);
      const contrast = acc[phase] / (avg(others) || 1e-9);
      const bias = len === 16 ? 1.1 : len === 12 ? 0.95 : 1;
      const score = contrast * bias;
      if (!best || score > best.score) best = { len, phase, score, acc };
    });
    // Beat 3 about as strong as beat 1: it is really two bars of 2/4.
    if (!forcedBeats16 && best.len === 16 && best.acc[best.phase] < 1.3 * best.acc[mod(best.phase + 8, 16)]) {
      best = { len: 8, phase: mod(best.phase, 8), score: best.score };
    }
    return best;
  }

  // ---------- durations ----------
  function allowedLengths(grid) {
    const out = new Set();
    for (let p = 1; p <= grid; p *= 2) { out.add(p); if (p % 2 === 0) out.add(p * 1.5); }
    return [...out].filter(Number.isInteger).sort((a, b) => b - a);
  }
  // Split a length starting at `offset` (from the beat origin) into notatable pieces,
  // preferring to break at beat boundaries.
  function splitLength(n, offset, beatLen, allowed) {
    const parts = [];
    let pos = offset;
    while (n > 0) {
      const toBeat = beatLen - mod(pos, beatLen);
      let a = allowed.find(x => x <= n);
      // A note that starts off the beat and runs past it: cut at the beat (unless it fits as one dotted/plain value nicely on a half beat).
      if (toBeat < beatLen && n > toBeat && !(a === n && mod(pos, beatLen / 2 || 1) === 0 && n <= beatLen)) a = allowed.find(x => x <= toBeat);
      parts.push(a); n -= a; pos += a;
    }
    return parts;
  }
  const lenStr = n => (n === 1 ? '' : String(n));

  function pitchToken(midiNum, key, barState) {
    const [letter, acc] = (key.fifths < 0 ? FLAT_NAMES : SHARP_NAMES)[mod(midiNum, 12)];
    const octave = Math.floor(midiNum / 12) - 1; // 60 -> 4
    const id = letter + octave;
    const current = id in barState ? barState[id] : key.map[letter];
    let prefix = '';
    if (acc !== current) { prefix = acc === 1 ? '^' : acc === -1 ? '_' : '='; barState[id] = acc; }
    return prefix + (octave >= 5 ? letter.toLowerCase() + "'".repeat(octave - 5) : letter + ','.repeat(4 - octave));
  }

  // ---------- ornaments ----------
  // Very short, fast notes that do not fit the grid: turn them into grace notes on the next
  // note, or into a mordent when they are main-neighbour-main starting on the grid.
  function extractOrnaments(notes, unitTicks, t0) {
    const sorted = notes.slice().sort((a, b) => a.ticks - b.ticks || a.midi - b.midi);
    const groups = [];
    sorted.forEach(n => {
      const g = groups[groups.length - 1];
      if (g && n.ticks - g.ticks < unitTicks * 0.1) g.notes.push(n); else groups.push({ ticks: n.ticks, notes: [n] });
    });
    groups.forEach((g, i) => {
      const next = groups[i + 1];
      const ioi = next ? next.ticks - g.ticks : Infinity;
      g.short = ioi < unitTicks * 0.8 && Math.max(...g.notes.map(n => n.durationTicks)) < unitTicks * 1.5;
    });
    const keep = [], graces = new Map(), decos = new Map(), extend = new Map();
    for (let i = 0; i < groups.length; i++) {
      if (!groups[i].short) { keep.push(...groups[i].notes); continue; }
      let j = i; while (j + 1 < groups.length && groups[j + 1].short) j++;
      const run = groups.slice(i, j + 1);
      const target = groups[j + 1] && groups[j + 1].ticks - run[run.length - 1].ticks < unitTicks * 0.8 ? groups[j + 1] : null;
      const onGrid = x => { const v = (x - t0) / unitTicks; return Math.abs(v - Math.round(v)) < 0.25; };
      const held = notes.some(n => n.ticks < run[0].ticks - unitTicks * 0.1 && n.ticks + n.durationTicks > run[0].ticks + unitTicks * 0.3);
      const single = run.every(g => g.notes.length === 1);
      const p = run.map(g => g.notes[0].midi);
      if (target && single && run.length === 3 && p[0] === p[2] && Math.abs(p[0] - p[1]) <= 2 && p[0] !== p[1] && onGrid(run[0].ticks) && !held) {
        const main = run[0].notes[0];
        keep.push(main);
        extend.set(main, target.ticks);
        decos.set(main, p[1] < p[0] ? 'mordent' : 'uppermordent');
      } else if (target) {
        graces.set(target.ticks, run.map(g => Math.max(...g.notes.map(n => n.midi))));
      } else {
        run.forEach(g => keep.push(...g.notes));
      }
      i = j;
    }
    return { keep, graces, decos, extend };
  }

  // ---------- segments ----------
  // notes: [{midi, s, e, grace?, deco?}] in grid units -> [{s, d, pitches|null, grace, deco}]
  function toSegments(notes, total, tidyBelow) {
    const byStart = new Map();
    notes.forEach(n => { if (!byStart.has(n.s)) byStart.set(n.s, []); byStart.get(n.s).push(n); });
    const onsets = [...byStart.keys()].sort((a, b) => a - b);
    const segs = [];
    let t = 0;
    onsets.forEach((on, i) => {
      if (on > t) segs.push({ s: t, d: on - t, pitches: null });
      const chord = byStart.get(on);
      const next = i + 1 < onsets.length ? onsets[i + 1] : total;
      const end = Math.min(next, Math.max(...chord.map(n => n.e)));
      segs.push({
        s: on, d: end - on,
        pitches: [...new Set(chord.map(n => n.midi))].sort((a, b) => a - b),
        grace: (chord.find(n => n.grace) || {}).grace,
        deco: (chord.find(n => n.deco) || {}).deco,
      });
      t = Math.max(t, end);
    });
    if (t < total) segs.push({ s: t, d: total - t, pitches: null });
    if (!tidyBelow) return segs;
    // A short note followed by a short rest (a staccato played note): write the full value.
    const out = [];
    segs.forEach(sg => {
      const prev = out[out.length - 1];
      if (!sg.pitches && prev && prev.pitches && sg.d <= tidyBelow && prev.d <= 2 * tidyBelow && sg.d <= prev.d) prev.d += sg.d;
      else out.push(sg);
    });
    return out;
  }

  function renderBars(segs, bars, beatLen, downbeat, key, allowed) {
    const out = bars.map(() => []);
    segs.forEach(seg => {
      let s = seg.s, remaining = seg.d, first = true;
      while (remaining > 0) {
        let bi = bars.findIndex(b => s >= b.start && s < b.start + b.len);
        if (bi < 0) break;
        const b = bars[bi];
        const d = Math.min(b.start + b.len - s, remaining);
        out[bi].push({ ...seg, s, d, first, tieOut: remaining - d > 0 });
        s += d; remaining -= d; first = false;
      }
    });
    return out.map((items, bi) => {
      const state = {};
      const b = bars[bi];
      if (items.length === 1 && !items[0].pitches && b.len === bars[bars.length > 1 ? 1 : 0].len) return 'z' + lenStr(b.len);
      let txt = '';
      items.forEach(it => {
        const parts = splitLength(it.d, it.s - downbeat, beatLen, allowed);
        let s = it.s;
        parts.forEach((p, idx) => {
          if (mod(s - downbeat, beatLen) === 0 && txt) txt += ' ';
          if (!it.pitches) txt += 'z' + lenStr(p);
          else {
            if (it.first && idx === 0) {
              if (it.grace) txt += '{' + it.grace.map(m => pitchToken(m, key, state)).join('') + '}';
              if (it.deco) txt += '!' + it.deco + '!';
            }
            const toks = it.pitches.map(m => pitchToken(m, key, state));
            txt += (toks.length > 1 ? '[' + toks.join('') + ']' : toks[0]) + lenStr(p);
            if (idx < parts.length - 1 || it.tieOut) txt += '-';
          }
          s += p;
        });
      });
      return txt;
    });
  }

  // ---------- staves ----------
  function buildStaves(midi, trackIdx, split, choices = {}, transposed = true) {
    const tracks = trackIdx.map(i => {
      const t = midi.tracks[i];
      const inst = INSTRUMENT_BY_ID[choices[i]] || null; // null: auto, as the file says
      const fileName = clean(t.name) || clean(t.instrument.name) || 'Track ' + (i + 1);
      return {
        i, t, inst,
        name: inst ? inst.name : fileName,
        // keyboard: may be shown on two staves
        keyboard: inst ? !!inst.grand : t.instrument.number <= 7 || (t.instrument.number >= 16 && t.instrument.number <= 23) || t.instrument.number === 46,
        program: inst ? inst.program : t.instrument.percussion ? null : t.instrument.number,
        transpose: inst && transposed ? inst.transpose || 0 : 0,
      };
    });
    const mean = t => avg(t.t.notes.map(n => n.midi));
    const pairable = tracks.filter(t => t.keyboard);
    const nameOf = t => clean(t.t.name);
    let rh = pairable.find(t => RH_RE.test(nameOf(t))), lh = pairable.find(t => LH_RE.test(nameOf(t)) && t !== rh);
    if (rh && lh && rh.inst && lh.inst && rh.inst !== lh.inst) rh = lh = null;
    if (!(rh && lh) && tracks.length === 2 && pairable.length === 2 && tracks.every(t => (t.inst ? t.inst.id : t.t.instrument.number <= 7) === (tracks[0].inst ? tracks[0].inst.id : true))) {
      [rh, lh] = mean(tracks[0]) >= mean(tracks[1]) ? tracks : [tracks[1], tracks[0]];
    } else if (!(rh && lh)) { rh = lh = null; }
    const staves = [];
    tracks.forEach(tr => {
      if (tr === lh) return;
      const common = tr => ({ program: tr.program, transpose: tr.transpose, instrument: tr.inst ? tr.inst.id : null, track: tr.i });
      if (tr === rh) {
        const name = rh.inst ? rh.inst.name : rh.name;
        staves.push({ ...common(rh), id: 'RH', name: rh.inst ? name : rh.name, clef: mean(rh) < 55 ? 'bass' : 'treble', notes: rh.t.notes, hand: 'R', pair: 'start' });
        staves.push({ ...common(lh), id: 'LH', name: lh.inst ? '' : lh.name, clef: mean(lh) > 64 ? 'treble' : 'bass', notes: lh.t.notes, hand: 'L', pair: 'end' });
        return;
      }
      const notes = tr.t.notes;
      const low = notes.filter(n => n.midi < 60), high = notes.filter(n => n.midi >= 60);
      // Two staves only when the part really spans both: enough notes well below and above middle C.
      const wide = notes.filter(n => n.midi < 55).length >= notes.length * 0.15 && notes.filter(n => n.midi >= 62).length >= notes.length * 0.15;
      if (tr.keyboard && (tr.inst ? tr.inst.grand : split) && wide) {
        staves.push({ ...common(tr), id: 'T' + tr.i + 'R', name: tr.name, clef: 'treble', notes: high, hand: 'R', pair: 'start' });
        staves.push({ ...common(tr), id: 'T' + tr.i + 'L', name: '', clef: 'bass', notes: low, hand: 'L', pair: 'end' });
      } else if (!tr.inst && split && wide) {
        staves.push({ ...common(tr), id: 'T' + tr.i + 'R', name: tr.name, clef: 'treble', notes: high, hand: 'R', pair: 'start' });
        staves.push({ ...common(tr), id: 'T' + tr.i + 'L', name: '', clef: 'bass', notes: low, hand: 'L', pair: 'end' });
      } else {
        const clef = tr.inst ? tr.inst.clef : mean(tr) < 57 ? 'bass' : 'treble';
        staves.push({ ...common(tr), id: 'T' + tr.i, name: tr.name, clef, notes, hand: null });
      }
    });
    return staves;
  }

  // ---------- main ----------
  function midiToAbc(midi, opts = {}) {
    const grid = opts.grid || 16; // grid units per whole note
    const barsPerLine = opts.barsPerLine || 4;
    const trackIdx = (opts.tracks || midi.tracks.map((t, i) => i).filter(i => !midi.tracks[i].instrument.percussion))
      .filter(i => midi.tracks[i] && midi.tracks[i].notes.length);
    if (!trackIdx.length) return { abc: '', info: null };
    const allNotes = trackIdx.flatMap(i => midi.tracks[i].notes);

    // 1. grid
    const onsets = [...new Set(allNotes.map(n => n.ticks))].sort((a, b) => a - b);
    const g = detectGrid(onsets, midi);
    const unitTicks = (g.u * 16) / grid;
    const firstIdx = Math.round((onsets[0] - g.t0) / unitTicks);
    const q = t => Math.round((t - g.t0) / unitTicks) - firstIdx; // first note at position 0
    const per16 = grid / 16;

    // 2. staves + ornaments
    const staves = buildStaves(midi, trackIdx, opts.splitWide !== false, opts.instruments || {}, opts.transposed !== false);
    staves.forEach(st => {
      let src = st.notes, graces = new Map(), decos = new Map(), extend = new Map();
      if (opts.ornaments !== false) ({ keep: src, graces, decos, extend } = extractOrnaments(st.notes, unitTicks, g.t0));
      const graceAt = new Map([...graces].map(([ticks, p]) => [q(ticks), p]));
      st.q = src.map(n => {
        const s = q(n.ticks);
        const endTick = extend.has(n) ? extend.get(n) : n.ticks + n.durationTicks;
        return { midi: n.midi, s, e: Math.max(s + 1, q(endTick)), grace: graceAt.get(s), deco: decos.get(n) };
      });
      // Written pitch for transposing instruments (key detection below uses the sounding pitch).
      st.written = st.q.map(n => ({ ...n, midi: n.midi + st.transpose, grace: n.grace && n.grace.map(m => m + st.transpose) }));
    });

    // 3. meter + pickup
    const ts = midi.header.timeSignatures && midi.header.timeSignatures[0];
    let num, den, phaseUnits;
    const forced = opts.timeSig && opts.timeSig !== 'auto' ? opts.timeSig.split('/').map(Number) : null;
    if (forced) [num, den] = forced; else if (ts) [num, den] = ts.timeSignature;
    const barLen = () => Math.max(1, Math.round((num * grid) / den));
    const all16 = staves.flatMap(st => st.q.map(n => ({ midi: n.midi, p: Math.round(n.s / per16), d: (n.e - n.s) / per16 })));
    if (num && g.fromPpq && ts && !forced) {
      // Trust the file's own bar grid: downbeats at multiples of the bar from tick 0.
      phaseUnits = mod(-Math.round((onsets[0] - 0) / unitTicks), barLen());
    } else {
      const forcedLen16 = num ? Math.round((num * 16) / den) : null;
      const m = detectMeter(all16, forcedLen16);
      if (!num) { num = m.len / 4; den = 4; }
      phaseUnits = mod(m.phase * per16, barLen());
    }
    if (opts.pickup !== undefined && opts.pickup !== null && opts.pickup !== 'auto') phaseUnits = mod(Math.round(+opts.pickup * per16), barLen());
    const BAR = barLen();
    const beatLen = den === 8 && num % 3 === 0 && num > 3 ? Math.round((3 * grid) / 8) : Math.max(1, Math.round(grid / den));

    // 4. key
    let keyRes;
    const ks = midi.header.keySignatures && midi.header.keySignatures[0];
    const forcedKey = opts.key && opts.key !== 'auto' ? keyFromName(opts.key) : null;
    if (forcedKey) keyRes = forcedKey;
    else if (ks && ks.key && keyFromName(ks.key + (ks.scale === 'minor' ? 'm' : ''))) keyRes = keyFromName(ks.key + (ks.scale === 'minor' ? 'm' : ''));
    else {
      const openEnd = onsets[0] + g.u * 4 * 32; // first 32 beats: the key signature belongs to the opening
      const opening = allNotes.filter(n => n.ticks < openEnd);
      const q16 = staves.flatMap(st => st.q);
      const lowestIn = (a, b) => { const ns = q16.filter(n => n.s >= a && n.s < b); return ns.length ? mod(Math.min(...ns.map(n => n.midi)), 12) : null; };
      const lastStart = Math.max(...q16.map(n => n.s));
      const hints = [lowestIn(phaseUnits, phaseUnits + beatLen), lowestIn(lastStart, lastStart + 1)].filter(x => x !== null);
      keyRes = detectKey(opening.length >= 16 ? opening : allNotes, hints);
    }
    const key = keyFromFifths(keyRes.fifths, keyRes.minor);

    // 5. bars
    const lastEnd = Math.max(...staves.flatMap(st => st.q.map(n => n.e)));
    const bars = [];
    if (phaseUnits > 0) bars.push({ start: 0, len: phaseUnits, pickup: true });
    for (let s = phaseUnits; s < lastEnd; s += BAR) bars.push({ start: s, len: BAR });
    if (!bars.length) bars.push({ start: 0, len: BAR });
    const total = bars[bars.length - 1].start + bars[bars.length - 1].len;
    const allowed = allowedLengths(grid);
    const staffKey = st => (st.transpose ? keyFromFifths(transposeFifths(keyRes.fifths, st.transpose), keyRes.minor) : key);
    const rendered = staves.map(st => renderBars(toSegments(st.written, total, opts.tidyRests === false ? 0 : per16), bars, beatLen, phaseUnits, staffKey(st), allowed));

    // 6. ABC text
    const secPerQuarter = midi.header.ticksToSeconds(g.t0 + g.u * 4) - midi.header.ticksToSeconds(g.t0);
    const bpm = Math.round(60 / (secPerQuarter || 0.5));
    const colors = { R: opts.rightColor || '#1d4ed8', L: opts.leftColor || '#c2410c' };
    const score = [];
    staves.forEach((st, i) => {
      if (st.pair === 'start') score.push('{' + st.id + ' ' + staves[i + 1].id + '}');
      else if (!st.pair) score.push(st.id);
    });
    let abc = 'X:1\n';
    abc += 'T:' + clean(opts.title || midi.name || 'Untitled') + '\n';
    abc += 'M:' + num + '/' + den + '\n';
    abc += 'L:1/' + grid + '\n';
    abc += 'Q:1/4=' + bpm + '\n';
    if (opts.barNumbers !== false) abc += '%%barnumbers 1\n';
    abc += '%%score ' + score.join(' ') + '\n';
    // transpose= only changes playback: the notes are already written at the instrument's pitch.
    staves.forEach(st => { abc += 'V:' + st.id + ' clef=' + st.clef + (st.name ? ' name="' + st.name + '"' : '') + (st.transpose ? ' transpose=' + -st.transpose : '') + '\n'; });
    abc += 'K:' + key.abc + '\n';
    // lines: the pickup does not count as a bar
    const lines = [];
    let b = 0;
    while (b < bars.length) {
      const n = barsPerLine + (bars[b].pickup ? 1 : 0);
      lines.push([b, Math.min(bars.length, b + n)]);
      b += n;
    }
    const perVoiceKeys = staves.some(st => st.transpose);
    lines.forEach(([from, to], li) => {
      staves.forEach((st, si) => {
        abc += 'V:' + st.id + '\n';
        if (li === 0 && si === 0 && bars[0].pickup) abc += '%%setbarnb 0\n'; // the pickup is bar 0
        if (li === 0 && st.program !== null && st.program !== undefined) abc += '%%MIDI program ' + st.program + '\n';
        if (li === 0 && opts.colorHands !== false && st.hand) abc += '%%voicecolor "' + colors[st.hand] + '"\n';
        // abcjs keeps one key for all staves: with transposing instruments, each voice line restates its own.
        if (perVoiceKeys) abc += '[K:' + staffKey(st).abc + '] ';
        abc += rendered[si].slice(from, to).join(' | ') + (to === bars.length ? ' |]' : ' |') + '\n';
      });
    });

    return {
      abc,
      info: {
        timeSig: num + '/' + den, pickup16: phaseUnits / per16, key: key.label, bpm,
        bars: bars.filter(x => !x.pickup).length, staves: staves.map(s => ({ id: s.id, name: s.name, hand: s.hand, track: s.track, transpose: s.transpose })),
        gridFromFile: g.fromPpq, quarterTicks: +(g.u * 4).toFixed(2),
      },
    };
  }

  const api = { midiToAbc, INSTRUMENTS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.MidiToAbc = api;
})(this);
