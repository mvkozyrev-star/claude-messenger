// Calls inside the installed app's own window. The installed RoomTalk app runs
// in a desktop window that may allow the camera and microphone; there the call
// runs right here, over the chat's live room, instead of in a browser tab.
// Everywhere else (a browser, the Claude app's chat frame) the call page opens
// as before.
//
// This speaks the call page's own protocol (call/call.js): the same tag and
// key from the call link, the same sealed setup messages (hello, here, offer,
// answer) carried as {call:{tag,data}} on the room's "post" topic, and the same
// data channel messages. So people in the app and people on the call page are
// in one call.
//
// Calls are peer to peer, with public STUN servers only: no relay (TURN) and no
// media server. Strict networks may not connect, and more than 6 people is too
// many for a mesh.

import { signal } from "@preact/signals";
import * as S from "./store";

const ICE: RTCIceServer[] = [{ urls: ["stun:stun.l.google.com:19302", "stun:stun.cloudflare.com:3478"] }];
const MAX_PEERS = 5; // others, so 6 people in all
const MAX_SIGNAL = 3600;
const OFFER_TIMEOUT = 30_000;
const OFF_KEY = "cm.incall.off";

const enc = new TextEncoder();
const dec = new TextDecoder();
const b64 = (u8: Uint8Array) => {
  let s = "";
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000));
  return btoa(s);
};
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const randomId = (n: number) => b64(crypto.getRandomValues(new Uint8Array(n))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const hex = (u8: Uint8Array) => [...u8].map((b) => b.toString(16).padStart(2, "0")).join("");

/** Whether the person turned in-app calls off (calls then open in the browser). */
export const inAppOff = signal(readOff());
function readOff(): boolean {
  try {
    return localStorage.getItem(OFF_KEY) === "1";
  } catch {
    return false;
  }
}
export function setInAppOff(off: boolean) {
  inAppOff.value = off;
  try {
    if (off) localStorage.setItem(OFF_KEY, "1");
    else localStorage.removeItem(OFF_KEY);
  } catch {}
}

/**
 * Whether a call can run in this window: the installed app (its desktop window
 * exists), with WebRTC, and a window that allows the microphone or camera.
 * Checked without asking anything, so a refusal never shows a prompt.
 */
export function inAppPossible(): boolean {
  const d = S.platform()?.caps.desktop;
  if (!d?.window || !S.platform()?.caps.room) return false;
  if (typeof RTCPeerConnection !== "function" || !navigator.mediaDevices?.getUserMedia) return false;
  type Policy = { allowsFeature?(f: string): boolean };
  const doc = document as Document & { featurePolicy?: Policy; permissionsPolicy?: Policy };
  const pol = doc.permissionsPolicy ?? doc.featurePolicy;
  if (!pol?.allowsFeature) return false;
  try {
    return pol.allowsFeature("microphone") || pol.allowsFeature("camera");
  } catch {
    return false;
  }
}
export const inAppCalls = () => !inAppOff.value && inAppPossible();

// ---- state ------------------------------------------------------------------------

export interface Tile {
  id: string;
  name: string;
  stream: MediaStream;
  state: "connecting" | "open" | "failed";
  video: boolean;
}

export interface Live {
  conv: string;
  secret: string;
  pair: boolean;
  /** Your own camera and microphone, when you have them. */
  local: MediaStream | null;
  mic: boolean;
  cam: boolean;
  note: string;
  tiles: Tile[];
  /** Who turned on the call's transcript, or "" (call page extras.js; this window can't write down its own voice). */
  txBy?: string;
  /** Who is recording the call, or "". */
  recBy?: string;
  /** Claude's latest answer in the call, or that it is thinking. */
  claude?: { q: string; a: string; by: string; thinking?: boolean } | null;
}

/** The call running in this window, if any. */
export const live = signal<Live | null>(null);

interface Peer {
  pc: RTCPeerConnection;
  dc: RTCDataChannel | null;
  name: string;
  w?: string;
  polite: boolean;
  makingOffer: boolean;
  ignoreOffer: boolean;
  open: boolean;
  remote: MediaStream;
  failed: boolean;
  send(d: unknown): void;
}

let call: {
  secret: string;
  tag: string;
  key: CryptoKey;
  id: string;
  mark: string;
  onLeft: (all: boolean) => void;
} | null = null;
const peers = new Map<string, Peer>();
const pending = new Map<string, { pc: RTCPeerConnection; dc: RTCDataChannel; to: string; made: number }>();
const seen = new Set<string>();
let helloT = 0;

function show(patch: Partial<Live> = {}) {
  const l = live.value;
  if (!l) return;
  const tiles: Tile[] = [...peers.entries()].map(([id, p]) => ({
    id,
    name: p.name,
    stream: p.remote,
    state: p.failed ? "failed" : p.open ? "open" : "connecting",
    video: p.remote.getVideoTracks().some((t) => !t.muted && t.readyState === "live"),
  }));
  live.value = { ...l, ...patch, tiles };
}

// ---- sealed setup ---------------------------------------------------------------

async function pipe(bytes: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  return new Uint8Array(await new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(stream)).arrayBuffer());
}

