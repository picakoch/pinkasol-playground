// Pinkasol sound engine — shared by the three experiences (duo, ciel,
// collage). Plain Web Audio, no library. In a tile it is inlined by
// tools/build.py (a tile is one file); here it is /lib/pinkasol-engine.js.
//
//   const eng = await Pinkasol.engine();          // loads the manifest
//   canvas.onpointerdown = () => eng.unlock();    // first gesture: sound on
//   const v = eng.play(eng.piece('01_Rototo', 'drums'));
//   v.level(); v.stop();
//
// Time: the first bar-based loop that starts sets the CLOCK (its bar
// length, its start). Every later piece starts on the clock's next bar
// (opts.quant: 'bar' | 'half' | 'beat' | 'now'). A bar-based piece whose
// tempo is within MATCH of the clock's is resampled to it (playbackRate:
// a slight pitch shift, < 1.4 semitone); further away it plays at its own
// speed (still starting on a bar line). Rubato pieces ("free") never sync.
(function () {
  'use strict';

  const MATCH = 0.08;
  const MAX_DECODED = 24;
  const KEYS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
  const ALIASES = { 'C#': 'Db', 'D#': 'Eb', 'F#': 'Gb', 'G#': 'Ab', 'A#': 'Bb' };

  // "G minor" -> its relative major's index on the circle of fifths
  function fifths(key) {
    const [note, mode] = String(key).split(' ');
    let i = KEYS.indexOf(ALIASES[note] || note);
    if (i < 0) return null;
    if (mode === 'minor') i = (i + 3) % 12;
    return (i * 7) % 12;
  }

  // Semitones to move key `from` so it sits with key `to`: the same key or
  // its relative ideally, else one fifth apart, with the smallest move
  // (0 when already close). "G major" -> "Ab minor": +1 ... in -5..+6
  function keyShift(from, to) {
    const [note, mode] = String(from).split(' ');
    const i = KEYS.indexOf(ALIASES[note] || note);
    if (i < 0 || fifths(to) === null) return 0;
    let best = 0, bestScore = Infinity;
    for (let n = -5; n <= 6; n++) {
      const x = fifths(`${KEYS[(i + n + 12) % 12]} ${mode}`), y = fifths(to);
      const d = Math.min(Math.abs(x - y) % 12, 12 - (Math.abs(x - y) % 12));
      // a step on the circle of fifths costs 3 semitones of shift: a big
      // transposition sounds grainy, a fifth apart is fine
      const score = d * 3 + Math.abs(n);
      if (score < bestScore || (score === bestScore && Math.abs(n) < Math.abs(best))) { best = n; bestScore = score; }
    }
    return best;
  }

  // Same key, relative major/minor, or one fifth apart
  function compatible(a, b) {
    const x = fifths(a), y = fifths(b);
    if (x === null || y === null) return true;
    const d = Math.abs(x - y) % 12;
    return Math.min(d, 12 - d) <= 1;
  }

  // Time-stretch keeping the pitch (WSOLA): `alpha` = new length / old.
  // Plain JS on the main thread (the box allows no worklet): ~50 ms for a
  // 16 s stereo part. Clean within ±15 %, a little grainy beyond
  function stretch(ctx, buf, alpha) {
    const sr = buf.sampleRate, chs = buf.numberOfChannels, inLen = buf.length;
    const N = 2048, Hs = N / 2, Ha = Hs / alpha, tol = 384, L = 384;
    const outLen = Math.ceil(inLen * alpha);
    const out = ctx.createBuffer(chs, outLen, sr);
    const ins = [], outs = [];
    for (let c = 0; c < chs; c++) { ins.push(buf.getChannelData(c)); outs.push(out.getChannelData(c)); }
    const mono = new Float32Array(inLen);
    for (let c = 0; c < chs; c++) for (let i = 0; i < inLen; i++) mono[i] += ins[c][i];
    const win = new Float32Array(N);
    for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N);
    let prev = 0;
    for (let k = 0, at = 0; at < outLen; k++, at += Hs) {
      const nominal = Math.round(k * Ha);
      let best = Math.min(nominal, inLen - 1);
      if (k > 0) {
        // the input frame that best continues the previous one
        const natural = prev + Hs;
        let bestC = -Infinity;
        for (let d = -tol; d <= tol; d += 3) {
          const s = nominal + d;
          if (s < 0 || s + L >= inLen || natural + L >= inLen) continue;
          let c = 0;
          for (let i = 0; i < L; i += 4) c += mono[natural + i] * mono[s + i];
          if (c > bestC) { bestC = c; best = s; }
        }
      }
      for (let c = 0; c < chs; c++) {
        const x = ins[c], y = outs[c];
        for (let i = 0; i < N; i++) {
          const a = best + i, b = at + i;
          if (a >= inLen || b >= outLen) break;
          // the first frame starts at full level (the loop's first beat)
          y[b] += x[a] * (k === 0 && i < Hs ? 1 : win[i]);
        }
      }
      prev = best;
    }
    return out;
  }

  async function engine(opts = {}) {
    const base = opts.base || '/audio/pieces/';
    const manifest = opts.manifest || (await (await fetch(base + 'manifest.json')).json());
    const tracks = manifest.tracks;
    const byId = Object.fromEntries(tracks.map((t) => [t.id, t]));
    const AC = window.AudioContext || window.webkitAudioContext;
    const ctx = new AC();

    const master = ctx.createGain();
    master.gain.value = 0.7;
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -10;
    limiter.knee.value = 6;
    limiter.ratio.value = 8;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.2;
    const masterAnalyser = ctx.createAnalyser();
    masterAnalyser.fftSize = 1024;
    master.connect(limiter).connect(masterAnalyser).connect(ctx.destination);

    // Effects on the whole table (owner, 2026-11-24), between the master and
    // the limiter: high-pass, low-pass, then dry + a delay and a reverb send.
    // fx.set(name, 0..1): 0 = no effect at all
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 10; hp.Q.value = 0.7;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 22000; lp.Q.value = 0.7;
    const delay = ctx.createDelay(2), feedback = ctx.createGain(), delaySend = ctx.createGain();
    const verb = ctx.createConvolver(), verbSend = ctx.createGain(), dry = ctx.createGain();
    delaySend.gain.value = 0; verbSend.gain.value = 0; feedback.gain.value = 0.3; delay.delayTime.value = 0.375;
    master.disconnect();
    // While the tempo knob turns, the voices play faster / slower (varispeed)
    // and this corrects their pitch live: two delay lines whose delay ramps
    // (a sawtooth, 0.1 s), crossfaded ("Jungle", C. Wilson). Only between a
    // knob move and the bar where stretched copies take over: pdry / pwet
    const pdry = ctx.createGain(), pwet = ctx.createGain();
    pwet.gain.value = 0;
    const shifter = pitchShifter(ctx);
    master.connect(pdry).connect(hp);
    master.connect(shifter.input); shifter.output.connect(pwet).connect(hp);
    hp.connect(lp);
    lp.connect(dry).connect(limiter);
    lp.connect(delaySend).connect(delay).connect(limiter);
    delay.connect(feedback).connect(delay);
    lp.connect(verbSend).connect(verb).connect(limiter);
    // the reverb's room: 3.4 s of stereo noise fading out (a short gap
    // first, a slow, dense tail: it must be heard on a full mix)
    const ir = ctx.createBuffer(2, Math.floor(ctx.sampleRate * 3.4), ctx.sampleRate);
    const pre = Math.floor(ctx.sampleRate * 0.02);
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c);
      for (let i = pre; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 2.2);
    }
    verb.buffer = ir;
    const fxv = { reverb: 0, delay: 0, filter: 0, tempo: 0 };
    const smooth = (param, v) => param.setTargetAtTime(v, ctx.currentTime, 0.03);
    // the delay: a dotted eighth of the table's beat (0.375 s without a clock)
    function syncDelay() {
      const beat = clock ? clock.bar / (clock.beats || 4) : 0.5;
      let t = beat * 0.75;
      while (t > 1.5) t /= 2;
      smooth(delay.delayTime, t);
    }
    // Every voice and the clock f times faster from now, phases kept; the
    // pitch corrected by the shifter until the next (stretched) start
    let liveF = 1; // the voices' varispeed since their start
    function respeed(f) {
      const now = ctx.currentTime;
      if ([...voices].some((v) => v.src)) {
        liveF *= f;
        // back at the voices' own speed: no correction (the two lines would
        // add up in phase)
        const on = Math.abs(liveF - 1) > 0.002;
        if (on) shifter.setPitch(1 / liveF);
        smooth(pwet.gain, on ? 1 : 0); smooth(pdry.gain, on ? 0 : 1);
      }
      voices.forEach((v) => {
        if (!v.src) return;
        v.src.playbackRate.setValueAtTime(v.src.playbackRate.value * f, now);
        v.rate *= f;
        if (v.startsAt != null && v.startsAt < now) v.startsAt = now - (now - v.startsAt) / f;
      });
      if (clock) {
        clock.t0 = now - (now - clock.t0) / f;
        clock.bar /= f;
        clock.tempo *= f;
      }
      syncDelay();
    }
    const fx = {
      get values() { return { ...fxv }; },
      set(name, v) {
        v = Math.min(1, Math.max(name === 'filter' || name === 'tempo' ? -1 : 0, v));
        fxv[name] = v;
        // the reverb: up to 3x the signal into the room (the convolver
        // normalises its impulse: quiet), the dry part down to 70 %
        if (name === 'reverb') { smooth(verbSend.gain, v * 3); smooth(dry.gain, 1 - v * 0.3); }
        if (name === 'delay') { smooth(delaySend.gain, v * 0.7); smooth(feedback.gain, 0.2 + v * 0.35); syncDelay(); }
        // the filter, -1..1: 0 nothing cut; below 0 a low-pass from 18 kHz
        // down to 250 Hz, above 0 a high-pass from 40 Hz up to 2.5 kHz
        // (exponential); one of them at a time
        // the tempo, -1..1: x0.71 to x1.41 (2^(v/2)). Right away the whole
        // table plays faster / slower (varispeed: the pitch moves too); the
        // caller then restarts it on the next bar, stretched (pitch kept)
        if (name === 'tempo') {
          const ns = 2 ** (v / 2), f = ns / speed;
          speed = ns;
          if (Math.abs(f - 1) > 1e-6) respeed(f);
        }
        if (name === 'filter') {
          const lo = Math.max(0, -v), hi = Math.max(0, v);
          smooth(lp.frequency, lo ? 18000 * Math.pow(250 / 18000, lo) : 22000);
          smooth(hp.frequency, hi ? 40 * Math.pow(2500 / 40, hi) : 10);
        }
      },
      syncDelay,
      get speed() { return speed; },
    };

    const decoded = new Map(); // file -> Promise<AudioBuffer>
    const order = [];
    const voices = new Set();
    let clock = null; // { t0, bar, beats, tempo, track }
    let leading = null; // Promise: the clock's first piece is loading
    // Tempo matching: bar-based pieces are time-stretched (pitch kept) to
    // the clock's bar, whatever their tempo. Off: ±MATCH varispeed only
    let tempoMatch = false;
    // The tempo knob: the whole table faster or slower, pitch kept (the
    // leading piece stretched to its bar / speed, the others follow the
    // clock as usual). Takes effect at the next start
    let speed = 1;
    const sped = () => Math.abs(speed - 1) > 0.003;
    const stretched = new Map(); // "file|alpha" -> Promise<AudioBuffer>
    // The buffer to play for `p`: stretched to `bar` (tempo matching, or
    // null) and transposed by p.semitones (stretched by the pitch ratio,
    // then played that much faster: same length, new pitch)
    function stretchedFor(p, bar) {
      const ratio = 2 ** ((p.semitones || 0) / 12);
      const alphaT = bar ? (bar * p.bars) / p.loop_end : 1;
      const alpha = alphaT * ratio;
      if (Math.abs(alpha - 1) < 0.003) return { alpha: 1, alphaT, ratio: 1, buf: load(p) };
      const key = `${p.file}|${alpha.toFixed(4)}`;
      if (!stretched.has(key)) {
        stretched.set(key, load(p).then((b) => stretch(ctx, b, alpha)));
        if (stretched.size > MAX_DECODED) stretched.delete(stretched.keys().next().value);
      }
      return { alpha, alphaT, ratio, buf: stretched.get(key) };
    }
    const matches = (p, track) => tempoMatch && clock && !p.free && track.meter === clock.beats;
    const listeners = new Set();
    const emit = () => listeners.forEach((f) => f());

    function load(piece) {
      const f = piece.file;
      if (!decoded.has(f)) {
        // manifest.urls: each file's address in the site's media library
        // (the tile build), else base + file (the playground)
        decoded.set(f, fetch((manifest.urls && manifest.urls[f]) || base + f)
          .then((r) => { if (!r.ok) throw new Error(`${f}: ${r.status}`); return r.arrayBuffer(); })
          .then((b) => ctx.decodeAudioData(b)));
        order.push(f);
        while (order.length > MAX_DECODED) {
          const old = order.shift();
          if (![...voices].some((v) => v.piece.file === old)) decoded.delete(old);
          else order.push(old);
          if (order.length > MAX_DECODED * 2) break;
        }
      }
      return decoded.get(f);
    }

    const preload = (pieces) => Promise.all(pieces.map((p) => load(p).catch(() => null)));

    function piece(trackId, inst, n = 0) {
      const list = byId[trackId]?.pieces.filter((p) => p.inst === inst && !p.free) || [];
      return list[n % Math.max(1, list.length)] || null;
    }
    const pieces = (trackId, inst) => byId[trackId]?.pieces.filter((p) => !inst || p.inst === inst) || [];
    const instruments = (trackId) => [...new Set(pieces(trackId).map((p) => p.inst))];
    const trackOf = (p) => byId[p.file.split('/')[0]];

    // The next quantised time on the clock, at least `lead` s from now
    function nextTime(quant = 'bar', lead = 0.06) {
      const now = ctx.currentTime + lead;
      if (!clock || quant === 'now') return now;
      const unit = quant === 'bar' ? clock.bar : quant === 'half' ? clock.bar / 2 : clock.bar / clock.beats;
      const k = Math.ceil((now - clock.t0) / unit - 1e-6);
      return clock.t0 + Math.max(0, k) * unit;
    }

    function play(p, o = {}) {
      if (!p) return null;
      const track = trackOf(p);
      const loop = o.loop ?? !p.free;
      const synced = !p.free && o.sync !== false;
      let rate = 1;
      if (synced && clock && track.meter === clock.beats) {
        const r = clock.tempo / track.tempo;
        if (Math.abs(r - 1) <= MATCH) rate = r;
      }
      const gain = ctx.createGain();
      gain.gain.value = 0;
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.6;
      const out = o.destination || (p.bus && p.bus.input) || master;
      gain.connect(analyser).connect(out);
      const td = new Uint8Array(analyser.fftSize);
      const fd = new Uint8Array(analyser.frequencyBinCount);

      const v = {
        piece: p, track, inst: p.inst, rate, loop, gain, analyser,
        playing: true, ready: false, startsAt: null, src: null, target: o.gain ?? 1, loopLen: p.loop_end,
        // where the loop starts in the buffer (a part file's lead-in, scaled
        // like the rest when stretched)
        offset: p.offset || 0,
        level() {
          analyser.getByteTimeDomainData(td);
          let s = 0;
          for (let i = 0; i < td.length; i++) { const x = (td[i] - 128) / 128; s += x * x; }
          return Math.min(1, Math.sqrt(s / td.length) * 3);
        },
        spectrum() { analyser.getByteFrequencyData(fd); return fd; },
        setGain(x, time = 0.15) {
          v.target = x;
          if (!v.ready) return; // the fade-in, when scheduled, goes to target
          // Never cancel the fade-in still to come (a start on the next bar)
          const from = Math.max(ctx.currentTime, v.startsAt + v.fadeIn);
          gain.gain.cancelScheduledValues(from);
          gain.gain.setTargetAtTime(x, from, time / 3);
        },
        stop(fade = 0.4, at) {
          if (!v.playing) return;
          v.playing = false;
          voices.delete(v);
          const t = Math.max(ctx.currentTime, at ?? ctx.currentTime);
          gain.gain.cancelScheduledValues(t);
          gain.gain.setTargetAtTime(0, t, fade / 4);
          if (v.src) v.src.stop(t + fade + 0.1);
          setTimeout(() => { try { gain.disconnect(); } catch (e) { /* gone */ } }, (t - ctx.currentTime + fade + 0.3) * 1000);
          // The clock goes when the last loop has really stopped (a stop on
          // the next bar keeps it until then: what starts meanwhile syncs)
          const later = Math.max(0, t - ctx.currentTime);
          const release = () => { if (![...voices].some((x) => x.loop && !x.piece.free)) clock = null; emit(); };
          if (later > 0.01) setTimeout(release, later * 1000); else release();
          emit();
        },
        // Seconds into the piece's loop now (for visuals), null before start
        position() {
          if (!v.startsAt || ctx.currentTime < v.startsAt) return null;
          const len = v.loopLen / v.rate;
          const t = ctx.currentTime - v.startsAt;
          return v.loop ? t % len : Math.min(t, len);
        },
      };
      voices.add(v);

      // The first bar-based loop leads; others started meanwhile wait for it
      const lead = !clock && !leading && loop && !p.free && o.sync !== false;
      const loaded = load(p);
      // the others wait for the leader's CLOCK (not only its file: a leader
      // stretched by the tempo knob sets it later)
      let leadDone = null;
      if (lead) leading = new Promise((r) => { leadDone = r; });
      const mine = leading;
      const endLead = () => { if (leadDone) { leadDone(); leadDone = null; if (leading === mine) leading = null; } };
      Promise.all([loaded, lead ? null : synced ? leading : null]).then(async ([buf]) => {
        if (!v.playing) return;
        // Tempo matching: the stretched copy, exactly the clock's bars long;
        // a transposed piece (p.semitones): stretched by the pitch ratio and
        // played that much faster. loopLen is in the buffer's seconds
        const tempoMatched = !lead && synced && matches(p, track);
        const leadSped = lead && sped(); // the tempo knob: the leader stretched
        if (tempoMatched || p.semitones || leadSped) {
          const s = stretchedFor(p, tempoMatched ? clock.bar : leadSped ? p.loop_end / p.bars / speed : null);
          buf = await s.buf;
          v.loopLen = p.loop_end * s.alpha;
          v.offset = (p.offset || 0) * s.alpha;
          rate = s.ratio; v.rate = rate;
          if (tempoMatched || leadSped) v.stretched = s.alphaT;
          v.semitones = p.semitones || 0;
          if (!v.playing) return;
        }
        const src = ctx.createBufferSource();
        src.buffer = buf;
        if (loop) { src.loop = true; src.loopStart = v.offset; src.loopEnd = Math.min(v.offset + v.loopLen, buf.duration); }
        src.connect(gain);
        // (not on a transposed piece: varispeed would bend its new pitch)
        if (!lead && synced && !v.stretched && !p.semitones && clock && track.meter === clock.beats) {
          const r = clock.tempo / track.tempo;
          if (Math.abs(r - 1) <= MATCH) { rate *= r; v.rate = rate; }
        }
        src.playbackRate.value = rate;
        const when = o.at != null ? Math.max(o.at, ctx.currentTime + 0.01)
          : lead ? ctx.currentTime + 0.05 : synced ? nextTime(o.quant || 'bar') : ctx.currentTime + 0.03;
        if (lead) {
          const real = v.loopLen / rate; // the loop in real seconds
          clock = { t0: when, bar: real / p.bars, beats: track.meter, tempo: track.tempo * (p.loop_end / real), track: track.id };
          syncDelay();
          endLead();
        }
        src.start(when, v.offset);
        if (!loop) src.stop(when + (buf.duration - v.offset) / rate);
        src.onended = () => { if (v.playing && !loop) { v.playing = false; voices.delete(v); if (![...voices].some((x) => x.loop && !x.piece.free)) clock = null; emit(); } };
        v.fadeIn = o.fadeIn ?? 0.02;
        gain.gain.setValueAtTime(0, when);
        gain.gain.linearRampToValueAtTime(v.target, when + v.fadeIn);
        v.src = src; v.startsAt = when; v.ready = true;
        emit();
      }).catch((e) => { console.error(e); v.stop(0); }).finally(endLead);
      emit();
      return v;
    }

    // A track's part: its stems, loaded first, then started on the same
    // sample (next bar of the clock, or now when there is none; the first
    // one leads). `olds` stop at that moment. Returns the voices
    // o.immediate: now, not on the next bar: the clock restarts from this
    // moment (the first piece leads) and `olds` fade out in 30 ms. Give it
    // the whole table so every instrument restarts together
    async function playTogether(list, o = {}, olds = []) {
      list = list.filter(Boolean);
      await Promise.all(list.map((p) => load(p)));
      if (o.immediate) { clock = null; leading = null; }
      // Stretch before choosing the moment: no piece may start late. The
      // first piece leads when there is no clock (put the drums first)
      // Prepare every stretched/transposed buffer exactly as play() will
      // ask for it, before choosing the moment: no piece may start late.
      // The first piece leads when there is no clock (put the drums first)
      const head = list[0];
      const bar = clock ? clock.bar : head.loop_end / head.bars / speed;
      const beats = clock ? clock.beats : trackOf(head).meter;
      await Promise.all(list.map((p) => {
        const leads = !clock && p === head;
        const matched = tempoMatch && !leads && !p.free && trackOf(p).meter === beats;
        const leadSped = leads && sped() && !p.free;
        return matched || p.semitones || leadSped ? stretchedFor(p, matched || leadSped ? bar : null).buf : null;
      }));
      const at = clock ? nextTime('bar') : ctx.currentTime + (o.immediate ? 0.04 : 0.08);
      // the voices restarted after a tempo move: no more correction from then
      if (liveF !== 1) {
        liveF = 1;
        pdry.gain.setTargetAtTime(1, at, 0.01); pwet.gain.setTargetAtTime(0, at, 0.01);
      }
      olds.filter((v) => v && v.playing).forEach((v) => v.stop(o.fade ?? (o.immediate ? 0.03 : 0.25), at));
      const vs = list.map((p) => play(p, { ...o, at }));
      vs.at = at; // when they start (a bus's live shift ends then)
      return vs;
    }

    // An instrument's own path to the master, with a live pitch shifter
    // (the synth's and the bass's PITCH knobs, owner 2026-12-18): while the
    // knob turns, setShift(semitones) moves what plays now, at once (the
    // delay-line shifter, a little grainy); once the voices restart on a
    // transposed copy, setShift(0, at) hands back to the dry path
    const buses = {};
    function bus(name) {
      if (buses[name]) return buses[name];
      const input = ctx.createGain(), dryB = ctx.createGain(), wetB = ctx.createGain();
      const sh = pitchShifter(ctx);
      wetB.gain.value = 0;
      input.connect(dryB).connect(master);
      input.connect(sh.input); sh.output.connect(wetB).connect(master);
      let shift = 0;
      const b = buses[name] = {
        input,
        get shift() { return shift; },
        setShift(n, at) {
          const t = Math.max(ctx.currentTime, at ?? ctx.currentTime);
          shift = n;
          const on = Math.abs(n) > 0.01;
          if (on) sh.setPitch(2 ** (n / 12));
          dryB.gain.cancelScheduledValues(t); wetB.gain.cancelScheduledValues(t);
          dryB.gain.setTargetAtTime(on ? 0 : 1, t, 0.01);
          wetB.gain.setTargetAtTime(on ? 1 : 0, t, 0.01);
        },
      };
      return b;
    }

    // A part of a track as pieces the engine plays: { inst: piece }
    function part(trackId, k) {
      const t = byId[trackId];
      const pt = t?.parts?.[k];
      if (!pt) return null;
      return Object.fromEntries(Object.entries(pt.files).map(([inst, file]) => [inst,
        { inst, file, loop_end: pt.loop_end, offset: pt.offset || 0, bars: pt.bars, free: false, part: k }]));
    }

    // Replace voice `old` by piece `p` on the next bar: a crossfade
    function swap(old, p, o = {}) {
      const v = play(p, o);
      if (old && old.playing) {
        const t = clock ? nextTime('bar') : ctx.currentTime;
        old.stop(o.fade ?? 0.25, t);
      }
      return v;
    }

    // ---------- the song (owner, 2026-12-18) ----------
    // A section is a table: `items` = [{ p: piece, gain }], the drums first
    // (the first one leads, as in playTogether), `align` (tempo matching),
    // `speed` (the tempo knob), `fx` { reverb, delay, filter } and `loops`.
    // Its plan, from the manifest alone (no audio needed): each piece's
    // stretch (alpha: new length / old) and rate, the bar, and the UNIT = its
    // longest loop in real seconds, what a section is a whole number of
    function songPlan(sec) {
      const items = (sec.items || []).filter((it) => it && it.p);
      if (!items.length) return null;
      const speed = sec.speed || 1, head = items[0].p, ht = trackOf(head);
      const leadSped = Math.abs(speed - 1) > 0.003;
      const bar = head.loop_end / head.bars / speed, beats = ht.meter, tempo = ht.tempo * speed;
      let unit = 0;
      const plan = items.map((it, i) => {
        const p = it.p, ratio = 2 ** ((p.semitones || 0) / 12), t = trackOf(p);
        const lead = i === 0;
        const matched = !lead && sec.align && !p.free && t.meter === beats;
        let alpha = ratio, rate = ratio;
        if (lead && leadSped) alpha = ratio / speed;
        else if (matched) alpha = (bar * p.bars) / p.loop_end * ratio;
        else if (!lead && !p.semitones && t.meter === beats && Math.abs(tempo / t.tempo - 1) <= MATCH) rate *= tempo / t.tempo;
        const real = (p.loop_end * alpha) / rate;
        if (lead || matched) unit = Math.max(unit, real);
        return { p, gain: it.gain ?? 1, alpha, rate, real };
      });
      return { items: plan, bar, beats, unit: unit || plan[0].real, loops: Math.max(1, sec.loops || 1), fx: sec.fx || {} };
    }
    // The buffer for `p` stretched by alpha (pitch kept), shared with play()
    function bufferAt(p, alpha) {
      if (Math.abs(alpha - 1) < 0.003) return load(p);
      const key = `${p.file}|${alpha.toFixed(4)}`;
      if (!stretched.has(key)) {
        stretched.set(key, load(p).then((b) => stretch(ctx, b, alpha)));
        if (stretched.size > MAX_DECODED) stretched.delete(stretched.keys().next().value);
      }
      return stretched.get(key);
    }
    // The whole song, offline, through the same chain as the table (master,
    // filters, delay, reverb, limiter): what is heard is what is exported.
    // Each section starts on its own downbeat, the previous one cut there in
    // 30 ms; the reverb and delay ring on 3 s after the end. onProgress(0..1)
    const TAIL = 3;
    async function renderSong(secs, o = {}) {
      const plans = secs.map(songPlan).filter(Boolean);
      if (!plans.length) return null;
      let t = 0;
      plans.forEach((pl) => { pl.t0 = t; pl.dur = pl.unit * pl.loops; t += pl.dur; });
      // the pieces' buffers, decoded and stretched (the slow part: report it)
      const jobs = plans.flatMap((pl) => pl.items.filter((it) => it.gain > 0));
      let done = 0;
      await Promise.all(jobs.map(async (it) => {
        it.buf = await bufferAt(it.p, it.alpha);
        done++;
        if (o.onProgress) o.onProgress(0.5 * done / jobs.length);
      }));
      const sr = ctx.sampleRate, total = t + TAIL;
      const oc = new OfflineAudioContext(2, Math.ceil(total * sr), sr);
      const m = oc.createGain(); m.gain.value = master.gain.value;
      const ohp = oc.createBiquadFilter(); ohp.type = 'highpass'; ohp.Q.value = 0.7;
      const olp = oc.createBiquadFilter(); olp.type = 'lowpass'; olp.Q.value = 0.7;
      const odly = oc.createDelay(2), ofb = oc.createGain(), odSend = oc.createGain();
      const overb = oc.createConvolver(), ovSend = oc.createGain(), odry = oc.createGain();
      overb.buffer = verb.buffer;
      const olim = oc.createDynamicsCompressor();
      ['threshold', 'knee', 'ratio', 'attack', 'release'].forEach((k) => { olim[k].value = limiter[k].value; });
      const out = oc.createGain();
      m.connect(ohp).connect(olp);
      olp.connect(odry).connect(olim);
      olp.connect(odSend).connect(odly).connect(olim);
      odly.connect(ofb).connect(odly);
      olp.connect(ovSend).connect(overb).connect(olim);
      olim.connect(out).connect(oc.destination);
      // each section's effects from its downbeat (as fx.set does live)
      plans.forEach((pl, i) => {
        const f = { reverb: 0, delay: 0, filter: 0, ...pl.fx };
        const at = (param, v) => (i ? param.setTargetAtTime(v, pl.t0, 0.01) : param.setValueAtTime(v, 0));
        at(ovSend.gain, f.reverb * 3); at(odry.gain, 1 - f.reverb * 0.3);
        at(odSend.gain, f.delay * 0.7); at(ofb.gain, 0.2 + f.delay * 0.35);
        let d = (pl.bar / (pl.beats || 4)) * 0.75;
        while (d > 1.5) d /= 2;
        at(odly.delayTime, d);
        const lo = Math.max(0, -f.filter), hi = Math.max(0, f.filter);
        at(olp.frequency, lo ? 18000 * Math.pow(250 / 18000, lo) : 22000);
        at(ohp.frequency, hi ? 40 * Math.pow(2500 / 40, hi) : 10);
        pl.items.forEach((it) => {
          if (!(it.gain > 0) || !it.buf) return;
          const src = oc.createBufferSource(), g = oc.createGain();
          const off = (it.p.offset || 0) * it.alpha, len = it.p.loop_end * it.alpha;
          src.buffer = it.buf;
          src.loop = true; src.loopStart = off; src.loopEnd = Math.min(off + len, it.buf.duration);
          src.playbackRate.value = it.rate;
          src.connect(g).connect(m);
          const end = pl.t0 + pl.dur;
          g.gain.setValueAtTime(0, pl.t0);
          g.gain.linearRampToValueAtTime(it.gain, pl.t0 + 0.02);
          g.gain.setTargetAtTime(0, end, 0.008);
          src.start(pl.t0, off);
          src.stop(end + 0.06);
        });
      });
      out.gain.setValueAtTime(1, total - 0.6);
      out.gain.linearRampToValueAtTime(0, total);
      // progress while rendering: a pause every few seconds of the song
      if (o.onProgress && oc.suspend) {
        const step = Math.max(5, total / 20);
        for (let s = step; s < total - 0.5; s += step) {
          oc.suspend(s).then(() => { o.onProgress(0.5 + 0.5 * s / total); oc.resume(); });
        }
      }
      const buffer = await oc.startRendering();
      return { buffer, marks: plans.map((pl) => ({ t0: pl.t0, dur: pl.dur })), length: t };
    }
    // A rendered buffer, played as it is (its effects are in it): from
    // `offset` s; o.loopEnd: again from 0 when it gets there (the song in a
    // loop, owner 2026-12-18); o.fadeIn s. position() in the buffer's
    // seconds, level() for the cats
    function playBuffer(buf, offset = 0, o = {}) {
      const src = ctx.createBufferSource(), g = ctx.createGain(), an = ctx.createAnalyser();
      an.fftSize = 1024;
      src.buffer = buf;
      const end = o.loopEnd && o.loopEnd < buf.duration ? o.loopEnd : null;
      if (end) { src.loop = true; src.loopStart = 0; src.loopEnd = end; }
      src.connect(g).connect(an).connect(ctx.destination);
      const t0 = ctx.currentTime + 0.03;
      if (o.fadeIn) { g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(1, t0 + o.fadeIn); }
      src.start(t0, offset);
      const td = new Uint8Array(an.fftSize);
      const h = {
        playing: true,
        position() {
          const t = offset + Math.max(0, ctx.currentTime - t0);
          return end && t >= end ? (t - end) % end : t;
        },
        level() {
          an.getByteTimeDomainData(td);
          let s = 0;
          for (let i = 0; i < td.length; i++) { const x = (td[i] - 128) / 128; s += x * x; }
          return Math.min(1, Math.sqrt(s / td.length) * 3);
        },
        stop(fade = 0.08) {
          if (!h.playing) return;
          h.playing = false;
          g.gain.setTargetAtTime(0, ctx.currentTime, fade / 4);
          src.stop(ctx.currentTime + fade + 0.05);
        },
        onended: null,
      };
      src.onended = () => { const was = h.playing; h.playing = false; if (was && h.onended) h.onended(); };
      return h;
    }

    function level() {
      const td = new Uint8Array(masterAnalyser.fftSize);
      masterAnalyser.getByteTimeDomainData(td);
      let s = 0;
      for (let i = 0; i < td.length; i++) { const x = (td[i] - 128) / 128; s += x * x; }
      return Math.min(1, Math.sqrt(s / td.length) * 3);
    }
    const spectrumData = new Uint8Array(masterAnalyser.frequencyBinCount);
    const spectrum = () => { masterAnalyser.getByteFrequencyData(spectrumData); return spectrumData; };

    // Beat phase of the clock now: { bar: 0..1, beat: 0..1, n: beat index }
    function phase() {
      if (!clock || ctx.currentTime < clock.t0) return null;
      const t = ctx.currentTime - clock.t0;
      const beat = clock.bar / clock.beats;
      return { bar: (t % clock.bar) / clock.bar, beat: (t % beat) / beat, n: Math.floor((t % clock.bar) / beat) };
    }

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) ctx.suspend(); else if (voices.size) ctx.resume();
    });

    return {
      ctx, tracks, byId, palette: manifest.palette, fx,
      unlock: () => (ctx.state === 'running' ? Promise.resolve() : ctx.resume()),
      load, preload, piece, pieces, instruments, play, playTogether, part, swap, nextTime, phase, level, spectrum,
      compatible, keyShift, trackOf, songPlan, renderSong, playBuffer, bus,
      get clock() { return clock; },
      get tempoMatch() { return tempoMatch; },
      set tempoMatch(x) { tempoMatch = !!x; },
      // Forget the clock: the next piece (or playTogether's first) leads
      resetClock() { clock = null; leading = null; },
      get voices() { return [...voices]; },
      stopAll(fade = 0.5) { [...voices].forEach((v) => v.stop(fade)); },
      onchange(f) { listeners.add(f); return () => listeners.delete(f); },
    };
  }

  // A live pitch shifter: input -> two delay lines -> output. setPitch(q):
  // q times higher (0.1..1.9). Each line's delay ramps over 0.1 s (down to
  // raise the pitch, up to lower it), the two half a period apart, faded
  // in and out so that one is always heard
  function pitchShifter(ctx) {
    const sr = ctx.sampleRate, T = 0.1, n = Math.floor(T * sr);
    const buf = (f) => { const b = ctx.createBuffer(1, n, sr); const d = b.getChannelData(0); for (let i = 0; i < n; i++) d[i] = f(i / n); return b; };
    const rampUp = buf((x) => x), rampDown = buf((x) => 1 - x);
    const fade = buf((x) => Math.sin(Math.PI * x)); // sin + cos half a period apart: constant power
    const input = ctx.createGain(), output = ctx.createGain();
    const lines = [0, 1].map(() => {
      const delay = ctx.createDelay(1), depth = ctx.createGain(), mix = ctx.createGain();
      const up = ctx.createGain(), down = ctx.createGain();
      mix.gain.value = 0; depth.gain.value = 0;
      up.connect(depth); down.connect(depth); depth.connect(delay.delayTime);
      input.connect(delay).connect(mix).connect(output);
      return { delay, depth, mix, up, down };
    });
    const t = ctx.currentTime + 0.05;
    lines.forEach((l, i) => {
      const at = t + i * T / 2;
      const src = (b, dest) => { const s = ctx.createBufferSource(); s.buffer = b; s.loop = true; s.connect(dest); s.start(at); return s; };
      src(rampUp, l.down); // delay growing: the pitch lower
      src(rampDown, l.up); // delay shrinking: the pitch higher
      src(fade, l.mix.gain);
    });
    return {
      input, output,
      setPitch(q) {
        // the delay changes by T * depth over T seconds: pitch = 1 -/+ depth
        const higher = q >= 1, depth = Math.min(0.9, Math.abs(q - 1)) * T;
        lines.forEach((l) => {
          l.up.gain.setTargetAtTime(higher ? 1 : 0, ctx.currentTime, 0.01);
          l.down.gain.setTargetAtTime(higher ? 0 : 1, ctx.currentTime, 0.01);
          l.depth.gain.setTargetAtTime(depth, ctx.currentTime, 0.01);
        });
      },
    };
  }

  window.Pinkasol = { engine, compatible, keyShift, pitchShifter };
})();
