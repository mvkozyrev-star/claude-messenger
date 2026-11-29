// The sound of an incoming call. The built-in ringtone is made here with Web
// Audio, an original sound: a slow, rising and falling wheezing groan over a
// low hum, repeating while the call rings. Each person can instead pick a
// sound file of their own, kept only in this browser (IndexedDB), or turn the
// ringtone off. Browsers only play sound once the person has clicked or typed
// in the page, so the page unlocks audio on the first click and the incoming
// call banner says when it couldn't play.

import { signal } from "@preact/signals";

export type RingChoice = "builtin" | "custom" | "off";
const CHOICE_KEY = "cm.ringtone";
const DB_NAME = "cm-ringtone";

export const ringChoice = signal<RingChoice>(readChoice());
/** The name of the picked file, when there is one. */
export const customName = signal<string>("");
/** True while a ring couldn't play because the page hasn't been clicked yet. */
export const soundBlocked = signal(false);

function readChoice(): RingChoice {
  try {
    const v = localStorage.getItem(CHOICE_KEY);
    return v === "custom" || v === "off" ? v : "builtin";
  } catch {
    return "builtin";
  }
}
export function setRingChoice(v: RingChoice) {
  ringChoice.value = v;
  try {
    localStorage.setItem(CHOICE_KEY, v);
  } catch {}
}

// ---- audio ----------------------------------------------------------------------

let ctx: AudioContext | null = null;
function audio(): AudioContext | null {
  if (ctx) return ctx;
  const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return null;
  try {
    ctx = new AC();
  } catch {
    ctx = null;
  }
  return ctx;
}

// Unlock audio on the person's first click or key press.
const unlock = () => {
  const a = audio();
  if (a && a.state === "suspended") void a.resume().catch(() => {});
  if (a && a.state === "running") {
    removeEventListener("pointerdown", unlock, true);
    removeEventListener("keydown", unlock, true);
    if (soundBlocked.value && playing) {
      soundBlocked.value = false;
      void play();
    }
  }
};
addEventListener("pointerdown", unlock, true);
addEventListener("keydown", unlock, true);

let playing = false;
let stopFns: (() => void)[] = [];
let loopT = 0;

/** Start ringing (no-op when the ringtone is off). */
export function startRingtone() {
  if (ringChoice.value === "off") return;
  stopRingtone();
  playing = true;
  void play();
}

export function stopRingtone() {
  playing = false;
  soundBlocked.value = false;
  clearTimeout(loopT);
  for (const f of stopFns.splice(0)) {
    try {
      f();
    } catch {}
  }
}

async function play() {
  const a = audio();
  if (!a) return;
  if (a.state !== "running") {
    await a.resume().catch(() => {});
    if ((a.state as string) !== "running") {
      soundBlocked.value = true;
      return;
    }
  }
  if (!playing) return;
  if (ringChoice.value === "custom") {
    const buf = await customBuffer(a);
    if (buf && playing) return void loopBuffer(a, buf);
  }
  if (playing) builtinLoop(a);
}

function loopBuffer(a: AudioContext, buf: AudioBuffer) {
  const src = a.createBufferSource();
  src.buffer = buf;
  src.loop = true;
  const g = a.createGain();
  g.gain.value = 0.8;
  src.connect(g).connect(a.destination);
  src.start();
  stopFns.push(() => src.stop());
}