async function keysOf(secret: string) {
  const tag = hex(new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(`messenger-call/tag/${secret}`)))).slice(0, 24);
  const raw = await crypto.subtle.digest("SHA-256", enc.encode(`messenger-call/key/${secret}`));
  const key = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
  return { tag, key };
}

/** Compress, then encrypt: "iv.ciphertext" in base64, as the call page does. */
export async function sealSignal(obj: unknown, key: CryptoKey): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const z = await pipe(enc.encode(JSON.stringify(obj)), new CompressionStream("deflate-raw"));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, z as BufferSource));
  return `${b64(iv)}.${b64(ct)}`;
}
export async function unsealSignal(s: string, key: CryptoKey): Promise<unknown> {
  const [iv, ct] = String(s).split(".");
  if (!iv || !ct) throw new Error("bad");
  const z = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(iv) }, key, unb64(ct)));
  return JSON.parse(dec.decode(await pipe(z, new DecompressionStream("deflate-raw"))));
}
export { keysOf as callKeys };

async function signal_(obj: Record<string, unknown>) {
  if (!call) return;
  const data = await sealSignal({ ...obj, from: call.id }, call.key);
  if (data.length > MAX_SIGNAL) return;
  seen.add(data);
  void S.platform()?.caps.room?.emit("post", { call: { tag: call.tag, data } }).catch(() => show({ note: "RoomTalk couldn't pass the call setup on. Your access may not allow it." }));
  spread(data, 1, null);
}

function spread(data: string, hop: number, except: string | null) {
  for (const [id, p] of peers) if (id !== except && p.open) p.send({ fwd: data, hop });
}

async function incoming(data: unknown, hop: number, fromPeer: string | null) {
  if (!call || typeof data !== "string" || data.length > MAX_SIGNAL || seen.has(data)) return;
  seen.add(data);
  if (seen.size > 500) seen.delete(seen.values().next().value!);
  let s: { t?: unknown; from?: unknown; to?: unknown; id?: unknown; sdp?: unknown };
  try {
    s = (await unsealSignal(data, call.key)) as typeof s;
  } catch {
    return;
  }
  if (!s || typeof s !== "object") return;
  // Pass it on one step, so people whose RoomTalk is closed still hear newcomers.
  if (hop === 0) spread(data, 2, null);
  else if (hop === 1) {
    void S.platform()?.caps.room?.emit("post", { call: { tag: call.tag, data } }).catch(() => {});
    spread(data, 2, fromPeer);
  }
  void onSignal(s);
}

async function onSignal(s: { t?: unknown; from?: unknown; to?: unknown; id?: unknown; sdp?: unknown }) {
  if (!call || typeof s.from !== "string" || s.from === call.id) return;
  if (s.to && s.to !== call.id) return;
  const from = s.from;
  try {
    if (s.t === "hello") {
      void signal_({ t: "here", to: from });
      void maybeOffer(from);
    } else if (s.t === "here") void maybeOffer(from);
    else if (s.t === "offer" && typeof s.sdp === "string") {
      if (peers.has(from) || peers.size >= MAX_PEERS) return;
      const sdp = await answerOffer(from, s.sdp);
      void signal_({ t: "answer", to: from, id: s.id, sdp });
    } else if (s.t === "answer" && typeof s.sdp === "string" && typeof s.id === "string") await takeAnswer(s.id, from, s.sdp);
  } catch (err) {
    console.warn("call setup failed", err);
  }
}

async function maybeOffer(to: string) {
  if (!call || call.id > to || peers.has(to) || peers.size >= MAX_PEERS) return;
  for (const o of pending.values()) if (o.to === to) return;
  const o = await makeOffer(to);
  void signal_({ t: "offer", to, id: o.id, sdp: o.sdp });
}

S.roomHooks.push((_by, sameTab, data) => {
  if (sameTab || !call || !data || typeof data !== "object") return;
  const c = (data as { call?: { tag?: unknown; data?: unknown } }).call;
  if (!c || c.tag !== call.tag) return;
  void incoming(c.data, 0, null);
});

