// Time-sortable random ids (ULID layout: 10 chars of ms time + 16 random,
// Crockford base32). Safe as db path segments and as map keys.

const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

export function ulid(now = Date.now()): string {
  let t = now;
  let time = "";
  for (let i = 0; i < 10; i++) {
    time = ALPHABET[t % 32] + time;
    t = Math.floor(t / 32);
  }
  const rnd = crypto.getRandomValues(new Uint8Array(16));
  let r = "";
  for (const b of rnd) r += ALPHABET[b % 32];
  return time + r;
}

export function ulidTime(id: string): number {
  let t = 0;
  for (const c of id.slice(0, 10)) t = t * 32 + ALPHABET.indexOf(c);
  return t;
}

/** Short random id with a prefix, e.g. c_8f2k3m1q for channels. */
export function shortId(prefix: string, len = 8): string {
  const rnd = crypto.getRandomValues(new Uint8Array(len));
  let s = "";
  for (const b of rnd) s += ALPHABET[b % 32]!.toLowerCase();
  return `${prefix}_${s}`;
}
