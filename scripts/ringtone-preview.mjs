// Write the built-in ringtone to WAV files for listening outside the app.
//   node scripts/ringtone-preview.mjs [out-folder] [loops]
// Each named variant in VARIANTS is written as <name>.wav, repeated `loops` times.
import { writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { renderRing, DEFAULT_RING } from "../src/app/ringsynth.ts";

const out = process.argv[2] || "ringtone-preview";
const loops = Number(process.argv[3] || 3);
const SR = 44100;

export const VARIANTS = {
  ringtone: DEFAULT_RING,
};

function wav(samples) {
  const buf = Buffer.alloc(44 + samples.length * 2);
  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + samples.length * 2, 4);
  buf.write("WAVEfmt ", 8);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(SR, 24);
  buf.writeUInt32LE(SR * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(samples.length * 2, 40);
  for (let i = 0; i < samples.length; i++) buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767), 44 + i * 2);
  return buf;
}

mkdirSync(out, { recursive: true });
const extra = process.env.RING_VARIANTS ? JSON.parse(process.env.RING_VARIANTS) : {};
for (const [name, over] of Object.entries({ ...VARIANTS, ...extra })) {
  const t = Date.now();
  const one = renderRing(SR, { ...DEFAULT_RING, ...over });
  const all = new Float32Array(one.length * loops);
  for (let l = 0; l < loops; l++) all.set(one, l * one.length);
  writeFileSync(join(out, `${name}.wav`), wav(all));
  console.log(`${name}.wav  ${(one.length / SR).toFixed(2)} s loop, rendered in ${Date.now() - t} ms`);
}