// ---- connecting -------------------------------------------------------------------

function gathered(pc: RTCPeerConnection, ms = 4000): Promise<void> {
  if (pc.iceGatheringState === "complete") return Promise.resolve();
  return new Promise((res) => {
    const t = setTimeout(res, ms);
    pc.addEventListener("icegatheringstatechange", () => {
      if (pc.iceGatheringState === "complete") {
        clearTimeout(t);
        res();
      }
    });
  });
}

const local = () => live.value?.local ?? null;
const myTrack = (kind: "audio" | "video") => (kind === "video" ? local()?.getVideoTracks()[0] : local()?.getAudioTracks()[0]) ?? null;
const transceiverOf = (pc: RTCPeerConnection, kind: string) =>
  pc.getTransceivers().find((t) => t.receiver.track && t.receiver.track.kind === kind && t.currentDirection !== "stopped");

async function makeOffer(to: string) {
  const pc = new RTCPeerConnection({ iceServers: ICE });
  const dc = pc.createDataChannel("call");
  const st = local();
  for (const kind of ["audio", "video"] as const) pc.addTransceiver(myTrack(kind) ?? kind, { direction: "sendrecv", streams: st ? [st] : [] });
  await pc.setLocalDescription(await pc.createOffer());
  await gathered(pc);
  const id = randomId(9);
  pending.set(id, { pc, dc, to, made: Date.now() });
  return { id, sdp: pc.localDescription!.sdp };
}

function dropPending(id: string) {
  const o = pending.get(id);
  if (!o) return;
  pending.delete(id);
  if (peers.get(o.to)?.pc !== o.pc) o.pc.close();
}

async function answerOffer(from: string, sdp: string) {
  const pc = new RTCPeerConnection({ iceServers: ICE });
  const got = new Promise<RTCDataChannel>((res) => (pc.ondatachannel = (e) => res(e.channel)));
  await pc.setRemoteDescription({ type: "offer", sdp });
  const st = local();
  for (const kind of ["audio", "video"] as const) {
    const t = transceiverOf(pc, kind);
    if (!t) continue;
    t.direction = "sendrecv";
    await t.sender.replaceTrack(myTrack(kind)).catch(() => {});
    if (st) t.sender.setStreams?.(st);
  }
  await pc.setLocalDescription(await pc.createAnswer());
  await gathered(pc);
  adopt(from, pc, null);
  void got.then((dc) => attachChannel(from, pc, dc));
  return pc.localDescription!.sdp;
}

async function takeAnswer(offerId: string, from: string, sdp: string) {
  const o = pending.get(offerId);
  if (!o || o.to !== from) return;
  pending.delete(offerId);
  await o.pc.setRemoteDescription({ type: "answer", sdp });
  adopt(from, o.pc, o.dc);
}

function adopt(id: string, pc: RTCPeerConnection, dc: RTCDataChannel | null) {
  if (!call || peers.has(id) || peers.size >= MAX_PEERS) return void pc.close();
  const p: Peer = { pc, dc: null, name: "…", polite: call.id > id, makingOffer: false, ignoreOffer: false, open: false, failed: false, remote: new MediaStream(), send: () => {} };
  peers.set(id, p);
  const take = (t: MediaStreamTrack) => {
    for (const old of p.remote.getTracks()) if (old.kind === t.kind && old !== t) p.remote.removeTrack(old);
    if (!p.remote.getTracks().includes(t)) p.remote.addTrack(t);
    t.onmute = t.onunmute = t.onended = () => show();
    show();
  };
  pc.ontrack = (e) => take(e.track);
  for (const t of pc.getTransceivers()) if (t.receiver.track && /recv/.test(t.currentDirection ?? "")) take(t.receiver.track);
  pc.onicecandidate = (e) => {
    if (e.candidate) p.send({ candidate: e.candidate });
  };
  pc.onconnectionstatechange = () => {
    const s = pc.connectionState;
    if (s === "failed") {
      p.failed = true;
      show({ note: "Couldn't connect directly to someone. Their network or yours may need a relay (TURN) server." });
    }
    if (s === "closed" || (s === "failed" && p.open)) dropPeer(id, true);
  };
  pc.onnegotiationneeded = async () => {
    if (!p.open) return;
    try {
      p.makingOffer = true;
      await pc.setLocalDescription();
      p.send({ description: pc.localDescription });
    } catch (err) {
      console.warn("offer failed", err);
    } finally {
      p.makingOffer = false;
    }
  };
  setTimeout(() => {
    if (peers.get(id) === p && !p.open) dropPeer(id, true);
  }, OFFER_TIMEOUT);
  if (dc) attachChannel(id, pc, dc);
  show();
}

