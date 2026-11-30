// Direct-message encryption (SPEC 8.3), adapted to people who can't write the
// database. Each device makes its own ECDH key pair and keeps it in that
// browser's storage only; the private key never leaves the device. Public keys
// are published through the store page in `pk/<uid>`, at most MAX_DEVICES per
// person. A DM message is sealed for every device key of both people, so the
// store page (and the platform) only ever hold ciphertext.

import { signal } from "@preact/signals";
import { generateIdentity, generateSigner, open, seal, sign, type Sealed } from "../domain/dmcrypto";
import { cleanCard, isKid, isPubJwk, type LinkCard } from "./model";

export interface Ident {
  kid: string;
  pub: JsonWebKey;
  priv: JsonWebKey;
  /** Signing key (ECDSA P-256), so others can pass this device's messages on. */
  spub?: JsonWebKey;
  spriv?: JsonWebKey;
}
export interface Plain {
  text: string;
  card?: LinkCard;
}

/** Payload budget per sealed part, in UTF-8 bytes, so a request fits in 4 KiB. */
export const SEALED_BYTES = 1000;

/** uid -> device key id -> public key. */
export const pubKeys = signal<Record<string, Record<string, JsonWebKey>>>({});
/** uid -> device key id -> public signing key. */
export const sigKeys = signal<Record<string, Record<string, JsonWebKey>>>({});
/** This device's key, once loaded. */
export const myKey = signal<Ident | null>(null);
let myUid = "";

export function readPubKeys(docs: { id: string; data(): Record<string, unknown> | undefined }[]) {
  const next: Record<string, Record<string, JsonWebKey>> = {};
  const sig: Record<string, Record<string, JsonWebKey>> = {};
  for (const d of docs) {
    const keys = (d.data()?.keys ?? {}) as Record<string, { pub?: unknown; spub?: unknown }>;
    const mine: Record<string, JsonWebKey> = {};
    const signs: Record<string, JsonWebKey> = {};
    for (const [kid, v] of Object.entries(keys)) {
      if (!isKid(kid) || !isPubJwk(v?.pub)) continue;
      mine[kid] = v.pub;
      if (isPubJwk(v.spub)) signs[kid] = v.spub;
    }
    next[d.id] = mine;
    sig[d.id] = signs;
  }
  pubKeys.value = next;
  sigKeys.value = sig;
}

/** This device's key from browser storage, or a new one. */
export async function loadIdentity(uid: string): Promise<Ident> {
  myUid = uid;
  const key = `cm.key.${uid}`;
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? "null") as Ident | null;
    if (v && isKid(v.kid) && v.priv && isPubJwk(v.pub)) {
      if (!v.spriv || !isPubJwk(v.spub)) {
        // A key from before signatures: add a signing key to it.
        const s = await generateSigner();
        v.spub = { kty: "EC", crv: "P-256", x: s.pub.x, y: s.pub.y };
        v.spriv = s.priv;
        try {
          localStorage.setItem(key, JSON.stringify(v));
        } catch {
          /* kept for this visit only */
        }
      }
      return (myKey.value = v);
    }
  } catch {
    /* make a new one */
  }
  const kp = await generateIdentity();
  const kid = Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => b.toString(36).padStart(2, "0")).join("");
  const sp = await generateSigner();
  const id: Ident = {
    kid,
    pub: { kty: "EC", crv: "P-256", x: kp.pub.x, y: kp.pub.y },
    priv: kp.priv,
    spub: { kty: "EC", crv: "P-256", x: sp.pub.x, y: sp.pub.y },
    spriv: sp.priv,
  };
  try {
    localStorage.setItem(key, JSON.stringify(id));
  } catch {
    /* this browser can't keep it: a new key next visit */
  }
  return (myKey.value = id);
}

/** Sign text with this device's signing key, or null if it has none. */
export async function signHere(text: string): Promise<{ kid: string; s: string } | null> {
  const k = myKey.value;
  if (!k?.spriv) return null;
  try {
    return { kid: k.kid, s: await sign(text, k.spriv) };
  } catch {
    return null;
  }
}

/** People in `members` with no published key yet. */
export function missingKeys(members: string[]): string[] {
  return members.filter((u) => Object.keys(pubKeys.value[u] ?? {}).length === 0);
}

/** Seal for every device of every member, or null if someone has no key yet. */
export async function sealFor(members: string[], payload: Plain): Promise<Sealed | null> {
  if (missingKeys(members).length) return null;
  const to: Record<string, JsonWebKey> = {};
  for (const u of members) for (const [kid, pub] of Object.entries(pubKeys.value[u]!)) to[`${u}.${kid}`] = pub;
  return seal(payload, to);
}

/** Split text into parts whose sealed payload stays under SEALED_BYTES. */
export function splitForSeal(text: string, first: number = SEALED_BYTES, rest: number = SEALED_BYTES): string[] {
  const enc = new TextEncoder();
  const out: string[] = [];
  let cur = "";
  let bytes = 0;
  let budget = Math.max(200, first);
  for (const ch of text) {
    const b = enc.encode(JSON.stringify(ch)).length - 2;
    if (bytes + b > budget && cur) {
      out.push(cur);
      cur = "";
      bytes = 0;
      budget = rest;
    }
    cur += ch;
    bytes += b;
  }
  if (cur) out.push(cur);
  return out;
}

// ---- reading -----------------------------------------------------------------

/** Opened messages: key `${id}:${ed}` -> payload, or null if this device can't open it. */
export const plains = signal<Record<string, Plain | null>>({});
const busy = new Set<string>();
let batch: Record<string, Plain | null> = {};
let flushTimer: ReturnType<typeof setTimeout> | null = null;

const cacheKey = (id: string, ed?: number) => `${id}:${ed ?? 0}`;

function put(key: string, v: Plain | null) {
  batch[key] = v;
  if (!flushTimer)
    flushTimer = setTimeout(() => {
      flushTimer = null;
      plains.value = { ...plains.value, ...batch };
      batch = {};
    }, 0);
}

/** Remember the plaintext of something this device just sealed. */
export function remember(id: string, ed: number | undefined, p: Plain) {
  plains.value = { ...plains.value, [cacheKey(id, ed)]: p };
}

/**
 * The opened payload: a Plain, null when this device holds no key for it
 * (sent before this device's key was published), or undefined while opening.
 */
export function plainOf(id: string, s: Sealed, ed?: number): Plain | null | undefined {
  const key = cacheKey(id, ed);
  const hit = plains.value[key];
  if (hit !== undefined) return hit;
  const k = myKey.value;
  if (!k) return undefined;
  if (!s.keys[`${myUid}.${k.kid}`]) return null;
  if (busy.has(key)) return undefined;
  busy.add(key);
  void open<Plain>(s, `${myUid}.${k.kid}`, k.priv)
    .then(
      (p) => ({ text: typeof p?.text === "string" ? p.text : "", ...(p?.card ? { card: cleanCard(p.card) ?? undefined } : {}) }),
      () => null,
    )
    .then((v) => {
      busy.delete(key);
      put(key, v);
    });
  return undefined;
}

/** Wait for a payload to open (for notifications). */
export async function openNow(id: string, s: Sealed, ed?: number): Promise<Plain | null> {
  const got = plainOf(id, s, ed);
  if (got !== undefined) return got;
  const k = myKey.value!;
  try {
    const p = await open<Plain>(s, `${myUid}.${k.kid}`, k.priv);
    return { text: typeof p?.text === "string" ? p.text : "" };
  } catch {
    return null;
  }
}
