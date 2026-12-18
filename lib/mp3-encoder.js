/* mp3-encoder.js: compact MPEG-1 Layer III CBR encoder (shine-style, no
 * psychoacoustic model). Polyphase filterbank, long-block MDCT, alias
 * reduction, global-gain rate loop, Huffman coding, bit reservoir.
 * Mp3Encoder.encode([Float32Array L, R?], sampleRate, kbps, {onProgress})
 *   -> Promise<Uint8Array>. Sample rates 32000/44100/48000, 32..320 kbps. */
(function (g) {
  'use strict';
  var HL="acbcacfcceeefbbfcbeeefacfgccfgffghgfghccegcbdeddeffefgacfhhicdfgghfeghhigghiiigghiijhhijjjbcfhhicbdhhhfdfhhihhhiijhghijjihiikkccefhiccdefhddefghfefgghgfgghihghhiiacfhiiijcdfghihhffghijiigghijjijhhijjjjjiijjkkjkhhijjjkkihijjkkkbceghihiccdfhhgheefghihhgfgihjhihhhiijijhhijjkjkhgghijjjhghijjjjdceghiiiccdegghhedefghghfeffghhhgfgghhhihghhhihihgghhiijihhiiiijadfghiijijkkllmmcdfghhiiiijjklllffghiijjijjkklmmgghiijjjjkkkklmmhgiijjkkjkkllmmnihijjjkkkklkmmnniijjkkkkklllmmnnjijkkkllllmmmnppihijjkkllllmmnoojijjkkkmlmmnnnpojjjkkllmlmnmnopqkjjkllllmmmnooopkkkllmlmnnoooppplklmmmnnnnnopoppmllmmmonnqoooqppllmnnnonooppsrspcdegghiiijjkkklmdcefgghhhiijjjkkeeefgghhhiijjkkkfffgghhiiijjjkkkgfgghhiiiijjjkkkhgghhhiiiijjkkklighhhiiiijjjkkllihhiiiijjjjjkkklihhiiiijjjjkklllihiiiijjjkkkkllljiiijjjjjkkkklmljiiijjjjkkkklllmkjijjjkkkkkkllmmkjjjjkkkklllllmmlkkkkkkkllllmmlmlkkkkkklllllmmmmadfhiijjkkklllmicdfghiiijjjklklhffghiijjkjkkkllihghiijjjkklllmmjihiijjkkklllmmmiihiijkklkllmmmnjjiijkkkkllllmmnjjijjkkkllmmmmoojjjjkkkllmmmmnnnjkjjkkllmmmmnmnmkkkjkllllmnnnoonjlkkkllmnnnnnnmnklllllmmmmonnnnpknlllmmnnnpoooqokmmklnnmnnopoqonkihhiijjjkkkkkkkhddfghiijjkkkkkliddefghhiiijjjjjhfefgghhiiiijjjkggfgghhhiiiijjjjghgghhhhiiijjjjkgighhhhiiiijjjjjgihhhhiiiijjjjjkgjhhhiiiijjjjjkkhjiiiiiiiijjjjkkhjiiiiiijjjjjkkkhkiiiijjjjjjkkkkhkjiiijjjjjjkkkkhkjjjjjjjjjkkkkkhkjjjjjjjkkkkkkkhljjjjjjkkkkkkkkhhgggggggggghhhhdaddedfefdeefefff",HC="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",WIN="0,0,0,0,0,0,0,-1,-1,-1,-1,-1,-1,-2,-2,-2,-2,-3,-3,-3,-4,-4,-5,-5,-6,-7,-8,-8,-9,-a,-b,-c,-e,-f,-h,-i,-k,-l,-n,-p,-s,-u,-w,-z,-12,-15,-17,-1a,-1e,-1h,-1k,-1o,-1r,-1u,-1y,-21,-25,-29,-2c,-2f,-2j,-2l,-2o,-2r,-2u,-2w,-2y,-2z,-30,-31,-31,-30,-2z,-2x,-2v,-2r,-2n,-2i,-2c,-26,-1y,-1p,-1f,-14,-r,-e,1,h,y,1h,21,2m,38,3w,4l,5b,63,6v,7p,8k,9f,ab,b8,c6,d5,e3,f2,g1,h0,hz,ix,ju,kr,ln,mi,nb,o2,os,pf,q0,qi,qx,r9,rh,rm,rn,rk,rc,qz,qi,pv,p3,o5,n1,ls,kc,iq,gy,ez,cv,aj,80,5c,2g,-l,-3t,-78,-as,-ei,-ie,-mf,-ql,-uv,-za,-13s,-18e,-1d3,-1ht,-1mm,-1rf,-1w9,-213,-25v,-2am,-2fa,-2jv,-2ob,-2sn,-2ws,-30q,-34h,-37z,-3b7,-3e4,-3gq,-3iy,-3ku,-3mb,-3nc,-3nx,-3o0,-3nl,-3mn,-3l5,-3j2,-3gd,-3d2,-393,-34h,-2z7,-2t7,-2mi,-2f3,-26x,-1y2,-1of,-1e1,-12w,-qz,-ec,-x,d8,s4,17q,1o2,252,2mr,354,3o4,47q,4rx,5cp,5xz,6jr,760,7so,8fp,933,9qs,aep,b2v,br6,cfl,d42,dsk,eh1,f5e,ftn,gho,h5h,hsy,ig3,j2t,jp3,kav,kw2,lgn,m0l,mjt,n2a,njz,o0t,ogr,ovs,p9v,pmy,pz0,qa0,qjx,qsq,r0f,r6y,rcb,rgi,rji,rlb,rlx";
  // Huffman tables: lengths (HL, 'a'=1) and codes (HC, base64 bit string)
  var TIDS = [1, 2, 3, 5, 6, 7, 8, 9, 10, 11, 12, 13, 15, 16, 24, 32];
  var XL = { 1: 2, 2: 3, 3: 3, 5: 4, 6: 4, 7: 6, 8: 6, 9: 6, 10: 8, 11: 8, 12: 8, 13: 16, 15: 16, 16: 16, 24: 16, 32: 1 };
  var LB16 = [1, 2, 3, 4, 6, 8, 10, 13], LB24 = [4, 5, 6, 7, 8, 9, 11, 13];
  var HCOD = [], HLEN = [], XLEN = [], LINB = [];
  (function () {
    var A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    var bp = 0, hp = 0;
    function bits(n) {
      var v = 0;
      for (var i = 0; i < n; i++, bp++)
        v = v * 2 + ((A.indexOf(HC[bp / 6 | 0]) >> (5 - bp % 6)) & 1);
      return v;
    }
    TIDS.forEach(function (t) {
      var n = t === 32 ? 16 : XL[t] * XL[t], c = new Uint32Array(n), l = new Uint8Array(n);
      for (var i = 0; i < n; i++) { l[i] = HL.charCodeAt(hp++) - 96; c[i] = bits(l[i]); }
      HCOD[t] = c; HLEN[t] = l; XLEN[t] = XL[t]; LINB[t] = 0;
    });
    for (var i = 0; i < 8; i++) {
      HCOD[16 + i] = HCOD[16]; HLEN[16 + i] = HLEN[16]; XLEN[16 + i] = 16; LINB[16 + i] = LB16[i];
      HCOD[24 + i] = HCOD[24]; HLEN[24 + i] = HLEN[24]; XLEN[24 + i] = 16; LINB[24 + i] = LB24[i];
    }
  })();

  // Analysis window C[512] from the symmetric prototype (ISO 11172-3 table C.1)
  var C = new Float64Array(512);
  (function () {
    var p = WIN.split(',').map(function (s) { return parseInt(s, 36) / 1e6; });
    for (var i = 0; i < 512; i++) C[i] = p[i <= 256 ? i : 512 - i] * ((i >> 6) & 1 ? -1 : 1);
  })();
  // Matrixing (32x32 after folding), MDCT (18x36 with sine window), alias butterflies
  var MC = new Float64Array(1024), MD = new Float64Array(648), CS = [], CA = [];
  (function () {
    var i, k;
    for (i = 0; i < 32; i++) for (k = 0; k < 32; k++) MC[i * 32 + k] = Math.cos((2 * i + 1) * k * Math.PI / 64);
    for (i = 0; i < 18; i++) for (k = 0; k < 36; k++)
      MD[i * 36 + k] = Math.sin(Math.PI / 36 * (k + 0.5)) / 9 * Math.cos(Math.PI / 72 * (2 * k + 19) * (2 * i + 1));
    [-0.6, -0.535, -0.33, -0.185, -0.095, -0.041, -0.0142, -0.0037].forEach(function (c) {
      var s = Math.sqrt(1 + c * c); CS.push(1 / s); CA.push(c / s);
    });
  })();
  var SFB = {
    44100: [0, 4, 8, 12, 16, 20, 24, 30, 36, 44, 52, 62, 74, 90, 110, 134, 162, 196, 238, 288, 342, 418, 576],
    48000: [0, 4, 8, 12, 16, 20, 24, 30, 36, 42, 50, 60, 72, 88, 106, 128, 156, 190, 230, 276, 330, 384, 576],
    32000: [0, 4, 8, 12, 16, 20, 24, 30, 36, 44, 54, 66, 82, 102, 126, 156, 194, 240, 296, 364, 448, 550, 576]
  };
  var SRI = { 44100: 0, 48000: 1, 32000: 2 };
  var RATES = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
  // region0/region1 counts by number of scalefactor bands in the big-values area
  var SUBDV = '0000000000011111122223233434344545465656576767';
  var Q = new Float64Array(256); // 2^(-3/16 (gain-210))
  for (var q = 0; q < 256; q++) Q[q] = Math.pow(2, -0.1875 * (q - 210));

  function Bits(size) { this.b = new Uint8Array(size); this.p = 0; this.a = 0; this.n = 0; }
  Bits.prototype.put = function (v, n) {
    if (n > 16) { this.put(Math.floor(v / 65536), n - 16); v &= 65535; n = 16; }
    this.a = (this.a << n) | v; this.n += n;
    while (this.n >= 8) { this.n -= 8; this.b[this.p++] = (this.a >>> this.n) & 255; }
    this.a &= (1 << this.n) - 1;
  };
  Bits.prototype.flush = function () { if (this.n) this.put(0, 8 - this.n); };

  // Polyphase analysis of 18 x 32 samples into sb[sb*18+t] (odd samples of odd bands inverted)
  function subband(st, pcm, off, sb) {
    var X = st.x, Y = st.y, Z = st.z, i, j, k, s;
    for (var t = 0; t < 18; t++) {
      X.copyWithin(32, 0, 480);
      for (i = 0; i < 32; i++) X[31 - i] = pcm(off + t * 32 + i);
      for (k = 0; k < 64; k++) {
        s = 0;
        for (j = k; j < 512; j += 64) s += C[j] * X[j];
        Y[k] = s;
      }
      Z[0] = Y[16]; Z[16] = Y[0] + Y[32];
      for (k = 1; k < 16; k++) { Z[k] = Y[16 + k] + Y[16 - k]; Z[16 + k] = Y[32 + k] - Y[64 - k]; }
      for (i = 0; i < 32; i++) {
        s = 0;
        for (k = 0, j = i * 32; k < 32; k++) s += MC[j + k] * Z[k];
        sb[i * 18 + t] = (i & t & 1) ? -s : s;
      }
    }
  }

  // MDCT of previous+current subband granule, then alias reduction
  function mdct(prev, cur, xr) {
    var sb, i, k, s, z = new Float64Array(36);
    for (sb = 0; sb < 32; sb++) {
      for (k = 0; k < 18; k++) { z[k] = prev[sb * 18 + k]; z[k + 18] = cur[sb * 18 + k]; }
      for (i = 0; i < 18; i++) {
        s = 0;
        for (k = 0; k < 36; k++) s += z[k] * MD[i * 36 + k];
        xr[sb * 18 + i] = s;
      }
    }
    for (sb = 1; sb < 32; sb++) for (k = 0; k < 8; k++) {
      var u = sb * 18 - 1 - k, d = sb * 18 + k, bu = xr[u], bd = xr[d];
      xr[u] = bu * CS[k] + bd * CA[k];
      xr[d] = bd * CS[k] - bu * CA[k];
    }
  }

  function regionBits(ix, a, b, t) {
    var L = HLEN[t], lb = LINB[t], xl = XLEN[t], s = 0, x, y;
    for (var i = a; i < b; i += 2) {
      x = ix[i]; y = ix[i + 1];
      if (x) s++; if (y) s++;
      if (lb) { if (x > 14) { x = 15; s += lb; } if (y > 14) { y = 15; s += lb; } }
      s += L[x * xl + y];
    }
    return s;
  }
  var GROUPS = [[1], [2, 3], [5, 6], [7, 8, 9], [10, 11, 12], [13, 15, 24]], CAPS = [1, 2, 3, 5, 7, 15];
  // best table for lines a..b: returns table*65536 + bits
  function chooseTable(ix, a, b) {
    var m = 0, i, t, c, best = 0, bb = 1e9;
    for (i = a; i < b; i++) if (ix[i] > m) m = ix[i];
    if (!m) return 0;
    var cand;
    if (m <= 15) { for (i = 0; CAPS[i] < m; i++); cand = GROUPS[i]; }
    else {
      for (i = 0; LB16[i] < 13 && (1 << LB16[i]) + 14 < m; i++);
      for (c = 0; LB24[c] < 13 && (1 << LB24[c]) + 14 < m; c++);
      cand = [16 + i, 24 + c];
    }
    for (i = 0; i < cand.length; i++) {
      t = regionBits(ix, a, b, cand[i]);
      if (t < bb) { bb = t; best = cand[i]; }
    }
    return best * 65536 + bb;
  }

  // Side info + bit count for quantized ix (gi gets filled)
  function countBits(ix, gi, sfb) {
    var i = 576, c1 = 0, bits = 0, t;
    while (i > 1 && !ix[i - 1] && !ix[i - 2]) i -= 2;
    while (i > 3 && ix[i - 1] <= 1 && ix[i - 2] <= 1 && ix[i - 3] <= 1 && ix[i - 4] <= 1) { i -= 4; c1++; }
    gi.big = i >> 1; gi.c1 = c1;
    var ba = 0, bb = 0, k, v;
    for (k = i; k < i + c1 * 4; k += 4) {
      v = ix[k] * 8 + ix[k + 1] * 4 + ix[k + 2] * 2 + ix[k + 3];
      ba += HLEN[32][v]; bb += 4;
    }
    for (k = i; k < i + c1 * 4; k++) if (ix[k]) bits++;
    gi.c1t = ba <= bb ? 0 : 1; bits += Math.min(ba, bb);
    var n = 0;
    while (n < 22 && sfb[n] < i) n++;
    var r0 = +SUBDV[n * 2], r1 = +SUBDV[n * 2 + 1];
    gi.r0 = r0; gi.r1 = r1;
    var a1 = Math.min(sfb[r0 + 1], i), a2 = Math.min(sfb[r0 + r1 + 2], i);
    gi.a = [0, a1, a2, i];
    for (k = 0; k < 3; k++) {
      t = chooseTable(ix, gi.a[k], gi.a[k + 1]);
      gi.t[k] = t >> 16; bits += t & 65535;
    }
    return gi.len = bits;
  }

  function quantize(x34, step, ix) {
    var m = 0, v;
    for (var i = 0; i < 576; i++) {
      v = ix[i] = (x34[i] * step + 0.4054) | 0;
      if (v > m) { m = v; if (m > 8206) return m; }
    }
    return m;
  }

  // Rate loop: smallest global gain whose bit count fits
  function encodeGranule(xr, maxBits, sfb, gi, ix) {
    var x34 = gi.x34, i, a, any = 0;
    for (i = 0; i < 576; i++) { a = Math.abs(xr[i]); x34[i] = Math.sqrt(a * Math.sqrt(a)); any |= a > 1e-12; }
    gi.sign = xr;
    if (!any) { ix.fill(0); gi.gain = 210; countBits(ix, gi, sfb); return; }
    var lo = 0, hi = 255, mid;
    while (lo < hi) {
      mid = (lo + hi) >> 1;
      if (quantize(x34, Q[mid], ix) <= 8206 && countBits(ix, gi, sfb) <= maxBits) hi = mid; else lo = mid + 1;
    }
    gi.gain = lo; quantize(x34, Q[lo], ix); countBits(ix, gi, sfb);
  }

  function writeGranule(w, ix, gi) {
    var k, x, y, t, L, H, lb, xl, s = gi.sign;
    for (var r = 0; r < 3; r++) {
      t = gi.t[r]; if (!t) continue;
      L = HLEN[t]; H = HCOD[t]; lb = LINB[t]; xl = XLEN[t];
      for (k = gi.a[r]; k < gi.a[r + 1]; k += 2) {
        x = ix[k]; y = ix[k + 1];
        var lx = 0, ly = 0, cx = x, cy = y;
        if (lb) { if (x > 14) { lx = x - 15; cx = 15; } if (y > 14) { ly = y - 15; cy = 15; } }
        w.put(H[cx * xl + cy], L[cx * xl + cy]);
        if (lb && cx === 15) w.put(lx, lb);
        if (x) w.put(s[k] < 0 ? 1 : 0, 1);
        if (lb && cy === 15) w.put(ly, lb);
        if (y) w.put(s[k + 1] < 0 ? 1 : 0, 1);
      }
    }
    for (k = gi.a[3]; k < gi.a[3] + gi.c1 * 4; k += 4) {
      var v = ix[k] * 8 + ix[k + 1] * 4 + ix[k + 2] * 2 + ix[k + 3];
      if (gi.c1t) w.put(15 - v, 4); else w.put(HCOD[32][v], HLEN[32][v]);
      for (var j = 0; j < 4; j++) if (ix[k + j]) w.put(s[k + j] < 0 ? 1 : 0, 1);
    }
  }

  function yielder() {
    if (typeof MessageChannel === 'undefined')
      return { wait: function () { return new Promise(function (r) { setTimeout(r, 0); }); }, close: function () {} };
    var ch = new MessageChannel(), q = [];
    ch.port1.onmessage = function () { q.shift()(); };
    return {
      wait: function () { return new Promise(function (r) { q.push(r); ch.port2.postMessage(0); }); },
      close: function () { ch.port1.close(); }
    };
  }

  async function encode(channels, sampleRate, kbps, opts) {
    opts = opts || {};
    kbps = kbps || 192;
    var sr = sampleRate, sri = SRI[sr], bri = RATES.indexOf(kbps);
    if (sri === undefined) throw new Error('Mp3Encoder: sample rate must be 32000, 44100 or 48000');
    if (bri < 1) throw new Error('Mp3Encoder: unsupported bitrate ' + kbps);
    var nch = Math.min(channels.length, 2), len = 0, c, gr, i;
    for (c = 0; c < nch; c++) len = Math.max(len, channels[c].length);
    var sfb = SFB[sr], side = nch === 2 ? 32 : 17;
    var nFrames = Math.ceil((len + 1152) / 1152);
    var fl = Math.floor(144000 * kbps / sr), frem = 144000 * kbps % sr, facc = 0;
    var out = new Uint8Array(nFrames * (fl + 1)), pos = 0;
    // lowpass by bitrate per channel
    var bpc = kbps / nch, fc = bpc >= 160 ? 20000 : bpc >= 128 ? 19500 : bpc >= 96 ? 18000 : bpc >= 64 ? 16000 : 13000;
    var cut = Math.min(576, Math.round(fc / (sr / 2) * 576));
    var st = [], gis = [], ixs = [];
    for (c = 0; c < nch; c++) {
      st.push({ x: new Float64Array(512), y: new Float64Array(64), z: new Float64Array(32),
        sb: [new Float64Array(576), new Float64Array(576), new Float64Array(576)] });
      for (gr = 0; gr < 2; gr++) {
        gis.push({ x34: new Float64Array(576), t: [0, 0, 0], xr: new Float64Array(576) });
        ixs.push(new Int32Array(576));
      }
    }
    var pcms = [];
    for (c = 0; c < nch; c++) pcms.push((function (d) {
      var n = d.length;
      return function (k) { var v = k < n ? d[k] : 0; return v > 1 ? 1 : v < -1 ? -1 : v || 0; };
    })(channels[c]));
    // main-data slots: [start, length] for each frame, written sequentially
    var slots = new Int32Array(nFrames * 2), slotTotal = 0, mdDone = 0, wSlot = 0, wOff = 0;
    var md = new Bits(8192), hd = new Bits(64);
    function mdWrite(bytes, n) {
      for (var j = 0; j < n; j++) {
        while (wOff >= slots[wSlot * 2 + 1]) { wSlot++; wOff = 0; }
        out[slots[wSlot * 2] + wOff++] = bytes[j];
      }
      mdDone += n;
    }
    var y = yielder(), t0 = Date.now();
    try {
      for (var f = 0; f < nFrames; f++) {
        if (Date.now() - t0 > 50) {
          if (opts.onProgress) opts.onProgress(f / nFrames);
          await y.wait(); t0 = Date.now();
        }
        facc += frem; var pad = 0;
        if (facc >= sr) { facc -= sr; pad = 1; }
        var fb = fl + pad, slot = fb - 4 - side;
        // analysis: subband samples of granule gr+1 follow gr (sb[0] = last of previous frame)
        for (c = 0; c < nch; c++) {
          var s = st[c];
          for (gr = 0; gr < 2; gr++) {
            subband(s, pcms[c], f * 1152 + gr * 576, s.sb[gr + 1]);
            var xr = gis[c * 2 + gr].xr;
            mdct(s.sb[gr], s.sb[gr + 1], xr);
            for (i = cut; i < 576; i++) xr[i] = 0;
          }
          var tmp = s.sb[0]; s.sb[0] = s.sb[2]; s.sb[2] = tmp;
        }
        // bit allocation with reservoir
        var mdb = slotTotal - mdDone;
        if (mdb > 511) { mdWrite(new Uint8Array(mdb - 511), mdb - 511); mdb = 511; }
        var budget = (mdb + slot) * 8, used = 0, K = 2 * nch, n = 0;
        for (gr = 0; gr < 2; gr++) for (c = 0; c < nch; c++, n++) {
          var gi = gis[c * 2 + gr];
          encodeGranule(gi.xr, Math.min(4095, Math.floor((budget - used) / (K - n))), sfb, gi, ixs[c * 2 + gr]);
          used += gi.len;
        }
        // header + side info
        slots[f * 2] = pos + 4 + side; slots[f * 2 + 1] = slot;
        hd.p = 0;
        hd.put(0xFFFB, 16); hd.put(bri, 4); hd.put(sri, 2); hd.put(pad, 1); hd.put(0, 1);
        hd.put(nch === 2 ? 0 : 3, 2); hd.put(0, 2); hd.put(0, 1); hd.put(1, 1); hd.put(0, 2);
        hd.put(mdb, 9); hd.put(0, nch === 2 ? 3 : 5); hd.put(0, 4 * nch);
        for (gr = 0; gr < 2; gr++) for (c = 0; c < nch; c++) {
          gi = gis[c * 2 + gr];
          hd.put(gi.len, 12); hd.put(gi.big, 9); hd.put(gi.gain, 8); hd.put(0, 4); hd.put(0, 1);
          hd.put(gi.t[0], 5); hd.put(gi.t[1], 5); hd.put(gi.t[2], 5);
          hd.put(gi.r0, 4); hd.put(gi.r1, 3); hd.put(0, 1); hd.put(0, 1); hd.put(gi.c1t, 1);
        }
        out.set(hd.b.subarray(0, 4 + side), pos);
        pos += fb; slotTotal += slot;
        // main data
        md.p = 0;
        for (gr = 0; gr < 2; gr++) for (c = 0; c < nch; c++) writeGranule(md, ixs[c * 2 + gr], gis[c * 2 + gr]);
        md.flush();
        mdWrite(md.b, md.p);
      }
    } finally { y.close(); }
    if (opts.onProgress) opts.onProgress(1);
    return out.subarray(0, pos);
  }

  g.Mp3Encoder = { encode: encode };
  if (typeof module !== 'undefined' && module.exports) module.exports = g.Mp3Encoder;
})(typeof window !== 'undefined' ? window : globalThis);