function attachChannel(id: string, pc: RTCPeerConnection, dc: RTCDataChannel) {
  const p = peers.get(id);
  if (!p || p.pc !== pc) return;
  p.dc = dc;
  p.send = (data) => {
    if (dc.readyState === "open") dc.send(JSON.stringify(data));
  };
  const start = () => {
    if (p.open || !call) return;
    p.open = true;
    p.send({ hello: S.me.value ? S.nameOf(S.me.value.uid) : "", w: call.mark });
    for (const kind of ["audio", "video"] as const) {
      const t = myTrack(kind);
      if (t && !pc.getSenders().some((x) => x.track === t)) pc.addTrack(t, local() ?? new MediaStream([t]));
    }
    show();
  };
  dc.onopen = start;
  if (dc.readyState === "open") start();
  dc.onclose = () => dropPeer(id, true);
  dc.onmessage = (e) => {
    let data: unknown;
    try {
      data = JSON.parse(String(e.data));
    } catch {
      return;
    }
    if (data && typeof data === "object") void onDirect(id, p, data as Record<string, unknown>);
  };
}

// ---- transcript, recording and Claude (the call page's extras.js protocol) ------------

/** The call's transcript as heard here: lines the others' call pages write down. */
const lines: { who: string; text: string; t: number }[] = [];
const str = (v: unknown, n: number) => (typeof v === "string" ? v.slice(0, n) : "");

/** Data channel messages about the transcript, a recording or Claude; true when taken. */
function onExtras(p: Peer, data: Record<string, unknown>): boolean {
  const o = (k: string) => (data[k] && typeof data[k] === "object" ? (data[k] as Record<string, unknown>) : null);
  const cap = o("cap");
  if (cap) {
    const text = str(cap.text, 500).trim();
    if (text && live.value?.txBy) lines.push({ who: p.name, text, t: Date.now() }), lines.length > 3000 && lines.shift();
    return true;
  }
  const tx = o("tx");
  if (tx) {
    show({ txBy: tx.on ? str(tx.by, 40) || p.name : "" });
    return true;
  }
  const rec = o("rec");
  if (rec) {
    show({ recBy: rec.on ? str(rec.by, 40) || p.name : "" });
    return true;
  }
  const c = o("claude");
  if (c) {
    const by = str(c.by, 40) || p.name;
    if (c.thinking) show({ claude: { q: str(c.q, 300), a: "", by, thinking: true } });
    else if (c.cancel) show({ claude: live.value?.claude?.a ? { ...live.value.claude, thinking: false } : null });
    else if (typeof c.q === "string" && typeof c.a === "string") {
      lines.push({ who: by, text: `(to Claude) ${c.q.slice(0, 300)}`, t: Date.now() }, { who: "Claude", text: c.a.slice(0, 2000), t: Date.now() });
      show({ claude: { q: c.q.slice(0, 300), a: c.a.slice(0, 2000), by } });
    } else if (c.here && !live.value?.claude) show({ claude: { q: "", a: "", by: "" } });
    return true;
  }
  return false;
}

/** Ask Claude in the call from this window: your own Claude usage; everyone in the call sees the answer. */
export async function askInThisCall(q: string) {
  const l = live.value;
  const me = S.me.value ? S.nameOf(S.me.value.uid) : "Someone";
  q = q.trim().slice(0, 300);
  if (!l || !q) return;
  const send = (d: unknown) => {
    for (const p of peers.values()) if (p.open) p.send(d);
  };
  show({ claude: { q, a: "", by: me, thinking: true } });
  send({ claude: { thinking: true, q, by: me } });
  try {
    const a = await S.askInCall(l.conv, q, lines.slice(-200), [me, ...[...peers.values()].map((p) => p.name)]);
    lines.push({ who: me, text: `(to Claude) ${q}`, t: Date.now() }, { who: "Claude", text: a, t: Date.now() });
    show({ claude: { q, a, by: me } });
    send({ claude: { q, a, by: me } });
  } catch (e) {
    show({ claude: { q, a: `Couldn't answer: ${String(e).slice(0, 200)}`, by: me } });
    send({ claude: { cancel: true } });
  }
}