/** One cycle of the built-in sound, about 3.2 s, then again while ringing. */
function builtinLoop(a: AudioContext) {
  const t = a.currentTime + 0.05;
  const len = 3.2;
  const out = a.createGain();
  out.gain.value = 0.5;
  out.connect(a.destination);

  // The groan: two detuned sawtooth voices through a resonant band-pass whose
  // centre sweeps up and back down twice, with a slow tremolo.
  const bp = a.createBiquadFilter();
  bp.type = "bandpass";
  bp.Q.value = 9;
  bp.frequency.setValueAtTime(260, t);
  bp.frequency.exponentialRampToValueAtTime(1300, t + 0.8);
  bp.frequency.exponentialRampToValueAtTime(300, t + 1.6);
  bp.frequency.exponentialRampToValueAtTime(1500, t + 2.3);
  bp.frequency.exponentialRampToValueAtTime(240, t + len);
  const env = a.createGain();
  env.gain.setValueAtTime(0.0001, t);
  env.gain.exponentialRampToValueAtTime(0.9, t + 0.35);
  env.gain.setValueAtTime(0.9, t + len - 0.5);
  env.gain.exponentialRampToValueAtTime(0.0001, t + len);
  const trem = a.createGain();
  trem.gain.value = 0.7;
  const lfo = a.createOscillator();
  lfo.frequency.value = 5.5;
  const lfoDepth = a.createGain();
  lfoDepth.gain.value = 0.3;
  lfo.connect(lfoDepth).connect(trem.gain);
  const voices = [70, 70 * 1.012, 105].map((f) => {
    const o = a.createOscillator();
    o.type = "sawtooth";
    o.frequency.setValueAtTime(f, t);
    o.frequency.linearRampToValueAtTime(f * 1.06, t + 0.8);
    o.frequency.linearRampToValueAtTime(f * 0.97, t + 1.6);
    o.frequency.linearRampToValueAtTime(f * 1.08, t + 2.3);
    o.frequency.linearRampToValueAtTime(f, t + len);
    o.connect(bp);
    return o;
  });
  bp.connect(trem).connect(env).connect(out);

  // The wheeze: filtered noise that breathes in and out with the sweep.
  const noise = a.createBufferSource();
  const nb = a.createBuffer(1, Math.ceil(a.sampleRate * len), a.sampleRate);
  const d = nb.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  noise.buffer = nb;
  const hp = a.createBiquadFilter();
  hp.type = "bandpass";
  hp.Q.value = 2;
  hp.frequency.setValueAtTime(900, t);
  hp.frequency.exponentialRampToValueAtTime(2600, t + 0.8);
  hp.frequency.exponentialRampToValueAtTime(800, t + 1.6);
  hp.frequency.exponentialRampToValueAtTime(3000, t + 2.3);
  hp.frequency.exponentialRampToValueAtTime(700, t + len);
  const ng = a.createGain();
  ng.gain.setValueAtTime(0.0001, t);
  ng.gain.exponentialRampToValueAtTime(0.25, t + 0.7);
  ng.gain.exponentialRampToValueAtTime(0.04, t + 1.5);
  ng.gain.exponentialRampToValueAtTime(0.28, t + 2.2);
  ng.gain.exponentialRampToValueAtTime(0.0001, t + len);
  noise.connect(hp).connect(ng).connect(out);

  // A soft low thump at the start of each cycle.
  const thump = a.createOscillator();
  thump.type = "sine";
  thump.frequency.setValueAtTime(90, t);
  thump.frequency.exponentialRampToValueAtTime(45, t + 0.4);
  const tg = a.createGain();
  tg.gain.setValueAtTime(0.0001, t);
  tg.gain.exponentialRampToValueAtTime(0.6, t + 0.03);
  tg.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
  thump.connect(tg).connect(out);

  const all = [...voices, lfo, noise, thump];
  for (const n of all) n.start(t);
  for (const n of all) n.stop(t + len + 0.05);
  stopFns.push(() => {
    out.gain.cancelScheduledValues(a.currentTime);
    out.gain.setValueAtTime(0, a.currentTime);
    for (const n of all) n.stop();
  });
  loopT = window.setTimeout(() => {
    if (!playing) return;
    stopFns = [];
    builtinLoop(a);
  }, (len + 0.4) * 1000);
}

// ---- new message sound ----------------------------------------------------------

const MSG_KEY = "cm.msgsound";
/** Whether new messages play a short chime (on unless turned off on this device). */
export const msgSound = signal<boolean>(readMsgSound());
function readMsgSound(): boolean {
  try {
    return localStorage.getItem(MSG_KEY) !== "off";
  } catch {
    return true;
  }
}
export function setMsgSound(on: boolean) {
  msgSound.value = on;
  try {
    localStorage.setItem(MSG_KEY, on ? "on" : "off");
  } catch {}
}

