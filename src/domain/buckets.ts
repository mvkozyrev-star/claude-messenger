// Message buckets: one db document per author per channel (or DM) per ISO
// week, at msg/<uid>/b/<chOrDm>~<isoWeek>[~n]. Each person writes only their
// own buckets, so concurrent posts never overwrite each other.

export const OVERFLOW_AT = 200 * 1024; // roll to ~2, ~3… before the 256 KiB cap

export interface LinkCard {
  url: string;
  kind: string;
  title: string;
  desc: string;
}

export interface Msg {
  t: number;
  text: string;
  thr?: string | null;
  ment?: string[];
  files?: string[];
  links?: LinkCard[];
  enc?: { iv: string; ct: string; epk: string; salt: string; keys: Record<string, string> } | null;
  ed?: number | null;
  hist?: string[];
  del?: boolean;
}

export interface Bucket {
  ch: string;
  wk: string;
  v: 1;
  n?: number;
  msgs: Record<string, Msg>;
  rx: Record<string, string[]>;
}

/** ISO-8601 week id of a date, e.g. "2026-W48" (UTC). */
export function isoWeek(d: Date | number = Date.now()): string {
  const date = new Date(typeof d === "number" ? d : d.getTime());
  const day = date.getUTCDay() || 7; // Mon=1..Sun=7
  const thursday = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + 4 - day));
  const yearStart = Date.UTC(thursday.getUTCFullYear(), 0, 1);
  const week = Math.ceil(((thursday.getTime() - yearStart) / 86400000 + 1) / 7);
  return `${thursday.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

/** Week id `n` weeks before `wk`. */
export function weekMinus(wk: string, n: number): string {
  const m = /^(\d{4})-W(\d{2})$/.exec(wk);
  if (!m) throw new Error(`bad week ${wk}`);
  // Monday of ISO week 1 is the Monday on or before Jan 4.
  const jan4 = Date.UTC(Number(m[1]), 0, 4);
  const jan4Day = new Date(jan4).getUTCDay() || 7;
  const monday = jan4 - (jan4Day - 1) * 86400000 + (Number(m[2]) - 1) * 7 * 86400000;
  return isoWeek(monday - n * 7 * 86400000 + 3 * 86400000);
}

export function bucketId(ch: string, wk: string, n = 1): string {
  return n > 1 ? `${ch}~${wk}~${n}` : `${ch}~${wk}`;
}

export function parseBucketId(id: string): { ch: string; wk: string; n: number } | null {
  const m = /^([A-Za-z0-9_\-.:@+]+)~(\d{4}-W\d{2})(?:~(\d+))?$/.exec(id);
  return m ? { ch: m[1]!, wk: m[2]!, n: m[3] ? Number(m[3]) : 1 } : null;
}

export function bucketPath(uid: string, id: string): string {
  return `msg/${uid}/b/${id}`;
}

export function emptyBucket(ch: string, wk: string, n = 1): Bucket {
  return n > 1 ? { ch, wk, v: 1, n, msgs: {}, rx: {} } : { ch, wk, v: 1, msgs: {}, rx: {} };
}

export function bytesOf(v: unknown): number {
  return new TextEncoder().encode(JSON.stringify(v)).length;
}

/** True when adding `msg` would push the bucket past the overflow mark. */
export function wouldOverflow(b: Bucket, msgId: string, msg: Msg): boolean {
  return bytesOf({ ...b, msgs: { ...b.msgs, [msgId]: msg } }) > OVERFLOW_AT;
}

/** Message key: <authorUid>/<bucketId>/<msgId>. */
export function msgKey(uid: string, bucket: string, msgId: string): string {
  return `${uid}/${bucket}/${msgId}`;
}