async function onDirect(id: string, p: Peer, data: Record<string, unknown>) {
  const pc = p.pc;
  if (onExtras(p, data)) return show();
  if (typeof data.hello === "string") {
    p.name = data.hello.slice(0, 40) || "Guest";
    if (typeof data.w === "string" && /^[a-z2-7]{6,16}$/.test(data.w)) p.w = data.w;
    return show();
  }
  if (data.bye) {
    dropPeer(id, true);
    if (live.value?.pair && peers.size === 0) leave(false, true);
    return;
  }
  if (data.end === "all") return leave(false, true);
  if (typeof data.fwd === "string") return void incoming(data.fwd, data.hop === 1 ? 1 : 2, id);
  try {
    if (data.description && typeof data.description === "object") {
      const d = data.description as RTCSessionDescriptionInit;
      const collision = d.type === "offer" && (p.makingOffer || pc.signalingState !== "stable");
      p.ignoreOffer = !p.polite && collision;
      if (p.ignoreOffer) return;
      await pc.setRemoteDescription(d);
      if (d.type === "offer") {
        await pc.setLocalDescription();
        p.send({ description: pc.localDescription });
      }
    } else if (data.candidate && typeof data.candidate === "object") {
      await pc.addIceCandidate(data.candidate as RTCIceCandidateInit).catch(() => {});
    }
  } catch (err) {
    console.warn("negotiation failed", err);
  }
}

function dropPeer(id: string, quiet: boolean) {
  const p = peers.get(id);
  if (!p) return;
  peers.delete(id);
  if (!quiet) p.send({ bye: true });
  p.pc.close();
  show();
}

// ---- joining and leaving -----------------------------------------------------------

async function getMedia(): Promise<{ stream: MediaStream | null; note: string }> {
  try {
    return { stream: await navigator.mediaDevices.getUserMedia({ audio: true, video: { width: { ideal: 640 }, height: { ideal: 360 } } }), note: "" };
  } catch {
    try {
      return { stream: await navigator.mediaDevices.getUserMedia({ audio: true }), note: "Camera unavailable; you're in with sound only." };
    } catch (err) {
      const name = err instanceof Error ? err.name : "error";
      return { stream: null, note: `No microphone or camera (${name}). You can still see and hear the others, or open the call in your browser.` };
    }
  }
}

/**
 * Join a call in this window. `onLeft` runs once when you leave, with whether
 * the call ended for everyone (the chat then gets its "end" message).
 */
export async function joinInApp(conv: string, secret: string, pair: boolean, mark: string, onLeft: (all: boolean) => void) {
  if (call?.secret === secret) return;
  if (call) leave(false, true);
  const { tag, key } = await keysOf(secret);
  call = { secret, tag, key, id: randomId(12), mark, onLeft };
  live.value = { conv, secret, pair, local: null, mic: true, cam: true, note: "Starting your camera and microphone…", tiles: [] };
  const m = await getMedia();
  if (call?.secret !== secret) {
    m.stream?.getTracks().forEach((t) => t.stop());
    return;
  }
  show({ local: m.stream, cam: !!m.stream?.getVideoTracks().length, mic: !!m.stream?.getAudioTracks().length, note: m.note });
  void signal_({ t: "hello" });
  clearInterval(helloT);
  let n = 0;
  helloT = window.setInterval(() => {
    if (!call || peers.size > 0 || ++n > 40) return;
    for (const [id, o] of pending) if (Date.now() - o.made > OFFER_TIMEOUT) dropPending(id);
    void signal_({ t: "hello" });
  }, 15_000);
}

/** Whether this window is in that call. */
export const inAppIn = (secret: string) => call?.secret === secret;
export const inAppActive = () => !!call;

/**
 * Leave the call here. `all`: end it for everyone (the others' windows and call
 * pages hang up too). `tell`: say so in the chat (not when the chat told us).
 */
export function leave(all: boolean, tell: boolean) {
  const c = call;
  if (!c) return;
  if (all) for (const p of peers.values()) p.send({ end: "all" });
  const finish = () => {
    call = null;
    clearInterval(helloT);
    for (const id of [...peers.keys()]) dropPeer(id, false);
    for (const id of [...pending.keys()]) dropPending(id);
    seen.clear();
    lines.length = 0;
    live.value?.local?.getTracks().forEach((t) => t.stop());
    live.value = null;
    if (tell) c.onLeft(all);
  };
  if (all) setTimeout(finish, 300);
  else finish();
}

export function toggle(kind: "audio" | "video") {
  const l = live.value;
  if (!l?.local) return;
  const ts = kind === "audio" ? l.local.getAudioTracks() : l.local.getVideoTracks();
  if (!ts.length) return;
  const on = !(kind === "audio" ? l.mic : l.cam);
  ts.forEach((t) => (t.enabled = on));
  show(kind === "audio" ? { mic: on } : { cam: on });
}

if (typeof window !== "undefined")
  window.addEventListener("pagehide", () => {
    if (call) for (const p of peers.values()) p.send({ bye: true });
  });
