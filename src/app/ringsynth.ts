// The built-in ringtone, made from scratch as plain numbers: no recording is
// sampled or embedded. It is a grinding, metallic "whoosh and groan" that
// rises and falls in pitch a few times, growing louder as it arrives, washed
// in a long echo, and lands on a low thud before it repeats.
//
// Everything is plain arithmetic with a seeded random generator, so the same
// settings always give the same sound. The app turns the numbers into an
// AudioBuffer; scripts/ringtone-preview.mjs writes the same numbers to WAV
// files for listening outside the app.

export type RingSettings = {
  /** Seconds per rise-and-fall. */
  cycle: number;
  /** How many rise-and-falls before the thud. */
  cycles: number;
  /** Lowest pitch of the tone, in Hz. */
  base: number;
  /** How far the pitch rises at the top of each cycle (2 = an octave). */
  rise: number;
  /** Where in each cycle the pitch peaks (0 to 1). */
  peakAt: number;
  /** Strength of the second, clashing tone (0 = none). */
  clash: number;
  /** Strength of the scraped, rasping layer. */
  scrape: number;
  /** Strength of the clear, ringing metal tone. */
  tone: number;
  /** Strength of the breathy wheeze: noise shaped by the moving pitch. */
  breath: number;
  /** Strength of the echo and reverb (0 to 1). */
  wet: number;
  /** Whether each loop ends on a low thud. */
  thud: boolean;
  /** Quiet gap after the last cycle, in seconds. */
  gap: number;
  /** Loudness of the start compared with the end: below 1 the sound grows
   *  out of the distance and arrives with the thud. */
  grow: number;
};

export const DEFAULT_RING: RingSettings = {
  cycle: 1.6,
  cycles: 4,
  base: 150,
  rise: 1.8,
  peakAt: 0.42,
  clash: 0.35,
  scrape: 0.45,
  tone: 0.5,
  breath: 0.8,
  wet: 0.6,
  thud: true,
  gap: 0.9,
  grow: 0.12,
};

/** A small seeded random generator (mulberry32). */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const smooth = (x: number) => x * x * (3 - 2 * x);

/** Pitch multiplier and loudness at position u (0..1) within one cycle. */
function contour(u: number, set: RingSettings) {
  const p = set.peakAt;
  let m: number, a: number;
  if (u < p) {
    const x = smooth(u / p);
    m = 0.93 + (set.rise - 0.93) * x;
    a = 0.3 + 0.7 * x;
  } else {
    const x = smooth((u - p) / (1 - p));
    // The groan falls a little below where it started, then the next cycle lifts it.
    m = set.rise + (0.93 - set.rise) * x;
    a = 1 - 0.62 * x;
  }
  return { m, a };
}

/**
 * Render one loop of the ringtone at sampleRate. The loop is seamless: the echo
 * from the end of one loop carries into the start of the next.
 */
