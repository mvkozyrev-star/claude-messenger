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