let lastChime = 0;
/** A short two-note chime for a new message. Quiet while a call rings, and at most once a second and a half. */
export function playChime(force = false) {
  if ((!msgSound.value && !force) || playing) return;
  const now = Date.now();
  if (now - lastChime < 1500) return;
  const a = audio();
  if (!a) return;
  if (a.state !== "running") {
    void a.resume().catch(() => {});
    if ((a.state as string) !== "running") return;
  }
  lastChime = now;
  const t = a.currentTime + 0.02;
  const out = a.createGain();
  out.gain.value = 0.35;
  out.connect(a.destination);
  (
    [
      [784, 0],
      [1175, 0.11],
    ] as const
  ).forEach(([f, d]) => {
    const o = a.createOscillator();
    o.type = "sine";
    o.frequency.value = f;
    const g = a.createGain();
    g.gain.setValueAtTime(0.0001, t + d);
    g.gain.exponentialRampToValueAtTime(0.8, t + d + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.35);
    o.connect(g).connect(out);
    o.start(t + d);
    o.stop(t + d + 0.4);
  });
}

/** Play the current choice for a few seconds (from a click in settings). */
export function previewRingtone() {
  startRingtone();
  window.setTimeout(stopRingtone, 3600);
}

// ---- a ringtone file of your own, kept in this browser -----------------------------

function idb(): Promise<IDBDatabase | null> {
  return new Promise((res) => {
    try {
      const r = indexedDB.open(DB_NAME, 1);
      r.onupgradeneeded = () => r.result.createObjectStore("f");
      r.onsuccess = () => res(r.result);
      r.onerror = () => res(null);
    } catch {
      res(null);
    }
  });
}
async function idbGet(key: string): Promise<unknown> {
  const db = await idb();
  if (!db) return null;
  return new Promise((res) => {
    try {
      const q = db.transaction("f").objectStore("f").get(key);
      q.onsuccess = () => res(q.result ?? null);
      q.onerror = () => res(null);
    } catch {
      res(null);
    }
  });
}
async function idbPut(key: string, v: unknown): Promise<boolean> {
  const db = await idb();
  if (!db) return false;
  return new Promise((res) => {
    try {
      const tx = db.transaction("f", "readwrite");
      if (v === null) tx.objectStore("f").delete(key);
      else tx.objectStore("f").put(v, key);
      tx.oncomplete = () => res(true);
      tx.onerror = () => res(false);
    } catch {
      res(false);
    }
  });
}

let cached: { name: string; buf: AudioBuffer } | null = null;
async function customBuffer(a: AudioContext): Promise<AudioBuffer | null> {
  const v = (await idbGet("file")) as { name: string; data: ArrayBuffer } | null;
  if (!v) return null;
  if (cached && cached.name === v.name) return cached.buf;
  try {
    const buf = await a.decodeAudioData(v.data.slice(0));
    cached = { name: v.name, buf };
    return buf;
  } catch {
    return null;
  }
}

/** Keep a sound file as this browser's ringtone. Returns an error to show, or "". */
export async function setCustomRingtone(file: File): Promise<string> {
  if (file.size > 3 * 1024 * 1024) return "That file is over 3 MB. Pick a shorter sound.";
  const data = await file.arrayBuffer();
  const a = audio();
  if (a) {
    try {
      await a.decodeAudioData(data.slice(0));
    } catch {
      return "This browser can't play that file. Try an MP3, WAV or OGG file.";
    }
  }
  if (!(await idbPut("file", { name: file.name, data }))) return "This browser wouldn't keep the file (private window or storage turned off).";
  cached = null;
  customName.value = file.name;
  setRingChoice("custom");
  return "";
}

export async function clearCustomRingtone() {
  await idbPut("file", null);
  cached = null;
  customName.value = "";
  if (ringChoice.value === "custom") setRingChoice("builtin");
}

void idbGet("file").then((v) => {
  const f = v as { name?: string } | null;
  if (f?.name) customName.value = f.name;
});