export function renderRing(sampleRate: number, set: RingSettings = DEFAULT_RING): Float32Array {
  const sr = sampleRate;
  const toneLen = set.cycle * set.cycles;
  const loopLen = toneLen + (set.thud ? 0.7 : 0) + set.gap;
  const N = Math.round(loopLen * sr);
  const dry = new Float32Array(N);
  const rand = rng(7);

  // ---- the metallic tone: inharmonic partials of a stiff string ----
  const NP = 22;
  const B = 0.0035; // stiffness: how far upper partials drift sharp
  const ratios: number[] = [];
  for (let n = 1; n <= NP; n++) ratios.push(n * Math.sqrt(1 + B * n * n) * (1 + (rand() - 0.5) * 0.006));
  const voices = [
    { mul: 1, amp: 1 },
    { mul: 1.414, amp: set.clash }, // a tritone above: the grinding clash
    { mul: 0.5, amp: 0.35 },
  ].filter((v) => v.amp > 0);
  const phases = voices.map(() => ratios.map(() => rand() * Math.PI * 2));
  // Each partial wobbles in loudness with its own slow noise: the "scrape".
  const rough = voices.map(() => ratios.map(() => ({ v: 0, w: 0 })));
  const roughK = 1 - Math.exp((-2 * Math.PI * 18) / sr);
  const nyq = sr * 0.45;

  // ---- the rasp: noise through a comb tuned to the moving pitch ----
  const combLen = Math.ceil(sr / 30) + 4;
  const comb = new Float32Array(combLen);
  let ci = 0;
  let nlp = 0;
  let nhp = 0;
  let cdamp = 0;

  // ---- the wheeze: noise through two resonances that follow the pitch ----
  const bands = [
    { mul: 1, q: 0.16, lo: 0, bp: 0, f: 0 },
    { mul: 2.4, q: 0.22, lo: 0, bp: 0, f: 0 },
  ];

  // Loudness and step size of every partial, worked out once per block of
  // samples (the pitch moves slowly), so rendering stays quick.
  const BLK = 32;
  const gains = voices.map(() => new Float32Array(NP));
  const steps = voices.map(() => new Float32Array(NP));
  let m = 1;
  let a = 0;
  let f0 = set.base;
  for (let i = 0; i < N; i++) {
    const t = i / sr;
    if (t >= toneLen) break;
    if (i % BLK === 0) {
      const u = (t % set.cycle) / set.cycle;
      ({ m, a } = contour(u, set));
      f0 = set.base * m;
      // Brightness follows pitch: the top of each rise is the harshest.
      const fc = set.base * 4.1 * Math.pow(m, 1.7);
      for (const b of bands) b.f = 2 * Math.sin((Math.PI * Math.min(fc * b.mul, sr * 0.2)) / sr);
      for (let vi = 0; vi < voices.length; vi++) {
        const v = voices[vi]!;
        const rr = rough[vi]!;
        for (let k = 0; k < NP; k++) {
          const f = f0 * v.mul * ratios[k]!;
          const r = rr[k]!;
          r.v += roughK * BLK * (rand() * 2 - 1 - r.v);
          r.w += roughK * BLK * (r.v - r.w);
          if (f > nyq) {
            gains[vi]![k] = 0;
            continue;
          }
          const lg = Math.log2(f / fc);
          const w = Math.exp(-0.5 * lg * lg) + 0.12;
          gains[vi]![k] = (v.amp * w * Math.max(0, 1 + 3 * r.w)) / Math.sqrt(k + 1);
          steps[vi]![k] = (2 * Math.PI * f) / sr;
        }
      }
    }
    let s = 0;
    for (let vi = 0; vi < voices.length; vi++) {
      const ph = phases[vi]!;
      const gv = gains[vi]!;
      const st = steps[vi]!;
      for (let k = 0; k < NP; k++) {
        if (gv[k]! === 0) continue;
        ph[k]! += st[k]!;
        if (ph[k]! > 6.283185307) ph[k]! -= 6.283185307;
        s += gv[k]! * Math.sin(ph[k]!);
      }
    }
    // Rasp: scratchy noise into a damped feedback comb tuned to the pitch, so
    // it rings like a scraped wire rather than hissing.
    const wn = rand() * 2 - 1;
    nlp += 0.25 * (wn - nlp);
    nhp += 0.02 * (nlp - nhp);
    const grit = (nlp - nhp) * (rand() < 0.5 ? 1 : 0.2);
    const d = sr / f0;
    let rp = ci - d;
    while (rp < 0) rp += combLen;
    const i0 = Math.floor(rp);
    const fr = rp - i0;
    const delayed = comb[i0 % combLen]! * (1 - fr) + comb[(i0 + 1) % combLen]! * fr;
    cdamp += 0.55 * (delayed - cdamp);
    const cy = grit * 0.3 + 0.975 * cdamp;
    comb[ci] = cy;
    ci = (ci + 1) % combLen;
    let br = 0;
    const bn = rand() * 2 - 1;
    for (const b of bands) {
      const hi = bn - b.lo - b.q * b.bp;
      b.bp += b.f * hi;
      b.lo += b.f * b.bp;
      br += b.bp * b.q;
    }
    s = s * 0.3 * set.tone + cy * set.scrape * 0.6 + br * set.breath * 2.2;

    // A low hum underneath that swells with each cycle.
    s += 0.18 * a * Math.sin(2 * Math.PI * set.base * 0.5 * t);

    // Ease in at the start, and fade the end of the last cycle into the thud.
    const tail = Math.min(1, (toneLen - t) / 0.25, t / 0.15);
    // It grows steadily louder, from far away to arrived.
    const near = Math.pow(set.grow, 1 - t / toneLen);
    dry[i] = s * a * tail * near;
  }

  // ---- the landing thud ----
  if (set.thud) {
    const t0 = toneLen - 0.08;
    let ph = 0;
    let lp = 0;
    for (let i = Math.round(t0 * sr); i < N; i++) {
      const t = i / sr - t0;
      const f = 38 + 60 * Math.exp(-t * 9);
      ph += (2 * Math.PI * f) / sr;
      const env = Math.min(1, t / 0.006) * Math.exp(-t * 5.5);
      lp += 0.08 * (rand() * 2 - 1 - lp);
      dry[i]! += env * (1.1 * Math.sin(ph) + 1.6 * lp * Math.exp(-t * 18));
    }
  }

  // ---- echo and reverb, run over three loops so the last one is seamless ----
  const out = new Float32Array(N);
  const sc = sr / 44100;
  const combs = [1557, 1617, 1491, 1422, 1277, 1356, 1188, 1116].map((n) => ({
    b: new Float32Array(Math.round(n * sc * 1.6)),
    i: 0,
    lp: 0,
  }));
  const alls = [556, 441, 341, 225].map((n) => ({ b: new Float32Array(Math.round(n * sc)), i: 0 }));
  const echo = new Float32Array(Math.round(0.21 * sr));
  let ei = 0;
  let elp = 0;
  const room = 0.86;
  const damp = 0.35;
  for (let pass = 0; pass < 3; pass++) {
    for (let i = 0; i < N; i++) {
      const x = dry[i]!;
      // A filtered feedback echo, like an old tape loop.
      const e = echo[ei]!;
      elp += 0.5 * (e - elp);
      echo[ei] = x + elp * 0.45;
      ei = (ei + 1) % echo.length;
      const xin = (x + e * 0.6) * 0.03;
      let r = 0;
      for (const c of combs) {
        const y = c.b[c.i]!;
        c.lp = y * (1 - damp) + c.lp * damp;
        c.b[c.i] = xin + c.lp * room;
        c.i = (c.i + 1) % c.b.length;
        r += y;
      }
      for (const ap of alls) {
        const y = ap.b[ap.i]!;
        ap.b[ap.i] = r + y * 0.5;
        ap.i = (ap.i + 1) % ap.b.length;
        r = y - r;
      }
      if (pass === 2) out[i] = x * (1 - set.wet * 0.5) + (e * 0.5 + r) * set.wet * 1.4;
    }
  }

  // ---- level: soft-limit and normalise ----
  let peak = 0;
  for (let i = 0; i < N; i++) {
    const y = Math.tanh(out[i]! * 1.3);
    out[i] = y;
    peak = Math.max(peak, Math.abs(y));
  }
  const g = peak > 0 ? 0.89 / peak : 1;
  for (let i = 0; i < N; i++) out[i]! *= g;
  return out;
}
