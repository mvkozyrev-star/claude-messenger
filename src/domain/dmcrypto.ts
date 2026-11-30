// DM encryption with browser WebCrypto only (SPEC 8.3).
// Each person: one ECDH P-256 key pair. Each message: a random AES-GCM-256
// content key encrypts the payload; the content key is wrapped for every
// participant (sender included) with ECDH(ephemeral, participant) -> HKDF-SHA-256
// -> AES-KW-256. The ephemeral public key travels with the message, so a
// reader needs only their own private key.

const subtle = () => globalThis.crypto.subtle;
const enc = new TextEncoder();
const dec = new TextDecoder();

export function b64(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

export function unb64(s: string): Uint8Array<ArrayBuffer> {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

const ECDH = { name: "ECDH", namedCurve: "P-256" } as const;

export interface KeyPairJwk {
  pub: JsonWebKey;
  priv: JsonWebKey;
}

export async function generateIdentity(): Promise<KeyPairJwk> {
  const kp = (await subtle().generateKey(ECDH, true, ["deriveBits"])) as CryptoKeyPair;
  return { pub: await subtle().exportKey("jwk", kp.publicKey), priv: await subtle().exportKey("jwk", kp.privateKey) };
}

const importPub = (jwk: JsonWebKey) => subtle().importKey("jwk", jwk, ECDH, true, []);
const importPriv = (jwk: JsonWebKey) => subtle().importKey("jwk", jwk, ECDH, false, ["deriveBits"]);

async function kek(priv: CryptoKey, pub: CryptoKey, salt: Uint8Array<ArrayBuffer>, uid: string): Promise<CryptoKey> {
  const bits = await subtle().deriveBits({ name: "ECDH", public: pub }, priv, 256);
  const hk = await subtle().importKey("raw", bits, "HKDF", false, ["deriveKey"]);
  return subtle().deriveKey(
    { name: "HKDF", hash: "SHA-256", salt, info: enc.encode(`claude-messenger-dm-v1|${uid}`) },
    hk,
    { name: "AES-KW", length: 256 },
    false,
    ["wrapKey", "unwrapKey"],
  );
}

export interface Sealed {
  iv: string;
  ct: string;
  epk: string; // ephemeral public key, JSON JWK, base64
  salt: string;
  keys: Record<string, string>; // uid -> wrapped content key
}

/** Encrypt `payload` (JSON-able) for every recipient uid -> public JWK. */
export async function seal(payload: unknown, recipients: Record<string, JsonWebKey>): Promise<Sealed> {
  const cek = await subtle().generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const ct = await subtle().encrypt({ name: "AES-GCM", iv }, cek, enc.encode(JSON.stringify(payload)));
  const eph = (await subtle().generateKey(ECDH, true, ["deriveBits"])) as CryptoKeyPair;
  const keys: Record<string, string> = {};
  for (const [uid, jwk] of Object.entries(recipients)) {
    const k = await kek(eph.privateKey, await importPub(jwk), salt, uid);
    keys[uid] = b64(await subtle().wrapKey("raw", cek, k, "AES-KW"));
  }
  const epk = b64(enc.encode(JSON.stringify(await subtle().exportKey("jwk", eph.publicKey))));
  return { iv: b64(iv), ct: b64(ct), epk, salt: b64(salt), keys };
}

/** Decrypt a sealed payload as `uid` with their private JWK. Throws if not a recipient or tampered. */
export async function open<T = unknown>(s: Sealed, uid: string, privJwk: JsonWebKey): Promise<T> {
  const wrapped = s.keys[uid];
  if (!wrapped) throw new Error("not a recipient");
  const epk = await importPub(JSON.parse(dec.decode(unb64(s.epk))) as JsonWebKey);
  const k = await kek(await importPriv(privJwk), epk, unb64(s.salt), uid);
  const cek = await subtle().unwrapKey("raw", unb64(wrapped), k, "AES-KW", { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
  const pt = await subtle().decrypt({ name: "AES-GCM", iv: unb64(s.iv) }, cek, unb64(s.ct));
  return JSON.parse(dec.decode(pt)) as T;
}

// ---- signatures ----------------------------------------------------------------
// Each device also has an ECDSA P-256 key, so a message can be passed on by
// someone else (store and forward) and the store page can still check who
// wrote it: the platform's sender id then names the carrier, not the author.

const ECDSA = { name: "ECDSA", namedCurve: "P-256" } as const;
const SIGN = { name: "ECDSA", hash: "SHA-256" } as const;

export async function generateSigner(): Promise<KeyPairJwk> {
  const kp = (await subtle().generateKey(ECDSA, true, ["sign", "verify"])) as CryptoKeyPair;
  return { pub: await subtle().exportKey("jwk", kp.publicKey), priv: await subtle().exportKey("jwk", kp.privateKey) };
}

export async function sign(text: string, privJwk: JsonWebKey): Promise<string> {
  const k = await subtle().importKey("jwk", privJwk, ECDSA, false, ["sign"]);
  return b64(await subtle().sign(SIGN, k, enc.encode(text)));
}

export async function verify(text: string, sig: string, pubJwk: JsonWebKey): Promise<boolean> {
  try {
    const k = await subtle().importKey("jwk", { kty: "EC", crv: "P-256", x: pubJwk.x, y: pubJwk.y }, ECDSA, false, ["verify"]);
    return await subtle().verify(SIGN, k, unb64(sig), enc.encode(text));
  } catch {
    return false;
  }
}

// ---- group keys ------------------------------------------------------------------
// A group chat has a shared AES-GCM key per version. The key travels sealed
// (as above) for each member's devices; messages carry only {v, fp, iv, ct}.

export interface GroupSealed {
  v: number;
  fp: string;
  iv: string;
  ct: string;
}

export function newGroupKey(): Uint8Array<ArrayBuffer> {
  return crypto.getRandomValues(new Uint8Array(32));
}

/** A short fingerprint of a group key, so the store page can tell versions apart without the key. */
export async function fingerprint(raw: Uint8Array<ArrayBuffer>): Promise<string> {
  const h = new Uint8Array(await subtle().digest("SHA-256", raw));
  return b64(h.subarray(0, 12)).replace(/\+/g, "-").replace(/\//g, "_");
}

const gkCache = new Map<string, Promise<CryptoKey>>();
function gkImport(raw: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  const id = b64(raw);
  let k = gkCache.get(id);
  if (!k) gkCache.set(id, (k = subtle().importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"])));
  return k;
}

/** Encrypt a payload with a group key; `aad` ties it to its chat and message. */
export async function gseal(payload: unknown, raw: Uint8Array<ArrayBuffer>, v: number, fp: string, aad: string): Promise<GroupSealed> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await subtle().encrypt({ name: "AES-GCM", iv, additionalData: enc.encode(aad) }, await gkImport(raw), enc.encode(JSON.stringify(payload)));
  return { v, fp, iv: b64(iv), ct: b64(ct) };
}

export async function gopen<T = unknown>(s: GroupSealed, raw: Uint8Array<ArrayBuffer>, aad: string): Promise<T> {
  const pt = await subtle().decrypt({ name: "AES-GCM", iv: unb64(s.iv), additionalData: enc.encode(aad) }, await gkImport(raw), unb64(s.ct));
  return JSON.parse(dec.decode(pt)) as T;
}
